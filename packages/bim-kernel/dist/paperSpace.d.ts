import type { Bounds2D, MiteredWallSegment, Point2D, ResolvedOpening } from './types.js';
import { AutoDimensionItem } from './detailing.js';
import type { DetectedRoom } from './rooms.js';
import type { CalloutMarker, StructuralGridAxis } from './annotations.js';
import type { SheetSchedules } from './schedules.js';
import type { BuildingSectionProjection } from './section.js';
import { BuildingElevationProjection, CardinalDirection } from './buildingElevation.js';
export type PaperSizeId = 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'ARCH_D';
export type PaperOrientation = 'landscape' | 'portrait';
export type SheetViewportMode = 'plan' | 'plan+section' | 'section' | 'plan+sectionB' | 'sectionB' | 'elevN' | 'elevS' | 'elevE' | 'elevW' | 'elevations4';
export declare function isSectionOnlyViewport(mode: SheetViewportMode): boolean;
export declare function isPlanAndSectionViewport(mode: SheetViewportMode): boolean;
export declare function hasSectionViewport(mode: SheetViewportMode): boolean;
export declare function isElevationViewport(mode: SheetViewportMode): boolean;
export declare function elevationDirectionForViewport(mode: SheetViewportMode): CardinalDirection | undefined;
export declare function isPlanOmittedViewport(mode: SheetViewportMode): boolean;
export interface PaperSizeSpec {
    readonly id: PaperSizeId;
    readonly label: string;
    /** Short side [mm]. */
    readonly shortMm: number;
    /** Long side [mm]. */
    readonly longMm: number;
}
export declare const PAPER_SIZES: Readonly<Record<PaperSizeId, PaperSizeSpec>>;
export declare const STANDARD_SCALES: readonly number[];
export interface SheetTitleBlock {
    readonly projectName: string;
    readonly sheetTitle: string;
    readonly sheetNumber: string;
    readonly storyName: string;
    readonly drawnBy: string;
    readonly date: string;
    readonly revision: string;
}
export type PlotStyleMode = 'color' | 'monochrome';
export interface SheetConfig {
    readonly paperSize: PaperSizeId;
    readonly orientation: PaperOrientation;
    /** Architectural scale denominator `N` for `1:N`, or `'auto'` to fit the model cleanly. */
    readonly scale: number | 'auto';
    /** Which viewport(s) to place on the sheet: Floor Plan only, Plan + Section A-A, or Section A-A only. */
    readonly viewportMode?: SheetViewportMode;
    /** Plot color mode for Paper Space preview, vector PDF, and AutoCAD DXF output. */
    readonly plotStyle?: PlotStyleMode;
    /** Multiplier applied to vector lineweights (default `1.0`, clamped `0.25..4.0`). */
    readonly lineweightScale?: number;
    /** When true, renders the Drawing Sheet Index table (all sheets in the drawing set) in the right-hand table column. */
    readonly showSheetIndex?: boolean;
    readonly titleBlock: SheetTitleBlock;
}
export interface SheetIndexRow {
    readonly sheetNumber: string;
    readonly sheetTitle: string;
    readonly scaleLabel: string;
    readonly revision: string;
}
/** Builds normalized Drawing Sheet Index rows from the active multi-sheet drawing set. */
export declare function buildSheetIndexRows(sheets: readonly DrawingSheet[]): SheetIndexRow[];
export declare const DEFAULT_SHEET_CONFIG: SheetConfig;
export interface DrawingSheet {
    readonly id: string;
    readonly config: SheetConfig;
}
export interface PersistedDrawingSet {
    readonly activeSheetId?: string;
    readonly sheets: readonly DrawingSheet[];
}
/**
 * Validates and normalizes a persisted `drawingSet` block from `architecture.json`.
 * Returns `undefined` if absent or malformed so legacy `saengine.architecture/1` files fall back cleanly.
 */
export declare function sanitizePersistedDrawingSet(raw: unknown): PersistedDrawingSet | undefined;
/**
 * Creates a standard 4-sheet architectural drawing set (A-101 Plan, A-200 Elevations,
 * A-301 Section A-A, A-302 Section B-B) ready for Paper Space switching and multi-page PDF plotting.
 */
