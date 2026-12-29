import { existsSync } from 'node:fs'

import { extractGraph } from '../src/extractGraph'
import { findStateFilePaths, readResourceState } from './alchemy-state'

const STATE_ROOT = '.alchemy/state'
const OUTPUT_PATH = 'src/graph.generated.json'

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
