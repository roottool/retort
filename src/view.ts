import { Array, Option, pipe } from 'effect'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { edgeKey, layoutGraph } from './layout'
import type { GraphLayout, NodePosition } from './layout'
import type { Model } from './main'
import { Message } from './message'
import type { Graph, GraphEdge, GraphNode } from './schema'

// VIEW

const NODE_WIDTH = 180
const NODE_HEIGHT = 64
const CANVAS_PADDING = 40

// Each resource type gets a two-stop gradient (light top, saturated bottom)
// so the node body reads as liquid settled in a flask rather than a flat
// rectangle. Defined once in <defs> and referenced by id from every node of
// that type.
type FlaskPalette = { readonly gradientId: string; readonly top: string; readonly bottom: string }

const flaskPaletteFor = (resourceType: string): FlaskPalette => {
	// 'Cloudflare.Workers.Assets' also contains 'Worker', so this check must
	// come first.
	if (resourceType.includes('Assets'))
		return { gradientId: 'flask-amber', top: '#fbbf24', bottom: '#b45309' }
	if (resourceType.includes('D1'))
		return { gradientId: 'flask-violet', top: '#c4b5fd', bottom: '#6d28d9' }
	if (resourceType.includes('KV'))
		return { gradientId: 'flask-blue', top: '#93c5fd', bottom: '#1d4ed8' }
	if (resourceType.includes('Worker'))
		return { gradientId: 'flask-green', top: '#86efac', bottom: '#15803d' }
	return { gradientId: 'flask-slate', top: '#cbd5e1', bottom: '#475569' }
}

const FLASK_PALETTES: ReadonlyArray<FlaskPalette> = [
	flaskPaletteFor('Assets'),
	flaskPaletteFor('D1'),
	flaskPaletteFor('KV'),
	flaskPaletteFor('Worker'),
	flaskPaletteFor(''),
]

// Highlight state for a node/edge relative to the current selection: the
// selected node itself, a node/edge directly connected to it, or everything
// else (dimmed so the connection stands out).
type NodeHighlight = 'selected' | 'neighbor' | 'dimmed' | 'normal'
type EdgeHighlight = 'touching' | 'dimmed' | 'normal'

const neighborsOf = (edges: ReadonlyArray<GraphEdge>, id: string): ReadonlySet<string> => {
	const neighbors = new Set<string>()
	for (const edge of edges) {
		if (edge.from === id) neighbors.add(edge.to)
		if (edge.to === id) neighbors.add(edge.from)
	}
	return neighbors
}

const nodeHighlightOf = (
	selectedNodeId: Option.Option<string>,
	neighbors: ReadonlySet<string>,
	nodeId: string,
): NodeHighlight =>
	pipe(
		selectedNodeId,
		Option.match({
			onNone: () => 'normal' as const,
			onSome: selectedId => {
				if (nodeId === selectedId) return 'selected' as const
				if (neighbors.has(nodeId)) return 'neighbor' as const
				return 'dimmed' as const
			},
		}),
	)

const edgeHighlightOf = (selectedNodeId: Option.Option<string>, edge: GraphEdge): EdgeHighlight =>
	pipe(
		selectedNodeId,
		Option.match({
			onNone: () => 'normal' as const,
			onSome: selectedId =>
				edge.from === selectedId || edge.to === selectedId
					? ('touching' as const)
					: ('dimmed' as const),
		}),
	)

const NODE_STROKE: Record<NodeHighlight, string> = {
	selected: '#1e293b',
	neighbor: '#f59e0b',
	dimmed: 'none',
	normal: 'none',
}

const NODE_OPACITY: Record<NodeHighlight, string> = {
	selected: '1',
	neighbor: '1',
	dimmed: '0.35',
	normal: '1',
}

const EDGE_STROKE: Record<EdgeHighlight, string> = {
	touching: '#f59e0b',
	dimmed: '#94a3b8',
	normal: '#94a3b8',
}

const EDGE_WIDTH: Record<EdgeHighlight, string> = {
	touching: '3',
	dimmed: '2',
	normal: '2',
}

const EDGE_OPACITY: Record<EdgeHighlight, string> = {
	touching: '1',
	dimmed: '0.25',
	normal: '1',
}

const EDGE_MARKER: Record<EdgeHighlight, string> = {
	touching: 'url(#edge-arrowhead-highlight)',
	dimmed: 'url(#edge-arrowhead)',
	normal: 'url(#edge-arrowhead)',
}

// A touching edge gets a brighter, faster-moving droplet to read as "actively
// flowing"; everything else gets a slower, dimmer one so the canvas still
// feels alive at rest without competing for attention.
const BUBBLE_RADIUS: Record<EdgeHighlight, string> = {
	touching: '4',
	dimmed: '2.5',
	normal: '2.5',
}