export declare function createDefaultDrawingSet(baseTitleBlock?: Partial<SheetTitleBlock>): DrawingSheet[];
export interface RectMm {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
export interface ResolvedElevationViewport {
    readonly direction: CardinalDirection;
    readonly rect: RectMm;
    readonly scaleDenominator: number;
    readonly modelCenter: Point2D;
}
export interface ResolvedSheetLayout {
    readonly widthMm: number;
    readonly heightMm: number;
    /** Outer drawing border inset from paper edge [mm]. */
    readonly border: RectMm;
    /** Primary scaled model viewport rectangle [mm] (origin bottom-left of paper). */
    readonly viewport: RectMm;
    /** Optional scaled Section viewport rectangle [mm] when `viewportMode` includes section. */
    readonly sectionViewport?: RectMm;
    /** Optional scaled Building Elevation viewport(s) [mm] when `viewportMode` is an elevation sheet. */
    readonly elevationViewports?: readonly ResolvedElevationViewport[];
    /** Title block rectangle [mm] (bottom-right inside border). */
    readonly titleBlockRect: RectMm;
    /** Optional right-hand schedule strip rectangle [mm] above the title block. */
    readonly scheduleRect?: RectMm;
    /** Resolved scale denominator `N` (meaning `1:N`) for primary viewport. */
    readonly scaleDenominator: number;
    /** Model point [mm] placed at the center of `viewport`. */
    readonly modelCenter: Point2D;
    /** Resolved scale denominator `N` for the Section viewport. */
    readonly sectionScaleDenominator?: number;
    /** Section model point [mm] placed at the center of `sectionViewport`. */
    readonly sectionModelCenter?: Point2D;
}
export interface SheetGeometryInput {
    readonly miteredWalls: readonly MiteredWallSegment[];
    readonly openings: readonly ResolvedOpening[];
    readonly bounds: Bounds2D | undefined;
    readonly section?: BuildingSectionProjection;
    readonly sectionB?: BuildingSectionProjection;
    readonly elevations?: Readonly<Partial<Record<CardinalDirection, BuildingElevationProjection>>>;
    readonly unitSystem?: 'si' | 'imperial';
    readonly gridLines?: readonly (readonly [Point2D, Point2D])[];
    readonly gridAxes?: readonly StructuralGridAxis[];
    readonly callouts?: readonly CalloutMarker[];
    readonly roomLabels?: readonly {
        readonly text: string;
        readonly position: Point2D;
    }[];
    readonly detectedRooms?: readonly DetectedRoom[];
    readonly autoDims?: readonly AutoDimensionItem[];
    readonly schedules?: SheetSchedules;
    readonly sheetIndex?: readonly SheetIndexRow[];
    readonly showHatch?: boolean;
    readonly showRooms?: boolean;
    readonly showAnnotations?: boolean;
    readonly showSchedules?: boolean;
}
/** Returns paper dimensions `[widthMm, heightMm]` for a given size and orientation. */
export declare function paperDimensionsMm(sizeId: PaperSizeId, orientation: PaperOrientation): readonly [number, number];
/** Computes the 2D model-space bounding box [mm] of a Building Section projection including datums & grid bubbles. */
export declare function sectionBoundsMm(section: BuildingSectionProjection): Bounds2D;
/** Computes the complete Paper Space layout (border, title block, plan/section viewports, optional schedule column, and exact 1:N scale). */
export declare function resolveSheetLayout(config: SheetConfig, bounds: Bounds2D | undefined, reserveScheduleColumn?: boolean, section?: BuildingSectionProjection, elevations?: Readonly<Partial<Record<CardinalDirection, BuildingElevationProjection>>>): ResolvedSheetLayout;
/** Projects a model-space point [mm] into paper-space [mm] (origin bottom-left of paper). */
export declare function modelToPaperMm(pt: Point2D, layout: ResolvedSheetLayout): Point2D;
/** Projects a Section A-A point `[xMm, elevationMm]` into paper-space [mm] inside `layout.sectionViewport`. */
export declare function sectionToPaperMm(pt: Point2D, layout: ResolvedSheetLayout): Point2D;
/** Projects a Building Elevation point `[uMm, elevationMm]` into paper-space [mm] inside `vp.rect`. */
export declare function elevationToPaperMm(pt: Point2D, vp: ResolvedElevationViewport): Point2D;
/**
 * Generates a true vector PDF 1.4 document (`Uint8Array`) of the architectural sheet at exact
 * physical paper size and scale `1:N` — zero external dependencies, 100% crisp vector output.
 */
export declare function exportSheetToPdf(config: SheetConfig, geom: SheetGeometryInput): Uint8Array;
/**
 * Generates a multi-page vector PDF 1.4 drawing set (`Uint8Array`) containing all sheets in order,
 * each with its own MediaBox paper size, scale, viewport mode, and title block.
 */
export declare function exportDrawingSetToPdf(sheets: readonly DrawingSheet[], geom: SheetGeometryInput): Uint8Array;
/**
 * Generates a valid AutoCAD DXF (AC1009 / R12 compatible) sheet drawing containing layered walls,
 * doors, windows, structural grids, and scaled paper-space border + title block.
 */
export declare function exportSheetToDxf(config: SheetConfig, geom: SheetGeometryInput): string;
