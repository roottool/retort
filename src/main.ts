import { Option, Schema as S, pipe } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { dummyGraph } from './dummyGraph'
import { Message } from './message'
import { Graph } from './schema'
import { view } from './view'

// MODEL

export const Model = S.Struct({
	graph: Graph,
	selectedNodeId: S.Option(S.String),
})
export type Model = typeof Model.Type

// INIT

const makeInitialModel = (graph: Graph): Model =>
	Model.make({ graph, selectedNodeId: Option.none() })

// So tests (story/scene) always run deterministically against dummy data,
// this is a fixed value that doesn't depend on whether graph.generated.json
// exists.
export const initialModel = makeInitialModel(dummyGraph)

// If the output of `bun run parse-alchemy` (see scripts/parse-alchemy.ts)
// exists, use it at runtime; otherwise fall back to dummy data.
// import.meta.glob doesn't fail the build even when the file is missing, so
// the app still works right after a clone, before `.alchemy/deploy` has run.
const generatedGraphModules = import.meta.glob<{ default: unknown }>('./graph.generated.json', {
	eager: true,
})

const resolveGraph = (): Graph =>
	pipe(
		Option.fromNullishOr(generatedGraphModules['./graph.generated.json']),
		Option.map(generatedModule => generatedModule.default),
		Option.flatMap(data => S.decodeUnknownOption(Graph)(data)),
		Option.getOrElse(() => dummyGraph),
	)

// APP

export const App = Html.component({
	name: 'App',
	model: Model,
	message: Message,
}).make({
	init: () => makeInitialModel(resolveGraph()),
	update: {
		ClickedNode: ($, { id }) => $.evolve({ selectedNodeId: Option.some(id) }),
	},
	head: () => [Head.title('retort — the infra serving this page')],
	view,
})
