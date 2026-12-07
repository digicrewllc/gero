'use strict';

const WebSocket = require('ws');
const constants = require('./constants');
const skky = require('./skky');
const app = require('./index');
const iot = require('./iot');

const KEEP_ALIVE_INTERVAL_MS = 60000;	// 1 minute
const MIN_RETRY_MS = 10000;
const HANDSHAKE_TIMEOUT_MS = 30000;

function hasCommandCode(jo, code) {
	for(let cmd = null, index = 0; (cmd = skky.getObject(jo.c, index)); ++index) {
		if (code == cmd.code)
			return true;
	}

	return false;
}

const now = () => new Date().toLocaleString();

// Server messages are untrusted: strip line breaks so they cannot forge log lines.
const forLog = (text) => String(text).replace(/[\r\n]+/g, ' ');

// Keeps a WebSocket connection to the Geroix server: connects with the gero key
// header, reconnects after failures, sends keep-alives, and routes messages to
// app.processResponse (replies to commands we sent) or app.processCommands.
const webSocketManager = function(funcServerUrl, funcGetConfig, funcOnConnect, funcGetKeepAliveData) {
	const fname = 'WS: ';
	const self = this;

	let _wsServerUrl = funcServerUrl();
	let _socket = null;		// current socket, connecting or open
	let keepAliveTimer = null;
	let reconnectTimer = null;
	let stopped = false;

	this.sentCommandIds = [];

	this.isCommandFound = function(jo) {
		let removed = 0;
		for(let cmd = null, index = 0; (cmd = skky.getObject(jo.c, index)); ++index) {
			const i = this.sentCommandIds.indexOf(cmd.id);
			if (i !== -1) {
				this.sentCommandIds.splice(i, 1);
				++removed;
			}
		}

		console.log('Number of sentCommandIds: ' + this.sentCommandIds.length + ', ' + removed + ' found and removed.');

		return removed;
	};

	function handleMessage(socket, data, isBinary) {
		if (isBinary)
			return;

		const text = data.toString('utf8');
		try {
			const jo = JSON.parse(text);

			if (self.isCommandFound(jo)) {
				if (!hasCommandCode(jo, constants.CMDCODE_KeepAlive))
					console.log(fname + 'Received response at ' + now() + ': ' + forLog(text));

				app.processResponse(jo);
			}
			else {
				console.log(fname + 'Received message at ' + now() + ': ' + forLog(text));
				const iotret = app.processCommands(jo);
				if (skky.isNullOrUndefined(iotret))
					console.log(fname + 'No need to respond to message.');
				else
					socket.send(JSON.stringify(iotret));
			}
		}
		catch(ex) {
			console.log(fname + 'onMessage exception at ' + now() + ' : ' + ex.message);
		}
	}

	function scheduleReconnect() {
		if (stopped || reconnectTimer)
			return;

		const delay = self.getConnectRetryInMillis();
		console.log(fname + 'Reconnecting to ' + _wsServerUrl + ' in ' + delay + 'ms.');
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null;
			self.connect();
		}, delay);
	}

	this.init = function() {
		console.log(fname + 'init with ' + _wsServerUrl + ' at ' + now() + '.');
		keepAliveTimer = setInterval(() => self.timerMethod(), KEEP_ALIVE_INTERVAL_MS);
		this.connect();
	};

	this.getConnectRetryInMillis = function() {
		let timeoutInMillis = MIN_RETRY_MS;
		try {
			if (timeoutInMillis < funcGetConfig().configRequestRetryInMillis)
				timeoutInMillis = funcGetConfig().configRequestRetryInMillis;
		}
		catch(err) {
			console.log(fname + 'Error reading retry interval: ' + err.message);
		}

		return timeoutInMillis;
	};

	this.connect = function() {
		if (stopped)
			return;

		// Don't start a second attempt while one is open or in progress.
		if (_socket && (_socket.readyState === WebSocket.OPEN || _socket.readyState === WebSocket.CONNECTING))
			return;

		try {
			_wsServerUrl = funcServerUrl();
			console.log(fname + 'Attempting to connect to ' + _wsServerUrl + ' at ' + now() + '.');

			const config = funcGetConfig() || {};
			let gerokey = config.gerokey;
			if (!skky.hasData(gerokey))
				gerokey = config.nodeId;

			const headers = {};
			if (skky.hasData(gerokey))
				headers.gerokey = String(gerokey);

			const socket = new WebSocket(_wsServerUrl, { headers, handshakeTimeout: HANDSHAKE_TIMEOUT_MS });
			_socket = socket;
			let opened = false;

			socket.on('open', () => {
				opened = true;
				console.log(fname + 'Client Connected to ' + _wsServerUrl + ' at ' + now() + '.');
				if (skky.isFunction(funcOnConnect))
					funcOnConnect();
			});

			socket.on('message', (data, isBinary) => handleMessage(socket, data, isBinary));

			socket.on('error', (error) => {
				if (opened)
					console.log(fname + 'Connection Error to ' + _wsServerUrl + ' at ' + now() + ' : ' + error.message);
				else
					console.log(fname + 'Connect Failed to ' + _wsServerUrl + ' at ' + now() + ': ' + error.message);
			});

			socket.on('close', (code) => {
				if (_socket === socket)
					_socket = null;
				if (opened)
					console.log(fname + 'Connection Closed by ' + _wsServerUrl + ' at ' + now() + ' (code ' + code + ').');
				scheduleReconnect();
			});
		}
		catch(err) {
			console.log(fname + 'Exception at ' + now() + ' when attempting to connect to ' + _wsServerUrl + '. ' + err.message);
			scheduleReconnect();
		}
	};

	this.keepAlive = function() {
		try {
			if (skky.isFunction(funcGetKeepAliveData) && this.isConnected())
				this.send(funcGetKeepAliveData());
		}
		catch(err) {
			console.log(fname + 'Error sending keepalive at ' + now() + ': ' + err.message);
		}
	};

	this.isConnected = function() {
		return !skky.isNullOrUndefined(_socket) && _socket.readyState === WebSocket.OPEN;
	};

	this.send = function(jo) {
		try {
			if (this.isConnected()) {
				for(let cmd = null, index = 0; (cmd = skky.getObject(jo.c, index)); ++index) {
					if (!skky.isNullOrUndefined(cmd.id))
						this.sentCommandIds.push(cmd.id);
				}

				const iotstr = JSON.stringify(jo);
				_socket.send(iotstr);
				if (!iot.isKeepAlive(jo))
					console.log(fname + 'send: ' + iotstr);
				else
					console.log(fname + 'Keep-Alive sent to: ' + _wsServerUrl);
			}
			else {
				console.log(fname + 'No server connection currently to send msg at ' + now() + '.');
			}
		}
		catch(err) {
			console.log(fname + 'Exception sending message at ' + now() + ' : ' + err.message);
		}
	};

	this.timerMethod = function() {
		if (this.isConnected())
			this.keepAlive();
		else
			this.connect();
	};

	// Stop timers and close the connection; no further reconnects.
	this.stop = function() {
		stopped = true;
		clearInterval(keepAliveTimer);
		clearTimeout(reconnectTimer);
		keepAliveTimer = reconnectTimer = null;
		if (_socket) {
			_socket.removeAllListeners('close');
			_socket.on('error', () => {});
			_socket.terminate();
			_socket = null;
		}
	};

	this.init();
};

module.exports = webSocketManager;
