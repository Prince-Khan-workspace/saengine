import type { ArchDoorInput, ArchWindowInput, DoorTypeSpec, Point2D, ResolvedOpening, WindowTypeSpec } from './types.js';
import { WallTopologyGraph } from './wallGraph.js';
/**
 * Resolves all hosted doors and windows onto their host `WallSegment`s, computing exact world
 * cutouts, jamb-to-corner distances, and per-segment cutout intervals for clean wall splitting.
 */
export declare function resolveOpenings(graph: WallTopologyGraph, doors: readonly ArchDoorInput[], windows: readonly ArchWindowInput[], doorTypes: ReadonlyMap<string, DoorTypeSpec>, windowTypes: ReadonlyMap<string, WindowTypeSpec>): {
    readonly openings: readonly ResolvedOpening[];
    readonly cutoutsBySegment: ReadonlyMap<string, readonly (readonly [number, number])[]>;
};
/**
 * Projects a dragged world pointer onto an opening's host wall polyline and returns a new
 * clamped `wallOffset` [mm] so the opening slides smoothly along the wall without leaving it.
 */
export declare function slideOpeningAlongWall(graph: WallTopologyGraph, wallId: string, openingWidthMm: number, targetWorldPoint: Point2D, endMarginMm?: number): number | undefined;
