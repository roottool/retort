import { Array, pipe } from 'effect'

import type { Snapshot } from '../packages/retort-mapper/snapshot'

const describeSnapshot = ({ nodes, edges }: Snapshot): ReadonlyArray<string> => [
	...Array.map(nodes, ({ logicalId, resourceType }) => `node ${logicalId} (${resourceType})`),
	...Array.map(edges, ({ from, to }) => `edge ${from} -> ${to}`),
]

export const compareSnapshots = (
	committed: Snapshot,
	generated: Snapshot,
): ReadonlyArray<string> => {
	const before = describeSnapshot(committed)
	const after = describeSnapshot(generated)
	const missingFrom = (lines: ReadonlyArray<string>, sign: string) => (line: string) =>
		lines.includes(line) ? [] : [`${sign} ${line}`]

	return [
		...pipe(after, Array.flatMap(missingFrom(before, 'added'))),
		...pipe(before, Array.flatMap(missingFrom(after, 'removed'))),
	]
}