const BUBBLE_DURATION: Record<EdgeHighlight, string> = {
	touching: '1.2s',
	dimmed: '2.6s',
	normal: '2.6s',
}

// Deterministic (no Math.random) so the same graph always renders the same
// way. Only used to desynchronize droplets across edges, not for anything
// that needs to be cryptographically distributed.
const hashString = (value: string): number => {
	let hash = 0
	for (let index = 0; index < value.length; index++) {
		hash = (hash * 31 + value.charCodeAt(index)) | 0
	}
	return Math.abs(hash)
}

// A negative `begin` starts the animation as if it had already been running
// for that long, which is how SVG SMIL staggers otherwise-identical loops.
const bubbleBeginOffset = (edge: GraphEdge, duration: string): string => {
	const durationSeconds = Number.parseFloat(duration)
	const offset = (hashString(`${edge.from}->${edge.to}`) % 100) / 100
	return `-${(offset * durationSeconds).toFixed(2)}s`
}

const findPosition = (
	positions: ReadonlyArray<NodePosition>,
	id: string,
): Option.Option<NodePosition> => Array.findFirst(positions, position => position.id === id)

type PortOffsets = { readonly fromOffset: number; readonly toOffset: number }

// How far apart two ports can be pushed, as a fraction of the node's height.
const PORT_SPREAD = NODE_HEIGHT * 0.6

// When several edges share a source (or target) node, connecting them all
// through that node's center makes lines that leave at nearly the same angle
// overlap almost entirely near the shared endpoint (e.g. Api -> Sessions and
// Api -> Db). Spreading each node's edges along its right/left edge —
// ordered by where each edge goes next — keeps them visually distinct.
const buildPortOffsets = (
	graph: Graph,
	{ nodes: positions, waypoints }: GraphLayout,
): ReadonlyMap<string, PortOffsets> => {
	const yOf = (id: string): number =>
		pipe(
			findPosition(positions, id),
			Option.map(position => position.y),
			Option.getOrElse(() => 0),
		)

	const nextYOf = (edge: GraphEdge): number =>
		waypoints.get(edgeKey(edge))?.at(0)?.y ?? yOf(edge.to)
	const previousYOf = (edge: GraphEdge): number =>
		waypoints.get(edgeKey(edge))?.at(-1)?.y ?? yOf(edge.from)

	const spreadOffsets = (
		group: ReadonlyArray<GraphEdge>,
		otherYOf: (edge: GraphEdge) => number,
	): ReadonlyArray<readonly [string, number]> =>
		[...group]
			.sort((a, b) => otherYOf(a) - otherYOf(b))
			.map((edge, index, sorted) => [
				edgeKey(edge),
				sorted.length === 1 ? 0 : (index / (sorted.length - 1) - 0.5) * PORT_SPREAD,
			])

	const byFrom = Array.groupBy(graph.edges, edge => edge.from)
	const byTo = Array.groupBy(graph.edges, edge => edge.to)

	const fromOffsets = new Map(Object.values(byFrom).flatMap(group => spreadOffsets(group, nextYOf)))
	const toOffsets = new Map(Object.values(byTo).flatMap(group => spreadOffsets(group, previousYOf)))

	return new Map(
		graph.edges.map(edge => [
			edgeKey(edge),
			{
				fromOffset: fromOffsets.get(edgeKey(edge)) ?? 0,
				toOffset: toOffsets.get(edgeKey(edge)) ?? 0,
			},
		]),
	)
}

type Point = { readonly x: number; readonly y: number }

type EdgeRoute = { readonly points: ReadonlyArray<Point>; readonly label: Point }

// The layered layout always places an edge's source in an earlier column
// than its target (see layout.ts's assignLayers), so the connection always
// runs from the source's right edge to the target's left edge — offset by
// that edge's assigned port so edges sharing a node fan out instead of
// converging on the same point. In each column the edge skips, it crosses
// level through the row the layout reserved for it.
const routeEdge = (
	fromPosition: NodePosition,
	toPosition: NodePosition,
	offsets: PortOffsets,
	waypoints: ReadonlyArray<NodePosition>,
): EdgeRoute => {
	const from = {
		x: fromPosition.x + NODE_WIDTH,
		y: fromPosition.y + NODE_HEIGHT / 2 + offsets.fromOffset,
	}
	const to = {
		x: toPosition.x,
		y: toPosition.y + NODE_HEIGHT / 2 + offsets.toOffset,
	}

	return {
		points: [
			from,
			...Array.flatMap(waypoints, ({ x, y }) => [
				{ x, y: y + NODE_HEIGHT / 2 },
				{ x: x + NODE_WIDTH, y: y + NODE_HEIGHT / 2 },
			]),
			to,
		],
		label: Option.match(Array.head(waypoints), {
			onNone: () => ({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }),
			onSome: ({ x, y }) => ({ x: x + NODE_WIDTH / 2, y: y + NODE_HEIGHT / 2 }),
		}),
	}
}

