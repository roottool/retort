import { Array, Option, pipe, Result } from 'effect'

import { type Group, type Line, linesOf, type Parse, type Statement } from './syntax.ts'

type Parsed<A> = Result.Result<Readonly<{ value: A; end: number }>, number>

type Fence = Readonly<{ marker: string; isMermaid: boolean; lines: ReadonlyArray<Line> }>

const QUOTED = '"[^"]*"'
const ID = String.raw`(?:[\p{L}\p{M}\p{N}_$./]|-(?![>.-])|=(?!=))+`
const SHAPES = [
	String.raw`\[(?:${QUOTED}|[^"\]])*\]+`,
	String.raw`\((?:${QUOTED}|[^")])*\)+`,
	String.raw`\{(?:${QUOTED}|[^"}])*\}+`,
	String.raw`>(?:${QUOTED}|[^"\]])*\]`,
	String.raw`@\{(?:${QUOTED}|[^"}])*\}`,
].join('|')
const NODE = new RegExp(String.raw`^(\s*)(${ID})(?:${SHAPES})?(?::::[\w-]+)?`, 'u')
const AND = /^\s*&/

// NOTE: `--x` and `--o` always start a cross or circle link in Mermaid, even in
// `A --open--> B`, so link text cannot begin with those letters here either.
const LINK = new RegExp(
	[
		String.raw`^\s*(?:`,
		String.raw`(?:-{2,}>|={2,}>|-\.+->)(?:\s*\|[^|]*\|)?`,
		String.raw`|--(?![->xo])(?:${QUOTED}|[^"-]|-(?!-))+-{2,}>`,
		String.raw`|==(?![=>xo])(?:${QUOTED}|[^"=]|=(?!=))+={2,}>`,
		String.raw`|-\.(?![.-])(?:${QUOTED}|[^".]|\.(?![.-]))+\.+->`,
		')',
	].join(''),
)

const STATEMENT_END = /^\s*(?:;|$)/
const SEPARATORS = /^[\s;]*/
const HEADER = /^\s*(?:graph|flowchart)(?:\s+(?:TB|TD|BT|RL|LR))?(?=\s*(?:;|$))/
const WITHOUT_EDGES = new RegExp(
	[
		String.raw`^(?:(?:end|subgraph)(?=\s*(?:;|$))`,
		String.raw`|(?:(?:subgraph|direction|classDef|class|style|linkStyle|click)\s+(?![\s&<=-])`,
		String.raw`|acc(?:Title|Descr)\s*:)(?:${QUOTED}|[^";])*)`,
	].join(''),
)
const COMMENT = /^\s*%%/
const CHECKED_MARK = /^\s*%%\s*retort\s*$/
const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/

const matchAt = (pattern: RegExp, text: string, index: number) =>
	Option.fromNullishOr(pattern.exec(text.slice(index)))

const failure = (line: Line, column: number, code: number, messageText: string): Statement => {
	const end = line.text.trimEnd().length
	const start = Math.min(column, end - 1)

	return {
		groups: [],
		diagnostics: [{ messageText, start: line.start + start, length: end - start, code }],
	}
}

const unexpectedAt = (text: string, index: number) =>
	Result.fail(index + text.slice(index).length - text.slice(index).trimStart().length)

const parseGroup = (line: Line, index: number, names: Group = []): Parsed<Group> =>
	Option.match(matchAt(NODE, line.text, index), {
		onNone: () => unexpectedAt(line.text, index),
		onSome: ([whole, indent = '', id = '']) => {
			const end = index + whole.length
			const group = [...names, { text: id, start: line.start + index + indent.length }]

			return Option.match(matchAt(AND, line.text, end), {
				onNone: () => Result.succeed({ value: group, end }),
				onSome: ([and]) => parseGroup(line, end + and.length, group),
			})
		},
	})

