import { Array } from 'effect'
import { describe, expect, test } from 'vitest'

import { parseMarkdown, parseMermaid } from './mermaid.ts'
import type { Statement } from './syntax.ts'

const chains = (statements: ReadonlyArray<Statement>) =>
	Array.map(statements, ({ groups }) =>
		Array.map(groups, group => Array.map(group, name => name.text).join('&')).join(' '),
	)

const parseLine = (line: string) => parseMermaid(`flowchart LR\n${line}`)

describe('parseMermaid', () => {
	test.each([
		['A-->B', ['A B']],
		['A ----> B ===> C -..-> D', ['A B C D']],
		['A -->|a --> z| B', ['A B']],
		['A -- some text --> B --> C', ['A B C']],
		['A == some text ==> B', ['A B']],
		['A -. v1.2 text .-> B', ['A B']],
		['A & B --> C & D', ['A&B C&D']],
		['A["x --> y; z"]:::big --> B((round)); B --> C{{hex}}', ['A B', 'B C']],
		['A>flag] --> B@{ shape: cyl, label: "}" }', ['A B']],
		['My-Queue-->保存先', ['My-Queue 保存先']],
		['style A fill:#fff;A --> B', ['A B']],
		['click A href "https://example.com/;x"', []],
		['class --> B', ['class B']],
		['subgraph one [A --> B]', []],
		['%% A --> B', []],
	])('reads the names in %j', (line, expected) => {
		const statements = parseLine(line)

		expect(chains(statements)).toEqual(expected)
		expect(Array.flatMap(statements, statement => statement.diagnostics)).toEqual([])
	})

	test.each([
		['A --- B', 2],
		['A --x B --> C', 2],
		['A --open--> B', 2],
		['A <--> B', 2],
		['A ~~~ B', 2],
		['A -->', 4],
		['A --> B %% note', 8],
		['A[unclosed --> B', 1],
		['A e1@--> B', 2],
		['--> B', 0],
	])('rejects %j instead of ignoring it', (line, column) => {
		const statements = parseLine(line)

		expect(chains(statements)).toEqual([''])
		expect(statements[0]?.diagnostics).toMatchObject([
			{ code: 4, start: 'flowchart LR\n'.length + column },
		])
	})

	test('reads statements on the header line and after CRLF', () => {
		const content = 'graph TD; A --> B\r\nB --> C\r\n'
		const names = Array.flatMap(parseMermaid(content), statement => Array.flatten(statement.groups))

		expect(names).toEqual([
			{ text: 'A', start: 10 },
			{ text: 'B', start: 16 },
			{ text: 'B', start: 19 },
			{ text: 'C', start: 25 },
		])
	})

	test('skips front matter only when it is closed', () => {
		expect(chains(parseMermaid('---\ntitle: x\n---\ngraph TD\nA --> B\n'))).toEqual(['A B'])
		expect(parseMermaid('---\ntitle: x\ngraph TD\nA --> B\n')).toMatchObject([
			{ groups: [], diagnostics: [{ code: 3, start: 0 }] },
		])
	})

	test('rejects other diagram types once', () => {
		expect(parseMermaid('sequenceDiagram\nA->>B: hi\n')).toMatchObject([
			{ groups: [], diagnostics: [{ code: 3, start: 0, length: 15 }] },
		])
	})
})

describe('parseMarkdown', () => {
	test('skips a marked block quoted inside a longer fence', () => {
		const block = '```mermaid\n%% retort\ngraph TD\nA --> B\n```\n'

		expect(parseMarkdown(`\`\`\`\`md\n${block}\`\`\`\`\n`)).toEqual([])
		expect(chains(parseMarkdown(block))).toEqual(['A B'])
	})

	test('reads indented and tilde fences', () => {
		const content = '- item\n\n  ~~~mermaid\n  %% retort\n  graph TD\n  A --> B\n  ~~~\n'

		expect(chains(parseMarkdown(content))).toEqual(['A B'])
	})
})
