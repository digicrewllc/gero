'use strict';

const iot = require('./iot');

const gpio = function(pin) {
	this.pin = pin;
	
	this.setAsInput = function(pin) {
	}
	
	this.setAsOutput = function(pin) {
	}
	
	this.read = function() {
		return -1;
	}
	
	this.write = function(state) {
	}
}

this.createInput = function(pin) {
	const g = new gpio(pin);
	g.setAsInput();
	
	return g;
}

this.createOutput = function(pin) {
	const g = new gpio(pin);
	g.setAsOutput();
	
	return g;
}