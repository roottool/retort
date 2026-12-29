import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		include: ['{src,scripts,packages}/**/*.{test,spec}.ts'],
		environment: 'happy-dom',
	},
})
