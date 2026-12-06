'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const skky = require('../skky');

test('hasData', () => {
	assert.equal(skky.hasData(null), false);
	assert.equal(skky.hasData(''), false);
	assert.equal(skky.hasData('a'), true);
	assert.equal(skky.hasData([]), false);
	assert.equal(skky.hasData([1]), true);
	assert.equal(skky.hasData({}), false);
	assert.equal(skky.hasData({ a: 1 }), true);
	assert.equal(skky.hasData(0), true);
});

test('nonNull', () => {
	assert.equal(skky.nonNull(undefined), '');
	assert.equal(skky.nonNull(null, 'x'), 'x');
	assert.equal(skky.nonNull('v', 'x'), 'v');
});

test('getObject and addObjectToList', () => {
	assert.equal(skky.getObject([1, 2], 1), 2);
	assert.equal(skky.getObject([1], 3), null);
	assert.deepEqual(skky.getObject({ a: 1 }), { a: 1 });
	assert.deepEqual(skky.addObjectToList([1], [2, 3]), [1, 2, 3]);
	assert.deepEqual(skky.addObjectToList(undefined, { a: 1 }), [{ a: 1 }]);
});

test('usleep blocks for roughly the requested time', () => {
	const start = process.hrtime.bigint();
	skky.usleep(20000);
	const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
	assert.ok(elapsedMs >= 19, `slept ${elapsedMs}ms`);
});
