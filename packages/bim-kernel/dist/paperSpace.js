/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { classifyWallHatch, generatePolygonHatchSegments } from './detailing.js';
import { formatLengthMm } from './dimensions.js';
import { elevationBoundsMm } from './buildingElevation.js';
export function isSectionOnlyViewport(mode) {
    return mode === 'section' || mode === 'sectionB';
}
export function isPlanAndSectionViewport(mode) {
    return mode === 'plan+section' || mode === 'plan+sectionB';
}
export function hasSectionViewport(mode) {
    return isSectionOnlyViewport(mode) || isPlanAndSectionViewport(mode);
}
export function isElevationViewport(mode) {
    return mode === 'elevN' || mode === 'elevS' || mode === 'elevE' || mode === 'elevW' || mode === 'elevations4';
}
export function elevationDirectionForViewport(mode) {
    switch (mode) {
        case 'elevN': return 'N';
        case 'elevS': return 'S';
        case 'elevE': return 'E';
        case 'elevW': return 'W';
        default: return undefined;
    }
}
export function isPlanOmittedViewport(mode) {
    return isSectionOnlyViewport(mode) || isElevationViewport(mode);
}
export const PAPER_SIZES = {
    A4: { id: 'A4', label: 'ISO A4 (297 × 210 mm)', shortMm: 210, longMm: 297 },
    A3: { id: 'A3', label: 'ISO A3 (420 × 297 mm)', shortMm: 297, longMm: 420 },
    A2: { id: 'A2', label: 'ISO A2 (594 × 420 mm)', shortMm: 420, longMm: 594 },
    A1: { id: 'A1', label: 'ISO A1 (841 × 594 mm)', shortMm: 594, longMm: 841 },
    A0: { id: 'A0', label: 'ISO A0 (1189 × 841 mm)', shortMm: 841, longMm: 1189 },
    ARCH_D: { id: 'ARCH_D', label: 'ARCH D (914 × 610 mm)', shortMm: 610, longMm: 914 },
};
export const STANDARD_SCALES = [20, 25, 50, 75, 100, 150, 200, 250, 500];
/** Builds normalized Drawing Sheet Index rows from the active multi-sheet drawing set. */
export function buildSheetIndexRows(sheets) {
    return sheets.map(s => ({
        sheetNumber: s.config.titleBlock.sheetNumber || 'SHEET',
        sheetTitle: s.config.titleBlock.sheetTitle || 'UNTITLED',
        scaleLabel: s.config.scale === 'auto' ? 'AUTO' : `1:${s.config.scale}`,
        revision: s.config.titleBlock.revision || '0',
    }));
}
export const DEFAULT_SHEET_CONFIG = {
    paperSize: 'A3',
    orientation: 'landscape',
    scale: 'auto',
    viewportMode: 'plan',
    plotStyle: 'color',
    lineweightScale: 1,
    showSheetIndex: false,
    titleBlock: {
        projectName: 'SAEngine Project',
        sheetTitle: 'ARCHITECTURAL FLOOR PLAN',
        sheetNumber: 'A-101',
        storyName: 'Ground Floor',
        drawnBy: 'SAEngine CAD/BIM',
        date: new Date().toISOString().slice(0, 10),
        revision: '0',
    },
};
const VALID_PAPER_SIZES = new Set(['A4', 'A3', 'A2', 'A1', 'A0', 'ARCH_D']);
const VALID_VIEWPORT_MODES = new Set([
    'plan', 'plan+section', 'section', 'plan+sectionB', 'sectionB',
    'elevN', 'elevS', 'elevE', 'elevW', 'elevations4',
]);
/**
 * Validates and normalizes a persisted `drawingSet` block from `architecture.json`.
 * Returns `undefined` if absent or malformed so legacy `saengine.architecture/1` files fall back cleanly.
 */
export function sanitizePersistedDrawingSet(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return undefined;
    }
    const obj = raw;
    if (!Array.isArray(obj.sheets) || obj.sheets.length === 0) {
        return undefined;
    }
    const defTb = DEFAULT_SHEET_CONFIG.titleBlock;
    const sheets = [];
    const seenIds = new Set();
    for (let i = 0; i < obj.sheets.length; i++) {
        const entry = obj.sheets[i];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            continue;
        }
        const rec = entry;
        const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `sheet-${i + 1}`;
        if (seenIds.has(id)) {
            continue;
        }
        seenIds.add(id);
        const cfg = (rec.config && typeof rec.config === 'object' && !Array.isArray(rec.config))
            ? rec.config
            : {};
        const paperSize = typeof cfg.paperSize === 'string' && VALID_PAPER_SIZES.has(cfg.paperSize)
            ? cfg.paperSize
            : DEFAULT_SHEET_CONFIG.paperSize;
        const orientation = cfg.orientation === 'portrait' ? 'portrait' : 'landscape';
        const scale = cfg.scale === 'auto'
            ? 'auto'
            : (typeof cfg.scale === 'number' && Number.isFinite(cfg.scale) && cfg.scale > 0 ? cfg.scale : 'auto');
        const viewportMode = typeof cfg.viewportMode === 'string' && VALID_VIEWPORT_MODES.has(cfg.viewportMode)
            ? cfg.viewportMode
            : 'plan';
        const plotStyle = cfg.plotStyle === 'monochrome' ? 'monochrome' : 'color';
        const lineweightScale = (typeof cfg.lineweightScale === 'number' && Number.isFinite(cfg.lineweightScale) && cfg.lineweightScale > 0)
            ? Math.min(4, Math.max(0.25, cfg.lineweightScale))
            : 1;
        const showSheetIndex = cfg.showSheetIndex === true;
        const rawTb = (cfg.titleBlock && typeof cfg.titleBlock === 'object' && !Array.isArray(cfg.titleBlock))
            ? cfg.titleBlock
            : {};
        const str = (v, fallback) => typeof v === 'string' ? v : fallback;
        sheets.push({
            id,
            config: {
                paperSize,
                orientation,
                scale,
                viewportMode,
                plotStyle,
                lineweightScale,
                ...(showSheetIndex ? { showSheetIndex: true } : {}),
                titleBlock: {
                    projectName: str(rawTb.projectName, defTb.projectName),
                    sheetTitle: str(rawTb.sheetTitle, defTb.sheetTitle),
                    sheetNumber: str(rawTb.sheetNumber, defTb.sheetNumber),
                    storyName: str(rawTb.storyName, defTb.storyName),
                    drawnBy: str(rawTb.drawnBy, defTb.drawnBy),
                    date: str(rawTb.date, defTb.date),
                    revision: str(rawTb.revision, defTb.revision),
                },
            },
        });
    }
    if (sheets.length === 0) {
        return undefined;
    }
    const activeSheetId = typeof obj.activeSheetId === 'string' && seenIds.has(obj.activeSheetId)
        ? obj.activeSheetId
        : sheets[0].id;
    return { activeSheetId, sheets };
}
/**
 * Creates a standard 4-sheet architectural drawing set (A-101 Plan, A-200 Elevations,
 * A-301 Section A-A, A-302 Section B-B) ready for Paper Space switching and multi-page PDF plotting.
 */
