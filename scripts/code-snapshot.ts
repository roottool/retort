import { resolve } from 'node:path'

import { upstreamAny } from 'alchemy/Output'
import type { CompiledStack } from 'alchemy/Stack'
import { Effect, Schema as S } from 'effect'

import { buildSnapshot } from './build-snapshot'
import { EvaluatedResource, stackGraph } from './stack-graph'

const DEFAULT_STACK_MODULE = 'alchemy.run.ts'
const EVAL_STACK_MODULE: string = 'alchemy/EvalStack'
const STAGE = 'snapshot'

export const SNAPSHOT_PATH = 'infra.snapshot.json'

// NOTE: `evalStack`'s own type still requires services that `Alchemy.Stack`
// provides to itself at run time, so it is loaded behind this narrower type.
type EvaluateStack = <A>(
	stack: Effect.Effect<unknown>,
	inspect: (compiled: CompiledStack) => Effect.Effect<A>,
	options: Readonly<{ stage: string }>,
) => Effect.Effect<A, unknown>

const EvalStackModule = S.Struct({
	evalStack: S.declare((value): value is EvaluateStack => typeof value === 'function'),
})

const StackModule = S.Struct({
	default: S.declare((value): value is Effect.Effect<unknown> => Effect.isEffect(value)),
})

// NOTE: neither specifier below is a literal, so `tsc` does not pull the
// stack's provider types into this project.
const load = async (specifier: string): Promise<unknown> => import(specifier)

export const readCodeSnapshot = async (stackModule = DEFAULT_STACK_MODULE) => {
	const { evalStack } = S.decodeUnknownSync(EvalStackModule)(await load(EVAL_STACK_MODULE))
	const { default: stack } = S.decodeUnknownSync(StackModule)(await load(resolve(stackModule)))
	const evaluated = await Effect.runPromise(
		evalStack(
			stack,
			compiled =>
				Effect.sync(() =>
					Object.entries(compiled.resources).map(([fqn, resource]) => ({
						fqn,
						logicalId: resource.LogicalId,
						resourceType: resource.Type,
						servesAssets: resource.Props?.assets !== undefined,
						upstream: Object.keys(upstreamAny(compiled.bindings[fqn] ?? [])),
					})),
				),
			{ stage: STAGE },
		),
	)

	return buildSnapshot(stackGraph(S.decodeUnknownSync(S.Array(EvaluatedResource))(evaluated)))
}
