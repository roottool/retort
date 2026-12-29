import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'

import { Option, Result, Schema as S } from 'effect'

import { AlchemyResourceState, extractGraph } from '../src/extractGraph'
import { selectStageFiles, type StageSelector } from '../src/selectStage'

const STATE_ROOT = '.alchemy/state'
const STACK_OUTPUT_BASENAME = '__stack_output__.json'
const OUTPUT_PATH = 'src/graph.generated.json'

const findStateFilePaths = async (stateRoot: string): Promise<ReadonlyArray<string>> => {
	const glob = new Bun.Glob('**/*.json')
	const paths: Array<string> = []
	for await (const path of glob.scan({ cwd: stateRoot })) {
		if (basename(path) !== STACK_OUTPUT_BASENAME) {
			paths.push(path)
		}
	}
	return paths
}

const readResourceState = async (path: string): Promise<AlchemyResourceState> => {
	const content: unknown = await Bun.file(path).json()
	try {
		return S.decodeUnknownSync(AlchemyResourceState)(content)
	} catch (cause) {
		throw new Error(`Failed to parse Alchemy state file: ${path}`, { cause })
	}
}

const readStageSelector = (): StageSelector => {
	const { values } = parseArgs({
		options: { stack: { type: 'string' }, stage: { type: 'string' } },
	})
	return {
		maybeStack: Option.fromUndefinedOr(values.stack),
		maybeStage: Option.fromUndefinedOr(values.stage ?? process.env.ALCHEMY_STAGE),
	}
}

const main = async (): Promise<void> => {
	if (!existsSync(STATE_ROOT)) {
		console.error(`${STATE_ROOT} not found. Run \`bun alchemy deploy\` first.`)
		process.exit(1)
	}

	const selected = selectStageFiles(await findStateFilePaths(STATE_ROOT), readStageSelector())
	if (Result.isFailure(selected)) {
		console.error(selected.failure)
		process.exit(1)
	}

	const { stageId, paths } = selected.success
	const resources = await Promise.all(paths.map(path => readResourceState(join(STATE_ROOT, path))))

	const graph = extractGraph(resources)

	await Bun.write(OUTPUT_PATH, `${JSON.stringify(graph, null, 2)}\n`)
	console.log(
		`Wrote ${graph.nodes.length} node(s) and ${graph.edges.length} edge(s) from ${stageId} to ${OUTPUT_PATH}`,
	)
}

await main()
