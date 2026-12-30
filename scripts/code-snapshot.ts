import { resolve } from 'node:path'

import * as Alchemist from 'alchemy/Alchemist'
import { upstreamAny } from 'alchemy/Output'
import type { CompiledStack } from 'alchemy/Stack'
import { Stage } from 'alchemy/Stage'
import { Effect, Schema as S, type Scope } from 'effect'

import { buildSnapshot } from './build-snapshot'
import { EvaluatedResource, stackGraph } from './stack-graph'

const DEFAULT_STACK_MODULE = 'alchemy.run.ts'
const STAGE = 'snapshot'

export const SNAPSHOT_PATH = 'infra.snapshot.json'

type StackProgram = Effect.Effect<CompiledStack, unknown, Alchemist.Services | Stage | Scope.Scope>

const StackModule = S.Struct({
	default: S.declare((value): value is StackProgram => Effect.isEffect(value)),
})

// NOTE: the specifier is not a literal, so `tsc` does not pull the stack's
// provider types into this project.
const load = async (specifier: string): Promise<unknown> => import(specifier)

export const readCodeSnapshot = async (stackModule = DEFAULT_STACK_MODULE) => {
	const { default: stack } = S.decodeUnknownSync(StackModule)(await load(resolve(stackModule)))
	const evaluated = await Effect.runPromise(
		stack.pipe(
			Effect.map(compiled =>
				Object.entries(compiled.resources).map(([fqn, resource]) => ({
					fqn,
					logicalId: resource.LogicalId,
					resourceType: resource.Type,
					servesAssets: resource.Props?.assets !== undefined,
					upstream: Object.keys(upstreamAny(compiled.bindings[fqn] ?? [])),
				})),
			),
			Effect.provideService(Stage, STAGE),
			Effect.provide(Alchemist.layer()),
			Effect.scoped,
		),
	)

	return buildSnapshot(stackGraph(S.decodeUnknownSync(S.Array(EvaluatedResource))(evaluated)))
}
