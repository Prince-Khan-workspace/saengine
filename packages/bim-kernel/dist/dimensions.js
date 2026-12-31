/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { add2D, scale2D } from './wallGraph.js';
/** Formats a millimetre length for temporary dimension labels. */
export function formatLengthMm(mm, unitSystem = 'si') {
    if (unitSystem === 'imperial') {
        const totalInches = mm / 25.4;
        const feet = Math.floor(totalInches / 12);
        const inches = Math.round((totalInches - feet * 12) * 2) / 2;
        if (inches >= 12) {
            return `${feet + 1}'-0"`;
        }
        return `${feet}'-${inches}"`;
    }
    const rounded = Math.round(mm);
    if (Math.abs(rounded) >= 10000) {
        return `${(rounded / 1000).toFixed(2)} m`;
    }
    return `${rounded} mm`;
}
/**
 * Parses a user-typed length string into SI millimetres.
 * Supports:
 * - bare numbers (interpreted as mm, e.g. `3500` -> 3500)
 * - metres (`3.5m`, `3.5 m` -> 3500)
 * - centimetres (`350cm` -> 3500)
 * - millimetres (`3500mm` -> 3500)
 * - feet & inches (`12'6"`, `12'-6"`, `12' 6.5"`, `12'`, `36"`)
 * Returns `undefined` if the input is invalid or non-positive.
 */
export function parseLengthInput(raw) {
    const text = raw.trim().toLowerCase();
    if (!text) {
        return undefined;
    }
    // Feet and optional inches: e.g. 12'6", 12'-6.5", 12'
    const ftIn = text.match(/^(\d+(?:\.\d+)?)\s*'(?:[\s-]*(\d+(?:\.\d+)?)\s*"?)?$/);
    if (ftIn) {
        const feet = Number(ftIn[1]);
        const inches = ftIn[2] ? Number(ftIn[2]) : 0;
        const mm = (feet * 12 + inches) * 25.4;
        return Number.isFinite(mm) && mm > 0 ? Math.round(mm * 100) / 100 : undefined;
    }
    // Inches only: e.g. 36" or 36in
    const inOnly = text.match(/^(\d+(?:\.\d+)?)\s*(?:"|in)$/);
    if (inOnly) {
        const mm = Number(inOnly[1]) * 25.4;
        return Number.isFinite(mm) && mm > 0 ? Math.round(mm * 100) / 100 : undefined;
    }
    // Metric with optional unit (default mm)
    const metric = text.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/);
    if (metric) {
        const value = Number(metric[1]);
        const unit = metric[2] ?? 'mm';
        const scale = unit === 'm' ? 1000 : unit === 'cm' ? 10 : 1;
        const mm = value * scale;
        return Number.isFinite(mm) && mm > 0 ? Math.round(mm * 100) / 100 : undefined;
    }
    return undefined;
}
/** Builds the editable temporary dimension for a selected wall segment. */
export function wallTempDimensions(seg, unitSystem = 'si') {
    return [{
            id: `dim:wall:${seg.id}`,
            kind: 'wallLength',
            targetId: seg.id,
            from: seg.start,
            to: seg.end,
            offsetDir: seg.normal,
            valueMm: seg.length,
            label: formatLengthMm(seg.length, unitSystem),
            editable: true,
        }];
}
/** Builds live jamb-to-corner editable temporary dimensions for a selected door or window. */
export function openingTempDimensions(opening, seg, unitSystem = 'si') {
    const halfW = opening.width / 2;
    const jambStart = add2D(seg.start, scale2D(seg.dir, Math.max(0, opening.segmentOffset - halfW)));
    const jambEnd = add2D(seg.start, scale2D(seg.dir, Math.min(seg.length, opening.segmentOffset + halfW)));
    const dims = [];
    if (opening.distFromStart > 1) {
        dims.push({
            id: `dim:openingStart:${opening.id}`,
            kind: 'openingStart',
            targetId: opening.id,
            from: seg.start,
            to: jambStart,
            offsetDir: seg.normal,
            valueMm: opening.distFromStart,
            label: formatLengthMm(opening.distFromStart, unitSystem),
            editable: true,
        });
    }
    if (opening.distFromEnd > 1) {
        dims.push({
            id: `dim:openingEnd:${opening.id}`,
            kind: 'openingEnd',
            targetId: opening.id,
            from: jambEnd,
            to: seg.end,
            offsetDir: seg.normal,
            valueMm: opening.distFromEnd,
            label: formatLengthMm(opening.distFromEnd, unitSystem),
            editable: true,
        });
    }
    return dims;
}
/** Builds a live drawing temporary dimension from `start` to `end` while chaining a wall. */
export function drawingTempDimension(start, end, unitSystem = 'si') {
    const len = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (len < 1) {
        return undefined;
    }
    const nx = -(end[1] - start[1]) / len;
    const ny = (end[0] - start[0]) / len;
    return {
        id: 'dim:drawing',
        kind: 'wallLength',
        targetId: 'drawing',
        from: start,
        to: end,
        offsetDir: [nx, ny],
        valueMm: len,
        label: formatLengthMm(len, unitSystem),
        editable: true,
    };
}
//# sourceMappingURL=dimensions.js.map