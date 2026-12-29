import { Array, Schema as S } from 'effect'

import { Graph } from './schema'

// Synthetic node standing in for whichever Worker's `props.assets` serves
// this project's own built viewer (see alchemy.run.ts) — the self-referential
// bit where the graph includes the very thing rendering it.
const ASSETS_NODE_ID = 'Viewer'
const ASSETS_RESOURCE_TYPE = 'Cloudflare.Workers.Assets'
const ASSETS_BINDING_TYPE = 'assets'

// Only validates the parts of an .alchemy/ state file needed to extract the
// graph. Extra properties like attr/props are silently ignored by S.Struct,
// so they aren't picked up here.
const AlchemyBindingDetail = S.Struct({
	type: S.String,
})

const AlchemyBinding = S.Struct({
	sid: S.String,
	data: S.Struct({
		bindings: S.Array(AlchemyBindingDetail),
	}),
})

// `props.assets` is only present on a Worker configured to serve static
// assets (see alchemy.run.ts). It isn't a `bindings` entry, so it needs its
// own synthetic node/edge below to show up in the graph at all.
export const AlchemyResourceState = S.Struct({
	logicalId: S.String,
	resourceType: S.String,
	bindings: S.Array(AlchemyBinding),
	props: S.optional(S.Struct({ assets: S.optional(S.Unknown) })),
})
export type AlchemyResourceState = typeof AlchemyResourceState.Type

type UncheckedGraph = Readonly<{
	nodes: ReadonlyArray<Graph['nodes'][number]>
	edges: ReadonlyArray<Graph['edges'][number]>
}>

export const appendAssets = (
	{ nodes, edges }: UncheckedGraph,
	servingIds: ReadonlyArray<string>,
): Graph =>
	S.decodeUnknownSync(Graph)({
		nodes: [
			...nodes,
			...(Array.isReadonlyArrayNonEmpty(servingIds)
				? [{ id: ASSETS_NODE_ID, resourceType: ASSETS_RESOURCE_TYPE }]
				: []),
		],
		edges: [
			...edges,
			...servingIds.map(from => ({ from, to: ASSETS_NODE_ID, bindingType: ASSETS_BINDING_TYPE })),
		],
	})

export const extractGraph = (resources: ReadonlyArray<AlchemyResourceState>): Graph => {
	const nodes = resources.map(resource => ({
		id: resource.logicalId,
		resourceType: resource.resourceType,
	}))

	const edges = resources.flatMap(resource =>
		resource.bindings.flatMap(binding =>
			binding.data.bindings.map(detail => ({
				from: resource.logicalId,
				to: binding.sid,
				bindingType: detail.type,
			})),
		),
	)

	const servingIds = resources
		.filter(resource => resource.props?.assets !== undefined)
		.map(resource => resource.logicalId)

	return appendAssets({ nodes, edges }, servingIds)
}
