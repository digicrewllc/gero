'use strict';

// Raspberry Pi GPIO backend built on libgpiod 2.x (via opengpio).
// Works on every Pi model, including the Pi 5 where wiring-pi cannot run.

const { execFileSync } = require('child_process');
const { Input, Output, Pwm, Watch, Edge } = require('opengpio');
const skky = require('./skky');

// wiringPi pin number -> BCM GPIO number for the 40-pin header.
// Geroix configurations created for the old wiring-pi backend use wiringPi numbers.
// Pins 17-20 were on the P5 header of the original Model B and do not exist on 40-pin boards.
const WIRINGPI_TO_BCM = [
	17, 18, 27, 22, 23, 24, 25, 4, 2, 3, 8, 7, 10, 9, 11, 14, 15,
	-1, -1, -1, -1,
	5, 6, 13, 19, 26, 12, 16, 20, 21, 0, 1,
];

// opengpio frees PWM and watch lines asynchronously (their worker loops exit on a
// later event-loop turn), so a line can still be busy right after release().
// Released PWM/watch drivers are parked for one turn so a reconfiguration that
// asks for the same pin in the same mode reuses them; otherwise the claim is retried.
const parked = new Map();	// line -> { mode, driver }
const CLAIM_RETRY_MS = 20;
const CLAIM_RETRY_LIMIT = 100;

// Every live driver, so they can be stopped at exit. PWM and watch drivers run
// worker loops that never end on their own, and process.exit() waits for them.
const liveDrivers = new Set();
process.on('exit', () => {
	for (const driver of liveDrivers)
		driver.stop();
	liveDrivers.clear();
});

function track(driver) {
	liveDrivers.add(driver);
	return driver;
}

function stopDriver(driver) {
	liveDrivers.delete(driver);
	driver.stop();
}

const DEFAULT_PWM_RANGE = 100;
const PWM_FREQUENCY_HZ = 100;

const settings = {
	chip: 0,
	numbering: 'wiringpi',	// 'wiringpi' (compatible with existing configs) or 'bcm'
	reserved: new Set(),	// BCM GPIO numbers this agent must never claim
};

// Find the chip that owns the header pins by looking up the line named "GPIO17".
function detectChip() {
	const lookups = [
		['gpioinfo', ['GPIO17']],	// libgpiod 2.x
		['gpiofind', ['GPIO17']],	// libgpiod 1.x
	];
	for (const [cmd, args] of lookups) {
		try {
			const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 });
			const match = /gpiochip(\d+)/.exec(out);
			if (match)
				return Number(match[1]);
		}
		catch(err) { }
	}

	return null;
}

function configure(config) {
	config = config || {};

	if (Number.isInteger(config.gpioChip)) {
		settings.chip = config.gpioChip;
	}
	else {
		const detected = detectChip();
		if (null !== detected)
			settings.chip = detected;
	}

	settings.numbering = 'wiringpi';
	if (skky.hasData(config.gpioNumbering))
		settings.numbering = String(config.gpioNumbering).toLowerCase() === 'bcm' ? 'bcm' : 'wiringpi';

	// gpioReservedPins: BCM GPIO numbers used by other software or hardware on
	// this board (for example a HAT). Always BCM, whatever gpioNumbering says.
	settings.reserved = new Set();
	if (config.gpioReservedPins !== undefined) {
		if (!Array.isArray(config.gpioReservedPins)) {
			console.log('gpio-libgpiod: gpioReservedPins must be an array of BCM GPIO numbers; ignoring it.');
		}
		else {
			for (const entry of config.gpioReservedPins) {
				const n = Number(entry);
				if (Number.isInteger(n) && n >= 0)
					settings.reserved.add(n);
				else
					console.log('gpio-libgpiod: ignoring invalid gpioReservedPins entry ' + JSON.stringify(entry) + '.');
			}
		}
	}
	if (settings.reserved.size > 0)
		console.log('gpio-libgpiod: reserved GPIOs (never claimed): ' + [...settings.reserved].sort((a, b) => a - b).join(', ') + '.');

	console.log('gpio-libgpiod: using gpiochip' + settings.chip + ' with ' + settings.numbering + ' pin numbering.');
}

function toLine(pin) {
	const n = Number(pin);
	if (!Number.isInteger(n) || n < 0)
		throw new Error('gpio-libgpiod: invalid pin ' + pin + '.');

	let line = n;
	if (settings.numbering !== 'bcm') {
		line = WIRINGPI_TO_BCM[n];
		if (line === undefined || line < 0)
			throw new Error('gpio-libgpiod: wiringPi pin ' + pin + ' has no BCM equivalent on this board.');
	}

	if (settings.reserved.has(line))
		throw new Error('gpio-libgpiod: GPIO' + line + ' (pin ' + pin + ') is reserved by gpioReservedPins; not claiming it.');

	return line;
}

