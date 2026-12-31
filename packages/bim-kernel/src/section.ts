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

export interface BuildingSectionProjection {
	readonly label: string;
	/** World Y coordinate of the horizontal section cut line [mm]. */
	readonly cutY: number;
	readonly xMinMm: number;
	readonly xMaxMm: number;
	readonly spanMm: number;
	readonly storyHeightMm: number;
	readonly slabThicknessMm: number;
	readonly parapetHeightMm: number;
	readonly cutWalls: readonly SectionCutWall[];
	readonly openings: readonly SectionProjectedOpening[];
	readonly gridMarkers: readonly SectionGridMarker[];
}

/**
 * Computes a live 2D Building Section projection along horizontal Section A-A (looking North)
 * including cut walls with material hatch classification, floor/roof slabs, parapet walls,
 * projected openings (doors & windows with sill/head heights), and structural X-grid markers.
 */
export function buildBuildingSection(
	graph: WallTopologyGraph,
	openings: readonly ResolvedOpening[],
	bounds: Bounds2D | undefined,
	storyHeightMm = 3000,
	cutY?: number,
	gridAxes?: readonly StructuralGridAxis[],
): BuildingSectionProjection {
	const safeH = Math.max(2000, storyHeightMm);
	const slabThicknessMm = 150;
	const parapetHeightMm = 900;

	if (!bounds || !graph.segments.length) {
		return {
			label: 'SECTION A-A',
			cutY: 0,
			xMinMm: 0,
			xMaxMm: 6000,
			spanMm: 6000,
			storyHeightMm: safeH,
			slabThicknessMm,
			parapetHeightMm,
			cutWalls: [],
			openings: [],
			gridMarkers: [],
		};
	}

	const yCut = cutY ?? (bounds.minY + bounds.maxY) / 2;
	const cutWalls: SectionCutWall[] = [];

	// Intersect every wall segment with horizontal cut plane y = yCut
	for (const seg of graph.segments) {
		const y1 = seg.start[1];
		const y2 = seg.end[1];
		const halfT = seg.thickness * 0.5;
		const minSegY = Math.min(y1, y2) - halfT;
		const maxSegY = Math.max(y1, y2) + halfT;
		if (yCut < minSegY || yCut > maxSegY) {
			continue;
		}
		const dy = y2 - y1;
		// Skip walls running almost parallel to the cut line unless the cut passes directly through their thickness
		if (Math.abs(dy) < 50) {
			continue;
		}
		const t = Math.max(0, Math.min(1, (yCut - y1) / dy));
		const xHit = seg.start[0] + t * (seg.end[0] - seg.start[0]);
		const coreLayer = seg.layers.find(l => l.role === 'core') ?? seg.layers[0];
		const material = coreLayer?.material ?? 'Masonry';
		const hatch = classifyWallHatch(material, coreLayer?.role ?? 'core');
		const baseMm = 0;
		const topMm = safeH;

		cutWalls.push({
			wallId: seg.wallId,
			xLeftMm: xHit - halfT,
			xRightMm: xHit + halfT,
			baseMm,
			topMm,
			material,
			hatch,
		});
	}

	cutWalls.sort((a, b) => a.xLeftMm - b.xLeftMm);

	// Project openings visible when looking North from y = yCut
	const projectedOpenings: SectionProjectedOpening[] = [];
	for (const op of openings) {
		const halfW = op.width * 0.5;
		const yMinOp = Math.min(op.center[1] - Math.abs(op.dir[1]) * halfW, op.center[1] + Math.abs(op.dir[1]) * halfW) - op.wallThickness * 0.5;
		const yMaxOp = Math.max(op.center[1] - Math.abs(op.dir[1]) * halfW, op.center[1] + Math.abs(op.dir[1]) * halfW) + op.wallThickness * 0.5;
		if (yMaxOp < yCut - 20) {
			// Behind the viewer (South of Section A-A)
			continue;
		}
		const isCut = yCut >= yMinOp && yCut <= yMaxOp;
		const spanX = Math.abs(op.dir[0]) * op.width;
		const xLeftMm = spanX >= 200 ? op.center[0] - spanX / 2 : op.center[0] - op.wallThickness / 2;
		const xRightMm = spanX >= 200 ? op.center[0] + spanX / 2 : op.center[0] + op.wallThickness / 2;
		const sillMm = op.kind === 'door' ? 0 : Math.max(0, op.sill);
		const headMm = Math.min(safeH, sillMm + op.height);

		projectedOpenings.push({
			id: op.id,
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

	const gridMarkers: SectionGridMarker[] = (gridAxes ?? [])
		.filter(g => g.orientation === 'x')
		.map(g => ({ label: g.label, xMm: g.positionMm }));

	return {
		label: 'SECTION A-A',
		cutY: yCut,
		xMinMm: bounds.minX,
		xMaxMm: bounds.maxX,
		spanMm: Math.max(1000, bounds.maxX - bounds.minX),
		storyHeightMm: safeH,
		slabThicknessMm,
		parapetHeightMm,
		cutWalls,
		openings: projectedOpenings,
		gridMarkers,
	};
}
