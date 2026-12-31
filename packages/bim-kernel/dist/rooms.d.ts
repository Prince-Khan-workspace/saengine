import type { Bounds2D, Point2D } from './types.js';
import type { WallTopologyGraph } from './wallGraph.js';
export interface DetectedRoom {
    readonly id: string;
    /** Matched user room name or auto-assigned label (`Room 1`, `Room 2`, ...). */
    readonly name: string;
    /** Closed counter-clockwise centerline polygon [mm]. */
    readonly polygon: readonly Point2D[];
    /** Interior label anchor point guaranteed to lie inside the room [mm]. */
    readonly labelPoint: Point2D;
    /** Axis-aligned bounding box of the room centerline [mm]. */
    readonly bounds: Bounds2D;
    /** Gross centerline area [m²]. */
    readonly grossAreaM2: number;
    /** Net clear interior floor area after subtracting half wall thicknesses [m²]. */
    readonly clearAreaM2: number;
    /** Formatted area label (`18.40 m²` or `198.1 ft²`). */
    readonly areaLabel: string;
    /** Clear interior horizontal span [mm]. */
    readonly clearWidthMm: number;
    /** Clear interior vertical span [mm]. */
    readonly clearDepthMm: number;
    /** Compact clear size string (`4.20 × 3.50 m`). */
    readonly clearSizeLabel: string;
    /** Horizontal interior clear dimension line (witness endpoints strictly at inner wall faces) [mm]. */
    readonly clearDimX: {
        readonly start: Point2D;
        readonly end: Point2D;
        readonly label: string;
    };
    /** Vertical interior clear dimension line (witness endpoints strictly at inner wall faces) [mm]. */
    readonly clearDimY: {
        readonly start: Point2D;
        readonly end: Point2D;
        readonly label: string;
    };
}
export interface RoomLabelHint {
    readonly name: string;
    readonly position: Point2D;
}
/** Formats an area in m² according to the active unit system. */
export declare function formatAreaM2(areaM2: number, unitSystem?: 'si' | 'imperial'): string;
/** Standard ray-casting point-in-polygon test. */
export declare function pointInPolygon(pt: Point2D, poly: readonly Point2D[]): boolean;
/**
 * Automatically detects enclosed room polygons from a `WallTopologyGraph` using planar face
 * extraction (including automatic T-junction and crossing-wall splitting), computes net clear
 * floor areas (`m²` / `ft²`), and derives interior room clear dimensions.
 */
export declare function detectRooms(graph: WallTopologyGraph, unitSystem?: 'si' | 'imperial', labelHints?: readonly RoomLabelHint[]): readonly DetectedRoom[];
