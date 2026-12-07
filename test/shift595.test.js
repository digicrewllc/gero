'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { encode } = require('../shift595');

test('text mode sends character bytes, not zeros', () => {
	assert.deepEqual(encode('Hi', 1, false), [[0x48], [0x69]]);
	assert.deepEqual(encode('abc', 2, false), [[0x61, 0x62], [0x63, 0x00]]);
	assert.deepEqual(encode('é', 1, false), [[0xc3], [0xa9]], 'UTF-8 bytes');
});

test('hex mode parses two digits per byte', () => {
	assert.deepEqual(encode('ff01', 1, true), [[0xff], [0x01]]);
	assert.deepEqual(encode('A0b1C2', 2, true), [[0xa0, 0xb1], [0xc2, 0x00]]);
	assert.deepEqual(encode('f', 1, true), [[0x0f]], 'trailing single digit');
});

test('byteShiftCount defaults to 1 and is clamped', () => {
	assert.deepEqual(encode('ab', undefined, false), [[0x61], [0x62]]);
	assert.deepEqual(encode('ab', 0, false), [[0x61], [0x62]]);
	assert.deepEqual(encode('ab', '2', false), [[0x61, 0x62]]);
});

test('invalid input is rejected', () => {
	assert.throws(() => encode('', 1, false), /no data/);
	assert.throws(() => encode(undefined, 1, false), /no data/);
	assert.throws(() => encode('zz', 1, true), /invalid hex byte "zz" at offset 0/);
	assert.throws(() => encode('00g1', 1, true), /invalid hex byte "g1" at offset 2/);
});
