'use strict';

// No-op GPIO backend for platforms without supported GPIO hardware.

class Gpio {
	constructor(pin) {
		this.pin = pin;
		this.lastValue = 0;
	}

	setAsInput() {}
	setAsOutput() {}
	setAsOutputPwm() {}
	setAsButtonHandler() {}
	release() {}

	read() {
		return -1;
	}

	write(state) {
		this.lastValue = state;
	}

	readPwm() {
		return this.lastValue;
	}

	writePwm(state) {
		this.lastValue = state;
	}
}

exports.createInput = (pin) => new Gpio(pin);
exports.createOutput = (pin) => new Gpio(pin);
exports.createOutputPwm = (pin) => new Gpio(pin);
exports.createButtonHandler = (pin) => new Gpio(pin);
