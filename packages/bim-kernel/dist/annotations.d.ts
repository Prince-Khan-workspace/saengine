import type { Bounds2D, Point2D } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
export interface ExplicitGridInput {
    readonly x?: readonly {
        readonly id?: string;
        readonly label?: string;
        readonly position: number;
    }[];
    readonly y?: readonly {
        readonly id?: string;
        readonly label?: string;
        readonly position: number;
    }[];
}
export interface StructuralGridAxis {
    readonly id: string;
    /** Standard architectural axis label (`A`, `B`, `C` for X; `1`, `2`, `3` for Y). */
    readonly label: string;
    readonly orientation: 'x' | 'y';
    readonly positionMm: number;
    readonly lineStart: Point2D;
    readonly lineEnd: Point2D;
    readonly bubbleCenter: Point2D;
    readonly bubbleRadiusMm: number;
}
export interface CalloutMarker {
    readonly id: string;
    readonly kind: 'section' | 'elevation';
    /** Primary identifier (`A` for Section A-A; `N`, `S`, `E`, `W` for Elevations). */
    readonly label: string;
    /** Referenced sheet number (`A-301`, `A-201`, ...). */
    readonly sheetRef: string;
    readonly cutStart?: Point2D;
    readonly cutEnd?: Point2D;
    readonly center: Point2D;
    readonly secondaryCenter?: Point2D;
    /** Unit vector pointing in the direction of view. */
    readonly viewDir: Point2D;
    readonly radiusMm: number;
}
/**
 * Builds architectural structural grid axes with bubbles (`A, B, C...` along North for vertical X
 * axes, and `1, 2, 3...` along East for horizontal Y axes so they never collide with South/West
 * exterior dimension chains). Uses explicit structural grids when provided, or infers major wall
 * axes automatically from the wall topology graph.
 */
export declare function buildStructuralGridBubbles(graph: WallTopologyGraph, bounds: Bounds2D | undefined, explicitGrids?: ExplicitGridInput): readonly StructuralGridAxis[];
/**
 * Generates standard architectural Section A–A (horizontal), Section B–B (vertical), and 4-way
 * Exterior Elevation callout markers (N / S / E / W) positioned cleanly outside the building
 * envelope and dimension/grid bands.
 */
export declare function buildDefaultCalloutMarkers(bounds: Bounds2D | undefined, sectionCutY?: number, sectionCutX?: number): readonly CalloutMarker[];
