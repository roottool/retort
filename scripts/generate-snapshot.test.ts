// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { afterAll, describe, expect, test } from 'vitest'

import { buildSnapshot } from './build-snapshot'

const node = (id: string) => ({ id, resourceType: `Example.${id}` })
const edge = (from: string, to: string, bindingType = 'example') => ({ from, to, bindingType })

describe('buildSnapshot', () => {
	test('keeps only the permitted fields, deduplicated and sorted', () => {
		const snapshot = buildSnapshot({
			nodes: [node('b'), node('a'), node('B')],
			edges: [edge('b', 'a'), edge('a', 'b', 'read'), edge('a', 'b', 'write'), edge('a', 'B')],
		})

		expect(snapshot).toStrictEqual({
			nodes: [
				{ logicalId: 'B', resourceType: 'Example.B' },
				{ logicalId: 'a', resourceType: 'Example.a' },
				{ logicalId: 'b', resourceType: 'Example.b' },
			],
			edges: [
				{ from: 'a', to: 'B' },
				{ from: 'a', to: 'b' },
				{ from: 'b', to: 'a' },
			],
		})
	})

	test.each([
		['there is no resource', { nodes: [], edges: [] }, /No resources/],
		['a logicalId repeats', { nodes: [node('a'), node('a')], edges: [] }, /Duplicate.*a/],
		['an edge target is missing', { nodes: [node('a')], edges: [edge('a', 'x')] }, /a -> x/],
		['an edge source is missing', { nodes: [node('a')], edges: [edge('x', 'a')] }, /x -> a/],
	])('fails when %s', (_, graph, message) => {
		expect(() => buildSnapshot(graph)).toThrow(message)
	})
})

describe('generate-snapshot', () => {
	const root = mkdtempSync(join(tmpdir(), 'retort-snapshot-'))
	const script = resolve('scripts/generate-snapshot.ts')

	afterAll(() => rmSync(root, { recursive: true, force: true }))

	const generate = (files: Record<string, unknown>) => {
		const cwd = mkdtempSync(join(root, 'run-'))
		Object.entries(files).forEach(([path, content]) => {
			mkdirSync(dirname(join(cwd, path)), { recursive: true })
			writeFileSync(join(cwd, path), JSON.stringify(content))
		})
		const { status, stderr } = spawnSync('bun', [script, 'state'], { cwd, encoding: 'utf8' })
		const output = join(cwd, 'infra.snapshot.json')

		return {
			status,
			stderr,
			snapshot: existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : undefined,
		}
	}

	const resource = (logicalId: string, extra: object = {}) => ({
		logicalId,
		resourceType: 'Example.Resource',
		bindings: [],
		...extra,
	})

	test('writes a snapshot without props or output values', () => {
		const result = generate({
			'state/stack/stage/a.json': resource('a', {
				attr: { accountId: 'leaked' },
				props: { env: 'leaked' },
			}),
			'state/stack/stage/__stack_output__.json': { url: 'leaked' },
		})

		expect(result.snapshot).toStrictEqual({
			nodes: [{ logicalId: 'a', resourceType: 'Example.Resource' }],
			edges: [],
		})
	})

	test.each([
		['the root is missing', {}, /not found/],
		['the root has no state file', { 'state/__stack_output__.json': {} }, /No Alchemy state/],
		[
			'stages are mixed',
			{ 'state/s/dev/a.json': resource('a'), 'state/s/prod/a.json': resource('a') },
			/Duplicate/,
		],
		['a state file is invalid', { 'state/s/dev/a.json': {} }, /Failed to parse/],
	])('fails and writes nothing when %s', (_, files, message) => {
		const result = generate(files)

		expect(result.status).toBe(1)
		expect(result.stderr).toMatch(message)
		expect(result.snapshot).toBeUndefined()
	})
})
