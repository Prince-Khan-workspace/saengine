/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Bounds2D, ResolvedOpening } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
import type { StructuralGridAxis } from './annotations.js';
import { classifyWallHatch, WallHatchPattern } from './detailing.js';

export interface SectionCutWall {
	readonly wallId: string;
	readonly storyId?: string;
	/** Left X coordinate along Section A-A cut line [mm]. */
	readonly xLeftMm: number;
	/** Right X coordinate along Section A-A cut line [mm]. */
	readonly xRightMm: number;
	readonly baseMm: number;
	readonly topMm: number;
	readonly material: string;
	readonly hatch: WallHatchPattern;
}

export interface SectionProjectedOpening {
	readonly id: string;
	readonly storyId?: string;
	readonly kind: 'door' | 'window';
	readonly xLeftMm: number;
	readonly xRightMm: number;
	readonly sillMm: number;
	readonly headMm: number;
	readonly widthMm: number;
	readonly heightMm: number;
	/** True when the section cut line passes through the opening's wall span. */
	readonly isCut: boolean;
}

export interface SectionGridMarker {
	readonly label: string;
	readonly xMm: number;
}

export interface SectionLevelSlab {
	readonly storyId: string;
	readonly label: string;
	readonly xMinMm: number;
	readonly xMaxMm: number;
	readonly bottomMm: number;
	readonly topMm: number;
	readonly isRoof: boolean;
}

export interface SectionDatumLevel {
	readonly label: string;
	readonly elevationMm: number;
}

export interface SectionStoryInput {
	readonly id: string;
	readonly name: string;
	/** Finished Floor Level elevation [mm]. */
	readonly elevationMm: number;
	/** Floor-to-floor story height [mm]. */
	readonly heightMm: number;
	readonly graph: WallTopologyGraph;
	readonly openings: readonly ResolvedOpening[];
}

export type SectionAxis = 'A' | 'B';

export interface BuildingSectionProjection {
	readonly axis: SectionAxis;
	readonly label: string;
	readonly viewDirectionLabel: string;
	/** World coordinate of the section cut line [mm] (Y for Section A-A, X for Section B-B). */
	readonly cutPositionMm: number;
	/** World Y coordinate of the horizontal section cut line [mm] (mirrors cutPositionMm for Section B-B). */
	readonly cutY: number;
	readonly xMinMm: number;
	readonly xMaxMm: number;
	readonly spanMm: number;
	readonly storyHeightMm: number;
	readonly baseElevationMm: number;
	readonly roofElevationMm: number;
	readonly totalHeightMm: number;
	readonly storyCount: number;
	readonly slabThicknessMm: number;
	readonly parapetHeightMm: number;
	readonly slabs: readonly SectionLevelSlab[];
	readonly datums: readonly SectionDatumLevel[];
	readonly cutWalls: readonly SectionCutWall[];
	readonly openings: readonly SectionProjectedOpening[];
	readonly gridMarkers: readonly SectionGridMarker[];
}

