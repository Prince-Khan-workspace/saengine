import type { ArchDoorInput, ArchWallInput, ArchWindowInput, DoorTypeSpec, WallTypeSpec, WindowTypeSpec } from './types.js';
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
/**
 * Generates clean 3D architectural geometry (wall faces with true polygonal door/window cutouts,
 * opening panels, and wall top caps) directly from `saengine.architecture/1` inputs in <2ms.
 */
export declare function buildWalls3DGeometry(input: StoryWalls3DInput): Arch3DGeometryResult;
