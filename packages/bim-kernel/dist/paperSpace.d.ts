import type { Bounds2D, MiteredWallSegment, Point2D, ResolvedOpening } from './types.js';
export type PaperSizeId = 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'ARCH_D';
export type PaperOrientation = 'landscape' | 'portrait';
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
export interface SheetConfig {
    readonly paperSize: PaperSizeId;
    readonly orientation: PaperOrientation;
    /** Architectural scale denominator `N` for `1:N`, or `'auto'` to fit the model cleanly. */
    readonly scale: number | 'auto';
    readonly titleBlock: SheetTitleBlock;
}
export declare const DEFAULT_SHEET_CONFIG: SheetConfig;
export interface RectMm {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
export interface ResolvedSheetLayout {
    readonly widthMm: number;
    readonly heightMm: number;
    /** Outer drawing border inset from paper edge [mm]. */
    readonly border: RectMm;
    /** Scaled model viewport rectangle [mm] (origin bottom-left of paper). */
    readonly viewport: RectMm;
    /** Title block rectangle [mm] (bottom-right inside border). */
    readonly titleBlockRect: RectMm;
    /** Resolved scale denominator `N` (meaning `1:N`). */
    readonly scaleDenominator: number;
    /** Model point [mm] placed at the center of `viewport`. */
    readonly modelCenter: Point2D;
}
export interface SheetGeometryInput {
    readonly miteredWalls: readonly MiteredWallSegment[];
    readonly openings: readonly ResolvedOpening[];
    readonly bounds: Bounds2D | undefined;
    readonly gridLines?: readonly (readonly [Point2D, Point2D])[];
    readonly roomLabels?: readonly {
        readonly text: string;
        readonly position: Point2D;
    }[];
}
/** Returns paper dimensions `[widthMm, heightMm]` for a given size and orientation. */
export declare function paperDimensionsMm(sizeId: PaperSizeId, orientation: PaperOrientation): readonly [number, number];
/** Computes the complete Paper Space layout (border, title block, viewport, and exact 1:N scale). */
export declare function resolveSheetLayout(config: SheetConfig, bounds: Bounds2D | undefined): ResolvedSheetLayout;
/** Projects a model-space point [mm] into paper-space [mm] (origin bottom-left of paper). */
export declare function modelToPaperMm(pt: Point2D, layout: ResolvedSheetLayout): Point2D;
/**
 * Generates a true vector PDF 1.4 document (`Uint8Array`) of the architectural sheet at exact
 * physical paper size and scale `1:N` — zero external dependencies, 100% crisp vector output.
 */
export declare function exportSheetToPdf(config: SheetConfig, geom: SheetGeometryInput): Uint8Array;
/**
 * Generates a valid AutoCAD DXF (AC1009 / R12 compatible) sheet drawing containing layered walls,
 * doors, windows, structural grids, and scaled paper-space border + title block.
 */
export declare function exportSheetToDxf(config: SheetConfig, geom: SheetGeometryInput): string;
