import { describe, expect, test } from 'vitest'

import { dummyGraph } from './dummyGraph'
import { layoutGraph } from './layout'

describe('layoutGraph', () => {
	test('reserves a free row for an edge that skips a column', () => {
		const { nodes, waypoints } = layoutGraph(dummyGraph)
		const [waypoint, ...rest] = waypoints.get('Api->Db') ?? []
		const auth = nodes.find(node => node.id === 'Auth')

		expect(rest).toEqual([])
		expect(waypoint?.x).toBe(auth?.x)
		expect(nodes.filter(node => node.x === waypoint?.x).map(node => node.y)).not.toContain(
			waypoint?.y,
		)
	})

	test('positions only real resources and gives direct edges no waypoint', () => {
		const { nodes, waypoints } = layoutGraph(dummyGraph)

		expect(nodes.map(node => node.id).toSorted()).toEqual([
			'Api',
			'Auth',
			'Db',
			'Sessions',
			'Viewer',
		])
		expect(waypoints.get('Api->Sessions')).toEqual([])
	})

	test('still terminates on a cycle', () => {
		const { nodes } = layoutGraph({
			nodes: [
				{ id: 'A', resourceType: 'x' },
				{ id: 'B', resourceType: 'x' },
			],
			edges: [
				{ from: 'A', to: 'B', bindingType: 'service' },
				{ from: 'B', to: 'A', bindingType: 'service' },
			],
		})

		expect(nodes).toHaveLength(2)
	})
})
