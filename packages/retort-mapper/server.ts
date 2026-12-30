import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'

import { Match, MutableHashMap, MutableRef, Option, Result, Schema as S } from 'effect'

import { parseMarkdown, parseMermaid } from './mermaid.ts'
import { type Snapshot, SnapshotJson } from './snapshot.ts'
import type { Parse } from './syntax.ts'
import { transform } from './transform.ts'

const Envelope = S.Struct({
	id: S.optional(S.Union([S.String, S.Number])),
	method: S.String,
})
type Envelope = typeof Envelope.Type

const Request = S.Union([
	S.Struct({ method: S.Literal('initialize') }),
	S.Struct({
		method: S.Literal('openProject'),
		params: S.Struct({
			configFileName: S.String,
			projectHandle: S.String,
			options: S.optional(S.Struct({ snapshot: S.optional(S.String) })),
		}),
	}),
	S.Struct({
		method: S.Literal('transform'),
		params: S.Struct({ fileName: S.String, content: S.String, projectHandle: S.String }),
	}),
	S.Struct({
		method: S.Literal('closeProject'),
		params: S.Struct({ projectHandle: S.String }),
	}),
])
type Request = typeof Request.Type

const parserFor = (fileName: string): Parse =>
	Match.value(extname(fileName)).pipe(
		Match.when('.md', () => parseMarkdown),
		Match.orElse(() => parseMermaid),
	)

type SnapshotProblem = Readonly<{ messageText: string; code: number }>

const REGENERATE = "Run 'bun run generate-snapshot' to regenerate it."

const readSnapshotFile = (snapshotFile: string): Result.Result<string, SnapshotProblem> =>
	Result.try({
		try: () => readFileSync(snapshotFile, 'utf8'),
		catch: error => ({
			messageText: `Cannot read the snapshot '${snapshotFile}'. ${REGENERATE}\n${String(error)}`,
			code: 10,
		}),
	})

const decodeSnapshot = (
	snapshotFile: string,
	source: string,
): Result.Result<Snapshot, SnapshotProblem> =>
	Result.mapError(S.decodeUnknownResult(SnapshotJson)(source), error => ({
		messageText: `The snapshot '${snapshotFile}' is invalid. ${REGENERATE}\n${error.message}`,
		code: 11,
	}))

const UNCHECKED = { text: 'export {}\n', extension: '.ts', mappings: [], diagnostics: [] }

const projects = MutableHashMap.empty<string, Result.Result<Snapshot, SnapshotProblem>>()

const handle = (request: Request): unknown =>
	Match.value(request).pipe(
		Match.discriminatorsExhaustive('method')({
			initialize: () => ({ positionEncoding: 'utf-16', diagnosticSource: 'retort' }),
			openProject: ({ params }) => {
				const snapshotFile = resolve(
					dirname(params.configFileName),
					params.options?.snapshot ?? 'infra.snapshot.json',
				)
				const source = readSnapshotFile(snapshotFile)
				const snapshot = Result.flatMap(source, text => decodeSnapshot(snapshotFile, text))
				MutableHashMap.set(projects, params.projectHandle, snapshot)

				return {
					configIdentity: createHash('sha256')
						.update(JSON.stringify(Result.mapError(source, ({ messageText }) => messageText)))
						.digest('hex'),
					watchedFiles: [snapshotFile],
					optionDiagnostics: Result.match(snapshot, {
						onFailure: problem => [
							{ ...problem, path: params.options?.snapshot === undefined ? [] : ['snapshot'] },
						],
						onSuccess: () => [],
					}),
				}
			},
			transform: ({ params }) =>
				Option.match(MutableHashMap.get(projects, params.projectHandle), {
					onNone: () => {
						throw new Error(`Unknown project: ${params.projectHandle}`)
					},
					onSome: Result.match({
						onFailure: () => UNCHECKED,
						onSuccess: snapshot => transform(params.content, snapshot, parserFor(params.fileName)),
					}),
				}),
			closeProject: ({ params }) => {
				MutableHashMap.remove(projects, params.projectHandle)
				return null
			},
		}),
	)

const send = (message: object) => {
	const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }))
	process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`)
	process.stdout.write(body)
}

const respond = (body: string) => {
	const message: unknown = JSON.parse(body)
	const { id } = S.decodeUnknownSync(Envelope)(message)

	if (id === undefined) {
		return
	}

	try {
		send({ id, result: handle(S.decodeUnknownSync(Request)(message)) })
	} catch (error) {
		send({ id, error: { code: -32603, message: String(error) } })
	}
}

const takeFrame = (buffer: Buffer) => {
	const headerEnd = buffer.indexOf('\r\n\r\n')
	const header = buffer.toString('ascii', 0, Math.max(headerEnd, 0))
	const bodyEnd = headerEnd + 4 + Number(/Content-Length: *(\d+)/i.exec(header)?.[1])

	return headerEnd === -1 || buffer.length < bodyEnd
		? Option.none()
		: Option.some({
				body: buffer.toString('utf8', headerEnd + 4, bodyEnd),
				rest: buffer.subarray(bodyEnd),
			})
}

const drain = (buffer: Buffer): Buffer =>
	Option.match(takeFrame(buffer), {
		onNone: () => buffer,
		onSome: ({ body, rest }) => {
			respond(body)
			return drain(rest)
		},
	})

const pending = MutableRef.make<Buffer>(Buffer.alloc(0))

process.stdin.on('data', chunk => {
	MutableRef.set(pending, drain(Buffer.concat([MutableRef.get(pending), Buffer.from(chunk)])))
})
