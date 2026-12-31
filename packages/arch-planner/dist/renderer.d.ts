import type { MiteredWallSegment, Point2D, ResolvedOpening, SnapResult, TempDimension, WallElevationProjection, WallNode } from '../../bim-kernel/dist/index.js';
import { Camera2D } from './camera.js';
import { ArchPlannerTheme } from './theme.js';
/** Compatible with SAEngine's CadLayerSpec / CadEntitySpec for structural underlays & previews. */
export interface OverlayLayer {
    readonly name: string;
    readonly color: number;
    readonly linetype?: string;
}
export type OverlayEntity = {
    readonly kind: 'line';
    readonly layer: string;
    readonly start: Point2D;
    readonly end: Point2D;
} | {
    readonly kind: 'circle';
    readonly layer: string;
    readonly center: Point2D;
    readonly radius: number;
} | {
    readonly kind: 'polyline';
    readonly layer: string;
    readonly points: readonly Point2D[];
    readonly closed?: boolean;
} | {
    readonly kind: 'text';
    readonly layer: string;
    readonly position: Point2D;
    readonly height: number;
    readonly text: string;
};
export interface OverlayDrawing {
    readonly layers: readonly OverlayLayer[];
    readonly entities: readonly OverlayEntity[];
}
export interface GripHandle {
    readonly id: string;
    readonly kind: 'wallNode' | 'wallOffset' | 'openingSlide' | 'openingFlip' | 'elevSill' | 'elevSlide';
    readonly targetId: string;
    readonly openingKind?: 'door' | 'window';
    readonly wallId?: string;
    readonly screen: Point2D;
    readonly world: Point2D;
    readonly radiusPx: number;
}
export interface DimPillHitbox {
    readonly dim: TempDimension;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
export interface PlanRenderData {
    readonly miteredWalls: readonly MiteredWallSegment[];
    readonly openings: readonly ResolvedOpening[];
    readonly nodes: readonly WallNode[];
    readonly selectedWallId?: string;
    readonly selectedOpeningId?: string;
    readonly underlay?: OverlayDrawing;
    readonly preview?: OverlayDrawing;
    readonly tempDims: readonly TempDimension[];
    readonly snap?: SnapResult;
    readonly hoveredGripId?: string;
    readonly light: boolean;
}
export interface RenderResult {
    readonly grips: readonly GripHandle[];
    readonly dimPills: readonly DimPillHitbox[];
}
/** Renders the complete 2D Architectural Plan frame and returns interactive grip & dimension hitboxes. */
export declare function renderPlanFrame(ctx: CanvasRenderingContext2D, cam: Camera2D, data: PlanRenderData, theme: ArchPlannerTheme): RenderResult;
/** Renders a live 2D Wall Elevation frame for direct opening/sill dragging. */
export declare function renderElevationFrame(ctx: CanvasRenderingContext2D, widthPx: number, heightPx: number, elev: WallElevationProjection, selectedOpeningId: string | undefined, hoveredGripId: string | undefined, theme: ArchPlannerTheme, unitSystem?: 'si' | 'imperial'): {
    readonly grips: readonly GripHandle[];
    readonly toElevMm: (sx: number, sy: number) => Point2D;
};
