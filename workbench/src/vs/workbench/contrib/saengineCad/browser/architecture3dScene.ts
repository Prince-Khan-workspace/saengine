/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { buildWalls3DGeometry as BuildWalls3DGeometryFn, DoorTypeSpec, WallTypeSpec, WindowTypeSpec } from '@saengine/bim-kernel';
import type { ModelerEntity, ModelerScene, ModelPoint } from '@saengine/fem-viewer';
import { type IArchitecture, type IArchRef, type IRoomOutline, roofEffectiveOutline } from './architectureModel.js';

export interface IArch3DSceneBundle {
	readonly scene: ModelerScene;
	/** Maps a 3D ModelerEntity key (`area:<id>` or `block:<id>`) back to the owning `IArchRef`. */
	readonly idMap: ReadonlyMap<string, IArchRef>;
	/** Maps an `IArchRef` key (`${kind}:${id}`) to all 3D ModelerEntities representing it. */
	readonly refToEntities: ReadonlyMap<string, readonly ModelerEntity[]>;
	/** Active story elevation [mm] for the 3D work plane. */
	readonly activeElevation: number;
}

export interface IArch3DSceneOptions {
	readonly activeStory: string;
	readonly elevations: ReadonlyMap<string, number>;
	readonly allStories: boolean;
	readonly roomsByStory?: ReadonlyMap<string, IRoomOutline>;
	readonly gridX?: readonly number[];
	readonly gridY?: readonly number[];
	readonly buildWalls3DGeometry: typeof BuildWalls3DGeometryFn;
}

function refKey(ref: IArchRef): string {
	return `${ref.kind}:${ref.id}`;
}

function entityKey(entity: ModelerEntity): string {
	return `${entity.kind}:${entity.id}`;
}

/**
 * Builds a live Three.js `ModelerScene` from `IArchitecture` for the synchronized 2D ↔ 3D split
 * viewport. Uses `@saengine/bim-kernel`'s `buildWalls3DGeometry` so doors and windows cut real
 * polygonal openings in wall faces and remain individually selectable in 3D.
 */