const parseGroups = (
	line: Line,
	index: number,
	previous: ReadonlyArray<Group> = [],
): Parsed<ReadonlyArray<Group>> =>
	Result.flatMap(parseGroup(line, index), ({ value, end }) => {
		const groups = [...previous, value]

		if (STATEMENT_END.test(line.text.slice(end))) {
			return Result.succeed({ value: groups, end })
		}

		return Option.match(matchAt(LINK, line.text, end), {
			onNone: () => unexpectedAt(line.text, end),
			onSome: ([link]) => parseGroups(line, end + link.length, groups),
		})
	})

const parseStatements = (line: Line, from: number): ReadonlyArray<Statement> => {
	const index = from + (SEPARATORS.exec(line.text.slice(from))?.[0].length ?? 0)

	if (index === line.text.length) {
		return []
	}

	return Option.match(matchAt(WITHOUT_EDGES, line.text, index), {
		onSome: ([statement]) => parseStatements(line, index + statement.length),
		onNone: () =>
			Result.match(parseGroups(line, index), {
				onFailure: column => [
					failure(
						line,
						column,
						4,
						"Unsupported Mermaid syntax. Expected resource names joined by '-->', '-.->' or '==>'.",
					),
				],
				onSuccess: ({ value, end }) => [
					{ groups: value, diagnostics: [] },
					...parseStatements(line, end),
				],
			}),
	})
}

const withoutFrontMatter = (lines: ReadonlyArray<Line>): ReadonlyArray<Line> => {
	const isDelimiter = (line: Line) => line.text.trimEnd() === '---'

	const [first, ...rest] = lines

	if (first === undefined || !isDelimiter(first)) {
		return lines
	}

	return Option.match(Array.findFirstIndex(rest, isDelimiter), {
		onNone: () => lines,
		onSome: closing => Array.drop(rest, closing + 1),
	})
}

const parseDiagram = (lines: ReadonlyArray<Line>): ReadonlyArray<Statement> =>
	pipe(
		withoutFrontMatter(lines),
		Array.filter(({ text }) => text.trim() !== '' && !COMMENT.test(text)),
		Array.match({
			onEmpty: () => [],
			onNonEmpty: ([first, ...rest]) =>
				Option.match(matchAt(HEADER, first.text, 0), {
					onNone: () => [
						failure(
							first,
							first.text.length - first.text.trimStart().length,
							3,
							"Only Mermaid flowcharts can be checked. Expected 'flowchart' or 'graph'.",
						),
					],
					onSome: ([header]) => [
						...parseStatements(first, header.length),
						...Array.flatMap(rest, line => parseStatements(line, 0)),
					],
				}),
		}),
	)

const openFence = (line: Line): Option.Option<Fence> =>
	Option.map(matchAt(FENCE, line.text, 0), ([, marker = '', language]) => ({
		marker,
		isMermaid: language === 'mermaid',
		lines: [],
	}))

const isClosedBy = (fence: Fence, line: Line) => {
	const text = line.text.trim()

	return text.startsWith(fence.marker) && text === fence.marker.charAt(0).repeat(text.length)
}

const fencesOf = (lines: ReadonlyArray<Line>): ReadonlyArray<Fence> => {
	const { closed, maybeOpen } = Array.reduce(
		lines,
		{ closed: Array.empty<Fence>(), maybeOpen: Option.none<Fence>() },
		({ closed, maybeOpen }, line) =>
			Option.match(maybeOpen, {
				onNone: () => ({ closed, maybeOpen: openFence(line) }),
				onSome: fence =>
					isClosedBy(fence, line)
						? { closed: [...closed, fence], maybeOpen: Option.none() }
						: { closed, maybeOpen: Option.some({ ...fence, lines: [...fence.lines, line] }) },
			}),
	)

	return [...closed, ...Option.toArray(maybeOpen)]
}

export const parseMermaid: Parse = content => parseDiagram(linesOf(content))

export const parseMarkdown: Parse = content =>
	pipe(
		fencesOf(linesOf(content)),
		Array.filter(
			({ isMermaid, lines }) =>
				isMermaid && Array.some(lines, ({ text }) => CHECKED_MARK.test(text)),
		),
		Array.flatMap(({ lines }) => parseDiagram(lines)),
	)
