// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

import { Option } from 'effect'
import { afterAll, describe, expect, test } from 'vitest'

import type { Snapshot } from './snapshot.ts'

const tsc = resolve('node_modules/.bin/tsc')
const mapper = resolve('packages/retort-mapper')
const root = mkdtempSync(join(tmpdir(), 'retort-check-'))

afterAll(() => rmSync(root, { recursive: true, force: true }))

const inheritedNames = ['toString', 'constructor', '__proto__', 'hasOwnProperty']

const fixture: Snapshot = {
	nodes: ['App', 'Auth', 'Store', 'My-Queue'].map(logicalId => ({
		logicalId,
		resourceType: 'Example.Resource',
	})),
	edges: [
		{ from: 'App', to: 'Auth' },
		{ from: 'App', to: 'My-Queue' },
		{ from: 'Auth', to: 'Store' },
		{ from: 'My-Queue', to: 'Store' },
	],
}

const flowchart = (statement: string) => `flowchart LR\n${statement}\n`

const check = (diagram: string, snapshot: Snapshot = fixture, fileName = 'diagram.mmd') =>
	checkWithSnapshotFile(diagram, Option.some(JSON.stringify(snapshot)), fileName)

const checkWithSnapshotFile = (
	diagram: string,
	maybeSnapshot: Option.Option<string>,
	fileName = 'diagram.mmd',
	mapperOptions: Readonly<{ snapshot?: string }> = {},
) => {
	const project = mkdtempSync(join(root, 'project-'))
	Option.map(maybeSnapshot, source =>
		writeFileSync(join(project, mapperOptions.snapshot ?? 'infra.snapshot.json'), source),
	)
	writeFileSync(join(project, fileName), diagram)
	writeFileSync(
		join(project, 'tsconfig.json'),
		JSON.stringify({
			compilerOptions: { strict: true, noEmit: true, types: [] },
			include: [fileName],
			contentMappers: [
				{
					package: relative(project, mapper),
					extensions: ['.mmd', '.md'],
					options: mapperOptions,
				},
			],
		}),
	)
	const { status, stdout } = spawnSync(tsc, ['--runExternalCode', '--pretty', 'false'], {
		cwd: project,
		encoding: 'utf8',
	})

	return {
		status,
		errors: Array.from(
			stdout.matchAll(/^diagram\.\w+\((\d+),(\d+)\): error (\w+):/gm),
			([, line, column, code]) => `${line}:${column} ${code}`,
		),
		stdout,
	}
}

describe('tsc --runExternalCode', () => {
	test.each(inheritedNames)('rejects the inherited member %s', name => {
		expect(check(flowchart(`App --> ${name} --> Store`)).errors).toEqual(['2:9 TS2345'])
		expect(check(flowchart(`${name} --> App`)).errors).toEqual(['2:1 TS2345'])
		expect(check(flowchart(`Store --> ${name}`)).errors).toEqual(['2:11 TS2345'])
	})

	test.each(inheritedNames)('accepts a resource really named %s', name => {
		const snapshot: Snapshot = {
			nodes: [
				{ logicalId: 'App', resourceType: 'Example.Resource' },
				{ logicalId: name, resourceType: 'Example.Resource' },
			],
			edges: [
				{ from: 'App', to: name },
				{ from: name, to: 'App' },
			],
		}

		expect(check(flowchart(`App --> ${name} --> App`), snapshot).errors).toEqual([])
		expect(check(flowchart(`${name} --> ${name}`), snapshot).errors).toHaveLength(1)
	})

	test('accepts a correct diagram', () => {
		const diagram = [
			'---',
			'title: Example',
			'---',
			'%% comment',
			'flowchart LR',
			'  App[API server] -->|reads| Auth & My-Queue ==> Store[("Data [main]")]',
			'  subgraph inner [Inner]',
			'    Auth -. text .-> Store',
			'  end',
			'  style App fill:#fff',
			'',
		].join('\n')

		expect(check(diagram)).toEqual({ status: 0, errors: [], stdout: '' })
	})

	test.each([
		['an unknown name', 'App --> Auht --> Store', ['2:9 TS2339']],
		['an unknown first name', '  Ap --> Auth', ['2:3 TS2339']],
		['a nonexistent edge', 'App --> Auth --> My-Queue', ['2:18 TS2339']],
		['an unknown non-identifier name', 'App --> Your-Queue --> Store', ['2:9 TS2339']],
		['an unknown Japanese name after CRLF', '%% c\r\nApp --> 保存先\r', ['3:9 TS2339']],
		['a false edge once when paths share it', 'App --> Nope --> Auth & Store', ['2:9 TS2339']],
		['each source of a false edge', 'App & Auth --> Nope', ['2:16 TS2339', '2:16 TS2339']],
		['an edge missing from one branch', 'App & Auth --> My-Queue', ['2:16 TS2339']],
		[
			'edges missing after a non-identifier name',
			'App --> My-Queue --> Auth & App',
			['2:22 TS2339', '2:29 TS2339'],
		],
		['an unknown declared node', 'Nope[Label]', ['2:1 TS2339']],
		['unsupported syntax', 'App --- Auth', ['2:5 retort2']],
	])('reports %s', (_, statement, errors) => {
		const result = check(flowchart(statement))

		expect(result.status).not.toBe(0)
		expect(result.errors).toEqual(errors)
	})

	test('checks only the marked Mermaid blocks in Markdown', () => {
		const block = (...lines: ReadonlyArray<string>) => ['```mermaid', ...lines, '```'].join('\n')
		const markdown = [
			'# Title',
			'App -> Nope',
			block('sequenceDiagram', 'A->>B: hi'),
			block('%% retort', 'graph TD', 'App --> Store'),
		].join('\n')

		expect(check(markdown, fixture, 'diagram.md').errors).toEqual(['10:9 TS2339'])
	})

	test.each([
		['missing', Option.none(), 'retort10', 'Cannot read the snapshot'],
		['not JSON', Option.some('{'), 'retort11', 'Expected a valid JSON string'],
		[
			'missing a field',
			Option.some('{"nodes":[{"logicalId":"App"}],"edges":[]}'),
			'retort11',
			'["nodes"][0]["resourceType"]',
		],
	])('explains a snapshot that is %s', (_, maybeSnapshot, code, reason) => {
		const result = checkWithSnapshotFile(flowchart('App --> Nope'), maybeSnapshot)

		expect(result.status).not.toBe(0)
		expect(result.stdout).toContain(`error ${code}:`)
		expect(result.stdout).toContain('infra.snapshot.json')
		expect(result.stdout).toContain("Run 'bun run generate-snapshot'")
		expect(result.stdout).toContain(reason)
		expect(result.stdout).not.toContain('TS18069')
		expect(result.errors).toEqual([])
	})

	test('names the configured snapshot file when it is missing', () => {
		const result = checkWithSnapshotFile(flowchart('App'), Option.none(), 'diagram.mmd', {
			snapshot: 'other.json',
		})

		expect(result.stdout).toContain('error retort10:')
		expect(result.stdout).toContain('other.json')
	})
})
