// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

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

const check = (diagram: string, snapshot: Snapshot = fixture, fileName = 'diagram.retort') => {
	const project = mkdtempSync(join(root, 'project-'))
	writeFileSync(join(project, 'infra.snapshot.json'), JSON.stringify(snapshot))
	writeFileSync(join(project, fileName), diagram)
	writeFileSync(
		join(project, 'tsconfig.json'),
		JSON.stringify({
			compilerOptions: { strict: true, noEmit: true, types: [] },
			include: [fileName],
			contentMappers: [
				{ package: relative(project, mapper), extensions: ['.retort', '.mmd', '.md'] },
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
	test('accepts a correct diagram', () => {
		expect(check('# comment\n\nApp -> Auth -> Store\nApp -> My-Queue -> Store\n')).toEqual({
			status: 0,
			errors: [],
			stdout: '',
		})
	})

	test.each([
		['an unknown name', 'App -> Auht -> Store\n', '1:8 TS2339'],
		['an unknown first name', '# c\n\n  Ap -> Auth\n', '3:3 TS2339'],
		['a nonexistent edge', 'App -> Auth -> My-Queue\n', '1:16 TS2339'],
		['an unknown non-identifier name', 'App -> Your-Queue -> Store\n', '1:8 TS2339'],
		['a syntax error', 'App ->\n', '1:6 retort1'],
		['an unknown Japanese name after CRLF', '# c\r\nApp -> 保存先\r\n', '2:8 TS2339'],
	])('reports %s at the name', (_, diagram, error) => {
		const result = check(diagram)

		expect(result.status).not.toBe(0)
		expect(result.errors).toEqual([error])
	})

	test.each(inheritedNames)('rejects the inherited member %s', name => {
		expect(check(`App -> ${name} -> Store\n`).errors).toEqual(['1:8 TS2345'])
		expect(check(`${name} -> App\n`).errors).toEqual(['1:1 TS2345'])
		expect(check(`Store -> ${name}\n`).errors).toEqual(['1:10 TS2345'])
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

		expect(check(`App -> ${name} -> App\n`, snapshot).errors).toEqual([])
		expect(check(`${name} -> ${name}\n`, snapshot).errors).toHaveLength(1)
	})

	test('accepts a correct Mermaid diagram', () => {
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

		expect(check(diagram, fixture, 'diagram.mmd')).toEqual({ status: 0, errors: [], stdout: '' })
	})

	test.each([
		['a false edge once when paths share it', 'App --> Nope --> Auth & Store', ['2:9 TS2339']],
		['each source of a false edge', 'App & Auth --> Nope', ['2:16 TS2339', '2:16 TS2339']],
		['an edge missing from one branch', 'App & Auth --> My-Queue', ['2:16 TS2339']],
		[
			'edges missing after a non-identifier name',
			'App --> My-Queue --> Auth & App',
			['2:22 TS2339', '2:29 TS2339'],
		],
		['an unknown declared node', 'Nope[Label]', ['2:1 TS2339']],
		['unsupported syntax', 'App --- Auth', ['2:5 retort4']],
	])('reports %s in a Mermaid diagram', (_, statement, errors) => {
		const result = check(`flowchart LR\n${statement}\n`, fixture, 'diagram.mmd')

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
})
