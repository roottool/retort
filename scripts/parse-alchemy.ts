import { Result } from 'effect'

import { extractGraph } from '../src/extractGraph'
import { readStageResources } from './alchemy-state'

const OUTPUT_PATH = 'src/graph.generated.json'

const main = async (): Promise<void> => {
	const stage = await readStageResources()
	if (Result.isFailure(stage)) {
		console.error(stage.failure)
		process.exit(1)
	}

	const { stageId, resources } = stage.success
	const graph = extractGraph(resources)

	await Bun.write(OUTPUT_PATH, `${JSON.stringify(graph, null, 2)}\n`)
	console.log(
		`Wrote ${graph.nodes.length} node(s) and ${graph.edges.length} edge(s) from ${stageId} to ${OUTPUT_PATH}`,
	)
}

await main()
