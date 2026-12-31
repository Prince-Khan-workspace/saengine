import type { ArchWallInput, ResolvedOpening, WallElevationProjection } from './types.js';
/**
 * Projects a wall and all of its hosted doors and windows into a 2D Wall Elevation coordinate
 * frame (X = distance along wall path [mm], Y = elevation above base [mm]).
 */
export declare function buildWallElevation(wall: ArchWallInput, openings: readonly ResolvedOpening[], storyHeightMm?: number): WallElevationProjection;
/** Clamps a dragged window sill height in Elevation view to fit cleanly inside the wall height [mm]. */
export declare function clampWindowSill(sillMm: number, windowHeightMm: number, wallHeightMm: number): number;
