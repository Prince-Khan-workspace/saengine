/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
const MIN_PX_PER_MM = 0.002;
const MAX_PX_PER_MM = 4.0;
/**
 * 2D architectural camera mapping world millimetres (X right, Y up) to CSS pixels (X right, Y down).
 */
export class Camera2D {
    /** World coordinate [mm] currently centered in the viewport. */
    centerX = 4000;
    centerY = 3000;
    /** Scale in CSS pixels per millimetre. */
    pxPerMm = 0.08;
    widthPx = 800;
    heightPx = 600;
    setViewport(widthPx, heightPx) {
        this.widthPx = Math.max(1, widthPx);
        this.heightPx = Math.max(1, heightPx);
    }
    /** World millimetres per CSS pixel. */
    unitsPerPixel() {
        return 1 / this.pxPerMm;
    }
    toScreen(pt) {
        const sx = (pt[0] - this.centerX) * this.pxPerMm + this.widthPx / 2;
        const sy = this.heightPx / 2 - (pt[1] - this.centerY) * this.pxPerMm;
        return [sx, sy];
    }
    toWorld(sx, sy) {
        const wx = (sx - this.widthPx / 2) / this.pxPerMm + this.centerX;
        const wy = (this.heightPx / 2 - sy) / this.pxPerMm + this.centerY;
        return [wx, wy];
    }
    panByPixels(dxPx, dyPx) {
        this.centerX -= dxPx / this.pxPerMm;
        this.centerY += dyPx / this.pxPerMm;
    }
    /** Zooms smoothly around the screen point `(sx, sy)` so the world point under the cursor stays fixed. */
    zoomAt(sx, sy, factor) {
        const before = this.toWorld(sx, sy);
        this.pxPerMm = Math.max(MIN_PX_PER_MM, Math.min(MAX_PX_PER_MM, this.pxPerMm * factor));
        const after = this.toWorld(sx, sy);
        this.centerX += before[0] - after[0];
        this.centerY += before[1] - after[1];
    }
    /** Fits `bounds` [mm] comfortably inside the viewport with `paddingPx` margin. */
    zoomExtents(bounds, paddingPx = 48) {
        if (!bounds) {
            this.centerX = 4000;
            this.centerY = 3000;
            this.pxPerMm = 0.08;
            return;
        }
        const bw = Math.max(1000, bounds.maxX - bounds.minX);
        const bh = Math.max(1000, bounds.maxY - bounds.minY);
        const availW = Math.max(60, this.widthPx - paddingPx * 2);
        const availH = Math.max(60, this.heightPx - paddingPx * 2);
        this.centerX = (bounds.minX + bounds.maxX) / 2;
        this.centerY = (bounds.minY + bounds.maxY) / 2;
        this.pxPerMm = Math.max(MIN_PX_PER_MM, Math.min(MAX_PX_PER_MM, Math.min(availW / bw, availH / bh)));
    }
}
//# sourceMappingURL=camera.js.map