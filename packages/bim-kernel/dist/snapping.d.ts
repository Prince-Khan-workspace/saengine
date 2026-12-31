import type { Point2D, SnapResult } from './types.js';
import { WallTopologyGraph } from './wallGraph.js';
export interface SnapSettings {
    readonly enabled: boolean;
    readonly endpoint: boolean;
    readonly midpoint: boolean;
    readonly intersection: boolean;
    readonly perpendicular: boolean;
    readonly grid: boolean;
    readonly ortho: boolean;
    readonly polar: boolean;
    readonly polarStepDeg: number;
    readonly otrack: boolean;
    /** Snap radius in world millimetres (typically `SNAP_PIXELS * unitsPerPixel`). */
    readonly radiusMm: number;
}
export declare const DEFAULT_SNAP_SETTINGS: SnapSettings;
export interface SnapContext {
    readonly graph: WallTopologyGraph;
    /** Grid intersection points (e.g. from structural grids). */
    readonly gridPoints?: readonly Point2D[];
    /** Extra reference segments (structural beams, grid lines, etc.). */
    readonly extraSegments?: readonly (readonly [Point2D, Point2D])[];
    /** Base point of the active rubber-band tool (for Ortho, Polar, and Perpendicular snaps). */
    readonly basePoint?: Point2D;
}
/**
 * Resolves the highest-priority precision object snap, plus Polar/Ortho/OTRACK alignment guides,
 * for a raw pointer position in world millimetres.
 */
export declare function resolveSnap(rawPoint: Point2D, ctx: SnapContext, settings?: SnapSettings): SnapResult;
