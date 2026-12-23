import { generateEslintConfig } from '@companion-module/tools/eslint/config.mjs'

export default [
	...(await generateEslintConfig({
		enableTypescript: true,
	})),
	{
		files: ['test/**/*.ts', 'vitest.config.ts'],
		rules: {
			// They aren't part of the package
			'n/no-unpublished-import': 'off',
		},
	},
]
