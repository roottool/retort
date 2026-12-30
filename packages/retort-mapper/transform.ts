import { Array, pipe, String } from 'effect'

import type { Snapshot } from './snapshot.ts'
import {
	type Diagnostic,
	type Group,
	linesOf,
	type Name,
	type Parse,
	type Statement,
} from './syntax.ts'

export const SpanMapKind = { Verbatim: 0, Atom: 1 } as const
type SpanMapKind = (typeof SpanMapKind)[keyof typeof SpanMapKind]

export type Segment = readonly [
	virtualStart: number,
	virtualLength: number,
	originalStart: number,
	originalLength: number,
	kind: SpanMapKind,
]

type Emitted = Readonly<{ text: string; mappings: ReadonlyArray<Segment> }>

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

const parseLine = (line: string, lineStart: number): Statement => {
	const trimmedLine = line.trim()

	if (String.isEmpty(trimmedLine) || trimmedLine.startsWith('#')) {
		return { groups: [], diagnostics: [] }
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

	return {
		groups: Array.isArrayEmpty(diagnostics) ? Array.map(names, name => [name]) : [],
		diagnostics,
	}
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

const connect = (source: string, name: Name, binding: string): Emitted => {
	if (Object.hasOwn(Object.prototype, name.text)) {
		return concat(
			synthesized(`const ${binding} = connected(${source}, `),
			quoted(name),
			synthesized(');\n'),
		)
	}

	if (IDENTIFIER.test(name.text)) {
		return concat(
			synthesized(`const ${binding} = ${source}.`),
			verbatim(name.text, name),
			synthesized(';\n'),
		)
	}

	return concat(synthesized('const { '), quoted(name), synthesized(`: ${binding} } = ${source};\n`))
}

export const parseRetort: Parse = content =>
	Array.map(linesOf(content), ({ text, start }) => parseLine(text, start))

const ROOT_SOURCES: ReadonlyArray<string> = ['infra']

const emitStatement = (groups: ReadonlyArray<Group>): Emitted => {
	const [, steps] = Array.mapAccum(groups, ROOT_SOURCES, (sources, group) => [
		Array.map(group, name => `step${name.start}_0`),
		Array.flatMap(group, name =>
			Array.map(sources, (source, index) => connect(source, name, `step${name.start}_${index}`)),
		),
	])

	return concat(synthesized('{\n'), ...Array.flatten(steps), synthesized('}\n'))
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

export const transform = (content: string, snapshot: Snapshot, parse: Parse = parseRetort) => {
	const statements = parse(content)
	const { text, mappings } = concat(
		synthesized(declarations(snapshot)),
		...Array.map(statements, statement => emitStatement(statement.groups)),
	)

	return {
		text,
		extension: '.ts',
		mappings,
		diagnostics: Array.flatMap(statements, statement => statement.diagnostics),
	}
}
