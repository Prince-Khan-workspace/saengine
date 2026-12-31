/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Bounds2D, Point2D } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';

export interface ExplicitGridInput {
	readonly x?: readonly { readonly id?: string; readonly label?: string; readonly position: number }[];
	readonly y?: readonly { readonly id?: string; readonly label?: string; readonly position: number }[];
}

export interface StructuralGridAxis {
	readonly id: string;
	/** Standard architectural axis label (`A`, `B`, `C` for X; `1`, `2`, `3` for Y). */
	readonly label: string;
	readonly orientation: 'x' | 'y';
	readonly positionMm: number;
	readonly lineStart: Point2D;
	readonly lineEnd: Point2D;
	readonly bubbleCenter: Point2D;
	readonly bubbleRadiusMm: number;
}

export interface CalloutMarker {
	readonly id: string;
	readonly kind: 'section' | 'elevation';
	/** Primary identifier (`A` for Section A-A; `N`, `S`, `E`, `W` for Elevations). */
	readonly label: string;
	/** Referenced sheet number (`A-301`, `A-201`, ...). */
	readonly sheetRef: string;
	readonly cutStart?: Point2D;
	readonly cutEnd?: Point2D;
	readonly center: Point2D;
	readonly secondaryCenter?: Point2D;
	/** Unit vector pointing in the direction of view. */
	readonly viewDir: Point2D;
	readonly radiusMm: number;
}

function alphaLabel(index: number): string {
	let n = index;
	let out = '';
	do {
		out = String.fromCharCode(65 + (n % 26)) + out;
		n = Math.floor(n / 26) - 1;
	} while (n >= 0);
	return out;
}

