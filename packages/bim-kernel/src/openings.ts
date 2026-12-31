/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
	ArchDoorInput,
	ArchWindowInput,
	DoorTypeSpec,
	Point2D,
	ResolvedOpening,
	WallSegment,
	WindowTypeSpec,
} from './types.js';
import { add2D, dot2D, scale2D, sub2D, WallTopologyGraph } from './wallGraph.js';

/** Default door/window dimensions when a type reference is missing [mm]. */
const DEFAULT_DOOR_W = 900;
const DEFAULT_DOOR_H = 2100;
const DEFAULT_WIN_W = 1200;
const DEFAULT_WIN_H = 1200;
const DEFAULT_WIN_SILL = 900;
const DEFAULT_FRAME = 50;
/** Minimum jamb margin from a wall endpoint when sliding an opening [mm]. */
const MIN_END_MARGIN_MM = 50;

/** Returns segments belonging to `wallId` in polyline order with cumulative start distances. */
function wallSegmentsWithCumDist(graph: WallTopologyGraph, wallId: string): { segment: WallSegment; cumStart: number; cumEnd: number }[] {
	const segs = graph.segments
		.filter(s => s.wallId === wallId)
		.sort((a, b) => a.segmentIndex - b.segmentIndex);
	let cum = 0;
	return segs.map(segment => {
		const cumStart = cum;
		cum += segment.length;
		return { segment, cumStart, cumEnd: cum };
	});
}

/**
 * Resolves all hosted doors and windows onto their host `WallSegment`s, computing exact world
 * cutouts, jamb-to-corner distances, and per-segment cutout intervals for clean wall splitting.
 */
export function resolveOpenings(
	graph: WallTopologyGraph,
	doors: readonly ArchDoorInput[],
	windows: readonly ArchWindowInput[],
	doorTypes: ReadonlyMap<string, DoorTypeSpec>,
	windowTypes: ReadonlyMap<string, WindowTypeSpec>,
): {
	readonly openings: readonly ResolvedOpening[];
	readonly cutoutsBySegment: ReadonlyMap<string, readonly (readonly [number, number])[]>;
} {
	const openings: ResolvedOpening[] = [];
	const cutoutsMap = new Map<string, [number, number][]>();

	const wallSegCache = new Map<string, { segment: WallSegment; cumStart: number; cumEnd: number }[]>();
	const getWallSegs = (wallId: string) => {
		let list = wallSegCache.get(wallId);
		if (!list) {
			list = wallSegmentsWithCumDist(graph, wallId);
			wallSegCache.set(wallId, list);
		}
		return list;
	};

	const pushOpening = (
		kind: 'door' | 'window',
		id: string,
		wallId: string,
		wallOffset: number,
		width: number,
		height: number,
		sill: number,
		frame: number,
		flip: boolean,
		style: string,
		swing: string,
	) => {
		const segs = getWallSegs(wallId);
		if (!segs.length) {
			return;
		}
		// Find segment containing wallOffset (clamp to last segment if at exact end)
		const entry = segs.find(e => wallOffset >= e.cumStart - 1e-3 && wallOffset <= e.cumEnd + 1e-3)
			?? (wallOffset < 0 ? segs[0] : segs[segs.length - 1]);

		const seg = entry.segment;
		const halfW = width / 2;
		const segOffset = Math.max(halfW, Math.min(seg.length - halfW, wallOffset - entry.cumStart));
		const spanStart = Math.max(0, segOffset - halfW);
		const spanEnd = Math.min(seg.length, segOffset + halfW);

		const center = add2D(seg.start, scale2D(seg.dir, segOffset));
		const p0 = add2D(seg.start, scale2D(seg.dir, spanStart));
		const p1 = add2D(seg.start, scale2D(seg.dir, spanEnd));

		const cutout: readonly Point2D[] = [
			add2D(p0, scale2D(seg.normal, seg.leftOffset)),
			add2D(p1, scale2D(seg.normal, seg.leftOffset)),
			add2D(p1, scale2D(seg.normal, seg.rightOffset)),
			add2D(p0, scale2D(seg.normal, seg.rightOffset)),
		];

		let list = cutoutsMap.get(seg.id);
		if (!list) {
			list = [];
			cutoutsMap.set(seg.id, list);
		}
		list.push([spanStart, spanEnd]);

		openings.push({
			kind,
			id,
			wallId,
			segmentIndex: seg.segmentIndex,
			wallOffset: entry.cumStart + segOffset,
			segmentOffset: segOffset,
			width,
			height,
			sill,
			frame,
			wallThickness: seg.thickness,
			center,
			dir: seg.dir,
			normal: seg.normal,
			flip,
			style,
			swing,
			cutout,
			distFromStart: Math.max(0, spanStart),
			distFromEnd: Math.max(0, seg.length - spanEnd),
		});
	};

	for (const door of doors) {
		const dt = doorTypes.get(door.type);
		pushOpening(
			'door',
			door.id,
			door.wall,
			door.offset,
			dt?.width ?? DEFAULT_DOOR_W,
			dt?.height ?? DEFAULT_DOOR_H,
			dt?.sill ?? 0,
			dt?.frame ?? DEFAULT_FRAME,
			!!door.flip,
			dt?.style ?? 'single',
			dt?.swing ?? 'left',
		);
	}

	for (const win of windows) {
		const wt = windowTypes.get(win.type);
		pushOpening(
			'window',
			win.id,
			win.wall,
			win.offset,
			wt?.width ?? DEFAULT_WIN_W,
			wt?.height ?? DEFAULT_WIN_H,
			win.sill ?? wt?.sill ?? DEFAULT_WIN_SILL,
			wt?.frame ?? DEFAULT_FRAME,
			false,
			wt?.style ?? 'casement',
			wt?.swing ?? 'inward',
		);
	}

	return { openings, cutoutsBySegment: cutoutsMap };
}

/**
 * Projects a dragged world pointer onto an opening's host wall polyline and returns a new
 * clamped `wallOffset` [mm] so the opening slides smoothly along the wall without leaving it.
 */
export function slideOpeningAlongWall(
	graph: WallTopologyGraph,
	wallId: string,
	openingWidthMm: number,
	targetWorldPoint: Point2D,
	endMarginMm: number = MIN_END_MARGIN_MM,
): number | undefined {
	const segs = wallSegmentsWithCumDist(graph, wallId);
	if (!segs.length) {
		return undefined;
	}
	let bestDist = Infinity;
	let bestOffset = 0;

	for (const entry of segs) {
		const seg = entry.segment;
		const rel = sub2D(targetWorldPoint, seg.start);
		const t = Math.max(0, Math.min(seg.length, dot2D(rel, seg.dir)));
		const proj = add2D(seg.start, scale2D(seg.dir, t));
		const d = Math.hypot(targetWorldPoint[0] - proj[0], targetWorldPoint[1] - proj[1]);
		if (d < bestDist) {
			bestDist = d;
			const minSeg = Math.min(seg.length / 2, openingWidthMm / 2 + endMarginMm);
			const maxSeg = Math.max(seg.length / 2, seg.length - openingWidthMm / 2 - endMarginMm);
			const clamped = Math.max(minSeg, Math.min(maxSeg, t));
			bestOffset = entry.cumStart + clamped;
		}
	}

	return Math.round(bestOffset);
}
