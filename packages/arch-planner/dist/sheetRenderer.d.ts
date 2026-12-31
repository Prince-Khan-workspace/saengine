import { SheetConfig, SheetGeometryInput } from '../../bim-kernel/dist/index.js';
import type { ArchPlannerTheme } from './theme.js';
/**
 * Renders a crisp Paper Space architectural sheet preview (paper sheet with drop shadow,
 * architectural border, scaled clipped viewport, mitered walls, doors, windows, scale bar,
 * north arrow, and title block) onto an HTML5 Canvas 2D context.
 */
export declare function renderSheetFrame(ctx: CanvasRenderingContext2D, widthPx: number, heightPx: number, config: SheetConfig, geom: SheetGeometryInput, theme: ArchPlannerTheme): void;
