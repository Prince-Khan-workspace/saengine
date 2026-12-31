/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { dist2D } from './wallGraph.js';
/** Default storey height when a wall does not specify an explicit height [mm]. */
const DEFAULT_WALL_HEIGHT_MM = 3000;
/**
 * Projects a wall and all of its hosted doors and windows into a 2D Wall Elevation coordinate
 * frame (X = distance along wall path [mm], Y = elevation above base [mm]).
 */
export function buildWallElevation(wall, openings, storyHeightMm = DEFAULT_WALL_HEIGHT_MM) {
    let lengthMm = 0;
    for (let i = 0; i < wall.path.length - 1; i++) {
        lengthMm += dist2D(wall.path[i], wall.path[i + 1]);
    }
    const heightMm = wall.height && wall.height > 0 ? wall.height : storyHeightMm;
    const baseOffsetMm = wall.baseOffset ?? 0;
    const hosted = openings
        .filter(o => o.wallId === wall.id)
        .map(o => {
        const xStartMm = Math.max(0, o.wallOffset - o.width / 2);
        const xEndMm = Math.min(lengthMm, o.wallOffset + o.width / 2);
        const yBottomMm = Math.max(0, o.sill);
        const yTopMm = Math.min(heightMm, yBottomMm + o.height);
        return {
            kind: o.kind,
            id: o.id,
            xStartMm,
            xEndMm,
            yBottomMm,
            yTopMm,
            widthMm: o.width,
            heightMm: o.height,
            sillMm: yBottomMm,
            style: o.style,
            flip: o.flip,
        };
    })
        .sort((a, b) => a.xStartMm - b.xStartMm);
    return {
        wallId: wall.id,
        lengthMm,
        heightMm,
        baseOffsetMm,
        openings: hosted,
    };
}
/** Clamps a dragged window sill height in Elevation view to fit cleanly inside the wall height [mm]. */
export function clampWindowSill(sillMm, windowHeightMm, wallHeightMm) {
    const maxSill = Math.max(0, wallHeightMm - windowHeightMm - 50);
    return Math.round(Math.max(0, Math.min(maxSill, sillMm)));
}
//# sourceMappingURL=elevation.js.map