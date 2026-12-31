/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
	ArchDoorInput,
	ArchWallInput,
	ArchWindowInput,
	DoorTypeSpec,
	Point2D,
	WallTypeSpec,
	WindowTypeSpec,
} from './types.js';
import { buildWallGraph } from './wallGraph.js';
import { resolveOpenings } from './openings.js';

/** 3D point in project millimetres (X right, Y north, Z up). */
export type Point3D = readonly [x: number, y: number, z: number];

/** A 3D planar face with optional polygonal cutouts (e.g. a wall face with window/door holes). */
export interface ArchFace3D {
	readonly id: string;
	readonly entityKind: 'walls' | 'doors' | 'windows' | 'rooms' | 'curtainWalls' | 'ceilings';
	readonly entityId: string;
	readonly surfaceKind: 'wall' | 'slab';
	readonly outline: readonly Point3D[];
	readonly openings: readonly (readonly Point3D[])[];
}

/** A 3D extruded solid block (e.g. roof, conceptual mass, or solid wall cap). */
export interface ArchBlock3D {
	readonly id: string;
	readonly entityKind: 'walls' | 'roofs' | 'masses' | 'doors' | 'windows';
	readonly entityId: string;
	readonly outline: readonly Point3D[];
	readonly extrusion: Point3D;
}

export interface Arch3DGeometryResult {
	readonly faces: readonly ArchFace3D[];
	readonly blocks: readonly ArchBlock3D[];
}

export interface StoryWalls3DInput {
	readonly walls: readonly ArchWallInput[];
	readonly doors: readonly ArchDoorInput[];
	readonly windows: readonly ArchWindowInput[];
	readonly wallTypes: ReadonlyMap<string, WallTypeSpec>;
	readonly doorTypes: ReadonlyMap<string, DoorTypeSpec>;
	readonly windowTypes: ReadonlyMap<string, WindowTypeSpec>;
	/** Base elevation of each story id [mm]. */
	readonly elevations: ReadonlyMap<string, number>;
	/** Default story height when a wall has no explicit `height` or `top` [mm]. */
	readonly defaultHeightMm?: number;
}

function wallElevationRange(
	wall: ArchWallInput,
	elevations: ReadonlyMap<string, number>,
	defaultHeightMm: number,
): { readonly baseZ: number; readonly topZ: number } {
	const baseFloor = elevations.get(wall.base) ?? 0;
	const baseZ = baseFloor + (wall.baseOffset ?? 0);
	if (wall.height !== undefined && wall.height > 0) {
		return { baseZ, topZ: baseZ + wall.height };
	}
	if (wall.top !== undefined) {
		const topFloor = elevations.get(wall.top);
		if (topFloor !== undefined && topFloor > baseZ) {
			return { baseZ, topZ: topFloor };
		}
	}
	const above = [...elevations.values()].filter(z => z > baseFloor).sort((a, b) => a - b);
	const topZ = above.length ? Math.max(baseZ + 500, above[0]) : baseZ + defaultHeightMm;
	return { baseZ, topZ };
}

function pt3(p: Point2D, z: number): Point3D {
	return [p[0], p[1], z];
}

/**
 * Generates clean 3D architectural geometry (wall faces with true polygonal door/window cutouts,
 * opening panels, and wall top caps) directly from `saengine.architecture/1` inputs in <2ms.
 */
