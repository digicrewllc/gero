'use strict';

const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
	{ ignores: ['node_modules/**'] },
	js.configs.recommended,
	{
		files: ['**/*.js'],
		languageOptions: {
			ecmaVersion: 2024,
			sourceType: 'commonjs',
			globals: { ...globals.node },
		},
		rules: {
			'no-var': 'error',
			'prefer-const': 'warn',
			'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
			'no-empty': ['error', { allowEmptyCatch: true }],
			'no-useless-assignment': 'off',
			'no-cond-assign': ['error', 'except-parens'],
			'no-constant-condition': ['error', { checkLoops: false }],
			strict: ['error', 'global'],
		},
	},
];