class Gpio {
	constructor(pin) {
		this.pin = pin;
		this.line = toLine(pin);
		this.driver = null;
		this.mode = null;
		this.retryTimer = null;
		this.lastValue = 0;
		this.pwmRange = DEFAULT_PWM_RANGE;
	}

	get address() {
		return { chip: settings.chip, line: this.line };
	}

	release() {
		clearTimeout(this.retryTimer);
		this.retryTimer = null;

		const driver = this.driver;
		const mode = this.mode;
		this.driver = null;
		this.mode = null;

		if (!driver)
			return;

		if (mode === 'pwm' || mode === 'watch') {
			if (mode === 'pwm')
				driver.setDutyCycle(0);
			driver.removeAllListeners('change');

			const line = this.line;
			parked.set(line, { mode, driver });
			setImmediate(() => {
				const p = parked.get(line);
				if (p && p.driver === driver) {
					parked.delete(line);
					stopDriver(driver);
				}
			});
		}
		else {
			stopDriver(driver);
		}
	}

	// Request the line in `mode`, reusing a parked driver or retrying while a
	// previous driver on the same line finishes releasing it.
	claim(mode, create, onReady) {
		this.release();
		this.mode = mode;

		const p = parked.get(this.line);
		if (p) {
			parked.delete(this.line);
			if (p.mode === mode) {
				this.driver = p.driver;
				onReady();
				return;
			}
			stopDriver(p.driver);
		}

		let attempts = 0;
		const attempt = () => {
			try {
				this.driver = track(create());
				this.retryTimer = null;
				onReady();
			}
			catch(err) {
				if (++attempts > CLAIM_RETRY_LIMIT || !/busy/i.test(err.message))
					throw err;
				this.retryTimer = setTimeout(() => {
					try {
						attempt();
					}
					catch(e) {
						console.log('gpio-libgpiod: could not claim pin ' + this.pin + ' (GPIO' + this.line + '): ' + e.message);
					}
				}, CLAIM_RETRY_MS);
			}
		};
		attempt();
	}

	setAsInput() {
		this.claim('input', () => new Input(this.address), () => {});
	}

	setAsOutput() {
		this.lastValue = 0;
		this.claim('output', () => new Output(this.address), () => {
			this.driver.value = !!this.lastValue;
		});
	}

	setAsOutputPwm(range) {
		this.pwmRange = range > 0 ? range : DEFAULT_PWM_RANGE;
		this.lastValue = 0;
		this.claim('pwm', () => new Pwm(this.address, 0, PWM_FREQUENCY_HZ), () => {
			this.driver.setDutyCycle(this.lastValue / this.pwmRange);
		});
		console.log('gpio-libgpiod: pin ' + this.pin + ' (GPIO' + this.line + ') set to PWM with range ' + this.pwmRange + ' at ' + PWM_FREQUENCY_HZ + 'Hz.');
	}

	setAsButtonHandler(callback) {
		this.claim('watch', () => new Watch(this.address, Edge.Both), () => {
			this.driver.on('change', () => {
				if (skky.isFunction(callback))
					callback(this.pin);
			});
		});
		console.log('gpio-libgpiod: button handler on pin ' + this.pin + ' (GPIO' + this.line + ').');
	}

	read() {
		switch (this.mode) {
			case 'input':
			case 'watch':
				return this.driver ? (this.driver.value ? 1 : 0) : 0;
			case 'output':
			case 'pwm':
				// libgpiod does not read back driven lines; report what was written.
				return this.lastValue;
			default:
				throw new Error('gpio-libgpiod: pin ' + this.pin + ' is not configured.');
		}
	}

	write(state) {
		if (this.mode !== 'output')
			throw new Error('gpio-libgpiod: pin ' + this.pin + ' is not an output.');

		this.lastValue = state ? 1 : 0;
		if (this.driver)
			this.driver.value = !!state;
	}

	readPwm() {
		return this.lastValue;
	}

	writePwm(state) {
		if (this.mode !== 'pwm')
			throw new Error('gpio-libgpiod: pin ' + this.pin + ' is not a PWM output.');

		const value = Math.min(Math.max(Number(state) || 0, 0), this.pwmRange);
		this.lastValue = value;
		if (this.driver)
			this.driver.setDutyCycle(value / this.pwmRange);
	}
}

exports.configure = configure;
exports.toLine = toLine;
exports.WIRINGPI_TO_BCM = WIRINGPI_TO_BCM;

exports.createInput = function(pin) {
	const g = new Gpio(pin);
	g.setAsInput();

	return g;
};

exports.createOutput = function(pin) {
	const g = new Gpio(pin);
	g.setAsOutput();

	return g;
};

exports.createOutputPwm = function(pin, range) {
	const g = new Gpio(pin);
	g.setAsOutputPwm(range);

	return g;
};

exports.createButtonHandler = function(pin, callback) {
	const g = new Gpio(pin);
	g.setAsButtonHandler(callback);

	return g;
};
