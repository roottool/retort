import { Effect, Option } from 'effect'
import { Story } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { App, initialModel } from './main'
import { Message } from './message'

describe('update', () => {
	test('clicking a node selects it and emits no command', () =>
		Effect.gen(function* () {
			const story = yield* Story.make(App, {})

			story.given(initialModel).send(Message.ClickedNode({ id: 'Sessions' }))

			expect(story.pending).toEqual([])
			expect(story.model.selectedNodeId).toEqual(Option.some('Sessions'))
		}).pipe(Effect.scoped, Effect.runPromise))

	test('clicking another node replaces the previous selection', () =>
		Effect.gen(function* () {
			const story = yield* Story.make(App, {})

			story
				.given(initialModel)
				.send(Message.ClickedNode({ id: 'Sessions' }))
				.send(Message.ClickedNode({ id: 'Api' }))

			expect(story.model.selectedNodeId).toEqual(Option.some('Api'))
		}).pipe(Effect.scoped, Effect.runPromise))
})
