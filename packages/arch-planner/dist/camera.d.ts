import type { Bounds2D, Point2D } from '../../bim-kernel/dist/index.js';
/**
 * 2D architectural camera mapping world millimetres (X right, Y up) to CSS pixels (X right, Y down).
 */
export declare class Camera2D {
    /** World coordinate [mm] currently centered in the viewport. */
    centerX: number;
    centerY: number;
    /** Scale in CSS pixels per millimetre. */
    pxPerMm: number;
    widthPx: number;
    heightPx: number;
    setViewport(widthPx: number, heightPx: number): void;
    /** World millimetres per CSS pixel. */
    unitsPerPixel(): number;
    toScreen(pt: Point2D): Point2D;
    toWorld(sx: number, sy: number): Point2D;
    panByPixels(dxPx: number, dyPx: number): void;
    /** Zooms smoothly around the screen point `(sx, sy)` so the world point under the cursor stays fixed. */
    zoomAt(sx: number, sy: number, factor: number): void;
    /** Fits `bounds` [mm] comfortably inside the viewport with `paddingPx` margin. */
    zoomExtents(bounds: Bounds2D | undefined, paddingPx?: number): void;
}
