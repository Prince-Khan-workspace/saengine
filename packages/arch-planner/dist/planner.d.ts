import { ArchDoorInput, ArchWallInput, ArchWindowInput, CardinalDirection, DrawingSheet, ExplicitGridInput, DoorTypeSpec, Point2D, SheetConfig, SnapResult, SnapSettings, TempDimension, WallTypeSpec, WindowTypeSpec } from '../../bim-kernel/dist/index.js';
import { OverlayDrawing } from './renderer.js';
export type PlannerViewMode = 'plan' | 'elevation' | 'section' | 'sectionB' | 'elevN' | 'elevS' | 'elevE' | 'elevW' | 'sheet';
export interface ArchPlannerStoryInput {
    readonly id: string;
    readonly name: string;
    readonly elevationMm: number;
    readonly heightMm: number;
    readonly walls: readonly ArchWallInput[];
    readonly doors: readonly ArchDoorInput[];
    readonly windows: readonly ArchWindowInput[];
}
export interface ArchPlannerModelInput {
    readonly walls: readonly ArchWallInput[];
    readonly doors: readonly ArchDoorInput[];
    readonly windows: readonly ArchWindowInput[];
    readonly wallTypes: readonly WallTypeSpec[];
    readonly doorTypes: readonly DoorTypeSpec[];
    readonly windowTypes: readonly WindowTypeSpec[];
    readonly storyHeightMm?: number;
    readonly stories?: readonly ArchPlannerStoryInput[];
    readonly gridPoints?: readonly Point2D[];
    readonly explicitGrids?: ExplicitGridInput;
    /** Strict site boundary polygon in local project mm imported from 01 Soil Report. */
    readonly siteBoundaryMm?: readonly Point2D[];
}
export interface ArchPlannerCallbacks {
    /** Called when the user drags a wall corner node (all connected walls stretch together). */
    readonly onWallsChanged?: (walls: readonly ArchWallInput[]) => void;
    /** Called when the user slides a door or window along its host wall. */
    readonly onOpeningSlide?: (kind: 'door' | 'window', id: string, newWallOffsetMm: number) => void;
    /** Called when the user flips a door's swing direction. */
    readonly onOpeningFlip?: (doorId: string) => void;
    /** Called when the user drags a window's sill height in Wall Elevation view. */
    readonly onWindowSillChange?: (windowId: string, newSillMm: number) => void;
    /** Called on a plain canvas click (not a pan or grip drag). */
    readonly onClick?: (worldPoint: Point2D, doubleClick: boolean) => void;
    /** Called on pointer hover with the snapped world coordinate. */
    readonly onHover?: (worldPoint: Point2D, snap: SnapResult) => void;
    /** Called when the user edits a temporary dimension pill inline. */
    readonly onDimensionEdit?: (dim: TempDimension, newValueMm: number) => void;
    /** Called when the user drags the Section A–A cut line in 2D Plan view. */
    readonly onSectionCutChange?: (cutYMm: number) => void;
    /** Called when the user drags the vertical Section B–B cut line in 2D Plan view. */
    readonly onSectionCutBChange?: (cutXMm: number) => void;
    /** Called when the user clicks an N / S / E / W Exterior Elevation callout marker in 2D Plan view. */
    readonly onElevationCalloutClick?: (direction: CardinalDirection) => void;
}
export interface ArchPlannerOptions {
    readonly container: HTMLElement;
    readonly light?: boolean;
    readonly unitSystem?: 'si' | 'imperial';
    readonly callbacks?: ArchPlannerCallbacks;
}
export interface ArchPlannerDisplayOptions {
    readonly showHatch?: boolean;
    readonly showAutoDims?: boolean;
    readonly showRooms?: boolean;
    readonly showAnnotations?: boolean;
    readonly showSchedules?: boolean;
}
export interface ArchPlanner {
    setModel(model: ArchPlannerModelInput): void;
    setGenerated(drawing: OverlayDrawing): void;
    setPreview(drawing: OverlayDrawing | undefined): void;
    setSelection(selection: {
        readonly wallId?: string;
        readonly openingId?: string;
    }): void;
    setDrawingBase(basePoint: Point2D | undefined): void;
    setMode(mode: PlannerViewMode, wallId?: string): void;
    getMode(): PlannerViewMode;
    setSectionCutY(yMm: number | undefined): void;
    getSectionCutY(): number | undefined;
    setSectionCutX(xMm: number | undefined): void;
    getSectionCutX(): number | undefined;
    setSheetConfig(patch: Partial<SheetConfig>): void;
    getSheetConfig(): SheetConfig;
    getDrawingSet(): readonly DrawingSheet[];
    setDrawingSet(sheets: readonly DrawingSheet[], activeId?: string): void;
    getActiveSheetId(): string;
    selectSheet(sheetId: string): boolean;
    addSheet(preset?: Partial<SheetConfig>): DrawingSheet;
    duplicateActiveSheet(): DrawingSheet;
    moveSheet(sheetId: string, delta: -1 | 1): boolean;
    removeSheet(sheetId: string): boolean;
    exportSheetPdf(): Uint8Array;
    exportDrawingSetPdf(): Uint8Array;
    exportSheetDxf(): string;
    setDisplayOptions(patch: ArchPlannerDisplayOptions): void;
    setTheme(light: boolean): void;
    setBackground(rgbHex: number): void;
    setSnapSettings(patch: Partial<SnapSettings>): void;
    zoomExtents(): void;
    toWorld(clientX: number, clientY: number): Point2D;
    unitsPerPixel(): number;
    layout(): void;
    dispose(): void;
}
/**
 * Creates a standalone, multi-instance, Trusted-Types-safe 2D Architectural Plan & Wall Elevation
 * editor backed by `@saengine/bim-kernel`.
 */
export declare function createArchPlanner(options: ArchPlannerOptions): ArchPlanner;
