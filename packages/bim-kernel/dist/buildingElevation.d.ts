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
/**
 * Computes a stacked multi-story 2D Exterior Building Elevation projection for any cardinal
 * direction (`N`, `S`, `E`, `W`), projecting exterior wall faces sorted back-to-front by depth,
 * non-occluded doors/windows, floor slab bands, roof/parapet profile, datum levels, and
 * correctly oriented structural grid markers.
 */
export declare function buildMultiStoryBuildingElevation(stories: readonly SectionStoryInput[], bounds: Bounds2D | undefined, direction: CardinalDirection, gridAxes?: readonly StructuralGridAxis[]): BuildingElevationProjection;
/** Single-story convenience wrapper around `buildMultiStoryBuildingElevation`. */
export declare function buildBuildingElevation(graph: WallTopologyGraph, openings: readonly ResolvedOpening[], bounds: Bounds2D | undefined, storyHeightMm?: number, direction?: CardinalDirection, gridAxes?: readonly StructuralGridAxis[]): BuildingElevationProjection;
/** Computes the 2D model-space bounding box [mm] of a Building Elevation including datums and grid bubbles. */
export declare function elevationBoundsMm(elev: BuildingElevationProjection): Bounds2D;