export function buildWalls3DGeometry(input: StoryWalls3DInput): Arch3DGeometryResult {
	const defaultH = input.defaultHeightMm ?? 3000;
	const faces: ArchFace3D[] = [];
	const blocks: ArchBlock3D[] = [];

	const graph = buildWallGraph(input.walls, input.wallTypes);
	const resolved = resolveOpenings(graph, input.doors, input.windows, input.doorTypes, input.windowTypes);
	const wallById = new Map(input.walls.map(w => [w.id, w]));

	for (const seg of graph.segments) {
		const wall = wallById.get(seg.wallId);
		if (!wall || seg.length < 1) {
			continue;
		}
		const { baseZ, topZ } = wallElevationRange(wall, input.elevations, defaultH);
		const wallHeight = Math.max(100, topZ - baseZ);
		const halfT = seg.thickness / 2;
		const [dx, dy] = seg.dir;
		const [nx, ny] = seg.normal;

		// Openings hosted on this specific wall segment
		const segOpenings = resolved.openings.filter(o => o.wallId === seg.wallId && o.segmentIndex === seg.segmentIndex);

		const makeSideFace = (sideSign: 1 | -1, suffix: string): void => {
			const ox = nx * halfT * sideSign;
			const oy = ny * halfT * sideSign;
			const p0: Point2D = [seg.start[0] + ox, seg.start[1] + oy];
			const p1: Point2D = [seg.end[0] + ox, seg.end[1] + oy];

			const outline: Point3D[] = sideSign === 1
				? [pt3(p0, baseZ), pt3(p1, baseZ), pt3(p1, topZ), pt3(p0, topZ)]
				: [pt3(p1, baseZ), pt3(p0, baseZ), pt3(p0, topZ), pt3(p1, topZ)];

			const holes: Point3D[][] = [];
			for (const op of segOpenings) {
				const s0 = Math.max(10, op.segmentOffset - op.width / 2);
				const s1 = Math.min(seg.length - 10, op.segmentOffset + op.width / 2);
				if (s1 - s0 < 20) {
					continue;
				}
				const z0 = baseZ + Math.max(op.kind === 'door' ? 5 : 20, op.sill);
				const z1 = Math.min(topZ - 20, baseZ + op.sill + op.height);
				if (z1 - z0 < 20) {
					continue;
				}
				const q0: Point2D = [seg.start[0] + dx * s0 + ox, seg.start[1] + dy * s0 + oy];
				const q1: Point2D = [seg.start[0] + dx * s1 + ox, seg.start[1] + dy * s1 + oy];
				holes.push(
					sideSign === 1
						? [pt3(q0, z0), pt3(q1, z0), pt3(q1, z1), pt3(q0, z1)]
						: [pt3(q1, z0), pt3(q0, z0), pt3(q0, z1), pt3(q1, z1)],
				);
			}

			faces.push({
				id: `walls:${seg.wallId}:${seg.segmentIndex}:${suffix}`,
				entityKind: 'walls',
				entityId: seg.wallId,
				surfaceKind: 'wall',
				outline,
				openings: holes,
			});
		};

		makeSideFace(1, 'L');
		makeSideFace(-1, 'R');

		// Top cap strip of the wall so plan/iso views show real wall thickness
		const aL: Point2D = [seg.start[0] + nx * halfT, seg.start[1] + ny * halfT];
		const bL: Point2D = [seg.end[0] + nx * halfT, seg.end[1] + ny * halfT];
		const bR: Point2D = [seg.end[0] - nx * halfT, seg.end[1] - ny * halfT];
		const aR: Point2D = [seg.start[0] - nx * halfT, seg.start[1] - ny * halfT];
		faces.push({
			id: `walls:${seg.wallId}:${seg.segmentIndex}:top`,
			entityKind: 'walls',
			entityId: seg.wallId,
			surfaceKind: 'wall',
			outline: [pt3(aL, topZ), pt3(bL, topZ), pt3(bR, topZ), pt3(aR, topZ)],
			openings: [],
		});

		// Selectable 3D panels for each door and window hosted in this segment
		for (const op of segOpenings) {
			const s0 = Math.max(0, op.segmentOffset - op.width / 2);
			const s1 = Math.min(seg.length, op.segmentOffset + op.width / 2);
			if (s1 - s0 < 20) {
				continue;
			}
			const z0 = baseZ + Math.max(0, op.sill);
			const z1 = Math.min(topZ, baseZ + op.sill + Math.min(op.height, wallHeight));
			if (z1 - z0 < 20) {
				continue;
			}
			const q0: Point2D = [seg.start[0] + dx * s0, seg.start[1] + dy * s0];
			const q1: Point2D = [seg.start[0] + dx * s1, seg.start[1] + dy * s1];
			const kindKey = op.kind === 'door' ? 'doors' : 'windows';
			faces.push({
				id: `${kindKey}:${op.id}`,
				entityKind: kindKey,
				entityId: op.id,
				surfaceKind: 'slab',
				outline: [pt3(q0, z0), pt3(q1, z0), pt3(q1, z1), pt3(q0, z1)],
				openings: [],
			});
		}
	}

	return { faces, blocks };
}
