import { readCodeSnapshot, SNAPSHOT_PATH } from './code-snapshot'

try {
	const snapshot = await readCodeSnapshot(process.argv[2])
	await Bun.write(SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, '\t')}\n`)
	console.log(
		`Wrote ${snapshot.nodes.length} node(s) and ${snapshot.edges.length} edge(s) to ${SNAPSHOT_PATH}`,
	)
	process.exit(0)
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error))
	process.exit(1)
}
