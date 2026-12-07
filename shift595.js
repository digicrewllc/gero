'use strict';

// Encoding for the 74HC595 shift-register app: split the input into groups of
// `byteShiftCount` bytes, one group per latch, padding the last group with zeros.
//  - hex mode: every two hex digits are one byte ("ff01" -> [0xff, 0x01])
//  - text mode: the UTF-8 bytes of the string ("Hi" -> [0x48, 0x69])
exports.encode = function(str, byteShiftCount, ishex) {
	if (typeof str !== 'string' || str.length === 0)
		throw new Error('no data.');

	const count = Math.max(1, Math.trunc(Number(byteShiftCount)) || 1);
	const bytes = [];

	if (ishex) {
		for (let i = 0; i < str.length; i += 2) {
			const digits = str.substring(i, i + 2);
			if (!/^[0-9a-f]{1,2}$/i.test(digits))
				throw new Error('invalid hex byte "' + digits + '" at offset ' + i + '.');
			bytes.push(parseInt(digits, 16));
		}
	}
	else {
		bytes.push(...Buffer.from(str, 'utf8'));
	}

	const groups = [];
	for (let i = 0; i < bytes.length; i += count) {
		const group = bytes.slice(i, i + count);
		while (group.length < count)
			group.push(0);
		groups.push(group);
	}

	return groups;
};
