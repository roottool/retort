import { Array, Schema as S } from 'effect'

import { appendAssets } from '../src/extractGraph'
import type { Graph } from '../src/schema'

export const EvaluatedResource = S.Struct({
	fqn: S.String,
	logicalId: S.String,
	resourceType: S.String,
	servesAssets: S.Boolean,
	upstream: S.Array(S.String),
})
export type EvaluatedResource = typeof EvaluatedResource.Type

export const stackGraph = (resources: ReadonlyArray<EvaluatedResource>): Graph => {
	const logicalIds = new Map(resources.map(({ fqn, logicalId }) => [fqn, logicalId]))

	return appendAssets(
		{
			nodes: Array.map(resources, ({ logicalId, resourceType }) => ({
				id: logicalId,
				resourceType,
			})),
			edges: Array.flatMap(resources, ({ logicalId, upstream }) =>
				Array.map(upstream, fqn => ({
					from: logicalId,
					to: logicalIds.get(fqn) ?? fqn,
					bindingType: 'binding',
				})),
			),
		},
		resources.filter(resource => resource.servesAssets).map(resource => resource.logicalId),
	)
}
