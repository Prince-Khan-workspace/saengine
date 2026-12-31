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

export interface BuildingSectionProjection {
	readonly label: string;
	/** World Y coordinate of the horizontal section cut line [mm]. */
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
 * Computes a stacked multi-story 2D Building Section projection along horizontal Section A-A
 * (looking North), including all story cut walls, floor-to-floor slabs, roof slab, parapet walls,
 * elevation datum levels, projected doors/windows, and structural X-grid markers.
 */
export function buildMultiStoryBuildingSection(
	stories: readonly SectionStoryInput[],
	bounds: Bounds2D | undefined,
	cutY?: number,
	gridAxes?: readonly StructuralGridAxis[],
): BuildingSectionProjection {
	const slabThicknessMm = 150;
	const parapetHeightMm = 900;

	const sorted = [...stories].sort((a, b) => a.elevationMm - b.elevationMm);
	const hasAnyWalls = sorted.some(s => s.graph.segments.length > 0);

	if (!sorted.length || !hasAnyWalls) {
		const fallbackH = sorted[0]?.heightMm ? Math.max(2000, sorted[0].heightMm) : 3000;
		const roofTop = fallbackH + slabThicknessMm;
		return {
			label: 'SECTION A-A',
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

	const yCut = cutY ?? (minY + maxY) / 2;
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

		// Per-story horizontal slab extent (falls back to overall building X bounds)
		let stMinX = Infinity;
		let stMaxX = -Infinity;
		for (const seg of st.graph.segments) {
			const halfT = seg.thickness * 0.5;
			stMinX = Math.min(stMinX, seg.start[0] - halfT, seg.end[0] - halfT);
			stMaxX = Math.max(stMaxX, seg.start[0] + halfT, seg.end[0] + halfT);
		}
		if (!Number.isFinite(stMinX)) {
			stMinX = minX;
			stMaxX = maxX;
		}

		const datumName = shortDatumName(st.name, sIdx, sorted.length);
		slabs.push({
			storyId: st.id,
			label: datumName,
			xMinMm: stMinX,
			xMaxMm: stMaxX,
			bottomMm: elev - slabThicknessMm,
			topMm: elev,
			isRoof: false,
		});
		datums.push({ label: datumName, elevationMm: elev });

		// Intersect every wall segment on this story with y = yCut
		for (const seg of st.graph.segments) {
			const y1 = seg.start[1];
			const y2 = seg.end[1];
			const halfT = seg.thickness * 0.5;
			const minSegY = Math.min(y1, y2) - halfT;
			const maxSegY = Math.max(y1, y2) + halfT;
			if (yCut < minSegY || yCut > maxSegY) {
				continue;
			}
			const dy = y2 - y1;
			if (Math.abs(dy) < 50) {
				continue;
			}
			const t = Math.max(0, Math.min(1, (yCut - y1) / dy));
			const xHit = seg.start[0] + t * (seg.end[0] - seg.start[0]);
			const coreLayer = seg.layers.find(l => l.role === 'core') ?? seg.layers[0];
			const material = coreLayer?.material ?? 'Masonry';
			const hatch = classifyWallHatch(material, coreLayer?.role ?? 'core');

			cutWalls.push({
				wallId: seg.wallId,
				storyId: st.id,
				xLeftMm: xHit - halfT,
				xRightMm: xHit + halfT,
				baseMm: elev,
				topMm: sIdx + 1 < sorted.length ? clearTop : elev + safeH,
				material,
				hatch,
			});
		}

		// Project openings on this story visible when looking North from y = yCut
		for (const op of st.openings) {
			const halfW = op.width * 0.5;
			const yMinOp = Math.min(op.center[1] - Math.abs(op.dir[1]) * halfW, op.center[1] + Math.abs(op.dir[1]) * halfW) - op.wallThickness * 0.5;
			const yMaxOp = Math.max(op.center[1] - Math.abs(op.dir[1]) * halfW, op.center[1] + Math.abs(op.dir[1]) * halfW) + op.wallThickness * 0.5;
			if (yMaxOp < yCut - 20) {
				continue;
			}
			const isCut = yCut >= yMinOp && yCut <= yMaxOp;
			const spanX = Math.abs(op.dir[0]) * op.width;
			const xLeftMm = spanX >= 200 ? op.center[0] - spanX / 2 : op.center[0] - op.wallThickness / 2;
			const xRightMm = spanX >= 200 ? op.center[0] + spanX / 2 : op.center[0] + op.wallThickness / 2;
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
		xMinMm: topSlabExtent?.xMinMm ?? minX,
		xMaxMm: topSlabExtent?.xMaxMm ?? maxX,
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

	const gridMarkers: SectionGridMarker[] = (gridAxes ?? [])
		.filter(g => g.orientation === 'x')
		.map(g => ({ label: g.label, xMm: g.positionMm }));

	const baseElevationMm = sorted[0].elevationMm;
	const firstStoryH = Math.max(2000, sorted[0].heightMm);

	return {
		label: 'SECTION A-A',
		cutY: yCut,
		xMinMm: minX,
		xMaxMm: maxX,
		spanMm: Math.max(1000, maxX - minX),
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
 * for a single story.
 */
export function buildBuildingSection(
	graph: WallTopologyGraph,
	openings: readonly ResolvedOpening[],
	bounds: Bounds2D | undefined,
	storyHeightMm = 3000,
	cutY?: number,
	gridAxes?: readonly StructuralGridAxis[],
): BuildingSectionProjection {
	return buildMultiStoryBuildingSection(
		[{ id: 'S1', name: 'FFL', elevationMm: 0, heightMm: Math.max(2000, storyHeightMm), graph, openings }],
		bounds,
		cutY,
		gridAxes,
	);
}
