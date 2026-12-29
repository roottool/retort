import { Array, pipe, String } from 'effect'

import type { Snapshot } from './snapshot.ts'

export const SpanMapKind = { Verbatim: 0, Atom: 1 } as const
type SpanMapKind = (typeof SpanMapKind)[keyof typeof SpanMapKind]

export type Segment = readonly [
	virtualStart: number,
	virtualLength: number,
	originalStart: number,
	originalLength: number,
	kind: SpanMapKind,
]

export type Diagnostic = Readonly<{
	messageText: string
	start: number
	length: number
	code: number
}>

type Name = Readonly<{ text: string; start: number }>

type Emitted = Readonly<{ text: string; mappings: ReadonlyArray<Segment> }>

type Chain = Readonly<{
	statements: Emitted
	expression: Emitted
}>

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const ARROW = '->'

const emptyNameDiagnostic = (start: number): Diagnostic => ({
	messageText: "Resource name expected around '->'.",
	start,
	length: 1,
	code: 1,
})

const missingArrowDiagnostic = (name: Name): Diagnostic => ({
	messageText: "'->' expected between resource names.",
	start: name.start,
	length: name.text.length,
	code: 2,
})

const parseLine = (line: string, lineStart: number) => {
	const trimmedLine = line.trim()

	if (String.isEmpty(trimmedLine) || trimmedLine.startsWith('#')) {
		return { names: [], diagnostics: [] }
	}

	const [, names] = Array.mapAccum(line.split(ARROW), lineStart, (partStart, part) => [
		partStart + part.length + ARROW.length,
		{ text: part.trim(), start: partStart + part.length - part.trimStart().length },
	])
	const lastColumn = lineStart + line.trimEnd().length - 1
	const diagnostics = Array.flatMap(names, name => {
		if (String.isEmpty(name.text)) {
			return [emptyNameDiagnostic(Math.min(name.start, lastColumn))]
		}

		return /\s/.test(name.text) ? [missingArrowDiagnostic(name)] : []
	})

	return { names: Array.isArrayEmpty(diagnostics) ? names : [], diagnostics }
}

const shift = (mappings: ReadonlyArray<Segment>, offset: number): ReadonlyArray<Segment> =>
	Array.map(mappings, ([virtualStart, virtualLength, originalStart, originalLength, kind]) => [
		virtualStart + offset,
		virtualLength,
		originalStart,
		originalLength,
		kind,
	])

const verbatim = (text: string, name: Name): Emitted => ({
	text,
	mappings: [[0, text.length, name.start, name.text.length, SpanMapKind.Verbatim]],
})

const quoted = (name: Name): Emitted => {
	const text = JSON.stringify(name.text)
	return { text, mappings: [[0, text.length, name.start, name.text.length, SpanMapKind.Atom]] }
}

const synthesized = (text: string): Emitted => ({ text, mappings: [] })

const concat = (...parts: ReadonlyArray<Emitted>): Emitted =>
	Array.reduce(parts, synthesized(''), (whole, part) => ({
		text: whole.text + part.text,
		mappings: [...whole.mappings, ...shift(part.mappings, whole.text.length)],
	}))

const access = ({ statements, expression }: Chain, name: Name): Chain => {
	const binding = `step${name.start}`

	if (Object.hasOwn(Object.prototype, name.text)) {
		return {
			statements: concat(
				statements,
				synthesized(`const ${binding} = connected(`),
				expression,
				synthesized(', '),
				quoted(name),
				synthesized(');\n'),
			),
			expression: synthesized(binding),
		}
	}

	if (IDENTIFIER.test(name.text)) {
		return {
			statements,
			expression: concat(expression, synthesized('.'), verbatim(name.text, name)),
		}
	}

	return {
		statements: concat(
			statements,
			synthesized('const { '),
			quoted(name),
			synthesized(`: ${binding} } = `),
			expression,
			synthesized(';\n'),
		),
		expression: synthesized(binding),
	}
}

const emitLine = (names: ReadonlyArray<Name>): Emitted => {
	if (Array.isReadonlyArrayEmpty(names)) {
		return synthesized('')
	}

	const { statements, expression } = Array.reduce(
		names,
		{ statements: synthesized(''), expression: synthesized('infra') },
		access,
	)

	return concat(statements, expression, synthesized(';\n'))
}

const declarations = ({ nodes, edges }: Snapshot): string => {
	const safeName = (logicalId: string) => logicalId.replace(/[^A-Za-z0-9_$]/g, '_')
	const interfaceNames = new Map(
		Array.map(nodes, ({ logicalId }, index) => {
			const isShared = Array.some(
				nodes,
				other => other.logicalId !== logicalId && safeName(other.logicalId) === safeName(logicalId),
			)
			return [logicalId, `ConnectionsFrom_${safeName(logicalId)}${isShared ? `_${index}` : ''}`]
		}),
	)
	const declareInterface = (name: string, logicalIds: ReadonlyArray<string>) =>
		pipe(
			logicalIds,
			Array.map(
				logicalId => `\treadonly ${JSON.stringify(logicalId)}: ${interfaceNames.get(logicalId)}\n`,
			),
			Array.join(''),
			members => `interface ${name} {\n${members}}\n`,
		)

	return pipe(
		[
			declareInterface(
				'Resources',
				Array.map(nodes, node => node.logicalId),
			),
			...Array.map(nodes, node =>
				declareInterface(
					`${interfaceNames.get(node.logicalId)}`,
					pipe(
						edges,
						Array.filter(edge => edge.from === node.logicalId),
						Array.map(edge => edge.to),
					),
				),
			),
			'declare const infra: Resources\n',
			'declare function connected<T, K>(from: T, name: K extends keyof T ? K : keyof T): K extends keyof T ? T[K] : any\n',
			'export {}\n',
		],
		Array.join(''),
	)
}

export const transform = (content: string, snapshot: Snapshot) => {
	const [, lines] = Array.mapAccum(content.split('\n'), 0, (lineStart, line) => [
		lineStart + line.length + 1,
		parseLine(line.replace(/\r$/, ''), lineStart),
	])
	const { text, mappings } = concat(
		synthesized(declarations(snapshot)),
		...Array.map(lines, line => emitLine(line.names)),
	)

	return {
		text,
		extension: '.ts',
		mappings,
		diagnostics: Array.flatMap(lines, line => line.diagnostics),
	}
}
