import { Array, Schema as S } from 'effect'

import { SnapshotJson } from '../packages/retort-mapper/snapshot'
import { readCodeSnapshot, SNAPSHOT_PATH } from './code-snapshot'
import { compareSnapshots } from './compare-snapshots'

try {
	const committed = S.decodeUnknownSync(SnapshotJson)(await Bun.file(SNAPSHOT_PATH).text())
	const differences = compareSnapshots(committed, await readCodeSnapshot(process.argv[2]))

	if (Array.isReadonlyArrayNonEmpty(differences)) {
		throw new Error(
			[
				`${SNAPSHOT_PATH} is out of date:`,
				...differences.map(difference => `  ${difference}`),
				'Run `bun run generate-snapshot`.',
			].join('\n'),
		)
	}

	console.log(`${SNAPSHOT_PATH} is up to date.`)
	process.exit(0)
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error))
	process.exit(1)
}
