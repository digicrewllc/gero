'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { once } = require('node:events');
const { WebSocketServer } = require('ws');

// Stand-in for index.js so the manager can be tested without starting the agent.
const app = {
	responses: [],
	commands: [],
	processResponse(jo) { this.responses.push(jo); },
	processCommands(jo) { this.commands.push(jo); return { reply: jo.c[0].id }; },
};
const originalLoad = Module._load;
Module._load = function(request, parent, ...rest) {
	if (request === './index' && parent && /wscomm\.js$/.test(parent.filename))
		return app;
	return originalLoad.call(this, request, parent, ...rest);
};
const WebSocketManager = require('../wscomm');
Module._load = originalLoad;

async function startServer() {
	const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
	await once(wss, 'listening');
	return { wss, url: 'ws://127.0.0.1:' + wss.address().port };
}

const nextMessage = (socket) => once(socket, 'message').then(([data]) => JSON.parse(data.toString()));
const waitFor = async (predicate, ms = 2000) => {
	const end = Date.now() + ms;
	while (!predicate()) {
		if (Date.now() > end)
			throw new Error('timed out');
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
};

test('connects with the gero key, routes responses and commands', async () => {
	const { wss, url } = await startServer();
	let connected = 0;
	const connection = once(wss, 'connection');
	const manager = new WebSocketManager(() => url, () => ({ gerokey: 'key-123' }), () => ++connected, null);

	try {
		const [socket, req] = await connection;
		assert.equal(req.headers.gerokey, 'key-123');
		await waitFor(() => manager.isConnected() && connected === 1);

		// A reply to a command we sent goes to processResponse.
		const sent = nextMessage(socket);
		manager.send({ id: 1, c: [{ id: 42, code: 4 }] });
		assert.deepEqual((await sent).c[0].id, 42);
		socket.send(JSON.stringify({ id: 2, c: [{ id: 42, code: 4, r: [{}] }] }));
		await waitFor(() => app.responses.length === 1);
		assert.equal(app.commands.length, 0);

		// A command from the server goes to processCommands; its result is sent back.
		const reply = nextMessage(socket);
		socket.send(JSON.stringify({ id: 3, c: [{ id: 77, code: 2 }] }));
		assert.deepEqual(await reply, { reply: 77 });
		assert.equal(app.commands.length, 1);
	}
	finally {
		manager.stop();
		wss.close();
	}
});

test('detects a dropped connection and can reconnect', async () => {
	const { wss, url } = await startServer();
	const manager = new WebSocketManager(() => url, () => ({ gerokey: 'k' }), null, null);

	try {
		const [first] = await once(wss, 'connection');
		await waitFor(() => manager.isConnected());

		first.terminate();
		await waitFor(() => !manager.isConnected());

		const again = once(wss, 'connection');
		manager.connect();
		const [, req] = await again;
		assert.equal(req.headers.gerokey, 'k');
		await waitFor(() => manager.isConnected());
	}
	finally {
		manager.stop();
		wss.close();
	}
});

test('omits the header without a key and survives an unreachable server', async () => {
	const { wss, url } = await startServer();
	const manager = new WebSocketManager(() => url, () => ({}), null, null);
	try {
		const [, req] = await once(wss, 'connection');
		assert.equal(req.headers.gerokey, undefined);
	}
	finally {
		manager.stop();
		wss.close();
	}

	// Connection refused: no throw, not connected, stop() cancels the retry.
	const dead = new WebSocketManager(() => 'ws://127.0.0.1:9', () => ({}), null, null);
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.equal(dead.isConnected(), false);
	dead.stop();
});

test('server text is logged without line breaks', async () => {
	const { wss, url } = await startServer();
	const manager = new WebSocketManager(() => url, () => ({ gerokey: 'k' }), null, null);
	const lines = [];
	const originalLog = console.log;
	console.log = (...args) => lines.push(args.join(' '));
	try {
		const [socket] = await once(wss, 'connection');
		await waitFor(() => manager.isConnected());
		const reply = nextMessage(socket);
		// Valid JSON may contain raw line breaks between tokens; they must not
		// reach the log, where they could forge extra log lines.
		socket.send('{"id":5,\r\n"c":[{"id":9,"code":2}],\n"forged":"WS: FAKE LOG LINE"}');
		await Promise.race([reply, new Promise((resolve, reject) => setTimeout(() => reject(new Error('no reply')), 2000))]);
	}
	finally {
		console.log = originalLog;
		manager.stop();
		wss.close();
	}
	const logged = lines.filter((l) => l.includes('Received message'));
	assert.ok(logged.length >= 1);
	for (const l of logged)
		assert.ok(!/[\r\n]/.test(l), 'no line breaks in: ' + JSON.stringify(l));
});
