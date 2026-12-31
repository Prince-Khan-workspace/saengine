/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Bounds2D, Point2D, ResolvedOpening, WallLayerSpec } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
import { formatLengthMm } from './dimensions.js';

export type WallHatchPattern = 'brick' | 'concrete' | 'insulation' | 'none';

export interface HatchSegment {
	readonly a: Point2D;
	readonly b: Point2D;
}

export interface AutoDimensionItem {
	readonly id: string;
	/** First witness point on the building [mm]. */
	readonly p1: Point2D;
	/** Second witness point on the building [mm]. */
	readonly p2: Point2D;
	/** Start of the offset dimension line [mm]. */
	readonly dimStart: Point2D;
	/** End of the offset dimension line [mm]. */
	readonly dimEnd: Point2D;
	readonly valueMm: number;
	readonly label: string;
	readonly orientation: 'horizontal' | 'vertical';
	/** 1 = inner segment/opening chain, 2 = outer overall chain. */
	readonly tier: 1 | 2;
}

/** Classifies a wall layer's material/role into a standard architectural hatch pattern. */
export function classifyWallHatch(material: string, role?: WallLayerSpec['role']): WallHatchPattern {
	const m = material.toLowerCase();
	if (role === 'insulation' || /insul|wool|foam|eps|xps|batt|mineral|thermal/.test(m)) {
		return 'insulation';
	}
	if (/concrete|\brc\b|\brcc\b|reinforc|precast/.test(m)) {
		return 'concrete';
	}
	if (role === 'core' || /brick|clay|masonry|block|cmu|stone|aac/.test(m)) {
		return 'brick';
	}
	return 'none';
}

/**
 * Clips a family of parallel lines at angle `angleRad` with spacing `spacingMm` against an arbitrary
 * 2D polygon using exact scanline intersection. Guarantees hatch lines never bleed outside mitered
 * corners or door/window openings.
 */
function clipParallelHatch(
	polygon: readonly Point2D[],
	angleRad: number,
	spacingMm: number,
	maxSegments = 180,
): HatchSegment[] {
	if (polygon.length < 3 || spacingMm <= 0) {
		return [];
	}
	const cos = Math.cos(angleRad);
	const sin = Math.sin(angleRad);
	// Rotate polygon into hatch-aligned frame where scanlines are horizontal (y' = const)
	const rot: Point2D[] = polygon.map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos]);

	let minY = Infinity;
	let maxY = -Infinity;
	for (const [, y] of rot) {
		if (y < minY) { minY = y; }
		if (y > maxY) { maxY = y; }
	}
	if (!Number.isFinite(minY) || maxY - minY < 1e-3) {
		return [];
	}

	const span = maxY - minY;
	const effSpacing = Math.max(spacingMm, span / Math.max(4, maxSegments));
	const startY = Math.ceil(minY / effSpacing) * effSpacing;
	const result: HatchSegment[] = [];

	const unrot = (rx: number, ry: number): Point2D => [rx * cos - ry * sin, rx * sin + ry * cos];

	for (let y = startY; y < maxY; y += effSpacing) {
		const xs: number[] = [];
		for (let i = 0; i < rot.length; i++) {
			const [x1, y1] = rot[i];
			const [x2, y2] = rot[(i + 1) % rot.length];
			if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
				const t = (y - y1) / (y2 - y1);
				xs.push(x1 + t * (x2 - x1));
			}
		}
		if (xs.length < 2) {
			continue;
		}
		xs.sort((a, b) => a - b);
		for (let i = 0; i + 1 < xs.length; i += 2) {
			if (xs[i + 1] - xs[i] > 1) {
				result.push({ a: unrot(xs[i], y), b: unrot(xs[i + 1], y) });
				if (result.length >= maxSegments) {
					return result;
				}
			}
		}
	}
	return result;
}

/**
 * Generates clipped vector hatch segments for a mitered wall layer polygon.
 * - `brick`: 45° diagonal ANSI31 parallel lines
 * - `concrete`: 45° + 135° cross-hatch pattern
 * - `insulation`: crisp architectural batt zigzag across the layer
 */
export function generatePolygonHatchSegments(
	polygon: readonly Point2D[],
	pattern: WallHatchPattern,
	spacingMm = 120,
): readonly HatchSegment[] {
	if (pattern === 'none' || polygon.length < 3) {
		return [];
	}
	if (pattern === 'brick') {
		return clipParallelHatch(polygon, Math.PI / 4, spacingMm);
	}
	if (pattern === 'concrete') {
		const a = clipParallelHatch(polygon, Math.PI / 4, spacingMm * 1.15, 110);
		const b = clipParallelHatch(polygon, (3 * Math.PI) / 4, spacingMm * 1.15, 110);
		return [...a, ...b];
	}
	// Insulation: tight alternating 60° / 120° batt zigzag
	const a = clipParallelHatch(polygon, Math.PI / 3, spacingMm * 0.7, 90);
	const b = clipParallelHatch(polygon, (2 * Math.PI) / 3, spacingMm * 0.7, 90);
	return [...a, ...b];
}

