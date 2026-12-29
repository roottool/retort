import { existsSync } from 'node:fs'

import { Array } from 'effect'

import { extractGraph } from '../src/extractGraph'
import { findStateFilePaths, readResourceState } from './alchemy-state'
import { buildSnapshot } from './build-snapshot'

const DEFAULT_STATE_ROOT = '.alchemy/state'
const OUTPUT_PATH = 'infra.snapshot.json'

const generate = async (stateRoot: string) => {
	if (!existsSync(stateRoot)) {
		throw new Error(`${stateRoot} not found. Run \`bun alchemy deploy\` first.`)
	}

	const filePaths = await findStateFilePaths(stateRoot)

	if (Array.isReadonlyArrayEmpty(filePaths)) {
		throw new Error(`No Alchemy state files under ${stateRoot}.`)
	}

	const resources = await Promise.all(filePaths.map(readResourceState))
	const snapshot = buildSnapshot(extractGraph(resources))

	await Bun.write(OUTPUT_PATH, `${JSON.stringify(snapshot, null, '\t')}\n`)
	console.log(
		`Wrote ${snapshot.nodes.length} node(s) and ${snapshot.edges.length} edge(s) to ${OUTPUT_PATH}`,
	)
}

try {
	await generate(process.argv[2] ?? DEFAULT_STATE_ROOT)
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error))
	process.exit(1)
}