export function createDefaultDrawingSet(baseTitleBlock) {
    const tb = {
        ...DEFAULT_SHEET_CONFIG.titleBlock,
        ...baseTitleBlock,
    };
    const make = (id, viewportMode, sheetNumber, sheetTitle) => ({
        id,
        config: {
            ...DEFAULT_SHEET_CONFIG,
            viewportMode,
            titleBlock: { ...tb, sheetNumber, sheetTitle },
        },
    });
    return [
        make('sheet-a101', 'plan', 'A-101', 'ARCHITECTURAL FLOOR PLAN'),
        make('sheet-a200', 'elevations4', 'A-200', 'EXTERIOR ELEVATIONS (N / S / E / W)'),
        make('sheet-a301', 'section', 'A-301', 'BUILDING SECTION A-A'),
        make('sheet-a302', 'sectionB', 'A-302', 'BUILDING SECTION B-B'),
    ];
}
/** Returns paper dimensions `[widthMm, heightMm]` for a given size and orientation. */
export function paperDimensionsMm(sizeId, orientation) {
    const spec = PAPER_SIZES[sizeId] ?? PAPER_SIZES.A3;
    return orientation === 'landscape' ? [spec.longMm, spec.shortMm] : [spec.shortMm, spec.longMm];
}
/** Computes the 2D model-space bounding box [mm] of a Building Section projection including datums & grid bubbles. */
export function sectionBoundsMm(section) {
    const roofTop = section.roofElevationMm;
    const parapetTop = roofTop + section.parapetHeightMm;
    return {
        minX: section.xMinMm - 950,
        maxX: section.xMaxMm + 500,
        minY: section.baseElevationMm - section.slabThicknessMm - 350,
        maxY: parapetTop + 550,
    };
}
function pickScaleForBounds(scale, b, vp) {
    if (scale !== 'auto') {
        return Math.max(1, scale);
    }
    const modelW = Math.max(1000, b.maxX - b.minX);
    const modelH = Math.max(1000, b.maxY - b.minY);
    const rawNeeded = Math.max(modelW / Math.max(20, vp.w - 14), modelH / Math.max(20, vp.h - 14));
    return STANDARD_SCALES.find(s => s >= rawNeeded) ?? Math.ceil(rawNeeded / 50) * 50;
}
/** Computes the complete Paper Space layout (border, title block, plan/section viewports, optional schedule column, and exact 1:N scale). */
export function resolveSheetLayout(config, bounds, reserveScheduleColumn = false, section, elevations) {
    const [widthMm, heightMm] = paperDimensionsMm(config.paperSize, config.orientation);
    const marginLeft = 20; // binding margin
    const marginOther = 10;
    const border = {
        x: marginLeft,
        y: marginOther,
        w: widthMm - marginLeft - marginOther,
        h: heightMm - marginOther * 2,
    };
    const tbW = Math.min(180, border.w * 0.42);
    const tbH = Math.min(48, border.h * 0.22);
    const titleBlockRect = {
        x: border.x + border.w - tbW,
        y: border.y,
        w: tbW,
        h: tbH,
    };
    const vpPad = 6;
    let scheduleRect;
    if (reserveScheduleColumn && border.w >= 200) {
        const schW = Math.min(108, border.w * 0.28);
        scheduleRect = {
            x: border.x + border.w - schW - vpPad,
            y: border.y + tbH + vpPad,
            w: schW,
            h: border.h - tbH - vpPad * 2,
        };
    }
    const vpRight = scheduleRect ? scheduleRect.x - vpPad : border.x + border.w - vpPad;
    const fullVp = {
        x: border.x + vpPad,
        y: border.y + tbH + vpPad,
        w: Math.max(40, vpRight - (border.x + vpPad)),
        h: border.h - tbH - vpPad * 2,
    };
    const vpMode = config.viewportMode ?? 'plan';
    let viewport = fullVp;
    let sectionViewport;
    if (isSectionOnlyViewport(vpMode) && section) {
        sectionViewport = fullVp;
    }
    else if (isPlanAndSectionViewport(vpMode) && section) {
        const gap = 6;
        const secH = Math.max(36, (fullVp.h - gap) * 0.38);
        const planH = Math.max(40, fullVp.h - gap - secH);
        sectionViewport = { x: fullVp.x, y: fullVp.y, w: fullVp.w, h: secH };
        viewport = { x: fullVp.x, y: fullVp.y + secH + gap, w: fullVp.w, h: planH };
    }
    const safeBounds = bounds ?? { minX: 0, minY: 0, maxX: 12000, maxY: 8000 };
    const modelCenter = [
        (safeBounds.minX + safeBounds.maxX) / 2,
        (safeBounds.minY + safeBounds.maxY) / 2,
    ];
    let scaleDenominator = pickScaleForBounds(config.scale, safeBounds, viewport);
    let sectionScaleDenominator;
    let sectionModelCenter;
    if (sectionViewport && section) {
        const sb = sectionBoundsMm(section);
        sectionModelCenter = [(sb.minX + sb.maxX) / 2, (sb.minY + sb.maxY) / 2];
        sectionScaleDenominator = pickScaleForBounds(config.scale, sb, sectionViewport);
        if (isSectionOnlyViewport(vpMode)) {
            scaleDenominator = sectionScaleDenominator;
        }
    }
    let elevationViewports;
    if (isElevationViewport(vpMode) && elevations) {
        const singleDir = elevationDirectionForViewport(vpMode);
        if (singleDir && elevations[singleDir]) {
            const eb = elevationBoundsMm(elevations[singleDir]);
            const denom = pickScaleForBounds(config.scale, eb, fullVp);
            elevationViewports = [{
                    direction: singleDir,
                    rect: fullVp,
                    scaleDenominator: denom,
                    modelCenter: [(eb.minX + eb.maxX) / 2, (eb.minY + eb.maxY) / 2],
                }];
            scaleDenominator = denom;
        }
        else if (vpMode === 'elevations4') {
            const gap = 5;
            const cellW = Math.max(30, (fullVp.w - gap) / 2);
            const cellH = Math.max(30, (fullVp.h - gap) / 2);
            const cells = [
                { dir: 'N', rect: { x: fullVp.x, y: fullVp.y + cellH + gap, w: cellW, h: cellH } },
                { dir: 'S', rect: { x: fullVp.x + cellW + gap, y: fullVp.y + cellH + gap, w: cellW, h: cellH } },
                { dir: 'E', rect: { x: fullVp.x, y: fullVp.y, w: cellW, h: cellH } },
                { dir: 'W', rect: { x: fullVp.x + cellW + gap, y: fullVp.y, w: cellW, h: cellH } },
            ];
            let sharedDenom = 1;
            for (const c of cells) {
                const el = elevations[c.dir];
                if (el) {
                    sharedDenom = Math.max(sharedDenom, pickScaleForBounds(config.scale, elevationBoundsMm(el), c.rect));
                }
            }
            elevationViewports = [];
            for (const c of cells) {
                const el = elevations[c.dir];
                if (el) {
                    const eb = elevationBoundsMm(el);
                    elevationViewports.push({
                        direction: c.dir,
                        rect: c.rect,
                        scaleDenominator: sharedDenom,
                        modelCenter: [(eb.minX + eb.maxX) / 2, (eb.minY + eb.maxY) / 2],
                    });
                }
            }
            scaleDenominator = sharedDenom;
        }
    }
    return {
        widthMm,
        heightMm,
        border,
        viewport,
        sectionViewport,
        elevationViewports,
        titleBlockRect,
        scheduleRect,
        scaleDenominator,
        modelCenter,
        sectionScaleDenominator,
        sectionModelCenter,
    };
}
/** Projects a model-space point [mm] into paper-space [mm] (origin bottom-left of paper). */
export function modelToPaperMm(pt, layout) {
    const s = 1 / layout.scaleDenominator;
    const cx = layout.viewport.x + layout.viewport.w / 2;
    const cy = layout.viewport.y + layout.viewport.h / 2;
    return [
        cx + (pt[0] - layout.modelCenter[0]) * s,
        cy + (pt[1] - layout.modelCenter[1]) * s,
    ];
}
/** Projects a Section A-A point `[xMm, elevationMm]` into paper-space [mm] inside `layout.sectionViewport`. */
export function sectionToPaperMm(pt, layout) {
    const vp = layout.sectionViewport ?? layout.viewport;
    const denom = layout.sectionScaleDenominator ?? layout.scaleDenominator;
    const center = layout.sectionModelCenter ?? layout.modelCenter;
    const s = 1 / denom;
    const cx = vp.x + vp.w / 2;
    const cy = vp.y + vp.h / 2;
    return [
        cx + (pt[0] - center[0]) * s,
        cy + (pt[1] - center[1]) * s,
    ];
}
/** Projects a Building Elevation point `[uMm, elevationMm]` into paper-space [mm] inside `vp.rect`. */
export function elevationToPaperMm(pt, vp) {
    const s = 1 / vp.scaleDenominator;
    const cx = vp.rect.x + vp.rect.w / 2;
    const cy = vp.rect.y + vp.rect.h / 2;
    return [
        cx + (pt[0] - vp.modelCenter[0]) * s,
        cy + (pt[1] - vp.modelCenter[1]) * s,
    ];
}
// ───────────────────────────── Vector PDF 1.4 Exporter ─────────────────────────────
const MM_TO_PT = 72 / 25.4;
function pt(mm) {
    return (mm * MM_TO_PT).toFixed(2);
}
function pdfEscape(text) {
    return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, '?');
}
function toPdfAsciiBytes(s) {
    const buf = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
        buf[i] = s.charCodeAt(i) & 0xff;
    }
    return buf;
}
function buildSheetPdfPage(config, geom) {
    const hasSchedules = geom.showSchedules !== false && !!geom.schedules && (geom.schedules.rooms.length > 0 || geom.schedules.openings.length > 0);
    const hasSheetIndex = config.showSheetIndex === true && !!geom.sheetIndex && geom.sheetIndex.length > 0;
    const vpMode = config.viewportMode ?? 'plan';
    const activeSection = (vpMode === 'sectionB' || vpMode === 'plan+sectionB') ? (geom.sectionB ?? geom.section) : geom.section;
    const layout = resolveSheetLayout(config, geom.bounds, hasSchedules || hasSheetIndex, activeSection, geom.elevations);
    const ops = [];
    const line = (x1, y1, x2, y2) => {
        ops.push(`${pt(x1)} ${pt(y1)} m ${pt(x2)} ${pt(y2)} l S`);
    };
    const rect = (r, fill, stroke) => {
        const cmd = fill && stroke ? 'B' : fill ? 'f' : 'S';
        ops.push(`${pt(r.x)} ${pt(r.y)} ${pt(r.w)} ${pt(r.h)} re ${cmd}`);
    };
    const drawText = (text, xMm, yMm, sizePt, bold = false) => {
        ops.push(`BT /${bold ? 'F2' : 'F1'} ${sizePt.toFixed(1)} Tf ${pt(xMm)} ${pt(yMm)} Td (${pdfEscape(text)}) Tj ET`);
    };
    // White page background
    ops.push('1 1 1 rg');
    rect({ x: 0, y: 0, w: layout.widthMm, h: layout.heightMm }, true, false);
    // Outer and inner border frame
    ops.push('0.1 0.1 0.1 RG 1.2 w');
    rect(layout.border, false, true);
    ops.push('0.45 w');
    rect({ x: layout.border.x + 1.5, y: layout.border.y + 1.5, w: layout.border.w - 3, h: layout.border.h - 3 }, false, true);
    const drawCirclePaper = (cx, cy, rMm, fill) => {
        const segs = 20;
        const cmds = [];
        for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const x = cx + Math.cos(a) * rMm;
            const y = cy + Math.sin(a) * rMm;
            cmds.push(`${pt(x)} ${pt(y)} ${i === 0 ? 'm' : 'l'}`);
        }
        cmds.push(fill ? 'B' : 'S');
        ops.push(cmds.join(' '));
    };
    const drawHatch = geom.showHatch !== false;
    // Plan viewport (omitted in Section-only and Elevation modes)
    if (!isPlanOmittedViewport(vpMode)) {
        ops.push('0.75 0.78 0.82 RG 0.4 w');
        rect(layout.viewport, false, true);
        // Clip to viewport and draw scaled architectural model
        ops.push('q');
        ops.push(`${pt(layout.viewport.x)} ${pt(layout.viewport.y)} ${pt(layout.viewport.w)} ${pt(layout.viewport.h)} re W n`);
        // Structural grid lines (dashed grey)
        if (geom.gridLines && geom.gridLines.length) {
            ops.push('0.65 0.68 0.72 RG 0.35 w [4 2] 0 d');
            for (const [a, b] of geom.gridLines) {
                const pa = modelToPaperMm(a, layout);
                const pb = modelToPaperMm(b, layout);
                line(pa[0], pa[1], pb[0], pb[1]);
            }
            ops.push('[] 0 d');
        }
        // Mitered multi-layer walls (fill + clipped material hatch + crisp architectural cut lineweight)
        for (const mw of geom.miteredWalls) {
            for (const layer of mw.layerPolygons) {
                if (layer.polygon.length < 3) {
                    continue;
                }
                const isCore = layer.role === 'core' || /brick|concrete|masonry|cmu|rc/i.test(layer.material);
                ops.push(isCore ? '0.86 0.88 0.91 rg' : '0.94 0.95 0.97 rg');
                ops.push('0.12 0.14 0.18 RG 0.6 w');
                const p0 = modelToPaperMm(layer.polygon[0], layout);
                const segs = [`${pt(p0[0])} ${pt(p0[1])} m`];
                for (let i = 1; i < layer.polygon.length; i++) {
                    const pi = modelToPaperMm(layer.polygon[i], layout);
                    segs.push(`${pt(pi[0])} ${pt(pi[1])} l`);
                }
                segs.push('h B');
                ops.push(segs.join(' '));
                if (drawHatch) {
                    const pattern = classifyWallHatch(layer.material, layer.role);
                    const hatchSegs = generatePolygonHatchSegments(layer.polygon, pattern, Math.max(80, layout.scaleDenominator * 1.4));
                    if (hatchSegs.length) {
                        ops.push('0.42 0.46 0.52 RG 0.25 w');
                        for (const hs of hatchSegs) {
                            const ha = modelToPaperMm(hs.a, layout);
                            const hb = modelToPaperMm(hs.b, layout);
                            line(ha[0], ha[1], hb[0], hb[1]);
                        }
                    }
                }
            }
        }
        // Doors & windows
        for (const op of geom.openings) {
            const [dx, dy] = op.dir;
            const [nx, ny] = op.normal;
            const halfW = op.width / 2;
            const pA = [op.center[0] - dx * halfW, op.center[1] - dy * halfW];
            const pB = [op.center[0] + dx * halfW, op.center[1] + dy * halfW];
            const pa = modelToPaperMm(pA, layout);
            const pb = modelToPaperMm(pB, layout);
            if (op.kind === 'door') {
                const sign = op.flip ? -1 : 1;
                const openTip = [pA[0] + nx * op.width * sign, pA[1] + ny * op.width * sign];
                const tip = modelToPaperMm(openTip, layout);
                ops.push('0.65 0.35 0.05 RG 0.7 w');
                line(pa[0], pa[1], tip[0], tip[1]);
                // Quarter-circle swing approximation (12 segments)
                ops.push('0.35 w [2 1.5] 0 d');
                const arcPts = [];
                for (let i = 0; i <= 12; i++) {
                    const t = (i / 12) * (Math.PI / 2);
                    const wx = pA[0] + (dx * Math.cos(t) + nx * sign * Math.sin(t)) * op.width;
                    const wy = pA[1] + (dy * Math.cos(t) + ny * sign * Math.sin(t)) * op.width;
                    arcPts.push(modelToPaperMm([wx, wy], layout));
                }
                const arcCmds = [`${pt(arcPts[0][0])} ${pt(arcPts[0][1])} m`];
                for (let i = 1; i < arcPts.length; i++) {
                    arcCmds.push(`${pt(arcPts[i][0])} ${pt(arcPts[i][1])} l`);
                }
                arcCmds.push('S');
                ops.push(arcCmds.join(' '));
                ops.push('[] 0 d');
            }
            else {
                ops.push('0.05 0.4 0.65 RG 0.6 w');
                line(pa[0], pa[1], pb[0], pb[1]);
                const off = Math.min(35, op.wallThickness * 0.25);
                const f1a = modelToPaperMm([pA[0] + nx * off, pA[1] + ny * off], layout);
                const f1b = modelToPaperMm([pB[0] + nx * off, pB[1] + ny * off], layout);
                const f2a = modelToPaperMm([pA[0] - nx * off, pA[1] - ny * off], layout);
                const f2b = modelToPaperMm([pB[0] - nx * off, pB[1] - ny * off], layout);
                ops.push('0.35 w');
                line(f1a[0], f1a[1], f1b[0], f1b[1]);
                line(f2a[0], f2a[1], f2b[0], f2b[1]);
            }
        }
        // Detected room area tags & interior clear dimensions
        const hasDetectedRooms = geom.showRooms !== false && !!geom.detectedRooms?.length;
        if (hasDetectedRooms) {
            const asciiRoomText = (s) => s.replace(/²/g, '2').replace(/×/g, 'x');
            for (const rm of geom.detectedRooms) {
                // Subtle interior clear dimension lines
                ops.push('0.45 0.52 0.6 RG 0.35 0.42 0.5 rg 0.25 w');
                const dxA = modelToPaperMm(rm.clearDimX.start, layout);
                const dxB = modelToPaperMm(rm.clearDimX.end, layout);
                if (Math.hypot(dxB[0] - dxA[0], dxB[1] - dxA[1]) >= 8) {
                    line(dxA[0], dxA[1], dxB[0], dxB[1]);
                    line(dxA[0], dxA[1] - 0.9, dxA[0], dxA[1] + 0.9);
                    line(dxB[0], dxB[1] - 0.9, dxB[0], dxB[1] + 0.9);
                    const lbl = asciiRoomText(rm.clearDimX.label);
                    drawText(lbl, (dxA[0] + dxB[0]) / 2 - lbl.length * 0.7, dxA[1] + 0.9, 5.5, false);
                }
                const dyA = modelToPaperMm(rm.clearDimY.start, layout);
                const dyB = modelToPaperMm(rm.clearDimY.end, layout);
                if (Math.hypot(dyB[0] - dyA[0], dyB[1] - dyA[1]) >= 8) {
                    line(dyA[0], dyA[1], dyB[0], dyB[1]);
                    line(dyA[0] - 0.9, dyA[1], dyA[0] + 0.9, dyA[1]);
                    line(dyB[0] - 0.9, dyB[1], dyB[0] + 0.9, dyB[1]);
                    const lbl = asciiRoomText(rm.clearDimY.label);
                    drawText(lbl, dyA[0] + 1.0, (dyA[1] + dyB[1]) / 2, 5.5, false);
                }
                // Centered room name + area tag
                const c = modelToPaperMm(rm.labelPoint, layout);
                ops.push('0.12 0.16 0.22 rg');
                drawText(rm.name, c[0] - rm.name.length * 0.95, c[1] + 1.6, 7.2, true);
                const areaTxt = asciiRoomText(rm.areaLabel);
                ops.push('0.28 0.34 0.42 rg');
                drawText(areaTxt, c[0] - areaTxt.length * 0.85, c[1] - 1.6, 6.2, false);
            }
        }
        else if (geom.roomLabels && geom.roomLabels.length) {
            ops.push('0.15 0.18 0.22 rg');
            for (const lbl of geom.roomLabels) {
                const p = modelToPaperMm(lbl.position, layout);
                drawText(lbl.text, p[0] - lbl.text.length * 0.9, p[1], 7.5, false);
            }
        }
        // Automatic exterior dimension chains (extension lines, 45-degree architectural ticks, labels)
        if (geom.autoDims && geom.autoDims.length) {
            ops.push('0.25 0.3 0.38 RG 0.2 0.24 0.32 rg 0.3 w');
            for (const dim of geom.autoDims) {
                const p1 = modelToPaperMm(dim.p1, layout);
                const p2 = modelToPaperMm(dim.p2, layout);
                const d1 = modelToPaperMm(dim.dimStart, layout);
                const d2 = modelToPaperMm(dim.dimEnd, layout);
                // Extension lines & dimension line
                line(p1[0], p1[1], d1[0], d1[1]);
                line(p2[0], p2[1], d2[0], d2[1]);
                line(d1[0], d1[1], d2[0], d2[1]);
                // 45-degree architectural ticks (1.2 mm on paper)
                const tk = 1.2;
                line(d1[0] - tk, d1[1] - tk, d1[0] + tk, d1[1] + tk);
                line(d2[0] - tk, d2[1] - tk, d2[0] + tk, d2[1] + tk);
                // Centered label
                const mx = (d1[0] + d2[0]) / 2;
                const my = (d1[1] + d2[1]) / 2;
                if (dim.orientation === 'horizontal') {
                    drawText(dim.label, mx - dim.label.length * 0.85, my + 1.2, 6.2, dim.tier === 2);
                }
                else {
                    drawText(dim.label, mx - dim.label.length * 1.6 - 1.2, my - 0.8, 6.2, dim.tier === 2);
                }
            }
        }
        // Structural grid bubbles (A, B, C / 1, 2, 3) & Section/Elevation callout markers
        if (geom.showAnnotations !== false) {
            if (geom.gridAxes?.length) {
                for (const ax of geom.gridAxes) {
                    const a = modelToPaperMm(ax.lineStart, layout);
                    const b = modelToPaperMm(ax.lineEnd, layout);
                    const bc = modelToPaperMm(ax.bubbleCenter, layout);
                    const rMm = Math.max(2.6, Math.min(4.2, ax.bubbleRadiusMm / layout.scaleDenominator));
                    ops.push('0.55 0.6 0.68 RG 0.3 w [5 2 1 2] 0 d');
                    line(a[0], a[1], b[0], b[1]);
                    ops.push('[] 0 d 0.15 0.2 0.28 RG 0.98 0.99 1 rg 0.55 w');
                    drawCirclePaper(bc[0], bc[1], rMm, true);
                    ops.push('0.1 0.14 0.2 rg');
                    drawText(ax.label, bc[0] - ax.label.length * 0.9, bc[1] - 1.0, 7.0, true);
                }
            }
            if (geom.callouts?.length) {
                const drawCalloutHead = (centerModel, dir, label, sheetRef, rModel) => {
                    const c = modelToPaperMm(centerModel, layout);
                    const rMm = Math.max(3.0, Math.min(4.8, rModel / layout.scaleDenominator));
                    const [vx, vy] = dir;
                    const px = -vy;
                    const py = vx;
                    ops.push('0.12 0.18 0.28 rg 0.12 0.18 0.28 RG 0.5 w');
                    const tipX = c[0] + vx * (rMm * 1.65);
                    const tipY = c[1] + vy * (rMm * 1.65);
                    const b1X = c[0] + vx * (rMm * 0.72) + px * (rMm * 0.78);
                    const b1Y = c[1] + vy * (rMm * 0.72) + py * (rMm * 0.78);
                    const b2X = c[0] + vx * (rMm * 0.72) - px * (rMm * 0.78);
                    const b2Y = c[1] + vy * (rMm * 0.72) - py * (rMm * 0.78);
                    ops.push(`${pt(tipX)} ${pt(tipY)} m ${pt(b1X)} ${pt(b1Y)} l ${pt(b2X)} ${pt(b2Y)} l h f`);
                    ops.push('0.98 0.99 1 rg 0.12 0.18 0.28 RG 0.6 w');
                    drawCirclePaper(c[0], c[1], rMm, true);
                    line(c[0] - rMm, c[1], c[0] + rMm, c[1]);
                    ops.push('0.1 0.14 0.2 rg');
                    drawText(label, c[0] - label.length * 0.85, c[1] + 0.6, 6.2, true);
                    drawText(sheetRef, c[0] - sheetRef.length * 0.65, c[1] - 2.1, 4.8, false);
                };
                for (const cm of geom.callouts) {
                    if (cm.kind === 'section' && cm.cutStart && cm.cutEnd) {
                        const cs = modelToPaperMm(cm.cutStart, layout);
                        const ce = modelToPaperMm(cm.cutEnd, layout);
                        ops.push('0.12 0.18 0.28 RG 0.65 w [8 2.5 1.5 2.5] 0 d');
                        line(cs[0], cs[1], ce[0], ce[1]);
                        ops.push('[] 0 d');
                    }
                    drawCalloutHead(cm.center, cm.viewDir, cm.label, cm.sheetRef, cm.radiusMm);
                    if (cm.secondaryCenter) {
                        drawCalloutHead(cm.secondaryCenter, cm.viewDir, cm.label, cm.sheetRef, cm.radiusMm);
                    }
                }
            }
        }
        if (isPlanAndSectionViewport(vpMode)) {
            ops.push('0.1 0.14 0.2 rg');
            drawText(`1  FLOOR PLAN  -  SCALE 1:${layout.scaleDenominator}`, layout.viewport.x + 3, layout.viewport.y + 2.5, 6.8, true);
        }
        ops.push('Q'); // end plan viewport clip
    } // end !isSectionOnlyViewport(vpMode)
    // Scaled Building Section viewport (Section A-A or Section B-B)
    if (hasSectionViewport(vpMode) && layout.sectionViewport && activeSection) {
        const sec = activeSection;
        const svp = layout.sectionViewport;
        const secDenom = layout.sectionScaleDenominator ?? layout.scaleDenominator;
        const unitSys = geom.unitSystem ?? 'si';
        const roofTop = sec.roofElevationMm;
        const parapetTop = roofTop + sec.parapetHeightMm;
        const groundY = sec.baseElevationMm - sec.slabThicknessMm;
        ops.push('0.75 0.78 0.82 RG 0.4 w');
        rect(svp, false, true);
        ops.push('q');
        ops.push(`${pt(svp.x)} ${pt(svp.y)} ${pt(svp.w)} ${pt(svp.h)} re W n`);
        // Structural X-grid vertical axes & bubbles
        if (geom.showAnnotations !== false && sec.gridMarkers.length) {
            for (const gm of sec.gridMarkers) {
                const topPt = sectionToPaperMm([gm.xMm, parapetTop + 260], layout);
                const botPt = sectionToPaperMm([gm.xMm, groundY - 120], layout);
                const rMm = Math.max(2.2, Math.min(3.5, 220 / secDenom));
                ops.push('0.55 0.6 0.68 RG 0.3 w [4 2 1 2] 0 d');
                line(topPt[0], topPt[1] - rMm, botPt[0], botPt[1]);
                ops.push('[] 0 d 0.15 0.2 0.28 RG 0.98 0.99 1 rg 0.5 w');
                drawCirclePaper(topPt[0], topPt[1], rMm, true);
                ops.push('0.1 0.14 0.2 rg');
                drawText(gm.label, topPt[0] - gm.label.length * 0.8, topPt[1] - 0.9, 6.2, true);
            }
        }
        // Elevation datum lines (all stories + roof + parapet)
        for (const dm of sec.datums) {
            const dLabel = `${dm.label} ${formatLengthMm(dm.elevationMm, unitSys)}`;
            const dL = sectionToPaperMm([sec.xMinMm - 800, dm.elevationMm], layout);
            const dR = sectionToPaperMm([sec.xMaxMm + 300, dm.elevationMm], layout);
            ops.push('0.62 0.66 0.72 RG 0.25 w [3 2] 0 d');
            line(dL[0], dL[1], dR[0], dR[1]);
            ops.push('[] 0 d 0.25 0.3 0.38 rg');
            drawText(dLabel, dL[0] + 0.5, dL[1] + 0.7, 5.2, false);
        }
        // Ground line & earth ticks
        const gL = sectionToPaperMm([sec.xMinMm - 450, groundY], layout);
        const gR = sectionToPaperMm([sec.xMaxMm + 450, groundY], layout);
        ops.push('0.12 0.14 0.18 RG 0.75 w');
        line(gL[0], gL[1], gR[0], gR[1]);
        ops.push('0.45 0.5 0.56 RG 0.3 w');
        for (let gx = gL[0] + 2; gx < gR[0] - 2; gx += 3.5) {
            line(gx, gL[1], gx - 1.6, gL[1] - 2.0);
        }
        const drawPdfSectionRect = (x1, x2, yBot, yTop, fillRgb, lw, hatch) => {
            const pBL = sectionToPaperMm([x1, yBot], layout);
            const pTR = sectionToPaperMm([x2, yTop], layout);
            const rw = Math.max(0.4, pTR[0] - pBL[0]);
            const rh = Math.max(0.4, pTR[1] - pBL[1]);
            ops.push(`${fillRgb} rg 0.12 0.14 0.18 RG ${lw.toFixed(2)} w`);
            rect({ x: pBL[0], y: pBL[1], w: rw, h: rh }, true, true);
            if (drawHatch && hatch !== 'none') {
                const poly = [[x1, yBot], [x2, yBot], [x2, yTop], [x1, yTop]];
                const hSegs = generatePolygonHatchSegments(poly, hatch, Math.max(80, secDenom * 1.5));
                if (hSegs.length) {
                    ops.push('0.42 0.46 0.52 RG 0.25 w');
                    for (const hs of hSegs) {
                        const ha = sectionToPaperMm(hs.a, layout);
                        const hb = sectionToPaperMm(hs.b, layout);
                        line(ha[0], ha[1], hb[0], hb[1]);
                    }
                }
            }
        };
        // Projected doors & windows across all stories
        for (const op of sec.openings) {
            const pBL = sectionToPaperMm([op.xLeftMm, op.sillMm], layout);
            const pTR = sectionToPaperMm([op.xRightMm, op.headMm], layout);
            const rw = Math.max(0.6, pTR[0] - pBL[0]);
            const rh = Math.max(0.6, pTR[1] - pBL[1]);
            if (op.kind === 'window') {
                ops.push('0.88 0.95 0.99 rg 0.05 0.4 0.65 RG 0.5 w');
            }
            else {
                ops.push('0.98 0.96 0.93 rg 0.65 0.35 0.05 RG 0.5 w');
            }
            rect({ x: pBL[0], y: pBL[1], w: rw, h: rh }, true, true);
            if (op.kind === 'window' && rw >= 3) {
                line(pBL[0] + rw / 2, pBL[1], pBL[0] + rw / 2, pBL[1] + rh);
            }
            if (rw >= 4) {
                ops.push('0.15 0.2 0.28 rg');
                drawText(op.id, pBL[0] + rw / 2 - op.id.length * 0.65, pBL[1] + rh / 2 - 0.8, 5.0, true);
            }
        }
        // All floor-to-floor slabs & roof slab
        for (const sl of sec.slabs) {
            drawPdfSectionRect(sl.xMinMm, sl.xMaxMm, sl.bottomMm, sl.topMm, '0.84 0.87 0.9', 0.7, 'concrete');
        }
        // Parapets at outer roof edges
        const roofSlab = sec.slabs[sec.slabs.length - 1];
        const rMinX = roofSlab?.xMinMm ?? sec.xMinMm;
        const rMaxX = roofSlab?.xMaxMm ?? sec.xMaxMm;
        drawPdfSectionRect(rMinX, rMinX + 200, roofTop, parapetTop, '0.88 0.9 0.93', 0.6, 'brick');
        drawPdfSectionRect(rMaxX - 200, rMaxX, roofTop, parapetTop, '0.88 0.9 0.93', 0.6, 'brick');
        // Cut walls
        for (const cw of sec.cutWalls) {
            drawPdfSectionRect(cw.xLeftMm, cw.xRightMm, cw.baseMm, cw.topMm, '0.86 0.88 0.91', 0.85, cw.hatch);
        }
        // Overall span dimension & viewport title
        const d1 = sectionToPaperMm([sec.xMinMm, groundY - 210], layout);
        const d2 = sectionToPaperMm([sec.xMaxMm, groundY - 210], layout);
        ops.push('0.25 0.3 0.38 RG 0.2 0.24 0.32 rg 0.3 w');
        line(d1[0], d1[1], d2[0], d2[1]);
        line(d1[0] - 1.0, d1[1] - 1.0, d1[0] + 1.0, d1[1] + 1.0);
        line(d2[0] - 1.0, d2[1] - 1.0, d2[0] + 1.0, d2[1] + 1.0);
        const spanLbl = formatLengthMm(sec.spanMm, unitSys);
        drawText(spanLbl, (d1[0] + d2[0]) / 2 - spanLbl.length * 0.8, d1[1] - 2.6, 5.8, true);
        ops.push('0.1 0.14 0.2 rg');
        const vpNum = isPlanAndSectionViewport(vpMode) ? '2  ' : '';
        drawText(`${vpNum}${sec.label}  -  SCALE 1:${secDenom}`, svp.x + 3, svp.y + 2.5, 6.8, true);
        ops.push('Q');
    }
    // Scaled Building Elevation viewport(s) (North / South / East / West or 4-up quad)
    if (layout.elevationViewports?.length && geom.elevations) {
        const unitSys = geom.unitSystem ?? 'si';
        for (let idx = 0; idx < layout.elevationViewports.length; idx++) {
            const evp = layout.elevationViewports[idx];
            const elev = geom.elevations[evp.direction];
            if (!elev) {
                continue;
            }
            const vr = evp.rect;
            const roofTop = elev.roofElevationMm;
            const parapetTop = roofTop + elev.parapetHeightMm;
            const groundY = elev.baseElevationMm - elev.slabThicknessMm;
            ops.push('0.75 0.78 0.82 RG 0.4 w');
            rect(vr, false, true);
            ops.push('q');
            ops.push(`${pt(vr.x)} ${pt(vr.y)} ${pt(vr.w)} ${pt(vr.h)} re W n`);
            for (const gm of elev.gridMarkers) {
                const gTop = elevationToPaperMm([gm.xMm, parapetTop + 260], evp);
                const gBot = elevationToPaperMm([gm.xMm, groundY - 120], evp);
                ops.push('0.55 0.6 0.68 RG 0.25 w [3 1.5 0.8 1.5] 0 d');
                line(gTop[0], gTop[1] - 2.4, gBot[0], gBot[1]);
                ops.push('[] 0 d 0.15 0.2 0.28 RG 0.4 w 1 1 1 rg');
                drawCirclePaper(gTop[0], gTop[1], 2.2, true);
                ops.push('0.1 0.14 0.2 rg');
                drawText(gm.label, gTop[0] - gm.label.length * 0.7, gTop[1] - 0.8, 5.2, true);
            }
            const glA = elevationToPaperMm([elev.uMinMm - 400, groundY], evp);
            const glB = elevationToPaperMm([elev.uMaxMm + 400, groundY], evp);
            ops.push('0.12 0.16 0.24 RG 0.9 w');
            line(glA[0], glA[1], glB[0], glB[1]);
            const maxDepth = Math.max(1, ...elev.wallFaces.map(w => w.depthMm));
            for (const wf of elev.wallFaces) {
                const a = elevationToPaperMm([wf.uLeftMm, wf.baseMm], evp);
                const b = elevationToPaperMm([wf.uRightMm, wf.topMm], evp);
                const shade = 0.97 - Math.min(0.10, (wf.depthMm / maxDepth) * 0.09);
                ops.push(`${shade.toFixed(2)} ${shade.toFixed(2)} ${(shade + 0.01).toFixed(2)} rg 0.1 0.14 0.2 RG 0.55 w`);
                rect({ x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }, true, true);
            }
            for (const sb of elev.slabBands) {
                const sA = elevationToPaperMm([sb.uMinMm, sb.topMm], evp);
                const sB = elevationToPaperMm([sb.uMaxMm, sb.topMm], evp);
                ops.push('0.35 0.42 0.52 RG 0.35 w');
                line(sA[0], sA[1], sB[0], sB[1]);
                if (sb.isRoof) {
                    const pA = elevationToPaperMm([sb.uMinMm, sb.topMm], evp);
                    const pB = elevationToPaperMm([sb.uMaxMm, parapetTop], evp);
                    ops.push('0.94 0.95 0.97 rg 0.1 0.14 0.2 RG 0.6 w');
                    rect({ x: pA[0], y: pA[1], w: pB[0] - pA[0], h: pB[1] - pA[1] }, true, true);
                }
            }
            for (const op of elev.openings) {
                const a = elevationToPaperMm([op.uLeftMm, op.sillMm], evp);
                const b = elevationToPaperMm([op.uRightMm, op.headMm], evp);
                const ow = b[0] - a[0];
                const oh = b[1] - a[1];
                if (op.kind === 'door') {
                    ops.push('0.97 0.93 0.87 rg 0.55 0.32 0.12 RG 0.55 w');
                    rect({ x: a[0], y: a[1], w: ow, h: oh }, true, true);
                    ops.push('0.55 0.32 0.12 RG 0.3 w [1.8 1.2] 0 d');
                    line(a[0], a[1], a[0] + ow, a[1] + oh * 0.5);
                    line(a[0] + ow, a[1] + oh * 0.5, a[0], a[1] + oh);
                    ops.push('[] 0 d');
                }
                else {
                    ops.push('0.86 0.95 0.99 rg 0.08 0.42 0.65 RG 0.55 w');
                    rect({ x: a[0], y: a[1], w: ow, h: oh }, true, true);
                    ops.push('0.08 0.42 0.65 RG 0.3 w');
                    line((a[0] + b[0]) / 2, a[1], (a[0] + b[0]) / 2, b[1]);
                    line(a[0] - 0.5, a[1], b[0] + 0.5, a[1]);
                }
            }
            for (const d of elev.datums) {
                const dL = elevationToPaperMm([elev.uMinMm - 750, d.elevationMm], evp);
                const dR = elevationToPaperMm([elev.uMinMm - 40, d.elevationMm], evp);
                ops.push('0.45 0.52 0.62 RG 0.25 w [2 1.2] 0 d');
                line(dL[0], dL[1], dR[0], dR[1]);
                ops.push('[] 0 d 0.15 0.2 0.28 rg');
                drawText(`${d.label} +${(d.elevationMm / 1000).toFixed(2)}m`, dL[0], dL[1] + 0.9, 4.6, true);
            }
            ops.push('0.1 0.14 0.2 rg');
            const prefix = layout.elevationViewports.length > 1 ? `${idx + 1}  ` : '';
            drawText(`${prefix}${elev.label} (${elev.sheetRef})  -  SCALE 1:${evp.scaleDenominator}`, vr.x + 3, vr.y + 2.5, 6.4, true);
            const spanLbl = formatLengthMm(elev.spanMm, unitSys);
            drawText(`SPAN ${spanLbl}`, vr.x + vr.w - 28, vr.y + 2.5, 5.2, false);
            ops.push('Q');
        }
    }
    // Automatic Drawing Sheet Index, Room Area Schedule & Door/Window Schedule tables (right-hand column above title block)
    if ((hasSchedules || hasSheetIndex) && layout.scheduleRect) {
        const ascii = (s) => s.replace(/²/g, '2').replace(/×/g, 'x');
        const sr = layout.scheduleRect;
        let cursorTop = sr.y + sr.h;
        const rowH = 5.4;
        const hdrH = 6.2;
        const drawPdfTable = (title, cols, rows, footer) => {
            if (cursorTop - hdrH - rowH * 2 < sr.y) {
                return;
            }
            const colXs = [sr.x];
            for (const c of cols) {
                colXs.push(colXs[colXs.length - 1] + sr.w * c.frac);
            }
            cursorTop -= hdrH;
            ops.push('0.12 0.16 0.24 rg 0.12 0.16 0.24 RG 0.5 w');
            rect({ x: sr.x, y: cursorTop, w: sr.w, h: hdrH }, true, true);
            ops.push('1 1 1 rg');
            drawText(title, sr.x + 2, cursorTop + 2.0, 6.4, true);
            cursorTop -= rowH;
            ops.push('0.93 0.95 0.97 rg 0.2 0.25 0.32 RG 0.4 w');
            rect({ x: sr.x, y: cursorTop, w: sr.w, h: rowH }, true, true);
            ops.push('0.1 0.14 0.2 rg');
            for (let i = 0; i < cols.length; i++) {
                if (i > 0) {
                    line(colXs[i], cursorTop, colXs[i], cursorTop + rowH);
                }
                drawText(cols[i].label, colXs[i] + 1.4, cursorTop + 1.7, 5.5, true);
            }
            for (let rIdx = 0; rIdx < rows.length; rIdx++) {
                if (cursorTop - rowH < sr.y + (footer ? rowH : 0)) {
                    break;
                }
                cursorTop -= rowH;
                ops.push(rIdx % 2 === 1 ? '0.97 0.98 0.99 rg 0.65 0.7 0.78 RG 0.3 w' : '1 1 1 rg 0.65 0.7 0.78 RG 0.3 w');
                rect({ x: sr.x, y: cursorTop, w: sr.w, h: rowH }, true, true);
                ops.push('0.12 0.16 0.22 rg');
                for (let i = 0; i < cols.length; i++) {
                    if (i > 0) {
                        line(colXs[i], cursorTop, colXs[i], cursorTop + rowH);
                    }
                    drawText(ascii(rows[rIdx][i] ?? '').slice(0, 18), colXs[i] + 1.4, cursorTop + 1.7, 5.3, false);
                }
            }
            if (footer && cursorTop - rowH >= sr.y) {
                cursorTop -= rowH;
                ops.push('0.91 0.94 0.97 rg 0.15 0.2 0.28 RG 0.45 w');
                rect({ x: sr.x, y: cursorTop, w: sr.w, h: rowH }, true, true);
                ops.push('0.08 0.12 0.18 rg');
                for (let i = 0; i < cols.length; i++) {
                    if (i > 0) {
                        line(colXs[i], cursorTop, colXs[i], cursorTop + rowH);
                    }
                    if (footer[i]) {
                        drawText(ascii(footer[i]), colXs[i] + 1.4, cursorTop + 1.7, 5.5, true);
                    }
                }
            }
            cursorTop -= 5.0;
        };
        if (hasSheetIndex && geom.sheetIndex) {
            drawPdfTable('DRAWING SHEET INDEX', [{ label: 'SHEET', frac: 0.18 }, { label: 'TITLE', frac: 0.48 }, { label: 'SCALE', frac: 0.20 }, { label: 'REV', frac: 0.14 }], geom.sheetIndex.map(r => [r.sheetNumber, r.sheetTitle, r.scaleLabel, r.revision]), ['', `${geom.sheetIndex.length} SHEETS IN SET`, '', '']);
        }
        if (hasSchedules && geom.schedules && geom.schedules.rooms.length) {
            drawPdfTable('ROOM AREA SCHEDULE', [{ label: 'NO.', frac: 0.14 }, { label: 'ROOM', frac: 0.34 }, { label: 'CLEAR SIZE', frac: 0.30 }, { label: 'AREA', frac: 0.22 }], geom.schedules.rooms.map(r => [r.number, r.name, r.clearSizeLabel, r.areaLabel]), ['', 'TOTAL NET', '', geom.schedules.totalAreaLabel]);
        }
        if (hasSchedules && geom.schedules && geom.schedules.openings.length) {
            drawPdfTable('DOOR & WINDOW SCHEDULE', [{ label: 'MARK', frac: 0.14 }, { label: 'TYPE', frac: 0.32 }, { label: 'W x H', frac: 0.28 }, { label: 'SILL', frac: 0.14 }, { label: 'QTY', frac: 0.12 }], geom.schedules.openings.map(o => [o.mark, o.typeName, o.sizeLabel, o.sillLabel, String(o.count)]), ['', `TOTAL (${geom.schedules.totalDoorCount}D / ${geom.schedules.totalWindowCount}W)`, '', '', String(geom.schedules.totalDoorCount + geom.schedules.totalWindowCount)]);
        }
    }
    // Graphical scale bar & North arrow in bottom-left inside border
    const sbX = layout.border.x + 8;
    const sbY = layout.border.y + 10;
    const barModelM = layout.scaleDenominator >= 200 ? 10 : layout.scaleDenominator >= 100 ? 5 : 2;
    const barPaperMm = (barModelM * 1000) / layout.scaleDenominator;
    ops.push('0.1 0.1 0.1 RG 0.1 0.1 0.1 rg 0.6 w');
    rect({ x: sbX, y: sbY, w: barPaperMm / 2, h: 2.5 }, true, true);
    rect({ x: sbX + barPaperMm / 2, y: sbY, w: barPaperMm / 2, h: 2.5 }, false, true);
    drawText('0', sbX, sbY + 4, 6.5);
    drawText(`${barModelM / 2} m`, sbX + barPaperMm / 2 - 2, sbY + 4, 6.5);
    drawText(`${barModelM} m`, sbX + barPaperMm - 3, sbY + 4, 6.5);
    drawText(`SCALE 1:${layout.scaleDenominator}`, sbX, sbY - 5, 7, true);
    // Title block (bottom-right)
    const tb = layout.titleBlockRect;
    ops.push('0.98 0.98 0.99 rg 0.1 0.1 0.1 RG 0.8 w');
    rect(tb, true, true);
    ops.push('0.45 w');
    line(tb.x, tb.y + tb.h * 0.62, tb.x + tb.w, tb.y + tb.h * 0.62);
    line(tb.x, tb.y + tb.h * 0.28, tb.x + tb.w, tb.y + tb.h * 0.28);
    line(tb.x + tb.w * 0.68, tb.y, tb.x + tb.w * 0.68, tb.y + tb.h * 0.62);
    const info = config.titleBlock;
    ops.push('0.1 0.1 0.12 rg');
    drawText(info.projectName, tb.x + 4, tb.y + tb.h * 0.78, 10, true);
    drawText(`${info.sheetTitle} — ${info.storyName}`, tb.x + 4, tb.y + tb.h * 0.42, 8.5, true);
    drawText(`DRAWN: ${info.drawnBy}   DATE: ${info.date}   REV: ${info.revision}`, tb.x + 4, tb.y + tb.h * 0.1, 6.5);
    drawText(`SCALE 1:${layout.scaleDenominator}`, tb.x + tb.w * 0.71, tb.y + tb.h * 0.42, 7.5, true);
    drawText(info.sheetNumber, tb.x + tb.w * 0.71, tb.y + tb.h * 0.1, 11, true);
    const plotStyle = config.plotStyle ?? 'color';
    const lwScale = (typeof config.lineweightScale === 'number' && Number.isFinite(config.lineweightScale) && config.lineweightScale > 0)
        ? Math.min(4, Math.max(0.25, config.lineweightScale))
        : 1;
    const transformedOps = (plotStyle === 'monochrome' || lwScale !== 1)
        ? ops.map(op => {
            let outOp = op;
            if (lwScale !== 1) {
                outOp = outOp.replace(/(\d+(?:\.\d+)?) w\b/g, (_, wStr) => `${(parseFloat(wStr) * lwScale).toFixed(2)} w`);
            }
            if (plotStyle === 'monochrome') {
                outOp = outOp.replace(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?) (\d+(?:\.\d+)?) (rg|RG)\b/g, (_, rS, gS, bS, kind) => {
                    const lum = 0.2126 * parseFloat(rS) + 0.7152 * parseFloat(gS) + 0.0722 * parseFloat(bS);
                    const gray = kind === 'RG'
                        ? (lum < 0.72 ? lum * 0.35 : lum * 0.85)
                        : (lum >= 0.99 ? 1 : lum > 0.82 ? 0.95 : lum < 0.3 ? 0.1 : lum);
                    const g = Math.min(1, Math.max(0, gray)).toFixed(2);
                    return `${g} ${g} ${g} ${kind}`;
                });
            }
            return outOp;
        })
        : ops;
    return {
        widthPt: pt(layout.widthMm),
        heightPt: pt(layout.heightMm),
        stream: transformedOps.join('\n') + '\n',
    };
}
function assembleMultiPagePdf(pages) {
    const list = pages.length > 0 ? pages : [{ widthPt: pt(420), heightPt: pt(297), stream: '' }];
    const kidRefs = [];
    const pageObjects = [];
    for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const pageObjNum = 5 + i * 2;
        const contentObjNum = pageObjNum + 1;
        kidRefs.push(`${pageObjNum} 0 R`);
        const streamBytes = toPdfAsciiBytes(p.stream);
        pageObjects.push(`${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.widthPt} ${p.heightPt}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`, `${contentObjNum} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${p.stream}endstream\nendobj\n`);
    }
    const objects = [
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
        `2 0 obj\n<< /Type /Pages /Kids [${kidRefs.join(' ')}] /Count ${list.length} >>\nendobj\n`,
        '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
        '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
        ...pageObjects,
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
        offsets.push(pdf.length);
        pdf += obj;
    }
    const xrefPos = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    return toPdfAsciiBytes(pdf);
}
/**
 * Generates a true vector PDF 1.4 document (`Uint8Array`) of the architectural sheet at exact
 * physical paper size and scale `1:N` — zero external dependencies, 100% crisp vector output.
 */
