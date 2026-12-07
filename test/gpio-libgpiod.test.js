'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

// Fake opengpio: records line requests and enforces one owner per line, with
// PWM/watch lines released asynchronously like the real library.
const owners = new Map();
class FakeDriver extends EventEmitter {
	constructor(kind, gpio, asyncRelease) {
		super();
		if (owners.has(gpio.line))
			throw new Error('error requesting GPIO lines: Device or resource busy');
		owners.set(gpio.line, this);
		Object.assign(this, { kind, gpio, asyncRelease, value: false, duty: null, stopped: false });
	}
	stop() {
		this.stopped = true;
		const free = () => owners.delete(this.gpio.line);
		if (this.asyncRelease)
			setImmediate(free);
		else
			free();
	}
	setDutyCycle(d) {
		this.duty = d;
	}
}
const fake = {
	Edge: { Both: 0 },
	Input: class extends FakeDriver { constructor(g) { super('input', g, false); } },
	Output: class extends FakeDriver { constructor(g) { super('output', g, false); } },
	Pwm: class extends FakeDriver { constructor(g, d) { super('pwm', g, true); this.duty = d; } },
	Watch: class extends FakeDriver { constructor(g) { super('watch', g, true); } },
};

const originalLoad = Module._load;
Module._load = function(request, ...rest) {
	return request === 'opengpio' ? fake : originalLoad.call(this, request, ...rest);
};
const backend = require('../gpio-libgpiod');
Module._load = originalLoad;

const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

test('wiringPi numbers map to BCM lines', () => {
	backend.configure({ gpioChip: 0 });
	assert.equal(backend.toLine(0), 17);
	assert.equal(backend.toLine(7), 4);
	assert.equal(backend.toLine(25), 26);
	assert.equal(backend.toLine(29), 21);
	assert.throws(() => backend.toLine(17), /no BCM equivalent/);
	assert.throws(() => backend.toLine(-1), /invalid pin/);
});

test('bcm numbering passes pins through', () => {
	backend.configure({ gpioChip: 4, gpioNumbering: 'BCM' });
	assert.equal(backend.toLine(17), 17);
	const out = backend.createOutput(17);
	assert.deepEqual(out.driver.gpio, { chip: 4, line: 17 });
	out.release();
	backend.configure({ gpioChip: 0, gpioNumbering: 'wiringpi' });
});

test('reserved pins are never claimed', () => {
	backend.configure({ gpioChip: 0, gpioReservedPins: [26, '17', 'x', -1, 2.5] });
	assert.throws(() => backend.toLine(25), /GPIO26 \(pin 25\) is reserved/);	// wPi 25 = GPIO26
	assert.throws(() => backend.createOutput(0), /GPIO17 .* reserved/);	// wPi 0 = GPIO17
	assert.equal(backend.toLine(5), 24);

	backend.configure({ gpioChip: 0, gpioNumbering: 'bcm', gpioReservedPins: [26] });
	assert.throws(() => backend.createButtonHandler(26, () => {}), /reserved/);
	assert.equal(backend.toLine(24), 24);

	backend.configure({ gpioChip: 0, gpioReservedPins: 26 });	// not an array: ignored
	assert.equal(backend.toLine(25), 26);

	backend.configure({ gpioChip: 0, gpioNumbering: 'wiringpi' });
	assert.equal(backend.toLine(25), 26, 'reconfigure clears reservations');
});

test('output write/read and PWM duty scaling', () => {
	const out = backend.createOutput(25);
	out.write(1);
	assert.equal(out.driver.value, true);
	assert.equal(out.read(), 1);
	out.release();

	const pwm = backend.createOutputPwm(23, 200);
	pwm.writePwm(50);
	assert.equal(pwm.driver.duty, 0.25);
	pwm.writePwm(500);
	assert.equal(pwm.readPwm(), 200);
	pwm.release();
});

test('button callback receives the pin number', () => {
	const seen = [];
	const btn = backend.createButtonHandler(22, (pin) => seen.push(pin));
	btn.driver.emit('change', true);
	assert.deepEqual(seen, [22]);
	btn.release();
});

test('re-claiming a PWM line in the same mode reuses the parked driver', async () => {
	await tick();
	const first = backend.createOutputPwm(23, 100);
	const driver = first.driver;
	first.writePwm(80);
	first.release();
	assert.equal(driver.duty, 0, 'released PWM is parked at 0% duty');

	const second = backend.createOutputPwm(23, 100);
	assert.equal(second.driver, driver);
	second.release();
});

test('changing a line mode retries until the old driver lets go', async () => {
	await tick();
	const btn = backend.createButtonHandler(21, () => {});
	btn.release();

	const out = backend.createOutput(21);
	assert.equal(out.driver, null, 'claim is pending while the watch releases');
	out.write(1);
	await tick();
	assert.ok(out.driver, 'claim completed');
	assert.equal(out.driver.value, true, 'pending write applied');
	out.release();
});
