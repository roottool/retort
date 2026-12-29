import { Schema as S } from 'effect'
import { describe, expect, test } from 'vitest'

import { AlchemyResourceState, extractGraph } from './extractGraph'

const decodeResource = S.decodeUnknownSync(AlchemyResourceState)

const store = decodeResource({
	logicalId: 'Store',
	resourceType: 'Example.Store',
	bindings: [],
})

describe('extractGraph', () => {
	test('turns a binding into an edge from the binding resource to its target', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [{ sid: 'Store', data: { bindings: [{ type: 'example_store' }] } }],
		})

		expect(extractGraph([app, store])).toEqual({
			nodes: [
				{ id: 'App', resourceType: 'Example.Worker' },
				{ id: 'Store', resourceType: 'Example.Store' },
			],
			edges: [{ from: 'App', to: 'Store', bindingType: 'example_store' }],
		})
	})

	test('emits one edge per detail of a binding, in order', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [{ sid: 'Store', data: { bindings: [{ type: 'read' }, { type: 'write' }] } }],
		})

		expect(extractGraph([app, store]).edges).toEqual([
			{ from: 'App', to: 'Store', bindingType: 'read' },
			{ from: 'App', to: 'Store', bindingType: 'write' },
		])
	})

	test('adds a Viewer node and an edge to it for a resource with props.assets', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [],
			props: { assets: './example-dist' },
		})

		expect(extractGraph([app])).toEqual({
			nodes: [
				{ id: 'App', resourceType: 'Example.Worker' },
				{ id: 'Viewer', resourceType: 'Cloudflare.Workers.Assets' },
			],
			edges: [{ from: 'App', to: 'Viewer', bindingType: 'assets' }],
		})
	})

	test('adds no Viewer node when props carries no assets', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [],
			props: {},
		})

		expect(extractGraph([app])).toEqual({
			nodes: [{ id: 'App', resourceType: 'Example.Worker' }],
			edges: [],
		})
	})

	test('keeps account IDs and other unrelated fields out of the graph', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			accountId: 'fake-account-id',
			attr: { accountId: 'fake-account-id' },
			props: { accountId: 'fake-account-id' },
			bindings: [
				{
					sid: 'Store',
					accountId: 'fake-account-id',
					data: { bindings: [{ type: 'example_store', id: 'fake-store-id' }] },
				},
			],
		})

		expect(extractGraph([app, store])).toStrictEqual({
			nodes: [
				{ id: 'App', resourceType: 'Example.Worker' },
				{ id: 'Store', resourceType: 'Example.Store' },
			],
			edges: [{ from: 'App', to: 'Store', bindingType: 'example_store' }],
		})
	})
})
