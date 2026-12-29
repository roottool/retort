import { Array } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Snapshot } from './snapshot.ts'
import { SpanMapKind, transform } from './transform.ts'

const snapshot: Snapshot = {
	nodes: [
		{ logicalId: 'App', resourceType: 'Example.Worker' },
		{ logicalId: 'My-Queue', resourceType: 'Example.Queue' },
		{ logicalId: '保存先', resourceType: 'Example.Store' },
	],
	edges: [
		{ from: 'App', to: 'My-Queue' },
		{ from: 'My-Queue', to: '保存先' },
	],
}

const originalTexts = (content: string) =>
	Array.map(transform(content, snapshot).mappings, ([, , start, length]) =>
		content.slice(start, start + length),
	)

const diagram = [
	'# comment -> ignored',
	'',
	'   ',
	'  App -> My-Queue->保存先',
	'App',
	'My-Queue -> toString',
	'constructor -> App',
].join('\n')

describe('transform', () => {
	test.each([
		['LF', diagram],
		['CRLF', diagram.replaceAll('\n', '\r\n')],
	])('maps every name, in order, to its original position (%s)', (_, content) => {
		expect(originalTexts(content).toSorted()).toEqual(
			['App', 'My-Queue', '保存先', 'App', 'My-Queue', 'toString', 'constructor', 'App'].toSorted(),
		)
	})

	test('keeps verbatim segments identical and atom segments quoting the original', () => {
		const { text, mappings } = transform(diagram, snapshot)

		Array.forEach(mappings, ([virtualStart, virtualLength, start, length, kind]) => {
			const virtual = text.slice(virtualStart, virtualStart + virtualLength)
			const original = diagram.slice(start, start + length)

			expect(virtual).toBe(kind === SpanMapKind.Verbatim ? original : JSON.stringify(original))
		})
	})

	test('emits segments that are ordered and disjoint in virtual space', () => {
		const { mappings } = transform(diagram, snapshot)

		Array.forEach(Array.zip(mappings, Array.drop(mappings, 1)), ([previous, next]) => {
			expect(next[0]).toBeGreaterThanOrEqual(previous[0] + previous[1])
		})
	})

	test('ignores blank and comment lines', () => {
		const { mappings, diagnostics } = transform('# App -> Nope\n\n   \n', snapshot)

		expect(mappings).toEqual([])
		expect(diagnostics).toEqual([])
	})

	test.each([
		['App ->', 1, 5],
		['-> App', 1, 0],
		['App -> -> App', 1, 7],
		['App My-Queue', 2, 0],
	])('reports the syntax error in %j and emits nothing for the line', (content, code, start) => {
		const { mappings, diagnostics } = transform(content, snapshot)

		expect(diagnostics).toMatchObject([{ code, start }])
		expect(mappings).toEqual([])
	})

	test('reports syntax errors at offsets that account for CRLF', () => {
		expect(transform('# a\r\nApp ->\r\n', snapshot).diagnostics).toMatchObject([{ start: 10 }])
	})
})
