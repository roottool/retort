import { Schema as S } from 'effect'

export const SnapshotNode = S.Struct({
	logicalId: S.String,
	resourceType: S.String,
})
export type SnapshotNode = typeof SnapshotNode.Type

export const SnapshotEdge = S.Struct({
	from: S.String,
	to: S.String,
})
export type SnapshotEdge = typeof SnapshotEdge.Type

export const Snapshot = S.Struct({
	nodes: S.Array(SnapshotNode),
	edges: S.Array(SnapshotEdge),
})
export type Snapshot = typeof Snapshot.Type

export const SnapshotJson = S.fromJsonString(Snapshot)
