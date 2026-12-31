/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Bounds2D, ResolvedOpening } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
import type { StructuralGridAxis } from './annotations.js';
import type { SectionDatumLevel, SectionGridMarker, SectionStoryInput } from './section.js';

export type CardinalDirection = 'N' | 'S' | 'E' | 'W';

export interface BuildingElevationWallFace {
	readonly wallId: string;
	readonly storyId: string;
	readonly uLeftMm: number;
	readonly uRightMm: number;
	readonly baseMm: number;
	readonly topMm: number;
	/** Distance from the exterior viewer plane [mm] (0 = frontmost facade; larger = recessed). */
	readonly depthMm: number;
	readonly material: string;
}

export interface BuildingElevationOpening {
	readonly id: string;
	readonly storyId: string;
	readonly kind: 'door' | 'window';
	readonly uLeftMm: number;
	readonly uRightMm: number;
	readonly sillMm: number;
	readonly headMm: number;
	readonly widthMm: number;
	readonly heightMm: number;
	readonly depthMm: number;
}

export interface BuildingElevationSlabBand {
	readonly storyId: string;
	readonly label: string;
	readonly uMinMm: number;
	readonly uMaxMm: number;
	readonly bottomMm: number;
	readonly topMm: number;
	readonly isRoof: boolean;
}

export interface BuildingElevationProjection {
	readonly direction: CardinalDirection;
	readonly label: string;
	readonly sheetRef: string;
	readonly uMinMm: number;
	readonly uMaxMm: number;
	readonly spanMm: number;
	readonly baseElevationMm: number;
	readonly roofElevationMm: number;
	readonly totalHeightMm: number;
	readonly storyCount: number;
	readonly slabThicknessMm: number;
	readonly parapetHeightMm: number;
	readonly slabBands: readonly BuildingElevationSlabBand[];
	readonly datums: readonly SectionDatumLevel[];
	readonly wallFaces: readonly BuildingElevationWallFace[];
	readonly openings: readonly BuildingElevationOpening[];
	readonly gridMarkers: readonly SectionGridMarker[];
}

const DIRECTION_META: Readonly<Record<CardinalDirection, { readonly label: string; readonly sheetRef: string }>> = {
	N: { label: 'NORTH ELEVATION', sheetRef: 'A-201' },
	S: { label: 'SOUTH ELEVATION', sheetRef: 'A-202' },
	E: { label: 'EAST ELEVATION', sheetRef: 'A-203' },
	W: { label: 'WEST ELEVATION', sheetRef: 'A-204' },
};

function shortElevationDatum(name: string, idx: number, total: number): string {
	if (total === 1) {
		return 'FFL';
	}
	const trimmed = name.trim();
	if (!trimmed) {
		return idx === 0 ? 'GF' : `L${idx + 1}`;
	}
	return trimmed.length <= 6 ? trimmed.toUpperCase() : trimmed.slice(0, 6).toUpperCase();
}

/**
 * Computes a stacked multi-story 2D Exterior Building Elevation projection for any cardinal
 * direction (`N`, `S`, `E`, `W`), projecting exterior wall faces sorted back-to-front by depth,
 * non-occluded doors/windows, floor slab bands, roof/parapet profile, datum levels, and
 * correctly oriented structural grid markers.
 */