export function exportSheetToPdf(config, geom) {
    return assembleMultiPagePdf([buildSheetPdfPage(config, geom)]);
}
/**
 * Generates a multi-page vector PDF 1.4 drawing set (`Uint8Array`) containing all sheets in order,
 * each with its own MediaBox paper size, scale, viewport mode, and title block.
 */
export function exportDrawingSetToPdf(sheets, geom) {
    const geomWithIndex = geom.sheetIndex ? geom : { ...geom, sheetIndex: buildSheetIndexRows(sheets) };
    const pages = sheets.map(s => buildSheetPdfPage(s.config, geomWithIndex));
    return assembleMultiPagePdf(pages);
}
// ───────────────────────────── Vector DXF R12 Sheet Exporter ─────────────────────────────
/**
 * Generates a valid AutoCAD DXF (AC1009 / R12 compatible) sheet drawing containing layered walls,
 * doors, windows, structural grids, and scaled paper-space border + title block.
 */
export function exportSheetToDxf(config, geom) {
    const hasSchedules = geom.showSchedules !== false && !!geom.schedules && (geom.schedules.rooms.length > 0 || geom.schedules.openings.length > 0);
    const hasSheetIndex = config.showSheetIndex === true && !!geom.sheetIndex && geom.sheetIndex.length > 0;
    const vpMode = config.viewportMode ?? 'plan';
    const activeSection = (vpMode === 'sectionB' || vpMode === 'plan+sectionB') ? (geom.sectionB ?? geom.section) : geom.section;
    const layout = resolveSheetLayout(config, geom.bounds, hasSchedules || hasSheetIndex, activeSection, geom.elevations);
    const out = [];
    const push = (code, value) => {
        out.push(String(code), String(value));
    };
    const dxfLine = (layer, x1, y1, x2, y2) => {
        push(0, 'LINE');
        push(8, layer);
        push(10, x1.toFixed(2));
        push(20, y1.toFixed(2));
        push(30, 0);
        push(11, x2.toFixed(2));
        push(21, y2.toFixed(2));
        push(31, 0);
    };
    const dxfText = (layer, x, y, height, text) => {
        push(0, 'TEXT');
        push(8, layer);
        push(10, x.toFixed(2));
        push(20, y.toFixed(2));
        push(30, 0);
        push(40, height.toFixed(2));
        push(1, text);
    };
    const dxfRect = (layer, r) => {
        dxfLine(layer, r.x, r.y, r.x + r.w, r.y);
        dxfLine(layer, r.x + r.w, r.y, r.x + r.w, r.y + r.h);
        dxfLine(layer, r.x + r.w, r.y + r.h, r.x, r.y + r.h);
        dxfLine(layer, r.x, r.y + r.h, r.x, r.y);
    };
    const plotStyle = config.plotStyle ?? 'color';
    const lwScale = (typeof config.lineweightScale === 'number' && Number.isFinite(config.lineweightScale) && config.lineweightScale > 0)
        ? Math.min(4, Math.max(0.25, config.lineweightScale))
        : 1;
    const STD_DXF_LW = [5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100];
    const snapDxfLw = (baseHundredthMm) => {
        const target = baseHundredthMm * lwScale;
        let best = STD_DXF_LW[0];
        let bestDiff = Math.abs(best - target);
        for (const lw of STD_DXF_LW) {
            const d = Math.abs(lw - target);
            if (d < bestDiff) {
                best = lw;
                bestDiff = d;
            }
        }
        return best;
    };
    // HEADER
    push(0, 'SECTION');
    push(2, 'HEADER');
    push(9, '$ACADVER');
    push(1, 'AC1009');
    push(9, '$INSUNITS');
    push(70, 4); // Millimetres
    push(9, '$LWDISPLAY');
    push(290, 1);
    push(0, 'ENDSEC');
    // TABLES (Layers: [name, colorACI, monoACI, baseLineweight_0.01mm])
    push(0, 'SECTION');
    push(2, 'TABLES');
    push(0, 'TABLE');
    push(2, 'LAYER');
    const layers = [
        ['A-WALL', 7, 7, 35],
        ['A-DOOR', 30, 7, 25],
        ['A-GLAZ', 4, 7, 20],
        ['A-GRID', 8, 8, 13],
        ['A-SECT-WALL', 7, 7, 35],
        ['A-SECT-SLAB', 8, 8, 25],
        ['A-SECT-OPEN', 4, 7, 20],
        ['A-ANNO-TEXT', 7, 7, 18],
        ['A-ANNO-DIMS', 3, 7, 13],
        ['A-AREA-IDEN', 2, 7, 18],
        ['A-ANNO-SYMB', 6, 7, 20],
        ['A-ANNO-SCHD', 7, 7, 18],
        ['A-ANNO-TBLK', 7, 7, 30],
        ['A-ELEV-WALL', 7, 7, 25],
        ['A-ELEV-SLAB', 8, 8, 18],
        ['A-ELEV-OPEN', 4, 7, 18],
    ];
    push(70, layers.length);
    for (const [name, colorAci, monoAci, baseLw] of layers) {
        push(0, 'LAYER');
        push(2, name);
        push(70, 0);
        push(62, plotStyle === 'monochrome' ? monoAci : colorAci);
        push(6, 'CONTINUOUS');
        push(370, snapDxfLw(baseLw));
    }
    push(0, 'ENDTAB');
    push(0, 'ENDSEC');
    // ENTITIES (Paper-space scaled sheet in mm)
    push(0, 'SECTION');
    push(2, 'ENTITIES');
    // Sheet border & title block
    dxfRect('A-ANNO-TBLK', layout.border);
    if (!isPlanOmittedViewport(vpMode)) {
        dxfRect('A-ANNO-TBLK', layout.viewport);
    }
    if (layout.sectionViewport && hasSectionViewport(vpMode)) {
        dxfRect('A-ANNO-TBLK', layout.sectionViewport);
    }
    for (const evp of layout.elevationViewports ?? []) {
        dxfRect('A-ANNO-TBLK', evp.rect);
    }
    dxfRect('A-ANNO-TBLK', layout.titleBlockRect);
    const tb = layout.titleBlockRect;
    const info = config.titleBlock;
    dxfText('A-ANNO-TBLK', tb.x + 4, tb.y + tb.h * 0.74, 3.8, info.projectName);
    dxfText('A-ANNO-TBLK', tb.x + 4, tb.y + tb.h * 0.42, 3.0, `${info.sheetTitle} - ${info.storyName}`);
    dxfText('A-ANNO-TBLK', tb.x + 4, tb.y + tb.h * 0.12, 2.2, `DRAWN: ${info.drawnBy}  DATE: ${info.date}  REV: ${info.revision}`);
    dxfText('A-ANNO-TBLK', tb.x + tb.w * 0.71, tb.y + tb.h * 0.42, 2.8, `SCALE 1:${layout.scaleDenominator}`);
    dxfText('A-ANNO-TBLK', tb.x + tb.w * 0.71, tb.y + tb.h * 0.12, 4.2, info.sheetNumber);
    const dxfCircle = (layer, cx, cy, r) => {
        push(0, 'CIRCLE');
        push(8, layer);
        push(10, cx.toFixed(2));
        push(20, cy.toFixed(2));
        push(30, 0);
        push(40, r.toFixed(2));
    };
    if (!isPlanOmittedViewport(vpMode)) {
        // Grids
        for (const [a, b] of geom.gridLines ?? []) {
            const pa = modelToPaperMm(a, layout);
            const pb = modelToPaperMm(b, layout);
            dxfLine('A-GRID', pa[0], pa[1], pb[0], pb[1]);
        }
        // Mitered wall layers
        for (const mw of geom.miteredWalls) {
            for (const layer of mw.layerPolygons) {
                const poly = layer.polygon;
                for (let i = 0; i < poly.length; i++) {
                    const a = modelToPaperMm(poly[i], layout);
                    const b = modelToPaperMm(poly[(i + 1) % poly.length], layout);
                    dxfLine('A-WALL', a[0], a[1], b[0], b[1]);
                }
            }
        }
        // Doors & windows
        for (const op of geom.openings) {
            const [dx, dy] = op.dir;
            const [nx, ny] = op.normal;
            const halfW = op.width / 2;
            const pA = [op.center[0] - dx * halfW, op.center[1] - dy * halfW];
            const pB = [op.center[0] + dx * halfW, op.center[1] + dy * halfW];
            const pa = modelToPaperMm(pA, layout);
            const pb = modelToPaperMm(pB, layout);
            if (op.kind === 'door') {
                const sign = op.flip ? -1 : 1;
                const tip = modelToPaperMm([pA[0] + nx * op.width * sign, pA[1] + ny * op.width * sign], layout);
                dxfLine('A-DOOR', pa[0], pa[1], tip[0], tip[1]);
                let prev = pb;
                for (let i = 1; i <= 12; i++) {
                    const t = (i / 12) * (Math.PI / 2);
                    const cur = modelToPaperMm([
                        pA[0] + (dx * Math.cos(t) + nx * sign * Math.sin(t)) * op.width,
                        pA[1] + (dy * Math.cos(t) + ny * sign * Math.sin(t)) * op.width,
                    ], layout);
                    dxfLine('A-DOOR', prev[0], prev[1], cur[0], cur[1]);
                    prev = cur;
                }
            }
            else {
                dxfLine('A-GLAZ', pa[0], pa[1], pb[0], pb[1]);
            }
        }
        // Detected room area tags & interior clear dimensions
        if (geom.showRooms !== false && geom.detectedRooms?.length) {
            const asciiRoomText = (s) => s.replace(/²/g, '2').replace(/×/g, 'x');
            for (const rm of geom.detectedRooms) {
                const c = modelToPaperMm(rm.labelPoint, layout);
                dxfText('A-AREA-IDEN', c[0], c[1] + 1.5, 2.4, rm.name);
                dxfText('A-AREA-IDEN', c[0], c[1] - 1.5, 2.0, asciiRoomText(rm.areaLabel));
                const dxA = modelToPaperMm(rm.clearDimX.start, layout);
                const dxB = modelToPaperMm(rm.clearDimX.end, layout);
                dxfLine('A-ANNO-DIMS', dxA[0], dxA[1], dxB[0], dxB[1]);
                dxfText('A-ANNO-DIMS', (dxA[0] + dxB[0]) / 2, dxA[1] + 0.8, 1.8, asciiRoomText(rm.clearDimX.label));
                const dyA = modelToPaperMm(rm.clearDimY.start, layout);
                const dyB = modelToPaperMm(rm.clearDimY.end, layout);
                dxfLine('A-ANNO-DIMS', dyA[0], dyA[1], dyB[0], dyB[1]);
                dxfText('A-ANNO-DIMS', dyA[0] + 0.8, (dyA[1] + dyB[1]) / 2, 1.8, asciiRoomText(rm.clearDimY.label));
            }
        }
        else {
            for (const lbl of geom.roomLabels ?? []) {
                const p = modelToPaperMm(lbl.position, layout);
                dxfText('A-ANNO-TEXT', p[0], p[1], 2.5, lbl.text);
            }
        }
        // Automatic exterior dimension chains
        for (const dim of geom.autoDims ?? []) {
            const p1 = modelToPaperMm(dim.p1, layout);
            const p2 = modelToPaperMm(dim.p2, layout);
            const d1 = modelToPaperMm(dim.dimStart, layout);
            const d2 = modelToPaperMm(dim.dimEnd, layout);
            dxfLine('A-ANNO-DIMS', p1[0], p1[1], d1[0], d1[1]);
            dxfLine('A-ANNO-DIMS', p2[0], p2[1], d2[0], d2[1]);
            dxfLine('A-ANNO-DIMS', d1[0], d1[1], d2[0], d2[1]);
            dxfText('A-ANNO-DIMS', (d1[0] + d2[0]) / 2, (d1[1] + d2[1]) / 2 + 1.0, 2.2, dim.label);
        }
        // Structural grid bubbles & Section/Elevation callout markers
        if (geom.showAnnotations !== false) {
            for (const ax of geom.gridAxes ?? []) {
                const a = modelToPaperMm(ax.lineStart, layout);
                const b = modelToPaperMm(ax.lineEnd, layout);
                const bc = modelToPaperMm(ax.bubbleCenter, layout);
                const rMm = Math.max(2.6, Math.min(4.2, ax.bubbleRadiusMm / layout.scaleDenominator));
                dxfLine('A-GRID', a[0], a[1], b[0], b[1]);
                dxfCircle('A-GRID', bc[0], bc[1], rMm);
                dxfText('A-GRID', bc[0] - 0.9, bc[1] - 0.9, 2.4, ax.label);
            }
            for (const cm of geom.callouts ?? []) {
                if (cm.kind === 'section' && cm.cutStart && cm.cutEnd) {
                    const cs = modelToPaperMm(cm.cutStart, layout);
                    const ce = modelToPaperMm(cm.cutEnd, layout);
                    dxfLine('A-ANNO-SYMB', cs[0], cs[1], ce[0], ce[1]);
                }
                const rMm = Math.max(3.0, Math.min(4.8, cm.radiusMm / layout.scaleDenominator));
                for (const ptModel of cm.secondaryCenter ? [cm.center, cm.secondaryCenter] : [cm.center]) {
                    const c = modelToPaperMm(ptModel, layout);
                    dxfCircle('A-ANNO-SYMB', c[0], c[1], rMm);
                    dxfLine('A-ANNO-SYMB', c[0] - rMm, c[1], c[0] + rMm, c[1]);
                    dxfText('A-ANNO-SYMB', c[0] - 1.0, c[1] + 0.6, 2.0, cm.label);
                    dxfText('A-ANNO-SYMB', c[0] - 1.6, c[1] - 2.0, 1.5, cm.sheetRef);
                }
            }
        }
    } // end !isSectionOnlyViewport(vpMode)
    // Scaled Building Section DXF entities (A-SECT-WALL, A-SECT-SLAB, A-SECT-OPEN)
    if (hasSectionViewport(vpMode) && layout.sectionViewport && activeSection) {
        const sec = activeSection;
        const svp = layout.sectionViewport;
        const secDenom = layout.sectionScaleDenominator ?? layout.scaleDenominator;
        const unitSys = geom.unitSystem ?? 'si';
        const roofTop = sec.roofElevationMm;
        const parapetTop = roofTop + sec.parapetHeightMm;
        const groundY = sec.baseElevationMm - sec.slabThicknessMm;
        const dxfSecRect = (layer, x1, x2, yBot, yTop) => {
            const a = sectionToPaperMm([x1, yBot], layout);
            const b = sectionToPaperMm([x2, yTop], layout);
            dxfRect(layer, { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] });
        };
        // Ground line
        const gL = sectionToPaperMm([sec.xMinMm - 450, groundY], layout);
        const gR = sectionToPaperMm([sec.xMaxMm + 450, groundY], layout);
        dxfLine('A-SECT-SLAB', gL[0], gL[1], gR[0], gR[1]);
        // All floor-to-floor slabs & roof slab
        for (const sl of sec.slabs) {
            dxfSecRect('A-SECT-SLAB', sl.xMinMm, sl.xMaxMm, sl.bottomMm, sl.topMm);
        }
        // Parapets
        const roofSlab = sec.slabs[sec.slabs.length - 1];
        const rMinX = roofSlab?.xMinMm ?? sec.xMinMm;
        const rMaxX = roofSlab?.xMaxMm ?? sec.xMaxMm;
        dxfSecRect('A-SECT-WALL', rMinX, rMinX + 200, roofTop, parapetTop);
        dxfSecRect('A-SECT-WALL', rMaxX - 200, rMaxX, roofTop, parapetTop);
        // Cut walls across all stories
        for (const cw of sec.cutWalls) {
            dxfSecRect('A-SECT-WALL', cw.xLeftMm, cw.xRightMm, cw.baseMm, cw.topMm);
        }
        // Projected doors & windows across all stories
        for (const op of sec.openings) {
            dxfSecRect('A-SECT-OPEN', op.xLeftMm, op.xRightMm, op.sillMm, op.headMm);
            const c = sectionToPaperMm([(op.xLeftMm + op.xRightMm) / 2, (op.sillMm + op.headMm) / 2], layout);
            dxfText('A-ANNO-TEXT', c[0] - 1.2, c[1], 1.6, op.id);
        }
        // Structural grid markers
        if (geom.showAnnotations !== false) {
            for (const gm of sec.gridMarkers) {
                const topPt = sectionToPaperMm([gm.xMm, parapetTop + 260], layout);
                const botPt = sectionToPaperMm([gm.xMm, groundY - 120], layout);
                const rMm = Math.max(2.2, Math.min(3.5, 220 / secDenom));
                dxfLine('A-GRID', topPt[0], topPt[1] - rMm, botPt[0], botPt[1]);
                dxfCircle('A-GRID', topPt[0], topPt[1], rMm);
                dxfText('A-GRID', topPt[0] - 0.8, topPt[1] - 0.8, 2.0, gm.label);
            }
        }
        // Elevation datums & title
        for (const dm of sec.datums) {
            const dLabel = `${dm.label} ${formatLengthMm(dm.elevationMm, unitSys)}`;
            const dL = sectionToPaperMm([sec.xMinMm - 800, dm.elevationMm], layout);
            const dR = sectionToPaperMm([sec.xMaxMm + 300, dm.elevationMm], layout);
            dxfLine('A-ANNO-DIMS', dL[0], dL[1], dR[0], dR[1]);
            dxfText('A-ANNO-DIMS', dL[0] + 0.5, dL[1] + 0.6, 1.6, dLabel);
        }
        dxfText('A-ANNO-TEXT', svp.x + 3, svp.y + 2.5, 2.4, `${sec.label} - SCALE 1:${secDenom}`);
    }
    // Scaled Building Elevation DXF entities (A-ELEV-WALL, A-ELEV-SLAB, A-ELEV-OPEN)
    if (layout.elevationViewports?.length && geom.elevations) {
        for (const evp of layout.elevationViewports) {
            const elev = geom.elevations[evp.direction];
            if (!elev) {
                continue;
            }
            const vr = evp.rect;
            const parapetTop = elev.roofElevationMm + elev.parapetHeightMm;
            const groundY = elev.baseElevationMm - elev.slabThicknessMm;
            const dxfElevRect = (layer, u1, u2, z1, z2) => {
                const a = elevationToPaperMm([u1, z1], evp);
                const b = elevationToPaperMm([u2, z2], evp);
                dxfRect(layer, { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] });
            };
            const glA = elevationToPaperMm([elev.uMinMm - 400, groundY], evp);
            const glB = elevationToPaperMm([elev.uMaxMm + 400, groundY], evp);
            dxfLine('A-ELEV-SLAB', glA[0], glA[1], glB[0], glB[1]);
            for (const wf of elev.wallFaces) {
                dxfElevRect('A-ELEV-WALL', wf.uLeftMm, wf.uRightMm, wf.baseMm, wf.topMm);
            }
            for (const sb of elev.slabBands) {
                const sA = elevationToPaperMm([sb.uMinMm, sb.topMm], evp);
                const sB = elevationToPaperMm([sb.uMaxMm, sb.topMm], evp);
                dxfLine('A-ELEV-SLAB', sA[0], sA[1], sB[0], sB[1]);
                if (sb.isRoof) {
                    dxfElevRect('A-ELEV-WALL', sb.uMinMm, sb.uMaxMm, sb.topMm, parapetTop);
                }
            }
            for (const op of elev.openings) {
                dxfElevRect('A-ELEV-OPEN', op.uLeftMm, op.uRightMm, op.sillMm, op.headMm);
            }
            for (const gm of elev.gridMarkers) {
                const gTop = elevationToPaperMm([gm.xMm, parapetTop + 260], evp);
                const gBot = elevationToPaperMm([gm.xMm, groundY - 120], evp);
                dxfLine('A-ANNO-GRID', gTop[0], gTop[1] - 2.2, gBot[0], gBot[1]);
                dxfCircle('A-ANNO-GRID', gTop[0], gTop[1], 2.2);
                dxfText('A-ANNO-GRID', gTop[0] - 0.9, gTop[1] - 0.9, 1.8, gm.label);
            }
            for (const d of elev.datums) {
                const dL = elevationToPaperMm([elev.uMinMm - 750, d.elevationMm], evp);
                const dR = elevationToPaperMm([elev.uMinMm - 40, d.elevationMm], evp);
                dxfLine('A-ANNO-DIMS', dL[0], dL[1], dR[0], dR[1]);
                dxfText('A-ANNO-DIMS', dL[0], dL[1] + 0.8, 1.6, `${d.label} +${(d.elevationMm / 1000).toFixed(2)}m`);
            }
            dxfText('A-ANNO-TEXT', vr.x + 3, vr.y + 2.5, 2.4, `${elev.label} (${elev.sheetRef}) - SCALE 1:${evp.scaleDenominator}`);
        }
    }
    // Automatic Drawing Sheet Index, Room Area & Door/Window Schedule tables in DXF (A-ANNO-SCHD)
    if ((hasSchedules || hasSheetIndex) && layout.scheduleRect) {
        const ascii = (s) => s.replace(/²/g, '2').replace(/×/g, 'x');
        const sr = layout.scheduleRect;
        let cursorTop = sr.y + sr.h;
        const rowH = 5.4;
        const hdrH = 6.2;
        const drawDxfTable = (title, cols, rows, footer) => {
            if (cursorTop - hdrH - rowH * 2 < sr.y) {
                return;
            }
            const colXs = [sr.x];
            for (const c of cols) {
                colXs.push(colXs[colXs.length - 1] + sr.w * c.frac);
            }
            cursorTop -= hdrH;
            dxfRect('A-ANNO-SCHD', { x: sr.x, y: cursorTop, w: sr.w, h: hdrH });
            dxfText('A-ANNO-SCHD', sr.x + 2, cursorTop + 2.0, 2.4, title);
            cursorTop -= rowH;
            dxfRect('A-ANNO-SCHD', { x: sr.x, y: cursorTop, w: sr.w, h: rowH });
            for (let i = 0; i < cols.length; i++) {
                if (i > 0) {
                    dxfLine('A-ANNO-SCHD', colXs[i], cursorTop, colXs[i], cursorTop + rowH);
                }
                dxfText('A-ANNO-SCHD', colXs[i] + 1.4, cursorTop + 1.6, 1.9, cols[i].label);
            }
            for (const row of rows) {
                if (cursorTop - rowH < sr.y + (footer ? rowH : 0)) {
                    break;
                }
                cursorTop -= rowH;
                dxfRect('A-ANNO-SCHD', { x: sr.x, y: cursorTop, w: sr.w, h: rowH });
                for (let i = 0; i < cols.length; i++) {
                    if (i > 0) {
                        dxfLine('A-ANNO-SCHD', colXs[i], cursorTop, colXs[i], cursorTop + rowH);
                    }
                    dxfText('A-ANNO-SCHD', colXs[i] + 1.4, cursorTop + 1.6, 1.8, ascii(row[i] ?? '').slice(0, 18));
                }
            }
            if (footer && cursorTop - rowH >= sr.y) {
                cursorTop -= rowH;
                dxfRect('A-ANNO-SCHD', { x: sr.x, y: cursorTop, w: sr.w, h: rowH });
                for (let i = 0; i < cols.length; i++) {
                    if (i > 0) {
                        dxfLine('A-ANNO-SCHD', colXs[i], cursorTop, colXs[i], cursorTop + rowH);
                    }
                    if (footer[i]) {
                        dxfText('A-ANNO-SCHD', colXs[i] + 1.4, cursorTop + 1.6, 1.9, ascii(footer[i]));
                    }
                }
            }
            cursorTop -= 5.0;
        };
        if (hasSheetIndex && geom.sheetIndex) {
            drawDxfTable('DRAWING SHEET INDEX', [{ label: 'SHEET', frac: 0.18 }, { label: 'TITLE', frac: 0.48 }, { label: 'SCALE', frac: 0.20 }, { label: 'REV', frac: 0.14 }], geom.sheetIndex.map(r => [r.sheetNumber, r.sheetTitle, r.scaleLabel, r.revision]), ['', `${geom.sheetIndex.length} SHEETS IN SET`, '', '']);
        }
        if (hasSchedules && geom.schedules && geom.schedules.rooms.length) {
            drawDxfTable('ROOM AREA SCHEDULE', [{ label: 'NO.', frac: 0.14 }, { label: 'ROOM', frac: 0.34 }, { label: 'CLEAR SIZE', frac: 0.30 }, { label: 'AREA', frac: 0.22 }], geom.schedules.rooms.map(r => [r.number, r.name, r.clearSizeLabel, r.areaLabel]), ['', 'TOTAL NET', '', geom.schedules.totalAreaLabel]);
        }
        if (hasSchedules && geom.schedules && geom.schedules.openings.length) {
            drawDxfTable('DOOR & WINDOW SCHEDULE', [{ label: 'MARK', frac: 0.14 }, { label: 'TYPE', frac: 0.32 }, { label: 'W x H', frac: 0.28 }, { label: 'SILL', frac: 0.14 }, { label: 'QTY', frac: 0.12 }], geom.schedules.openings.map(o => [o.mark, o.typeName, o.sizeLabel, o.sillLabel, String(o.count)]), ['', `TOTAL (${geom.schedules.totalDoorCount}D / ${geom.schedules.totalWindowCount}W)`, '', '', String(geom.schedules.totalDoorCount + geom.schedules.totalWindowCount)]);
        }
    }
    push(0, 'ENDSEC');
    push(0, 'EOF');
    return out.join('\n') + '\n';
}
//# sourceMappingURL=paperSpace.js.map