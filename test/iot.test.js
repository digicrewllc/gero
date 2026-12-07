'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const iot = require('../iot');
const constants = require('../constants');

test('getLogicalState for digital pins', () => {
	assert.equal(iot.getLogicalState(1, false), 1);
	assert.equal(iot.getLogicalState(0, false), 0);
	assert.equal(iot.getLogicalState(1, true), 0);
	assert.equal(iot.getLogicalState(0, true), 1);
});

test('getLogicalState for ranged (PWM) pins', () => {
	assert.equal(iot.getLogicalState(30, false, 0, 100), 30);
	assert.equal(iot.getLogicalState(30, true, 0, 100), 70);
	assert.equal(iot.getLogicalState(150, true, 0, 100), 0);
});

test('message envelopes', () => {
	const base = iot.getBase();
	assert.ok(base.id > 0);
	assert.ok(base.allGood());
	assert.ok(base.isEmpty());

	base.addError('boom');
	assert.equal(base.allGood(), false);

	const ka = iot.getWithCommand(constants.CMDCODE_KeepAlive, { x: 1 });
	assert.ok(iot.isKeepAlive(ka));
	assert.deepEqual(ka.getCommand(0).o, [{ x: 1 }]);
});

test('constants lookup', () => {
	assert.equal(constants.getCommandAsText(constants.CMDCODE_ApplicationRun), 'ApplicationRun');
	assert.equal(constants.getApplicationAsText(constants.APPID_Thermometer), 'Thermometer');
	assert.equal(constants.getCommandAsText(999), '');
});