export function buildMultiStoryBuildingElevation(
	stories: readonly SectionStoryInput[],
	bounds: Bounds2D | undefined,
	direction: CardinalDirection,
	gridAxes?: readonly StructuralGridAxis[],
): BuildingElevationProjection {
	const meta = DIRECTION_META[direction];
	const slabThicknessMm = 150;
	const parapetHeightMm = 900;

	const sorted = [...stories].sort((a, b) => a.elevationMm - b.elevationMm);
	const hasAnyWalls = sorted.some(s => s.graph.segments.length > 0);

	if (!sorted.length || !hasAnyWalls) {
		const fallbackH = sorted[0]?.heightMm ? Math.max(2000, sorted[0].heightMm) : 3000;
		const roofTop = fallbackH + slabThicknessMm;
		return {
			direction,
			label: meta.label,
			sheetRef: meta.sheetRef,
			uMinMm: 0,
			uMaxMm: 6000,
			spanMm: 6000,
			baseElevationMm: 0,
			roofElevationMm: roofTop,
			totalHeightMm: roofTop,
			storyCount: Math.max(1, sorted.length),
			slabThicknessMm,
			parapetHeightMm,
			slabBands: [
				{ storyId: 'S1', label: 'FFL', uMinMm: 0, uMaxMm: 6000, bottomMm: -slabThicknessMm, topMm: 0, isRoof: false },
				{ storyId: 'ROOF', label: 'ROOF', uMinMm: 0, uMaxMm: 6000, bottomMm: fallbackH, topMm: roofTop, isRoof: true },
			],
			datums: [
				{ label: 'FFL', elevationMm: 0 },
				{ label: 'ROOF', elevationMm: roofTop },
				{ label: 'PAR', elevationMm: roofTop + parapetHeightMm },
			],
			wallFaces: [],
			openings: [],
			gridMarkers: [],
		};
	}

	let minX = bounds ? bounds.minX : Infinity;
	let maxX = bounds ? bounds.maxX : -Infinity;
	let minY = bounds ? bounds.minY : Infinity;
	let maxY = bounds ? bounds.maxY : -Infinity;
	for (const st of sorted) {
		for (const seg of st.graph.segments) {
			const halfT = seg.thickness * 0.5;
			minX = Math.min(minX, seg.start[0] - halfT, seg.end[0] - halfT);
			maxX = Math.max(maxX, seg.start[0] + halfT, seg.end[0] + halfT);
			minY = Math.min(minY, seg.start[1] - halfT, seg.end[1] - halfT);
			maxY = Math.max(maxY, seg.start[1] + halfT, seg.end[1] + halfT);
		}
	}
	if (!Number.isFinite(minX)) {
		minX = 0; maxX = 6000; minY = 0; maxY = 4000;
	}

	// Orthographic projection of world (x, y) -> (u horizontal left-to-right, depth from viewer plane)
	const projectPoint = (x: number, y: number): readonly [number, number] => {
		switch (direction) {
			case 'S': // Standing South, looking North (+Y): u = X (W -> E), depth = Y - minY
				return [x, y - minY];
			case 'N': // Standing North, looking South (-Y): u = maxX - X (E -> W), depth = maxY - Y
				return [maxX - x, maxY - y];
			case 'E': // Standing East, looking West (-X): u = Y (S -> N), depth = maxX - X
				return [y, maxX - x];
			case 'W': // Standing West, looking East (+X): u = maxY - Y (N -> S), depth = X - minX
				return [maxY - y, x - minX];
		}
	};

	const uMinAll = direction === 'S' ? minX : direction === 'E' ? minY : 0;
	const uMaxAll = direction === 'S' ? maxX : direction === 'E' ? maxY : direction === 'N' ? (maxX - minX) : (maxY - minY);

	const wallFaces: BuildingElevationWallFace[] = [];
	const rawOpenings: BuildingElevationOpening[] = [];
	const slabBands: BuildingElevationSlabBand[] = [];
	const datums: SectionDatumLevel[] = [];

	for (let sIdx = 0; sIdx < sorted.length; sIdx++) {
		const st = sorted[sIdx];
		const safeH = Math.max(2000, st.heightMm);
		const elev = st.elevationMm;
		const nextElev = sIdx + 1 < sorted.length ? sorted[sIdx + 1].elevationMm : elev + safeH;
		const wallTop = sIdx + 1 < sorted.length ? Math.max(elev + 1800, nextElev) : elev + safeH;

		let stMinU = Infinity;
		let stMaxU = -Infinity;
		for (const seg of st.graph.segments) {
			const halfT = seg.thickness * 0.5;
			const [u1, d1] = projectPoint(seg.start[0], seg.start[1]);
			const [u2, d2] = projectPoint(seg.end[0], seg.end[1]);
			stMinU = Math.min(stMinU, u1 - halfT, u2 - halfT);
			stMaxU = Math.max(stMaxU, u1 + halfT, u2 + halfT);

			const projLen = Math.abs(u2 - u1);
			if (projLen < 100) {
				continue; // Edge-on perpendicular wall
			}
			const coreLayer = seg.layers.find(l => l.role === 'core') ?? seg.layers[0];
			const material = coreLayer?.material ?? 'Masonry';
			wallFaces.push({
				wallId: seg.wallId,
				storyId: st.id,
				uLeftMm: Math.min(u1, u2) - halfT,
				uRightMm: Math.max(u1, u2) + halfT,
				baseMm: elev,
				topMm: wallTop,
				depthMm: Math.max(0, (d1 + d2) / 2 - halfT),
				material,
			});
		}

		if (!Number.isFinite(stMinU)) {
			stMinU = uMinAll;
			stMaxU = uMaxAll;
		}
		const datumName = shortElevationDatum(st.name, sIdx, sorted.length);
		slabBands.push({
			storyId: st.id,
			label: datumName,
			uMinMm: stMinU,
			uMaxMm: stMaxU,
			bottomMm: elev - slabThicknessMm,
			topMm: elev,
			isRoof: false,
		});
		datums.push({ label: datumName, elevationMm: elev });

		for (const op of st.openings) {
			const halfW = op.width * 0.5;
			const x1 = op.center[0] - op.dir[0] * halfW;
			const y1 = op.center[1] - op.dir[1] * halfW;
			const x2 = op.center[0] + op.dir[0] * halfW;
			const y2 = op.center[1] + op.dir[1] * halfW;
			const [u1, d1] = projectPoint(x1, y1);
			const [u2, d2] = projectPoint(x2, y2);
			if (Math.abs(u2 - u1) < 150) {
				continue; // Opening on perpendicular side wall
			}
			const localSill = op.kind === 'door' ? 0 : Math.max(0, op.sill);
			const sillMm = elev + localSill;
			const headMm = Math.min(wallTop, sillMm + op.height);
			rawOpenings.push({
				id: op.id,
				storyId: st.id,
				kind: op.kind,
				uLeftMm: Math.min(u1, u2),
				uRightMm: Math.max(u1, u2),
				sillMm,
				headMm,
				widthMm: Math.round(op.width),
				heightMm: Math.round(op.height),
				depthMm: Math.max(0, (d1 + d2) / 2 - op.wallThickness * 0.5),
			});
		}
	}

	// Filter out interior openings occluded by a closer exterior wall face on the same story
	const visibleOpenings = rawOpenings.filter(op => {
		const midU = (op.uLeftMm + op.uRightMm) / 2;
		const midZ = (op.sillMm + op.headMm) / 2;
		for (const wf of wallFaces) {
			if (wf.storyId !== op.storyId) {
				continue;
			}
			if (wf.depthMm < op.depthMm - 180 && midU >= wf.uLeftMm + 40 && midU <= wf.uRightMm - 40 && midZ >= wf.baseMm && midZ <= wf.topMm) {
				return false;
			}
		}
		return true;
	});

	// Sort back-to-front (largest depth first) so painter's algorithm renders foreground walls cleanly
	wallFaces.sort((a, b) => (b.depthMm - a.depthMm) || (a.baseMm - b.baseMm) || (a.uLeftMm - b.uLeftMm));
	visibleOpenings.sort((a, b) => (b.depthMm - a.depthMm) || (a.sillMm - b.sillMm) || (a.uLeftMm - b.uLeftMm));

	const topStory = sorted[sorted.length - 1];
	const topSoffit = topStory.elevationMm + Math.max(2000, topStory.heightMm);
	const roofElevationMm = topSoffit + slabThicknessMm;
	const topBand = slabBands[slabBands.length - 1];
	slabBands.push({
		storyId: 'ROOF',
		label: 'ROOF',
		uMinMm: topBand?.uMinMm ?? uMinAll,
		uMaxMm: topBand?.uMaxMm ?? uMaxAll,
		bottomMm: topSoffit,
		topMm: roofElevationMm,
		isRoof: true,
	});

	if (sorted.length === 1) {
		datums.push({ label: 'CLG', elevationMm: topSoffit });
	}
	datums.push({ label: 'ROOF', elevationMm: roofElevationMm });
	datums.push({ label: 'PAR', elevationMm: roofElevationMm + parapetHeightMm });

	const wantsXGrid = direction === 'N' || direction === 'S';
	const gridMarkers: SectionGridMarker[] = (gridAxes ?? [])
		.filter(g => (wantsXGrid ? g.orientation === 'x' : g.orientation === 'y'))
		.map(g => {
			const u = direction === 'S'
				? g.positionMm
				: direction === 'N'
					? maxX - g.positionMm
					: direction === 'E'
						? g.positionMm
						: maxY - g.positionMm;
			return { label: g.label, xMm: u };
		})
		.sort((a, b) => a.xMm - b.xMm);

	const baseElevationMm = sorted[0].elevationMm;
	const firstStoryH = Math.max(2000, sorted[0].heightMm);

	return {
		direction,
		label: meta.label,
		sheetRef: meta.sheetRef,
		uMinMm: uMinAll,
		uMaxMm: uMaxAll,
		spanMm: Math.max(1000, uMaxAll - uMinAll),
		baseElevationMm,
		roofElevationMm,
		totalHeightMm: Math.max(firstStoryH, roofElevationMm - baseElevationMm),
		storyCount: sorted.length,
		slabThicknessMm,
		parapetHeightMm,
		slabBands,
		datums,
		wallFaces,
		openings: visibleOpenings,
		gridMarkers,
	};
}

/** Single-story convenience wrapper around `buildMultiStoryBuildingElevation`. */
export function buildBuildingElevation(
	graph: WallTopologyGraph,
	openings: readonly ResolvedOpening[],
	bounds: Bounds2D | undefined,
	storyHeightMm = 3000,
	direction: CardinalDirection = 'S',
	gridAxes?: readonly StructuralGridAxis[],
): BuildingElevationProjection {
	return buildMultiStoryBuildingElevation(
		[{ id: 'S1', name: 'FFL', elevationMm: 0, heightMm: Math.max(2000, storyHeightMm), graph, openings }],
		bounds,
		direction,
		gridAxes,
	);
}

/** Computes the 2D model-space bounding box [mm] of a Building Elevation including datums and grid bubbles. */
export function elevationBoundsMm(elev: BuildingElevationProjection): Bounds2D {
	const parapetTop = elev.roofElevationMm + elev.parapetHeightMm;
	return {
		minX: elev.uMinMm - 950,
		maxX: elev.uMaxMm + 500,
		minY: elev.baseElevationMm - elev.slabThicknessMm - 350,
		maxY: parapetTop + 550,
	};
}
