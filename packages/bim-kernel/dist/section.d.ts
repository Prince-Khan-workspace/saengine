import type { Bounds2D, ResolvedOpening } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
import type { StructuralGridAxis } from './annotations.js';
import { WallHatchPattern } from './detailing.js';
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
/**
 * Computes a stacked multi-story 2D Building Section projection along either horizontal Section A-A
 * (looking North, slicing along Y) or vertical Section B-B (looking East, slicing along X),
 * including all story cut walls, floor-to-floor slabs, roof slab, parapet walls, elevation datum
 * levels, projected doors/windows, and structural grid markers.
 */
export declare function buildMultiStoryBuildingSection(stories: readonly SectionStoryInput[], bounds: Bounds2D | undefined, cutPosMm?: number, gridAxes?: readonly StructuralGridAxis[], axis?: SectionAxis): BuildingSectionProjection;
/**
 * Computes a live 2D Building Section projection along horizontal Section A-A (looking North)
 * or vertical Section B-B (looking East) for a single story.
 */
export declare function buildBuildingSection(graph: WallTopologyGraph, openings: readonly ResolvedOpening[], bounds: Bounds2D | undefined, storyHeightMm?: number, cutPosMm?: number, gridAxes?: readonly StructuralGridAxis[], axis?: SectionAxis): BuildingSectionProjection;
