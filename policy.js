'use strict';

// Local security policy read from config.json. Kept free of side effects so it
// can be unit-tested without starting the agent.

// Bluetooth (BLE service and BlueGiga RGB control) is on unless explicitly disabled,
// so existing installs keep their behaviour.
exports.isBluetoothEnabled = function(config) {
	return !(config && config.bluetoothEnabled === false);
};

// SystemCommand runs a shell command sent by the server. It is refused unless
// allowSystemCommands is true (any command) or an array of exact command strings.
exports.checkSystemCommand = function(config, cmd) {
	if (typeof cmd !== 'string' || cmd.trim().length === 0)
		return { allowed: false, reason: 'SystemCommand refused: no command given.' };

	const allow = config ? config.allowSystemCommands : undefined;
	if (allow === true)
		return { allowed: true };

	if (Array.isArray(allow)) {
		if (allow.includes(cmd))
			return { allowed: true };
		return { allowed: false, reason: 'SystemCommand refused: command is not listed in allowSystemCommands.' };
	}

	return { allowed: false, reason: 'SystemCommand refused: allowSystemCommands is not enabled on this device.' };
};