function dedupeSorted(values: readonly number[], toleranceMm = 40): number[] {
	const sorted = [...values].sort((a, b) => a - b);
	const out: number[] = [];
	for (const v of sorted) {
		if (!out.length || Math.abs(v - out[out.length - 1]) > toleranceMm) {
			out.push(Math.round(v));
		}
	}
	return out;
}

/**
 * Builds automatic architectural exterior dimension chains (inner wall/opening chain + outer
 * overall building width & depth) around the bounding box of the floor plan.
 */
export function buildAutoDimensionChains(
	graph: WallTopologyGraph,
	openings: readonly ResolvedOpening[],
	bounds: Bounds2D | undefined,
	unitSystem: 'si' | 'imperial' = 'si',
): readonly AutoDimensionItem[] {
	if (!graph.segments.length || !bounds) {
		return [];
	}
	const minX = bounds.minX;
	const maxX = bounds.maxX;
	const minY = bounds.minY;
	const maxY = bounds.maxY;
	const spanX = maxX - minX;
	const spanY = maxY - minY;
	if (spanX < 200 && spanY < 200) {
		return [];
	}

	const dims: AutoDimensionItem[] = [];
	const tier1Offset = 650;
	const tier2Offset = 1250;
	const edgeBand = Math.max(400, Math.min(900, Math.min(spanX, spanY) * 0.15));

	// Collect X stations along the South (bottom) exterior edge and Y stations along the West (left) exterior edge
	const southX: number[] = [minX, maxX];
	const westY: number[] = [minY, maxY];

	for (const node of graph.nodes) {
		if (Math.abs(node.point[1] - minY) <= edgeBand) {
			southX.push(node.point[0]);
		}
		if (Math.abs(node.point[0] - minX) <= edgeBand) {
			westY.push(node.point[1]);
		}
	}

	for (const op of openings) {
		if (Math.abs(op.center[1] - minY) <= edgeBand) {
			southX.push(op.center[0]);
		}
		if (Math.abs(op.center[0] - minX) <= edgeBand) {
			westY.push(op.center[1]);
		}
	}

	const xStations = dedupeSorted(southX);
	const yStations = dedupeSorted(westY);

	// South horizontal tier 1 (segment/opening chain)
	if (xStations.length > 2) {
		const dimY = minY - tier1Offset;
		for (let i = 0; i < xStations.length - 1; i++) {
			const x1 = xStations[i];
			const x2 = xStations[i + 1];
			const val = Math.abs(x2 - x1);
			if (val < 100) {
				continue;
			}
			dims.push({
				id: `autodims:south:t1:${i}`,
				p1: [x1, minY],
				p2: [x2, minY],
				dimStart: [x1, dimY],
				dimEnd: [x2, dimY],
				valueMm: val,
				label: formatLengthMm(val, unitSystem),
				orientation: 'horizontal',
				tier: 1,
			});
		}
	}

	// South horizontal tier 2 (overall width)
	if (spanX >= 200) {
		const dimY = minY - (xStations.length > 2 ? tier2Offset : tier1Offset);
		dims.push({
			id: 'autodims:south:overall',
			p1: [minX, minY],
			p2: [maxX, minY],
			dimStart: [minX, dimY],
			dimEnd: [maxX, dimY],
			valueMm: spanX,
			label: formatLengthMm(spanX, unitSystem),
			orientation: 'horizontal',
			tier: 2,
		});
	}

	// West vertical tier 1 (segment/opening chain)
	if (yStations.length > 2) {
		const dimX = minX - tier1Offset;
		for (let i = 0; i < yStations.length - 1; i++) {
			const y1 = yStations[i];
			const y2 = yStations[i + 1];
			const val = Math.abs(y2 - y1);
			if (val < 100) {
				continue;
			}
			dims.push({
				id: `autodims:west:t1:${i}`,
				p1: [minX, y1],
				p2: [minX, y2],
				dimStart: [dimX, y1],
				dimEnd: [dimX, y2],
				valueMm: val,
				label: formatLengthMm(val, unitSystem),
				orientation: 'vertical',
				tier: 1,
			});
		}
	}

	// West vertical tier 2 (overall depth)
	if (spanY >= 200) {
		const dimX = minX - (yStations.length > 2 ? tier2Offset : tier1Offset);
		dims.push({
			id: 'autodims:west:overall',
			p1: [minX, minY],
			p2: [minX, maxY],
			dimStart: [dimX, minY],
			dimEnd: [dimX, maxY],
			valueMm: spanY,
			label: formatLengthMm(spanY, unitSystem),
			orientation: 'vertical',
			tier: 2,
		});
	}

	return dims;
}
