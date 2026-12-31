/** 2D point in world millimetres (X right, Y up). */
export type Point2D = readonly [x: number, y: number];
/** 2D axis-aligned bounding box in world millimetres. */
export interface Bounds2D {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
}
/** One material layer of a wall assembly (left-to-right across the wall thickness). */
export interface WallLayerSpec {
    readonly material: string;
    readonly thickness: number;
    readonly unitWeight?: number;
    /** Optional role for visual styling and cleanup priority (core layers join core-to-core). */
    readonly role?: 'core' | 'finish' | 'insulation' | 'cavity';
}
/** Wall type definition (compatible with SAEngine IWallType). */
export interface WallTypeSpec {
    readonly id: string;
    readonly name: string;
    readonly layers: readonly WallLayerSpec[];
    readonly locationLine?: 'center' | 'left' | 'right';
}
/** A single architectural wall polyline on a storey (compatible with SAEngine IArchWall). */
export interface ArchWallInput {
    readonly id: string;
    readonly type: string;
    readonly base: string;
    readonly top?: string;
    readonly height?: number;
    readonly baseOffset?: number;
    readonly path: readonly Point2D[];
    readonly structuralRef?: string;
}
export type DoorStyleKind = 'single' | 'double' | 'sliding';
export type WindowStyleKind = 'fixed' | 'casement' | 'sliding';
export interface DoorTypeSpec {
    readonly id: string;
    readonly name: string;
    readonly style?: DoorStyleKind;
    readonly width: number;
    readonly height: number;
    readonly frame?: number;
    readonly leafCount?: number;
    readonly swing?: 'left' | 'right' | 'both' | 'none';
    readonly sill?: number;
    readonly lintel?: number;
}
export interface WindowTypeSpec {
    readonly id: string;
    readonly name: string;
    readonly style?: WindowStyleKind;
    readonly width: number;
    readonly height: number;
    readonly sill?: number;
    readonly frame?: number;
    readonly leafCount?: number;
    readonly swing?: 'inward' | 'outward' | 'left' | 'right' | 'none';
    readonly lintel?: number;
}
export interface ArchDoorInput {
    readonly id: string;
    readonly type: string;
    readonly wall: string;
    readonly offset: number;
    readonly flip?: boolean;
}
export interface ArchWindowInput {
    readonly id: string;
    readonly type: string;
    readonly wall: string;
    readonly offset: number;
    readonly sill?: number;
}
export interface ArchRoomInput {
    readonly id: string;
    readonly story: string;
    readonly point: Point2D;
    readonly name: string;
    readonly number?: string;
    readonly polygon?: readonly Point2D[];
    readonly areaM2?: number;
}
/** A wall topology node where one or more wall segments meet. */
export interface WallNode {
    readonly id: string;
    readonly point: Point2D;
    /** References to wall endpoints meeting at this node. */
    readonly refs: readonly {
        readonly wallId: string;
        readonly vertexIndex: number;
    }[];
}
/** A single straight segment of a wall, referencing its start/end topology nodes. */
export interface WallSegment {
    readonly id: string;
    readonly wallId: string;
    readonly segmentIndex: number;
    readonly startNodeId: string;
    readonly endNodeId: string;
    readonly start: Point2D;
    readonly end: Point2D;
    readonly length: number;
    /** Unit direction vector along start -> end. */
    readonly dir: Point2D;
    /** Unit left normal vector (-dy, dx). */
    readonly normal: Point2D;
    readonly thickness: number;
    readonly leftOffset: number;
    readonly rightOffset: number;
    readonly layers: readonly WallLayerSpec[];
}
/** One mitered material layer polygon belonging to a wall segment. */
export interface MiteredLayerPolygon {
    readonly material: string;
    readonly role: 'core' | 'finish' | 'insulation' | 'cavity';
    readonly thickness: number;
    /** Closed 4-point (or clipped) polygon in CCW order. */
    readonly polygon: readonly Point2D[];
}
/** Computed 2D plan geometry for one wall segment after L/T/X corner cleanup. */
export interface MiteredWallSegment {
    readonly segment: WallSegment;
    /** Overall wall boundary polygon (left edge start->end, right edge end->start). */
    readonly outline: readonly Point2D[];
    /** Individual layer polygons across the wall thickness. */
    readonly layerPolygons: readonly MiteredLayerPolygon[];
    /** Sub-intervals along [0, length] where solid wall exists (after subtracting doors/windows). */
    readonly solidSpans: readonly (readonly [startMm: number, endMm: number])[];
}
/** Resolved 2D geometry for a hosted door or window on a wall segment. */
export interface ResolvedOpening {
    readonly kind: 'door' | 'window';
    readonly id: string;
    readonly wallId: string;
    readonly segmentIndex: number;
    /** Distance along the wall's full polyline path to the opening centre [mm]. */
    readonly wallOffset: number;
    /** Distance along this segment to the opening centre [mm]. */
    readonly segmentOffset: number;
    readonly width: number;
    readonly height: number;
    readonly sill: number;
    readonly frame: number;
    readonly wallThickness: number;
    readonly center: Point2D;
    readonly dir: Point2D;
    readonly normal: Point2D;
    readonly flip: boolean;
    readonly style: string;
    readonly swing: string;
    /** Clear opening rectangle in world coordinates (4 corners). */
    readonly cutout: readonly Point2D[];
    /** Distance from segment start to opening start jamb [mm]. */
    readonly distFromStart: number;
    /** Distance from opening end jamb to segment end [mm]. */
    readonly distFromEnd: number;
}
/** A live editable temporary dimension shown during drawing or selection. */
export interface TempDimension {
    readonly id: string;
    readonly kind: 'wallLength' | 'openingStart' | 'openingEnd' | 'wallOffset';
    readonly targetId: string;
    readonly from: Point2D;
    readonly to: Point2D;
    readonly offsetDir: Point2D;
    readonly valueMm: number;
    readonly label: string;
    readonly editable: boolean;
}
/** Object snap modes supported by the kernel. */
export type SnapKind = 'grid' | 'endpoint' | 'midpoint' | 'intersection' | 'perpendicular' | 'nearest' | 'polar' | 'ortho' | 'otrack';
/** A guide line drawn when Polar, Ortho, or OTRACK alignment is active. */
export interface SnapGuide {
    readonly kind: 'polar' | 'ortho' | 'otrack';
    readonly from: Point2D;
    readonly to: Point2D;
}
export interface SnapResult {
    readonly point: Point2D;
    readonly kind: SnapKind | 'free';
    readonly label: string;
    readonly guides: readonly SnapGuide[];
}
/** A 2D Wall Elevation projection for interactive opening/sill editing. */
export interface WallElevationProjection {
    readonly wallId: string;
    readonly lengthMm: number;
    readonly heightMm: number;
    readonly baseOffsetMm: number;
    readonly openings: readonly {
        readonly kind: 'door' | 'window';
        readonly id: string;
        readonly xStartMm: number;
        readonly xEndMm: number;
        readonly yBottomMm: number;
        readonly yTopMm: number;
        readonly widthMm: number;
        readonly heightMm: number;
        readonly sillMm: number;
        readonly style: string;
        readonly flip: boolean;
    }[];
}
