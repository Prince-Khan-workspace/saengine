import type { ArchWallInput, MiteredWallSegment, Point2D, WallLayerSpec, WallNode, WallSegment, WallTypeSpec } from './types.js';
/** Tolerance for welding coincident wall endpoints into a single topology node [mm]. */
export declare const NODE_WELD_MM = 2;
export declare function dist2D(a: Point2D, b: Point2D): number;
export declare function add2D(a: Point2D, b: Point2D): Point2D;
export declare function sub2D(a: Point2D, b: Point2D): Point2D;
export declare function scale2D(v: Point2D, s: number): Point2D;
export declare function dot2D(a: Point2D, b: Point2D): number;
export declare function cross2D(a: Point2D, b: Point2D): number;
/** Intersects two infinite lines (p + t*r) and (q + u*s). Returns null if nearly parallel. */
export declare function intersectLines(p: Point2D, r: Point2D, q: Point2D, s: Point2D): Point2D | null;
/** Infers a visual/cleanup role for a wall layer when not explicitly set. */
export declare function inferLayerRole(layer: WallLayerSpec): 'core' | 'finish' | 'insulation' | 'cavity';
/** Total thickness of a wall type [mm], defaulting to 125 mm if empty. */
export declare function wallTypeThickness(type: WallTypeSpec | undefined): number;
/** Returns signed offsets [leftOffset, rightOffset] from the wall's location line [mm]. */
export declare function wallSideOffsets(type: WallTypeSpec | undefined): readonly [left: number, right: number];
export interface WallTopologyGraph {
    readonly nodes: readonly WallNode[];
    readonly segments: readonly WallSegment[];
    readonly nodeMap: ReadonlyMap<string, WallNode>;
    /** Node ID -> segments incident to this node (either starting or ending there). */
    readonly adjacency: ReadonlyMap<string, readonly {
        readonly segment: WallSegment;
        readonly atStart: boolean;
    }[]>;
}
/**
 * Builds a connected wall topology graph by welding wall vertices within `weldMm` into shared
 * `WallNode` junctions and producing normalized `WallSegment` records.
 */
export declare function buildWallGraph(walls: readonly ArchWallInput[], wallTypes: ReadonlyMap<string, WallTypeSpec>, weldMm?: number): WallTopologyGraph;
/**
 * Computes full 2D mitered plan geometry (overall outline + individual multi-layer polygons)
 * for every wall segment in the graph, with optional opening cutout spans per segment.
 */
export declare function computeMiteredWalls(graph: WallTopologyGraph, cutoutsBySegment?: ReadonlyMap<string, readonly (readonly [number, number])[]>): readonly MiteredWallSegment[];
/** Subtracts a list of [start, end] cutout intervals from [min, max], returning sorted solid intervals. */
export declare function subtractSpans(min: number, max: number, cutouts: readonly (readonly [number, number])[]): readonly (readonly [number, number])[];
/**
 * Connected corner drag: moves a topology node to `newPoint` and stretches every wall vertex
 * meeting at that node simultaneously. Returns updated wall array.
 */
export declare function moveWallNode(walls: readonly ArchWallInput[], graph: WallTopologyGraph, nodeId: string, newPoint: Point2D): readonly ArchWallInput[];
/**
 * Parallel wall drag: shifts a wall segment perpendicular to itself by `deltaNormalMm` while
 * moving both of its endpoint nodes so connected perpendicular walls extend/trim cleanly.
 */
export declare function offsetWallSegment(walls: readonly ArchWallInput[], graph: WallTopologyGraph, segmentId: string, deltaNormalMm: number): readonly ArchWallInput[];
