import * as Alchemy from 'alchemy'
import * as Provider from 'alchemy/Provider'
import * as State from 'alchemy/State'
import * as Effect from 'effect/Effect'

interface Thing extends Alchemy.Resource<
	'Test.Thing',
	{ assets?: string },
	{},
	{ target: unknown }
> {}

const Thing = Alchemy.Resource<Thing>('Test.Thing')

const provider = Provider.succeed(Thing, {
	list: () => Effect.succeed([]),
	reconcile: () => Effect.succeed({}),
	delete: () => Effect.void,
})

export default Alchemy.Stack(
	'Fixture',
	{ providers: provider, state: State.localState() },
	Effect.gen(function* () {
		const store = yield* Thing('Store', {})
		const queue = yield* Thing('Queue', {})
		const api = yield* Thing('Api', { assets: './dist' })
		yield* api.bind('STORE_UNDER_ANOTHER_NAME', { target: store })
		yield* api.bind('STORE_AGAIN', { target: store })
		yield* api.bind('QUEUE', { target: queue })
		yield* api.bind('PLAIN_VALUE', { target: 'not a resource' })
		return {}
	}),
)
