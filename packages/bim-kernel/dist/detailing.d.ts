import type { Bounds2D, Point2D, ResolvedOpening, WallLayerSpec } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
export type WallHatchPattern = 'brick' | 'concrete' | 'insulation' | 'none';
export interface HatchSegment {
    readonly a: Point2D;
    readonly b: Point2D;
}
export interface AutoDimensionItem {
    readonly id: string;
    /** First witness point on the building [mm]. */
    readonly p1: Point2D;
    /** Second witness point on the building [mm]. */
    readonly p2: Point2D;
    /** Start of the offset dimension line [mm]. */
    readonly dimStart: Point2D;
    /** End of the offset dimension line [mm]. */
    readonly dimEnd: Point2D;
    readonly valueMm: number;
    readonly label: string;
    readonly orientation: 'horizontal' | 'vertical';
    /** 1 = inner segment/opening chain, 2 = outer overall chain. */
    readonly tier: 1 | 2;
}
/** Classifies a wall layer's material/role into a standard architectural hatch pattern. */
export declare function classifyWallHatch(material: string, role?: WallLayerSpec['role']): WallHatchPattern;
/**
 * Generates clipped vector hatch segments for a mitered wall layer polygon.
 * - `brick`: 45° diagonal ANSI31 parallel lines
 * - `concrete`: 45° + 135° cross-hatch pattern
 * - `insulation`: crisp architectural batt zigzag across the layer
 */
export declare function generatePolygonHatchSegments(polygon: readonly Point2D[], pattern: WallHatchPattern, spacingMm?: number): readonly HatchSegment[];
/**
 * Builds automatic architectural exterior dimension chains (inner wall/opening chain + outer
 * overall building width & depth) around the bounding box of the floor plan.
 */
export declare function buildAutoDimensionChains(graph: WallTopologyGraph, openings: readonly ResolvedOpening[], bounds: Bounds2D | undefined, unitSystem?: 'si' | 'imperial'): readonly AutoDimensionItem[];
