/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
	ArchWallInput,
	MiteredLayerPolygon,
	MiteredWallSegment,
	Point2D,
	WallLayerSpec,
	WallNode,
	WallSegment,
	WallTypeSpec,
} from './types.js';

const EPS = 1e-6;
/** Tolerance for welding coincident wall endpoints into a single topology node [mm]. */
export const NODE_WELD_MM = 2.0;
/** Maximum miter extension ratio relative to half wall thickness before beveling acute corners. */
const MAX_MITER_RATIO = 3.5;

export function dist2D(a: Point2D, b: Point2D): number {
	return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function add2D(a: Point2D, b: Point2D): Point2D {
	return [a[0] + b[0], a[1] + b[1]];
}

export function sub2D(a: Point2D, b: Point2D): Point2D {
	return [a[0] - b[0], a[1] - b[1]];
}

export function scale2D(v: Point2D, s: number): Point2D {
	return [v[0] * s, v[1] * s];
}

export function dot2D(a: Point2D, b: Point2D): number {
	return a[0] * b[0] + a[1] * b[1];
}

export function cross2D(a: Point2D, b: Point2D): number {
	return a[0] * b[1] - a[1] * b[0];
}

/** Intersects two infinite lines (p + t*r) and (q + u*s). Returns null if nearly parallel. */
export function intersectLines(p: Point2D, r: Point2D, q: Point2D, s: Point2D): Point2D | null {
	const denom = cross2D(r, s);
	if (Math.abs(denom) < 1e-5) {
		return null;
	}
	const t = cross2D(sub2D(q, p), s) / denom;
	return [p[0] + t * r[0], p[1] + t * r[1]];
}

/** Infers a visual/cleanup role for a wall layer when not explicitly set. */
export function inferLayerRole(layer: WallLayerSpec): 'core' | 'finish' | 'insulation' | 'cavity' {
	if (layer.role) {
		return layer.role;
	}
	const name = layer.material.toLowerCase();
	if (name.includes('plaster') || name.includes('gypsum') || name.includes('tile') || name.includes('paint') || name.includes('render') || name.includes('stucco') || name.includes('finish')) {
		return 'finish';
	}
	if (name.includes('insul') || name.includes('foam') || name.includes('wool')) {
		return 'insulation';
	}
	if (name.includes('air') || name.includes('cavity') || name.includes('gap')) {
		return 'cavity';
	}
	return 'core';
}

/** Total thickness of a wall type [mm], defaulting to 125 mm if empty. */
export function wallTypeThickness(type: WallTypeSpec | undefined): number {
	if (!type || !type.layers.length) {
		return 125;
	}
	const sum = type.layers.reduce((acc, l) => acc + Math.max(0, l.thickness), 0);
	return sum > EPS ? sum : 125;
}

/** Returns signed offsets [leftOffset, rightOffset] from the wall's location line [mm]. */
export function wallSideOffsets(type: WallTypeSpec | undefined): readonly [left: number, right: number] {
	const t = wallTypeThickness(type);
	switch (type?.locationLine) {
		case 'left': return [0, -t];
		case 'right': return [t, 0];
		default: return [t / 2, -t / 2];
	}
}

export interface WallTopologyGraph {
	readonly nodes: readonly WallNode[];
	readonly segments: readonly WallSegment[];
	readonly nodeMap: ReadonlyMap<string, WallNode>;
	/** Node ID -> segments incident to this node (either starting or ending there). */
	readonly adjacency: ReadonlyMap<string, readonly { readonly segment: WallSegment; readonly atStart: boolean }[]>;
}

/**
 * Builds a connected wall topology graph by welding wall vertices within `weldMm` into shared
 * `WallNode` junctions and producing normalized `WallSegment` records.
 */
export function buildWallGraph(
	walls: readonly ArchWallInput[],
	wallTypes: ReadonlyMap<string, WallTypeSpec>,
	weldMm: number = NODE_WELD_MM,
): WallTopologyGraph {
	const mutableNodes: { id: string; point: Point2D; refs: { wallId: string; vertexIndex: number }[] }[] = [];

	const getOrCreateNode = (pt: Point2D, wallId: string, vertexIndex: number): string => {
		for (const node of mutableNodes) {
			if (dist2D(node.point, pt) <= weldMm) {
				node.refs.push({ wallId, vertexIndex });
				return node.id;
			}
		}
		const id = `N${mutableNodes.length + 1}`;
		mutableNodes.push({ id, point: [pt[0], pt[1]], refs: [{ wallId, vertexIndex }] });
		return id;
	};

	const segments: WallSegment[] = [];
	const adjacency = new Map<string, { segment: WallSegment; atStart: boolean }[]>();
	const pushAdj = (nodeId: string, entry: { segment: WallSegment; atStart: boolean }) => {
		let list = adjacency.get(nodeId);
		if (!list) {
			list = [];
			adjacency.set(nodeId, list);
		}
		list.push(entry);
	};

	for (const wall of walls) {
		if (wall.path.length < 2) {
			continue;
		}
		const type = wallTypes.get(wall.type);
		const thickness = wallTypeThickness(type);
		const [leftOffset, rightOffset] = wallSideOffsets(type);
		const layers: WallLayerSpec[] = type?.layers.length
			? type.layers.map(l => ({ ...l, role: inferLayerRole(l) }))
			: [{ material: 'Masonry', thickness, role: 'core' }];

		const nodeIds = wall.path.map((pt, idx) => getOrCreateNode(pt, wall.id, idx));

		for (let i = 0; i < wall.path.length - 1; i++) {
			const startNodeId = nodeIds[i];
			const endNodeId = nodeIds[i + 1];
			const start = mutableNodes.find(n => n.id === startNodeId)!.point;
			const end = mutableNodes.find(n => n.id === endNodeId)!.point;
			const length = dist2D(start, end);
			if (length < EPS) {
				continue;
			}
			const dx = (end[0] - start[0]) / length;
			const dy = (end[1] - start[1]) / length;
			const seg: WallSegment = {
				id: `${wall.id}:${i}`,
				wallId: wall.id,
				segmentIndex: i,
				startNodeId,
				endNodeId,
				start,
				end,
				length,
				dir: [dx, dy],
				normal: [-dy, dx],
				thickness,
				leftOffset,
				rightOffset,
				layers,
			};
			segments.push(seg);
			pushAdj(startNodeId, { segment: seg, atStart: true });
			pushAdj(endNodeId, { segment: seg, atStart: false });
		}
	}

	const nodes: WallNode[] = mutableNodes;
	const nodeMap = new Map<string, WallNode>(nodes.map(n => [n.id, n]));
	return { nodes, segments, nodeMap, adjacency };
}

/**
 * Computes the offset point on one side of a segment at either its start or end node,
 * mitering cleanly against the adjacent incident segment in angular order (L/T/X junctions).
 */
function computeJunctionCorner(
	seg: WallSegment,
	atStart: boolean,
	sideOffset: number,
	isLeftSide: boolean,
	graph: WallTopologyGraph,
): Point2D {
	const nodeId = atStart ? seg.startNodeId : seg.endNodeId;
	const nodePt = atStart ? seg.start : seg.end;
	const fallback = add2D(nodePt, scale2D(seg.normal, sideOffset));

	const incident = graph.adjacency.get(nodeId);
	if (!incident || incident.length < 2) {
		return fallback;
	}

	// Outward direction of this segment leaving the node
	const outDir: Point2D = atStart ? seg.dir : [-seg.dir[0], -seg.dir[1]];
	const myAngle = Math.atan2(outDir[1], outDir[0]);

	// Sort all incident segments by outward angle CCW around the node
	const ordered = incident
		.map(entry => {
			const d: Point2D = entry.atStart ? entry.segment.dir : [-entry.segment.dir[0], -entry.segment.dir[1]];
			return { ...entry, outDir: d, angle: Math.atan2(d[1], d[0]) };
		})
		.sort((a, b) => a.angle - b.angle);

	const myIdx = ordered.findIndex(e => e.segment.id === seg.id && e.atStart === atStart);
	if (myIdx < 0) {
		return fallback;
	}

	// Determine which angular neighbor shares this side of our segment:
	// Leaving the node along `outDir`, the left side of `outDir` is CCW (+1), right side is CW (-1).
	// When `atStart` is true, segment's `normal` is left of `outDir`.
	// When `atStart` is false, `outDir = -seg.dir`, so segment's `normal` is RIGHT of `outDir`.
	const sideIsCCWOfOut = atStart ? isLeftSide : !isLeftSide;
	const neighborIdx = (myIdx + (sideIsCCWOfOut ? 1 : -1) + ordered.length) % ordered.length;
	const neighbor = ordered[neighborIdx];
	if (neighbor.segment.id === seg.id && neighbor.atStart === atStart) {
		return fallback;
	}

	// Skip collinear (180°) or near-collinear joins: keep clean perpendicular cap
	const angleDiff = Math.abs(Math.atan2(cross2D(outDir, neighbor.outDir), dot2D(outDir, neighbor.outDir)));
	if (angleDiff < 0.05 || Math.abs(angleDiff - Math.PI) < 0.05) {
		return fallback;
	}

	// Neighbor's matching side offset is on the opposite angular side of neighbor's outDir
	const neighborIsLeft = neighbor.atStart ? !sideIsCCWOfOut : sideIsCCWOfOut;
	const neighborSideOffset = neighborIsLeft ? neighbor.segment.leftOffset : neighbor.segment.rightOffset;

	const p1 = add2D(nodePt, scale2D(seg.normal, sideOffset));
	const p2 = add2D(nodePt, scale2D(neighbor.segment.normal, neighborSideOffset));
	const hit = intersectLines(p1, seg.dir, p2, neighbor.segment.dir);
	if (!hit) {
		return fallback;
	}

	// Guard against extreme miter spikes at razor-sharp angles
	const maxDist = Math.max(Math.abs(sideOffset), Math.abs(neighborSideOffset), 50) * MAX_MITER_RATIO;
	if (dist2D(nodePt, hit) > maxDist) {
		return fallback;
	}
	return hit;
}

/**
 * Checks if a free wall endpoint lands on the body of another wall segment (a T-junction where
 * the host wall was not split at a vertex) and trims/extends the endpoint cleanly to the host face.
 */
function resolveTJunctionCap(
	seg: WallSegment,
	atStart: boolean,
	sideOffset: number,
	graph: WallTopologyGraph,
): Point2D | null {
	const nodeId = atStart ? seg.startNodeId : seg.endNodeId;
	const incident = graph.adjacency.get(nodeId);
	if (incident && incident.length > 1) {
		return null;
	}
	const nodePt = atStart ? seg.start : seg.end;
	const sideOrigin = add2D(nodePt, scale2D(seg.normal, sideOffset));

	let bestHit: Point2D | null = null;
	let bestDist = Infinity;

	for (const other of graph.segments) {
		if (other.id === seg.id) {
			continue;
		}
		// Project nodePt onto `other`
		const rel = sub2D(nodePt, other.start);
		const along = dot2D(rel, other.dir);
		if (along < -other.thickness * 0.5 || along > other.length + other.thickness * 0.5) {
			continue;
		}
		const perp = dot2D(rel, other.normal);
		// Must be within host wall's thickness band (plus small tolerance)
		const hostTol = Math.max(other.thickness * 0.6, 15);
		if (perp < other.rightOffset - hostTol || perp > other.leftOffset + hostTol) {
			continue;
		}
		// Intersect our side line with the host wall's centerline (clean T-core join)
		const hit = intersectLines(sideOrigin, seg.dir, other.start, other.dir);
		if (!hit) {
			continue;
		}
		const d = dist2D(nodePt, hit);
		if (d < bestDist && d <= Math.max(other.thickness, seg.thickness) * MAX_MITER_RATIO) {
			bestDist = d;
			bestHit = hit;
		}
	}
	return bestHit;
}

/**
 * Computes full 2D mitered plan geometry (overall outline + individual multi-layer polygons)
 * for every wall segment in the graph, with optional opening cutout spans per segment.
 */
export function computeMiteredWalls(
	graph: WallTopologyGraph,
	cutoutsBySegment?: ReadonlyMap<string, readonly (readonly [number, number])[]>,
): readonly MiteredWallSegment[] {
	const results: MiteredWallSegment[] = [];

	for (const seg of graph.segments) {
		const startLeft = resolveTJunctionCap(seg, true, seg.leftOffset, graph)
			?? computeJunctionCorner(seg, true, seg.leftOffset, true, graph);
		const startRight = resolveTJunctionCap(seg, true, seg.rightOffset, graph)
			?? computeJunctionCorner(seg, true, seg.rightOffset, false, graph);
		const endLeft = resolveTJunctionCap(seg, false, seg.leftOffset, graph)
			?? computeJunctionCorner(seg, false, seg.leftOffset, true, graph);
		const endRight = resolveTJunctionCap(seg, false, seg.rightOffset, graph)
			?? computeJunctionCorner(seg, false, seg.rightOffset, false, graph);

		const outline: readonly Point2D[] = [startLeft, endLeft, endRight, startRight];

		// Interpolate each layer's mitered boundary linearly between the left and right edges
		// so all layers share exact clean miter lines at corners and T-junctions!
		const totalT = seg.thickness > EPS ? seg.thickness : 1;
		const lerp = (a: Point2D, b: Point2D, t: number): Point2D => [
			a[0] + (b[0] - a[0]) * t,
			a[1] + (b[1] - a[1]) * t,
		];

		const layerPolygons: MiteredLayerPolygon[] = [];
		let cursor = 0;
		for (const layer of seg.layers) {
			const t0 = cursor / totalT;
			cursor += Math.max(0, layer.thickness);
			const t1 = cursor / totalT;
			if (t1 - t0 < 1e-4) {
				continue;
			}
			const pSL = lerp(startLeft, startRight, t0);
			const pEL = lerp(endLeft, endRight, t0);
			const pER = lerp(endLeft, endRight, t1);
			const pSR = lerp(startLeft, startRight, t1);
			layerPolygons.push({
				material: layer.material,
				role: inferLayerRole(layer),
				thickness: layer.thickness,
				polygon: [pSL, pEL, pER, pSR],
			});
		}

		// Compute solid spans along [0, seg.length] after subtracting opening cutouts
		const cutouts = cutoutsBySegment?.get(seg.id) ?? [];
		const solidSpans = subtractSpans(0, seg.length, cutouts);

		results.push({
			segment: seg,
			outline,
			layerPolygons,
			solidSpans,
		});
	}

	return results;
}

/** Subtracts a list of [start, end] cutout intervals from [min, max], returning sorted solid intervals. */
export function subtractSpans(
	min: number,
	max: number,
	cutouts: readonly (readonly [number, number])[],
): readonly (readonly [number, number])[] {
	if (!cutouts.length) {
		return [[min, max]];
	}
	const sorted = cutouts
		.map(([a, b]) => [Math.max(min, Math.min(a, b)), Math.min(max, Math.max(a, b))] as const)
		.filter(([a, b]) => b - a > EPS)
		.sort((a, b) => a[0] - b[0]);

	const merged: [number, number][] = [];
	for (const [a, b] of sorted) {
		const last = merged[merged.length - 1];
		if (last && a <= last[1] + EPS) {
			last[1] = Math.max(last[1], b);
		} else {
			merged.push([a, b]);
		}
	}

	const spans: [number, number][] = [];
	let cur = min;
	for (const [a, b] of merged) {
		if (a - cur > EPS) {
			spans.push([cur, a]);
		}
		cur = Math.max(cur, b);
	}
	if (max - cur > EPS) {
		spans.push([cur, max]);
	}
	return spans;
}

/**
 * Connected corner drag: moves a topology node to `newPoint` and stretches every wall vertex
 * meeting at that node simultaneously. Returns updated wall array.
 */
export function moveWallNode(
	walls: readonly ArchWallInput[],
	graph: WallTopologyGraph,
	nodeId: string,
	newPoint: Point2D,
): readonly ArchWallInput[] {
	const node = graph.nodeMap.get(nodeId);
	if (!node) {
		return walls;
	}
	const updatesByWall = new Map<string, Set<number>>();
	for (const ref of node.refs) {
		let set = updatesByWall.get(ref.wallId);
		if (!set) {
			set = new Set();
			updatesByWall.set(ref.wallId, set);
		}
		set.add(ref.vertexIndex);
	}
	return walls.map(wall => {
		const idxs = updatesByWall.get(wall.id);
		if (!idxs) {
			return wall;
		}
		const path = wall.path.map((pt, i) => (idxs.has(i) ? ([newPoint[0], newPoint[1]] as Point2D) : pt));
		return { ...wall, path };
	});
}

/**
 * Parallel wall drag: shifts a wall segment perpendicular to itself by `deltaNormalMm` while
 * moving both of its endpoint nodes so connected perpendicular walls extend/trim cleanly.
 */
export function offsetWallSegment(
	walls: readonly ArchWallInput[],
	graph: WallTopologyGraph,
	segmentId: string,
	deltaNormalMm: number,
): readonly ArchWallInput[] {
	const seg = graph.segments.find(s => s.id === segmentId);
	if (!seg || Math.abs(deltaNormalMm) < EPS) {
		return walls;
	}
	const shift = scale2D(seg.normal, deltaNormalMm);
	let next = moveWallNode(walls, graph, seg.startNodeId, add2D(seg.start, shift));
	// Rebuild node references only for endNodeId (its vertex indices haven't changed)
	next = moveWallNode(next, graph, seg.endNodeId, add2D(seg.end, shift));
	return next;
}