const pathThrough = (points: ReadonlyArray<Point>): string =>
	`M ${Array.map(points, ({ x, y }) => `${x} ${y}`).join(' L ')}`

const nodeView = (
	h: Html.H<Message>,
	node: GraphNode,
	position: NodePosition,
	highlight: NodeHighlight,
): View.Content<Message> =>
	h.g
		.id(node.id)
		.class('cursor-pointer', highlight === 'neighbor' && 'node-neighbor')
		.attrs({
			transform: `translate(${position.x}, ${position.y})`,
			opacity: NODE_OPACITY[highlight],
		})
		.on('click', Message.ClickedNode({ id: node.id }))
		.children(
			// Neck: a flask reads as a flask because of the narrow neck sitting
			// on a wider body, so these three shapes (stopper, neck, body) go
			// from top to bottom before any text or highlight is drawn.
			h.rect.attrs({
				x: String(NODE_WIDTH / 2 - 16),
				y: '-20',
				width: '32',
				height: '8',
				rx: '3',
				fill: '#78350f',
			}),
			h.rect.attrs({
				x: String(NODE_WIDTH / 2 - 12),
				y: '-16',
				width: '24',
				height: '20',
				fill: `url(#${flaskPaletteFor(node.resourceType).gradientId})`,
			}),
			h.rect.attrs({
				width: String(NODE_WIDTH),
				height: String(NODE_HEIGHT),
				rx: '20',
				fill: `url(#${flaskPaletteFor(node.resourceType).gradientId})`,
				stroke: NODE_STROKE[highlight],
				'stroke-width': '3',
			}),
			// Glass highlight: a soft white ellipse near the top-left suggests a
			// curved, reflective surface rather than a flat fill.
			h.ellipse.attrs({ cx: '54', cy: '16', rx: '26', ry: '10', fill: 'white', opacity: '0.3' }),
			h.svgText
				.attrs({
					x: String(NODE_WIDTH / 2),
					y: '26',
					'text-anchor': 'middle',
					fill: 'white',
					'font-size': '14',
					'font-weight': '700',
				})
				.children(node.id),
			h.svgText
				.attrs({
					x: String(NODE_WIDTH / 2),
					y: '44',
					'text-anchor': 'middle',
					fill: 'white',
					'font-size': '11',
				})
				.children(node.resourceType),
		)

const edgeView = (
	h: Html.H<Message>,
	edge: GraphEdge,
	{ points }: EdgeRoute,
	highlight: EdgeHighlight,
): View.Content<Message> =>
	h.g
		.class(highlight === 'touching' && 'edge-highlighted')
		.attrs({ opacity: EDGE_OPACITY[highlight] })
		.children(
			h.path.attrs({
				d: pathThrough(points),
				fill: 'none',
				stroke: EDGE_STROKE[highlight],
				'stroke-width': EDGE_WIDTH[highlight],
				'stroke-linejoin': 'round',
				'marker-end': EDGE_MARKER[highlight],
			}),
			// A droplet riding the edge like liquid moving through tubing
			// between two flasks — the piece that sells "distillation" rather
			// than "dependency graph".
			h.circle.attrs({ r: BUBBLE_RADIUS[highlight], fill: EDGE_STROKE[highlight] }).children(
				h.el('animateMotion').attrs({
					path: pathThrough(points),
					dur: BUBBLE_DURATION[highlight],
					begin: bubbleBeginOffset(edge, BUBBLE_DURATION[highlight]),
					repeatCount: 'indefinite',
				}),
			),
		)

// Drawn after every edge, on a white outline that interrupts the line beneath,
// so no line strikes through a label and each label sits on its own edge.
const edgeLabelView = (
	h: Html.H<Message>,
	edge: GraphEdge,
	{ label }: EdgeRoute,
	highlight: EdgeHighlight,
): View.Content<Message> =>
	h.svgText
		.attrs({
			x: String(label.x),
			y: String(label.y),
			'text-anchor': 'middle',
			'dominant-baseline': 'central',
			'font-size': '10',
			fill: '#475569',
			'fill-opacity': EDGE_OPACITY[highlight],
			stroke: 'white',
			'stroke-width': '6',
			'stroke-linejoin': 'round',
			'paint-order': 'stroke',
		})
		.children(edge.bindingType)

