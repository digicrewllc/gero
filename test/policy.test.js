'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../policy');

test('Bluetooth is on unless explicitly disabled', () => {
	assert.equal(policy.isBluetoothEnabled(null), true);
	assert.equal(policy.isBluetoothEnabled({}), true);
	assert.equal(policy.isBluetoothEnabled({ bluetoothEnabled: true }), true);
	assert.equal(policy.isBluetoothEnabled({ bluetoothEnabled: false }), false);
	assert.equal(policy.isBluetoothEnabled({ bluetoothEnabled: 'false' }), true, 'only the boolean false disables');
});

test('SystemCommand is refused by default', () => {
	for (const config of [null, {}, { allowSystemCommands: false }, { allowSystemCommands: 'yes' }]) {
		const r = policy.checkSystemCommand(config, 'reboot');
		assert.equal(r.allowed, false);
		assert.match(r.reason, /not enabled/);
	}
});

test('SystemCommand allowed for true or an exact allowlist entry', () => {
	assert.equal(policy.checkSystemCommand({ allowSystemCommands: true }, 'uptime').allowed, true);

	const config = { allowSystemCommands: ['uptime', 'systemctl restart pidog'] };
	assert.equal(policy.checkSystemCommand(config, 'uptime').allowed, true);
	assert.equal(policy.checkSystemCommand(config, 'uptime; rm -rf /').allowed, false);
	assert.equal(policy.checkSystemCommand(config, 'UPTIME').allowed, false);
	assert.match(policy.checkSystemCommand(config, 'reboot').reason, /not listed/);
});

test('SystemCommand needs a command string', () => {
	assert.equal(policy.checkSystemCommand({ allowSystemCommands: true }, '').allowed, false);
	assert.equal(policy.checkSystemCommand({ allowSystemCommands: true }, undefined).allowed, false);
	assert.equal(policy.checkSystemCommand({ allowSystemCommands: true }, 42).allowed, false);
});