function dedupePositions(values: readonly number[], toleranceMm = 150): number[] {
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
 * Builds architectural structural grid axes with bubbles (`A, B, C...` along North for vertical X
 * axes, and `1, 2, 3...` along East for horizontal Y axes so they never collide with South/West
 * exterior dimension chains). Uses explicit structural grids when provided, or infers major wall
 * axes automatically from the wall topology graph.
 */
export function buildStructuralGridBubbles(
	graph: WallTopologyGraph,
	bounds: Bounds2D | undefined,
	explicitGrids?: ExplicitGridInput,
): readonly StructuralGridAxis[] {
	if (!bounds) {
		return [];
	}
	const spanX = bounds.maxX - bounds.minX;
	const spanY = bounds.maxY - bounds.minY;
	if (spanX < 200 && spanY < 200) {
		return [];
	}

	let xItems: { readonly label: string; readonly position: number }[] = [];
	let yItems: { readonly label: string; readonly position: number }[] = [];

	if (explicitGrids?.x?.length) {
		xItems = [...explicitGrids.x]
			.sort((a, b) => a.position - b.position)
			.map((g, idx) => ({ label: g.label?.trim() || g.id?.trim() || alphaLabel(idx), position: g.position }));
	} else {
		const rawX: number[] = [];
		for (const seg of graph.segments) {
			if (Math.abs(seg.start[0] - seg.end[0]) < 80 && seg.length >= 600) {
				rawX.push((seg.start[0] + seg.end[0]) / 2);
			}
		}
		xItems = dedupePositions(rawX).map((pos, idx) => ({ label: alphaLabel(idx), position: pos }));
	}

	if (explicitGrids?.y?.length) {
		yItems = [...explicitGrids.y]
			.sort((a, b) => a.position - b.position)
			.map((g, idx) => ({ label: g.label?.trim() || g.id?.trim() || String(idx + 1), position: g.position }));
	} else {
		const rawY: number[] = [];
		for (const seg of graph.segments) {
			if (Math.abs(seg.start[1] - seg.end[1]) < 80 && seg.length >= 600) {
				rawY.push((seg.start[1] + seg.end[1]) / 2);
			}
		}
		yItems = dedupePositions(rawY).map((pos, idx) => ({ label: String(idx + 1), position: pos }));
	}

	const bubbleRadiusMm = 260;
	const southTail = 450;
	const northExt = 950;
	const westTail = 450;
	const eastExt = 950;

	const axes: StructuralGridAxis[] = [];

	for (let i = 0; i < xItems.length; i++) {
		const item = xItems[i];
		const bubbleY = bounds.maxY + northExt + bubbleRadiusMm;
		axes.push({
			id: `grid:x:${item.label}`,
			label: item.label,
			orientation: 'x',
			positionMm: item.position,
			lineStart: [item.position, bounds.minY - southTail],
			lineEnd: [item.position, bounds.maxY + northExt],
			bubbleCenter: [item.position, bubbleY],
			bubbleRadiusMm,
		});
	}

	for (let i = 0; i < yItems.length; i++) {
		const item = yItems[i];
		const bubbleX = bounds.maxX + eastExt + bubbleRadiusMm;
		axes.push({
			id: `grid:y:${item.label}`,
			label: item.label,
			orientation: 'y',
			positionMm: item.position,
			lineStart: [bounds.minX - westTail, item.position],
			lineEnd: [bounds.maxX + eastExt, item.position],
			bubbleCenter: [bubbleX, item.position],
			bubbleRadiusMm,
		});
	}

	return axes;
}

/**
 * Generates standard architectural Section A–A (horizontal), Section B–B (vertical), and 4-way
 * Exterior Elevation callout markers (N / S / E / W) positioned cleanly outside the building
 * envelope and dimension/grid bands.
 */
export function buildDefaultCalloutMarkers(
	bounds: Bounds2D | undefined,
	sectionCutY?: number,
	sectionCutX?: number,
): readonly CalloutMarker[] {
	if (!bounds) {
		return [];
	}
	const spanX = bounds.maxX - bounds.minX;
	const spanY = bounds.maxY - bounds.minY;
	if (spanX < 500 || spanY < 500) {
		return [];
	}

	const cx = (bounds.minX + bounds.maxX) / 2;
	const cy = (bounds.minY + bounds.maxY) / 2;
	const secY = sectionCutY !== undefined && Number.isFinite(sectionCutY) ? sectionCutY : cy;
	const secX = sectionCutX !== undefined && Number.isFinite(sectionCutX) ? sectionCutX : cx;
	const r = 300;
	const secOverhang = 750;
	const elevOffset = 2050;

	return [
		// Section A-A cut line horizontally through secY, looking North
		{
			id: 'callout:section:A',
			kind: 'section',
			label: 'A',
			sheetRef: 'A-301',
			cutStart: [bounds.minX - secOverhang, secY],
			cutEnd: [bounds.maxX + secOverhang, secY],
			center: [bounds.minX - secOverhang - r, secY],
			secondaryCenter: [bounds.maxX + secOverhang + r, secY],
			viewDir: [0, 1],
			radiusMm: r,
		},
		// Section B-B cut line vertically through secX, looking East
		{
			id: 'callout:section:B',
			kind: 'section',
			label: 'B',
			sheetRef: 'A-302',
			cutStart: [secX, bounds.minY - secOverhang],
			cutEnd: [secX, bounds.maxY + secOverhang],
			center: [secX, bounds.maxY + secOverhang + r],
			secondaryCenter: [secX, bounds.minY - secOverhang - r],
			viewDir: [1, 0],
			radiusMm: r,
		},
		// North, South, East, West Exterior Elevation markers
		{
			id: 'callout:elev:N',
			kind: 'elevation',
			label: 'N',
			sheetRef: 'A-201',
			center: [cx, bounds.maxY + elevOffset],
			viewDir: [0, -1],
			radiusMm: r,
		},
		{
			id: 'callout:elev:S',
			kind: 'elevation',
			label: 'S',
			sheetRef: 'A-202',
			center: [cx, bounds.minY - elevOffset],
			viewDir: [0, 1],
			radiusMm: r,
		},
		{
			id: 'callout:elev:E',
			kind: 'elevation',
			label: 'E',
			sheetRef: 'A-203',
			center: [bounds.maxX + elevOffset, cy],
			viewDir: [-1, 0],
			radiusMm: r,
		},
		{
			id: 'callout:elev:W',
			kind: 'elevation',
			label: 'W',
			sheetRef: 'A-204',
			center: [bounds.minX - elevOffset, cy],
			viewDir: [1, 0],
			radiusMm: r,
		},
	];
}