const svgWidth = (positions: ReadonlyArray<NodePosition>): number =>
	Math.max(NODE_WIDTH, ...Array.map(positions, position => position.x + NODE_WIDTH)) +
	CANVAS_PADDING * 2

const svgHeight = (positions: ReadonlyArray<NodePosition>): number =>
	Math.max(NODE_HEIGHT, ...Array.map(positions, position => position.y + NODE_HEIGHT)) +
	CANVAS_PADDING * 2

const selectedDetailView = (h: Html.H<Message>, model: Model): View.Content<Message> =>
	pipe(
		model.selectedNodeId,
		Option.flatMap(id => Array.findFirst(model.graph.nodes, node => node.id === id)),
		Option.match({
			onNone: () => h.p.class('text-sm text-stone-500').children('Click a node to see its details'),
			onSome: node =>
				h.p.class('text-sm text-stone-900').children(`Selected: ${node.id} (${node.resourceType})`),
		}),
	)

const flaskGradientView = (h: Html.H<Message>, palette: FlaskPalette): View.Content<Message> =>
	h.linearGradient
		.id(palette.gradientId)
		.attrs({ x1: '0', y1: '0', x2: '0', y2: '1' })
		.children(
			h.stop.attrs({ offset: '0', 'stop-color': palette.top }),
			h.stop.attrs({ offset: '1', 'stop-color': palette.bottom }),
		)

const arrowheadView = (h: Html.H<Message>, id: string, fill: string): View.Content<Message> =>
	h.marker
		.id(id)
		.attrs({
			viewBox: '0 0 10 10',
			refX: '9',
			refY: '5',
			markerWidth: '7',
			markerHeight: '7',
			orient: 'auto-start-reverse',
		})
		.children(h.path.attrs({ d: 'M 0 0 L 10 5 L 0 10 z', fill }))

export const view = (h: Html.H<Message>, model: Model) => {
	const layout = layoutGraph(model.graph)
	const positions = layout.nodes
	const width = svgWidth(positions)
	const height = svgHeight(positions)
	const portOffsets = buildPortOffsets(model.graph, layout)
	const routedEdges = Array.flatMap(model.graph.edges, edge =>
		Option.match(
			Option.all([findPosition(positions, edge.from), findPosition(positions, edge.to)]),
			{
				onNone: () => [],
				onSome: ([from, to]) => [
					{
						edge,
						route: routeEdge(
							from,
							to,
							portOffsets.get(edgeKey(edge)) ?? { fromOffset: 0, toOffset: 0 },
							layout.waypoints.get(edgeKey(edge)) ?? [],
						),
						highlight: edgeHighlightOf(model.selectedNodeId, edge),
					},
				],
			},
		),
	)
	const neighbors = pipe(
		model.selectedNodeId,
		Option.map(id => neighborsOf(model.graph.edges, id)),
		Option.getOrElse((): ReadonlySet<string> => new Set()),
	)

	return h.div.class('min-h-screen bg-stone-100 p-8 text-stone-900').children(
		h.h1.class('mb-1 font-serif text-2xl').children('The infra serving this page'),
		h.p
			.class('mb-4 text-sm text-stone-500')
			.children(
				"You're looking at a live diagram of the infrastructure that's rendering it right now",
			),
		h.svg
			.class('border border-stone-300 bg-white')
			.attrs({
				viewBox: `0 0 ${width} ${height}`,
				width: String(width),
				height: String(height),
			})
			.children(
				h.defs.children(
					Array.map(FLASK_PALETTES, palette => flaskGradientView(h, palette)),
					arrowheadView(h, 'edge-arrowhead', '#94a3b8'),
					arrowheadView(h, 'edge-arrowhead-highlight', '#f59e0b'),
				),
				h.g.attrs({ transform: `translate(${CANVAS_PADDING}, ${CANVAS_PADDING})` }).children(
					Array.map(routedEdges, ({ edge, route, highlight }) =>
						edgeView(h, edge, route, highlight),
					),
					Array.map(routedEdges, ({ edge, route, highlight }) =>
						edgeLabelView(h, edge, route, highlight),
					),
					Array.map(model.graph.nodes, node =>
						pipe(
							findPosition(positions, node.id),
							Option.map(position =>
								nodeView(
									h,
									node,
									position,
									nodeHighlightOf(model.selectedNodeId, neighbors, node.id),
								),
							),
							Option.getOrElse(() => false as const),
						),
					),
				),
			),
		h.div.class('mt-4').children(selectedDetailView(h, model)),
	)
}
