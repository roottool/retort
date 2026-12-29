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

	test.each([
		['bucketName', 'bucketName'],
		['databaseId', 'databaseId'],
		['id', 'hyperdriveId'],
		['indexName', 'indexName'],
		['namespaceId', 'namespaceId'],
		['queueName', 'queueName'],
		['service', 'workerName'],
		['workflowName', 'workflowName'],
	])('finds the target by %s when the binding has another name', (field, attribute) => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [{ sid: 'RENAMED', data: { bindings: [{ type: 'example', [field]: 'fake-2' }] } }],
		})
		const target = (logicalId: string, identifier: string) =>
			decodeResource({
				logicalId,
				resourceType: 'Example.Store',
				attr: { [attribute]: identifier },
				bindings: [],
			})

		expect(
			extractGraph([app, target('First', 'fake-1'), target('Second', 'fake-2')]).edges,
		).toEqual([{ from: 'App', to: 'Second', bindingType: 'example' }])
	})

	test('prefers the identified target over a resource that shares the binding name', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [{ sid: 'Store', data: { bindings: [{ type: 'd1', databaseId: 'fake-id' }] } }],
		})
		const other = decodeResource({
			logicalId: 'Other',
			resourceType: 'Example.Store',
			attr: { databaseId: 'fake-id' },
			bindings: [],
		})

		expect(extractGraph([app, store, other]).edges).toEqual([
			{ from: 'App', to: 'Other', bindingType: 'd1' },
		])
	})

	test('has no edge for a binding that points at no resource', () => {
		const app = decodeResource({
			logicalId: 'App',
			resourceType: 'Example.Worker',
			bindings: [{ sid: 'GREETING', data: { bindings: [{ type: 'plain_text', text: 'hi' }] } }],
		})

		expect(extractGraph([app, store]).edges).toEqual([])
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
