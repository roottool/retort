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

	const generate = (
		files: Record<string, unknown>,
		args: ReadonlyArray<string> = [],
		environment: Record<string, string> = {},
	) => {
		const cwd = mkdtempSync(join(root, 'run-'))
		Object.entries(files).forEach(([path, content]) => {
			mkdirSync(dirname(join(cwd, path)), { recursive: true })
			writeFileSync(join(cwd, path), JSON.stringify(content))
		})
		const { ALCHEMY_STAGE: _, ...inherited } = process.env
		const { status, stderr } = spawnSync('bun', [script, ...args], {
			cwd,
			encoding: 'utf8',
			env: { ...inherited, ...environment },
		})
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

	const snapshotOf = (logicalId: string) => ({
		nodes: [{ logicalId, resourceType: 'Example.Resource' }],
		edges: [],
	})

	const twoStages = {
		'.alchemy/state/s/dev/a.json': resource('a'),
		'.alchemy/state/s/prod/b.json': resource('b'),
	}

	test('writes a snapshot without props or output values', () => {
		const result = generate({
			'.alchemy/state/stack/stage/a.json': resource('a', {
				attr: { accountId: 'leaked' },
				props: { env: 'leaked' },
			}),
			'.alchemy/state/stack/stage/__stack_output__.json': { url: 'leaked' },
		})

		expect(result.snapshot).toStrictEqual(snapshotOf('a'))
	})

	test.each([
		['--stage', ['--stage', 'prod'], {}],
		['$ALCHEMY_STAGE', [], { ALCHEMY_STAGE: 'prod' }],
		['--stage over $ALCHEMY_STAGE', ['--stage', 'prod'], { ALCHEMY_STAGE: 'dev' }],
	])('reads only the stage picked by %s', (_, args, environment) => {
		expect(generate(twoStages, args, environment).snapshot).toStrictEqual(snapshotOf('b'))
	})

	test('tells stacks that share a stage name apart with --stack', () => {
		const result = generate(
			{
				'.alchemy/state/first/dev/a.json': resource('a'),
				'.alchemy/state/second/dev/b.json': resource('b'),
			},
			['--stack', 'second', '--stage', 'dev'],
		)

		expect(result.snapshot).toStrictEqual(snapshotOf('b'))
	})

	test.each([
		['the root is missing', {}, /\.alchemy\/state not found/],
		[
			'the root has no state file',
			{ '.alchemy/state/__stack_output__.json': {} },
			/No deployed resources/,
		],
		['several stages match', twoStages, /Several stages match[^]*s\/dev[^]*s\/prod/],
		['a state file is invalid', { '.alchemy/state/s/dev/a.json': {} }, /Failed to parse/],
	])('fails and writes nothing when %s', (_, files, message) => {
		const result = generate(files)

		expect(result.status).toBe(1)
		expect(result.stderr).toMatch(message)
		expect(result.snapshot).toBeUndefined()
	})
})
