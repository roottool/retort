import { Result } from 'effect'

import { extractGraph } from '../src/extractGraph'
import { readStageResources } from './alchemy-state'
import { buildSnapshot } from './build-snapshot'

const OUTPUT_PATH = 'infra.snapshot.json'

const generate = async () => {
	const stage = await readStageResources()
	if (Result.isFailure(stage)) {
		throw new Error(stage.failure)
	}

	const { stageId, resources } = stage.success
	const snapshot = buildSnapshot(extractGraph(resources))

	await Bun.write(OUTPUT_PATH, `${JSON.stringify(snapshot, null, '\t')}\n`)
	console.log(
		`Wrote ${snapshot.nodes.length} node(s) and ${snapshot.edges.length} edge(s) from ${stageId} to ${OUTPUT_PATH}`,
	)
}

try {
	await generate()
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error))
	process.exit(1)
}
