import { existsSync } from 'node:fs'
import { basename } from 'node:path'

import { Schema as S } from 'effect'

import { AlchemyResourceState, extractGraph } from '../src/extractGraph'

const STATE_ROOT = '.alchemy/state'
const STACK_OUTPUT_BASENAME = '__stack_output__.json'
const OUTPUT_PATH = 'src/graph.generated.json'

const findStateFilePaths = async (stateRoot: string): Promise<ReadonlyArray<string>> => {
	const glob = new Bun.Glob('**/*.json')
	const paths: Array<string> = []
	for await (const path of glob.scan({ cwd: stateRoot, absolute: true })) {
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

const main = async (): Promise<void> => {
	if (!existsSync(STATE_ROOT)) {
		console.error(`${STATE_ROOT} not found. Run \`bun alchemy deploy\` first.`)
		process.exit(1)
	}

	const filePaths = await findStateFilePaths(STATE_ROOT)
	const resources = await Promise.all(filePaths.map(readResourceState))

	const graph = extractGraph(resources)

	await Bun.write(OUTPUT_PATH, `${JSON.stringify(graph, null, 2)}\n`)
	console.log(
		`Wrote ${graph.nodes.length} node(s) and ${graph.edges.length} edge(s) to ${OUTPUT_PATH}`,
	)
}

await main()
