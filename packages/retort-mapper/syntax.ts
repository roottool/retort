import { Array } from 'effect'

export type Diagnostic = Readonly<{
	messageText: string
	start: number
	length: number
	code: number
}>

export type Name = Readonly<{ text: string; start: number }>

export type Group = ReadonlyArray<Name>

export type Statement = Readonly<{
	groups: ReadonlyArray<Group>
	diagnostics: ReadonlyArray<Diagnostic>
}>

export type Line = Readonly<{ text: string; start: number }>

export type Parse = (content: string) => ReadonlyArray<Statement>

export const linesOf = (content: string): ReadonlyArray<Line> => {
	const [, lines] = Array.mapAccum(content.split('\n'), 0, (start, line) => [
		start + line.length + 1,
		{ text: line.replace(/\r$/, ''), start },
	])

	return lines
}