function shortDatumName(name: string, idx: number, total: number): string {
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
 * Computes a stacked multi-story 2D Building Section projection along either horizontal Section A-A
 * (looking North, slicing along Y) or vertical Section B-B (looking East, slicing along X),
 * including all story cut walls, floor-to-floor slabs, roof slab, parapet walls, elevation datum
 * levels, projected doors/windows, and structural grid markers.
 */
export function buildMultiStoryBuildingSection(
	stories: readonly SectionStoryInput[],
	bounds: Bounds2D | undefined,
	cutPosMm?: number,
	gridAxes?: readonly StructuralGridAxis[],
	axis: SectionAxis = 'A',
): BuildingSectionProjection {
	const isB = axis === 'B';
	const label = isB ? 'SECTION B-B' : 'SECTION A-A';
	const viewDirectionLabel = isB ? 'Looking East' : 'Looking North';
	const slabThicknessMm = 150;
	const parapetHeightMm = 900;

	const sorted = [...stories].sort((a, b) => a.elevationMm - b.elevationMm);
	const hasAnyWalls = sorted.some(s => s.graph.segments.length > 0);

	if (!sorted.length || !hasAnyWalls) {
		const fallbackH = sorted[0]?.heightMm ? Math.max(2000, sorted[0].heightMm) : 3000;
		const roofTop = fallbackH + slabThicknessMm;
		return {
			axis,
			label,
			viewDirectionLabel,
			cutPositionMm: 0,
			cutY: 0,
			xMinMm: 0,
			xMaxMm: 6000,
			spanMm: 6000,
			storyHeightMm: fallbackH,
			baseElevationMm: 0,
			roofElevationMm: roofTop,
			totalHeightMm: roofTop,
			storyCount: Math.max(1, sorted.length),
			slabThicknessMm,
			parapetHeightMm,
			slabs: [
				{ storyId: 'S1', label: 'FFL', xMinMm: 0, xMaxMm: 6000, bottomMm: -slabThicknessMm, topMm: 0, isRoof: false },
				{ storyId: 'ROOF', label: 'ROOF', xMinMm: 0, xMaxMm: 6000, bottomMm: fallbackH, topMm: roofTop, isRoof: true },
			],
			datums: [
				{ label: 'FFL', elevationMm: 0 },
				{ label: 'ROOF', elevationMm: roofTop },
				{ label: 'PAR', elevationMm: roofTop + parapetHeightMm },
			],
			cutWalls: [],
			openings: [],
			gridMarkers: [],
		};
	}

	// Compute unified horizontal X and Y bounds across all stories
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

	// Coordinate indices: Section A-A runs along world X (idx 0) slicing at world Y (idx 1);
	// Section B-B runs along world Y (idx 1) slicing at world X (idx 0).
	const runIdx: 0 | 1 = isB ? 1 : 0;
	const cutIdx: 0 | 1 = isB ? 0 : 1;
	const runMinAll = isB ? minY : minX;
	const runMaxAll = isB ? maxY : maxX;
	const cutMinAll = isB ? minX : minY;
	const cutMaxAll = isB ? maxX : maxY;
	const cutCoord = cutPosMm ?? (cutMinAll + cutMaxAll) / 2;

	const cutWalls: SectionCutWall[] = [];
	const projectedOpenings: SectionProjectedOpening[] = [];
	const slabs: SectionLevelSlab[] = [];
	const datums: SectionDatumLevel[] = [];

	for (let sIdx = 0; sIdx < sorted.length; sIdx++) {
		const st = sorted[sIdx];
		const safeH = Math.max(2000, st.heightMm);
		const elev = st.elevationMm;
		const nextElev = sIdx + 1 < sorted.length ? sorted[sIdx + 1].elevationMm : elev + safeH;
		const clearTop = Math.max(elev + 1800, nextElev - slabThicknessMm);

		// Per-story horizontal slab extent along the section's run axis
		let stMinRun = Infinity;
		let stMaxRun = -Infinity;
		for (const seg of st.graph.segments) {
			const halfT = seg.thickness * 0.5;
			stMinRun = Math.min(stMinRun, seg.start[runIdx] - halfT, seg.end[runIdx] - halfT);
			stMaxRun = Math.max(stMaxRun, seg.start[runIdx] + halfT, seg.end[runIdx] + halfT);
		}
		if (!Number.isFinite(stMinRun)) {
			stMinRun = runMinAll;
			stMaxRun = runMaxAll;
		}

		const datumName = shortDatumName(st.name, sIdx, sorted.length);
		slabs.push({
			storyId: st.id,
			label: datumName,
			xMinMm: stMinRun,
			xMaxMm: stMaxRun,
			bottomMm: elev - slabThicknessMm,
			topMm: elev,
			isRoof: false,
		});
		datums.push({ label: datumName, elevationMm: elev });

		// Intersect every wall segment on this story with the cut plane
		for (const seg of st.graph.segments) {
			const c1 = seg.start[cutIdx];
			const c2 = seg.end[cutIdx];
			const halfT = seg.thickness * 0.5;
			const minSegC = Math.min(c1, c2) - halfT;
			const maxSegC = Math.max(c1, c2) + halfT;
			if (cutCoord < minSegC || cutCoord > maxSegC) {
				continue;
			}
			const dc = c2 - c1;
			if (Math.abs(dc) < 50) {
				continue;
			}
			const t = Math.max(0, Math.min(1, (cutCoord - c1) / dc));
			const runHit = seg.start[runIdx] + t * (seg.end[runIdx] - seg.start[runIdx]);
			const coreLayer = seg.layers.find(l => l.role === 'core') ?? seg.layers[0];
			const material = coreLayer?.material ?? 'Masonry';
			const hatch = classifyWallHatch(material, coreLayer?.role ?? 'core');

			cutWalls.push({
				wallId: seg.wallId,
				storyId: st.id,
				xLeftMm: runHit - halfT,
				xRightMm: runHit + halfT,
				baseMm: elev,
				topMm: sIdx + 1 < sorted.length ? clearTop : elev + safeH,
				material,
				hatch,
			});
		}

		// Project openings on this story visible when looking in +cutIdx direction (North for A-A, East for B-B)
		for (const op of st.openings) {
			const halfW = op.width * 0.5;
			const cMinOp = Math.min(op.center[cutIdx] - Math.abs(op.dir[cutIdx]) * halfW, op.center[cutIdx] + Math.abs(op.dir[cutIdx]) * halfW) - op.wallThickness * 0.5;
			const cMaxOp = Math.max(op.center[cutIdx] - Math.abs(op.dir[cutIdx]) * halfW, op.center[cutIdx] + Math.abs(op.dir[cutIdx]) * halfW) + op.wallThickness * 0.5;
			if (cMaxOp < cutCoord - 20) {
				continue;
			}
			const isCut = cutCoord >= cMinOp && cutCoord <= cMaxOp;
			const spanRun = Math.abs(op.dir[runIdx]) * op.width;
			const xLeftMm = spanRun >= 200 ? op.center[runIdx] - spanRun / 2 : op.center[runIdx] - op.wallThickness / 2;
			const xRightMm = spanRun >= 200 ? op.center[runIdx] + spanRun / 2 : op.center[runIdx] + op.wallThickness / 2;
			const localSill = op.kind === 'door' ? 0 : Math.max(0, op.sill);
			const sillMm = elev + localSill;
			const maxHead = sIdx + 1 < sorted.length ? clearTop : elev + safeH;
			const headMm = Math.min(maxHead, sillMm + op.height);

			projectedOpenings.push({
				id: op.id,
				storyId: st.id,
				kind: op.kind,
				xLeftMm,
				xRightMm,
				sillMm,
				headMm,
				widthMm: Math.round(op.width),
				heightMm: Math.round(op.height),
				isCut,
			});
		}
	}

	const topStory = sorted[sorted.length - 1];
	const topSoffit = topStory.elevationMm + Math.max(2000, topStory.heightMm);
	const roofElevationMm = topSoffit + slabThicknessMm;
	const topSlabExtent = slabs[slabs.length - 1];
	slabs.push({
		storyId: 'ROOF',
		label: 'ROOF',
		xMinMm: topSlabExtent?.xMinMm ?? runMinAll,
		xMaxMm: topSlabExtent?.xMaxMm ?? runMaxAll,
		bottomMm: topSoffit,
		topMm: roofElevationMm,
		isRoof: true,
	});

	if (sorted.length === 1) {
		datums.push({ label: 'CLG', elevationMm: topSoffit });
	}
	datums.push({ label: 'ROOF', elevationMm: roofElevationMm });
	datums.push({ label: 'PAR', elevationMm: roofElevationMm + parapetHeightMm });

	cutWalls.sort((a, b) => (a.baseMm - b.baseMm) || (a.xLeftMm - b.xLeftMm));

	const targetOrientation = isB ? 'y' : 'x';
	const gridMarkers: SectionGridMarker[] = (gridAxes ?? [])
		.filter(g => g.orientation === targetOrientation)
		.map(g => ({ label: g.label, xMm: g.positionMm }));

	const baseElevationMm = sorted[0].elevationMm;
	const firstStoryH = Math.max(2000, sorted[0].heightMm);

	return {
		axis,
		label,
		viewDirectionLabel,
		cutPositionMm: cutCoord,
		cutY: cutCoord,
		xMinMm: runMinAll,
		xMaxMm: runMaxAll,
		spanMm: Math.max(1000, runMaxAll - runMinAll),
		storyHeightMm: firstStoryH,
		baseElevationMm,
		roofElevationMm,
		totalHeightMm: Math.max(firstStoryH, roofElevationMm - baseElevationMm),
		storyCount: sorted.length,
		slabThicknessMm,
		parapetHeightMm,
		slabs,
		datums,
		cutWalls,
		openings: projectedOpenings,
		gridMarkers,
	};
}

/**
 * Computes a live 2D Building Section projection along horizontal Section A-A (looking North)
 * or vertical Section B-B (looking East) for a single story.
 */
export function buildBuildingSection(
	graph: WallTopologyGraph,
	openings: readonly ResolvedOpening[],
	bounds: Bounds2D | undefined,
	storyHeightMm = 3000,
	cutPosMm?: number,
	gridAxes?: readonly StructuralGridAxis[],
	axis: SectionAxis = 'A',
): BuildingSectionProjection {
	return buildMultiStoryBuildingSection(
		[{ id: 'S1', name: 'FFL', elevationMm: 0, heightMm: Math.max(2000, storyHeightMm), graph, openings }],
		bounds,
		cutPosMm,
		gridAxes,
		axis,
	);
}
