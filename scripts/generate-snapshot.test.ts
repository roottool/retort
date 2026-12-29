// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { afterAll, describe, expect, test } from 'vitest'

import { buildSnapshot } from './build-snapshot'
import { compareSnapshots } from './compare-snapshots'
import { type EvaluatedResource, stackGraph } from './stack-graph'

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

const evaluated = (
	logicalId: string,
	{ upstream = [], servesAssets = false }: Partial<EvaluatedResource> = {},
): EvaluatedResource => ({
	fqn: `space/${logicalId}`,
	logicalId,
	resourceType: 'Example.Resource',
	servesAssets,
	upstream,
})

const resourceNode = (logicalId: string) => ({ logicalId, resourceType: 'Example.Resource' })

describe('stackGraph', () => {
	const toSnapshot = (resources: ReadonlyArray<EvaluatedResource>) =>
		buildSnapshot(stackGraph(resources))

	test('names edges by the logicalId of the upstream resource', () => {
		const snapshot = toSnapshot([
			evaluated('a', { upstream: ['space/b', 'space/b'] }),
			evaluated('b'),
		])

		expect(snapshot).toStrictEqual({
			nodes: [resourceNode('a'), resourceNode('b')],
			edges: [{ from: 'a', to: 'b' }],
		})
	})

	test('has no edge for a resource without bindings', () => {
		expect(toSnapshot([evaluated('a')])).toStrictEqual({ nodes: [resourceNode('a')], edges: [] })
	})

	test('adds one Viewer node for the resources that serve assets', () => {
		const snapshot = toSnapshot([
			evaluated('a', { servesAssets: true }),
			evaluated('b', { servesAssets: true }),
		])

		expect(snapshot.nodes).toContainEqual({
			logicalId: 'Viewer',
			resourceType: 'Cloudflare.Workers.Assets',
		})
		expect(snapshot.nodes).toHaveLength(3)
		expect(snapshot.edges).toStrictEqual([
			{ from: 'a', to: 'Viewer' },
			{ from: 'b', to: 'Viewer' },
		])
	})

	test('fails on an upstream resource that is not in the stack', () => {
		expect(() => toSnapshot([evaluated('a', { upstream: ['other/x'] })])).toThrow('a -> other/x')
	})
})

describe('compareSnapshots', () => {
	const committed = {
		nodes: [resourceNode('a'), resourceNode('b')],
		edges: [{ from: 'a', to: 'b' }],
	}

	test('finds no difference regardless of order', () => {
		expect(
			compareSnapshots(committed, { ...committed, nodes: committed.nodes.toReversed() }),
		).toEqual([])
	})

	test('lists added and removed nodes and edges', () => {
		const generated = {
			nodes: [resourceNode('a'), resourceNode('c')],
			edges: [{ from: 'a', to: 'c' }],
		}

		expect(compareSnapshots(committed, generated)).toEqual([
			'added node c (Example.Resource)',
			'added edge a -> c',
			'removed node b (Example.Resource)',
			'removed edge a -> b',
		])
	})

	test('reports a changed resource type', () => {
		const generated = {
			...committed,
			nodes: [resourceNode('a'), { logicalId: 'b', resourceType: 'Example.Other' }],
		}

		expect(compareSnapshots(committed, generated)).toEqual([
			'added node b (Example.Other)',
			'removed node b (Example.Resource)',
		])
	})
})

describe('generate-snapshot and check-snapshot', { timeout: 60_000 }, () => {
	const root = mkdtempSync(join(tmpdir(), 'retort-snapshot-'))
	const fixture = resolve('scripts/fixtures/stack.ts')

	afterAll(() => rmSync(root, { recursive: true, force: true }))

	const workspace = () => {
		const cwd = mkdtempSync(join(root, 'run-'))
		const output = join(cwd, 'infra.snapshot.json')
		const run = (script: string, stackModule: string) =>
			spawnSync('bun', [resolve('scripts', script), stackModule], {
				cwd,
				encoding: 'utf8',
				env: { ...process.env, HOME: cwd },
			})

		return {
			cwd,
			output,
			generate: (stackModule = fixture) => run('generate-snapshot.ts', stackModule),
			check: (stackModule = fixture) => run('check-snapshot.ts', stackModule),
		}
	}

	const fixtureSnapshot = {
		nodes: [
			{ logicalId: 'Api', resourceType: 'Test.Thing' },
			{ logicalId: 'Queue', resourceType: 'Test.Thing' },
			{ logicalId: 'Store', resourceType: 'Test.Thing' },
			{ logicalId: 'Viewer', resourceType: 'Cloudflare.Workers.Assets' },
		],
		edges: [
			{ from: 'Api', to: 'Queue' },
			{ from: 'Api', to: 'Store' },
			{ from: 'Api', to: 'Viewer' },
		],
	}

	test('writes the graph of the evaluated stack, ignoring binding names', () => {
		const { output, generate, check } = workspace()

		expect(generate().status).toBe(0)
		expect(JSON.parse(readFileSync(output, 'utf8'))).toStrictEqual(fixtureSnapshot)
		expect(check().status).toBe(0)
	})

	test('check-snapshot lists the differences and leaves the file alone', () => {
		const { output, check } = workspace()
		const stale = JSON.stringify({ ...fixtureSnapshot, edges: [{ from: 'Queue', to: 'Store' }] })
		writeFileSync(output, stale)

		const result = check()

		expect(result.status).toBe(1)
		expect(result.stderr).toContain('added edge Api -> Store')
		expect(result.stderr).toContain('removed edge Queue -> Store')
		expect(result.stderr).toContain('bun run generate-snapshot')
		expect(readFileSync(output, 'utf8')).toBe(stale)
	})

	test('check-snapshot fails when there is no committed snapshot', () => {
		const { output, check } = workspace()

		expect(check().status).toBe(1)
		expect(existsSync(output)).toBe(false)
	})

	test.each([
		['is missing', undefined],
		['does not export a stack', 'export default 1'],
		['throws', 'throw new Error("broken stack")'],
	])('writes nothing when the stack module %s', (_, source) => {
		const { cwd, output, generate } = workspace()
		const stackModule = join(cwd, 'stack.ts')
		if (source !== undefined) {
			writeFileSync(stackModule, source)
		}

		expect(generate(stackModule).status).toBe(1)
		expect(existsSync(output)).toBe(false)
	})
})
