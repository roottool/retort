import { Effect } from 'effect'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { describe, test } from 'vitest'

import { App, initialModel } from './main'

const nodeWithId = (id: string) => Locator.attr('id', id)

describe('scene', () => {
	test('renders every resource and its binding types', () =>
		Effect.gen(function* () {
			const scene = yield* HtmlScene.make(App, {})
			scene.given(initialModel)

			const labels = [
				'Api',
				'Auth',
				'Sessions',
				'Db',
				'Viewer',
				'Cloudflare.Worker',
				'Cloudflare.KV.Namespace',
				'Cloudflare.D1Database',
				'Cloudflare.Workers.Assets',
				'kv_namespace',
				'd1',
				'service',
				'assets',
			]
			for (const label of labels) {
				scene.expect(Locator.text(label)).toExist()
			}
		}).pipe(Effect.scoped, Effect.runPromise))

	test('clicking a node shows its details', () =>
		Effect.gen(function* () {
			const scene = yield* HtmlScene.make(App, {})

			scene
				.given(initialModel)
				.expect(Locator.text('Click a node to see its details'))
				.toExist()
				.click(nodeWithId('Sessions'))
				.expect(Locator.text('Selected: Sessions (Cloudflare.KV.Namespace)'))
				.toExist()
		}).pipe(Effect.scoped, Effect.runPromise))

	test('clicking a node highlights its neighbors and dims the rest', () =>
		Effect.gen(function* () {
			const scene = yield* HtmlScene.make(App, {})

			// Auth only connects to Api and Db directly; Sessions and Viewer are
			// reachable from Api but not from Auth, so they stay dimmed.
			scene
				.given(initialModel)
				.click(nodeWithId('Auth'))
				.expect(nodeWithId('Api'))
				.toHaveAttribute('class', /(^| )node-neighbor( |$)/)
				.expect(nodeWithId('Db'))
				.toHaveAttribute('class', /(^| )node-neighbor( |$)/)
				.expect(nodeWithId('Sessions'))
				.toHaveAttributes({ class: 'cursor-pointer', opacity: '0.35' })
				.expect(nodeWithId('Viewer'))
				.toHaveAttribute('opacity', '0.35')
		}).pipe(Effect.scoped, Effect.runPromise))
})
