import { Array, Order, pipe } from 'effect'

import type { Snapshot, SnapshotEdge } from '../packages/retort-mapper/snapshot'
import type { Graph } from '../src/schema'

const byCodeUnit = <A>(key: (value: A) => string) => Order.mapInput(Order.String, key)

const findDuplicates = (values: ReadonlyArray<string>) =>
	pipe(
		values,
		Array.filter((value, index) => values.indexOf(value) !== index),
		Array.dedupe,
	)

export const buildSnapshot = ({ nodes, edges }: Graph): Snapshot => {
	if (Array.isReadonlyArrayEmpty(nodes)) {
		throw new Error('No resources found in the Alchemy state.')
	}

	const logicalIds = Array.map(nodes, node => node.id)
	const duplicates = findDuplicates(logicalIds)

	if (Array.isArrayNonEmpty(duplicates)) {
		throw new Error(
			`Duplicate logicalId(s): ${duplicates.join(', ')}. Point at a single stack/stage directory.`,
		)
	}

	const dangling = Array.filter(
		edges,
		edge => !logicalIds.includes(edge.from) || !logicalIds.includes(edge.to),
	)

	if (Array.isArrayNonEmpty(dangling)) {
		throw new Error(
			`Edge(s) with an endpoint that is not a resource: ${dangling.map(edge => `${edge.from} -> ${edge.to}`).join(', ')}`,
		)
	}

	return {
		nodes: pipe(
			nodes,
			Array.map(node => ({ logicalId: node.id, resourceType: node.resourceType })),
			Array.sortBy(byCodeUnit(node => node.logicalId)),
		),
		edges: pipe(
			edges,
			Array.map(edge => ({ from: edge.from, to: edge.to })),
			Array.dedupeWith((a, b) => a.from === b.from && a.to === b.to),
			Array.sortBy(
				byCodeUnit<SnapshotEdge>(edge => edge.from),
				byCodeUnit<SnapshotEdge>(edge => edge.to),
			),
		),
	}
}