export function buildArchitecture3dScene(arch: IArchitecture, options: IArch3DSceneOptions): IArch3DSceneBundle {
	const { activeStory, elevations, allStories, roomsByStory, gridX, gridY, buildWalls3DGeometry } = options;
	const activeElevation = elevations.get(activeStory) ?? 0;

	const idMap = new Map<string, IArchRef>();
	const refToEntities = new Map<string, ModelerEntity[]>();
	const register = (entity: ModelerEntity, ref: IArchRef) => {
		idMap.set(entityKey(entity), ref);
		const rk = refKey(ref);
		let list = refToEntities.get(rk);
		if (!list) {
			list = [];
			refToEntities.set(rk, list);
		}
		list.push(entity);
	};

	const storyMatch = (story: string) => allStories || story === activeStory;
	const walls = arch.walls.filter(w => storyMatch(w.base));
	const wallIds = new Set(walls.map(w => w.id));
	const doors = arch.doors.filter(d => wallIds.has(d.wall));
	const windows = arch.windows.filter(w => wallIds.has(w.wall));

	const wallTypes = new Map<string, WallTypeSpec>(arch.wallTypes.map(t => [t.id, {
		id: t.id,
		name: t.name,
		layers: t.layers.map(l => ({ material: l.material, thickness: l.thickness })),
	}]));
	const doorTypes = new Map<string, DoorTypeSpec>(arch.doorTypes.map(t => [t.id, {
		id: t.id,
		name: t.name,
		width: t.width,
		height: t.height,
	}]));
	const windowTypes = new Map<string, WindowTypeSpec>(arch.windowTypes.map(t => [t.id, {
		id: t.id,
		name: t.name,
		width: t.width,
		height: t.height,
		sill: t.sill,
	}]));

	const geom = buildWalls3DGeometry({
		walls: walls.map(w => ({
			id: w.id,
			type: w.type,
			base: w.base,
			top: w.top,
			height: w.height,
			baseOffset: w.baseOffset,
			path: w.path,
			structuralRef: w.structuralRef,
		})),
		doors: doors.map(d => ({ id: d.id, type: d.type, wall: d.wall, offset: d.offset, flip: d.flip })),
		windows: windows.map(w => ({ id: w.id, type: w.type, wall: w.wall, offset: w.offset, sill: w.sill })),
		wallTypes,
		doorTypes,
		windowTypes,
		elevations,
	});

	const areas: { readonly id: string; readonly outline: readonly ModelPoint[]; readonly openings: readonly (readonly ModelPoint[])[]; readonly kind: string }[] = [];
	const blocks: { readonly id: string; readonly outline: readonly ModelPoint[]; readonly extrusion: ModelPoint; readonly supported: boolean }[] = [];

	for (const f of geom.faces) {
		areas.push({
			id: f.id,
			outline: f.outline,
			openings: f.openings,
			kind: f.surfaceKind,
		});
		register({ kind: 'area', id: f.id }, { kind: f.entityKind, id: f.entityId });
	}

	// Curtain walls as vertical glazed faces
	for (const cw of arch.curtainWalls) {
		if (!storyMatch(cw.base) || cw.path.length < 2) {
			continue;
		}
		const baseZ = (elevations.get(cw.base) ?? 0) + (cw.baseOffset ?? 0);
		const topZ = cw.height ? baseZ + cw.height : (cw.top ? (elevations.get(cw.top) ?? baseZ + 3000) : baseZ + 3000);
		for (let i = 0; i < cw.path.length - 1; i++) {
			const a = cw.path[i];
			const b = cw.path[i + 1];
			const id = `curtainWalls:${cw.id}:${i}`;
			areas.push({
				id,
				outline: [[a[0], a[1], baseZ], [b[0], b[1], baseZ], [b[0], b[1], topZ], [a[0], a[1], topZ]],
				openings: [],
				kind: 'slab',
			});
			register({ kind: 'area', id }, { kind: 'curtainWalls', id: cw.id });
		}
	}

	// Rooms on the active story as translucent floor plates
	if (roomsByStory) {
		for (const [roomId, outline] of roomsByStory) {
			if (outline.net.length < 3) {
				continue;
			}
			const id = `rooms:${roomId}`;
			areas.push({
				id,
				outline: outline.net.map(p => [p[0], p[1], activeElevation + 10] as ModelPoint),
				openings: [],
				kind: 'slab',
			});
			register({ kind: 'area', id }, { kind: 'rooms', id: roomId });
		}
	}

	// Roofs as 3D blocks at their story elevation
	for (const roof of arch.roofs) {
		if (!storyMatch(roof.story)) {
			continue;
		}
		const outline = roofEffectiveOutline(roof);
		if (outline.length < 3) {
			continue;
		}
		const baseZ = (elevations.get(roof.story) ?? 0) + (roof.baseOffset ?? 0);
		const roofType = arch.roofTypes.find(t => t.id === roof.type);
		const thickness = roofType ? Math.max(150, roofType.layers.reduce((s, l) => s + l.thickness, 0)) : 250;
		const id = `roofs:${roof.id}`;
		blocks.push({
			id,
			outline: outline.map(p => [p[0], p[1], baseZ] as ModelPoint),
			extrusion: [0, 0, thickness],
			supported: true,
		});
		register({ kind: 'block', id }, { kind: 'roofs', id: roof.id });
	}

	// Conceptual masses as extruded 3D blocks
	for (const mass of arch.masses ?? []) {
		if (!mass.outline || mass.outline.length < 3) {
			continue;
		}
		const baseZ = mass.baseElevation ?? activeElevation;
		const id = `masses:${mass.id}`;
		blocks.push({
			id,
			outline: mass.outline.map(p => [p[0], p[1], baseZ] as ModelPoint),
			extrusion: [0, 0, Math.max(500, mass.height)],
			supported: true,
		});
		register({ kind: 'block', id }, { kind: 'masses', id: mass.id });
	}

	// Structural grid lines on the active story's elevation
	const gridLines: (readonly [ModelPoint, ModelPoint])[] = [];
	const gridPoints: ModelPoint[] = [];
	if (gridX && gridX.length && gridY && gridY.length) {
		const minX = Math.min(...gridX) - 1000;
		const maxX = Math.max(...gridX) + 1000;
		const minY = Math.min(...gridY) - 1000;
		const maxY = Math.max(...gridY) + 1000;
		for (const x of gridX) {
			gridLines.push([[x, minY, activeElevation], [x, maxY, activeElevation]]);
		}
		for (const y of gridY) {
			gridLines.push([[minX, y, activeElevation], [maxX, y, activeElevation]]);
		}
		for (const x of gridX) {
			for (const y of gridY) {
				gridPoints.push([x, y, activeElevation]);
			}
		}
	}

	return {
		scene: {
			gridLines,
			gridPoints,
			members: [],
			areas,
			supports: [],
			blocks,
		},
		idMap,
		refToEntities,
		activeElevation,
	};
}
