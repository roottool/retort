import { Array, Option, Schema as S } from 'effect'

import { Graph } from './schema'

// Synthetic node standing in for whichever Worker's `props.assets` serves
// this project's own built viewer (see alchemy.run.ts) — the self-referential
// bit where the graph includes the very thing rendering it.
const ASSETS_NODE_ID = 'Viewer'
const ASSETS_RESOURCE_TYPE = 'Cloudflare.Workers.Assets'
const ASSETS_BINDING_TYPE = 'assets'

// Which field of a binding identifies its target, and the attribute of the
// target resource that holds the same value.
const TARGET_IDENTIFIERS = [
	{ field: 'bucketName', attribute: 'bucketName' },
	{ field: 'databaseId', attribute: 'databaseId' },
	{ field: 'id', attribute: 'hyperdriveId' },
	{ field: 'indexName', attribute: 'indexName' },
	{ field: 'namespaceId', attribute: 'namespaceId' },
	{ field: 'queueName', attribute: 'queueName' },
	{ field: 'service', attribute: 'workerName' },
	{ field: 'workflowName', attribute: 'workflowName' },
] as const

// Only validates the parts of an .alchemy/ state file needed to extract the
// graph. S.Struct silently drops every other property. The identifiers below
// are only compared with each other and never reach the graph.
const AlchemyBindingDetail = S.Struct({
	type: S.String,
	bucketName: S.optional(S.Unknown),
	databaseId: S.optional(S.Unknown),
	id: S.optional(S.Unknown),
	indexName: S.optional(S.Unknown),
	namespaceId: S.optional(S.Unknown),
	queueName: S.optional(S.Unknown),
	service: S.optional(S.Unknown),
	workflowName: S.optional(S.Unknown),
})
type AlchemyBindingDetail = typeof AlchemyBindingDetail.Type

const AlchemyAttributes = S.Struct({
	bucketName: S.optional(S.Unknown),
	databaseId: S.optional(S.Unknown),
	hyperdriveId: S.optional(S.Unknown),
	indexName: S.optional(S.Unknown),
	namespaceId: S.optional(S.Unknown),
	queueName: S.optional(S.Unknown),
	workerName: S.optional(S.Unknown),
	workflowName: S.optional(S.Unknown),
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
	attr: S.optional(AlchemyAttributes),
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

const isIdentifiedBy = (resource: AlchemyResourceState, detail: AlchemyBindingDetail): boolean =>
	TARGET_IDENTIFIERS.some(({ field, attribute }) => {
		const identifier = detail[field]
		return typeof identifier === 'string' && identifier === resource.attr?.[attribute]
	})

// NOTE: `sid` is the name the binding has inside the Worker (its `env` key),
// which need not be the target's logicalId. It only serves as a fallback for
// targets that carry no known identifier.
const findTarget = (
	resources: ReadonlyArray<AlchemyResourceState>,
	sid: string,
	detail: AlchemyBindingDetail,
): Option.Option<AlchemyResourceState> =>
	Array.findFirst(resources, resource => isIdentifiedBy(resource, detail)).pipe(
		Option.orElse(() => Array.findFirst(resources, resource => resource.logicalId === sid)),
	)

export const extractGraph = (resources: ReadonlyArray<AlchemyResourceState>): Graph => {
	const nodes = resources.map(resource => ({
		id: resource.logicalId,
		resourceType: resource.resourceType,
	}))

	const edges = resources.flatMap(resource =>
		resource.bindings.flatMap(binding =>
			binding.data.bindings.flatMap(detail =>
				Option.match(findTarget(resources, binding.sid, detail), {
					onNone: () => [],
					onSome: target => [
						{ from: resource.logicalId, to: target.logicalId, bindingType: detail.type },
					],
				}),
			),
		),
	)

	const servingIds = resources
		.filter(resource => resource.props?.assets !== undefined)
		.map(resource => resource.logicalId)

	return appendAssets({ nodes, edges }, servingIds)
}
