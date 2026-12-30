import { Array } from 'effect'
import { describe, expect, test } from 'vitest'

import { parseMermaid } from './mermaid.ts'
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
	Array.map(transform(content, snapshot, parseMermaid).mappings, ([, , start, length]) =>
		content.slice(start, start + length),
	)

const diagram = [
	'%% comment --> ignored',
	'flowchart LR',
	'',
	'  App --> My-Queue-->保存先',
	'App',
	'My-Queue --> toString',
	'constructor --> App',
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
		const { text, mappings } = transform(diagram, snapshot, parseMermaid)

		Array.forEach(mappings, ([virtualStart, virtualLength, start, length, kind]) => {
			const virtual = text.slice(virtualStart, virtualStart + virtualLength)
			const original = diagram.slice(start, start + length)

			expect(virtual).toBe(kind === SpanMapKind.Verbatim ? original : JSON.stringify(original))
		})
	})

	test('emits segments that are ordered and disjoint in virtual space', () => {
		const { mappings } = transform(diagram, snapshot, parseMermaid)

		Array.forEach(Array.zip(mappings, Array.drop(mappings, 1)), ([previous, next]) => {
			expect(next[0]).toBeGreaterThanOrEqual(previous[0] + previous[1])
		})
	})

	test('emits nothing for a statement with a syntax error', () => {
		const { mappings, diagnostics } = transform('graph TD\nApp -->\n', snapshot, parseMermaid)

		expect(diagnostics).toMatchObject([{ code: 2, start: 15 }])
		expect(mappings).toEqual([])
	})
})
