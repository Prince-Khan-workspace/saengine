/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { add2D, formatLengthMm, scale2D } from '../../bim-kernel/dist/index.js';
import { aciToCss } from './theme.js';
/** Draws a closed world-space polygon onto the 2D canvas. */
function tracePolygon(ctx, cam, pts) {
    if (pts.length < 2) {
        return;
    }
    const [x0, y0] = cam.toScreen(pts[0]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i < pts.length; i++) {
        const [xi, yi] = cam.toScreen(pts[i]);
        ctx.lineTo(xi, yi);
    }
    ctx.closePath();
}
function drawAdaptiveGrid(ctx, cam, theme) {
    const w = cam.widthPx;
    const h = cam.heightPx;
    const topLeft = cam.toWorld(0, 0);
    const bottomRight = cam.toWorld(w, h);
    const minX = Math.min(topLeft[0], bottomRight[0]);
    const maxX = Math.max(topLeft[0], bottomRight[0]);
    const minY = Math.min(topLeft[1], bottomRight[1]);
    const maxY = Math.max(topLeft[1], bottomRight[1]);
    // Pick a clean power-of-10 spacing so grid lines stay ~24–80 px apart
    const rawStep = 36 / cam.pxPerMm;
    const exp = Math.floor(Math.log10(Math.max(1, rawStep)));
    const base = Math.pow(10, exp);
    const step = rawStep / base > 5 ? base * 10 : rawStep / base > 2 ? base * 5 : rawStep / base > 1 ? base * 2 : base;
    const majorStep = step * 5;
    ctx.lineWidth = 1;
    const startX = Math.floor(minX / step) * step;
    for (let x = startX; x <= maxX; x += step) {
        const [sx] = cam.toScreen([x, 0]);
        const isMajor = Math.abs(Math.round(x / majorStep) * majorStep - x) < step * 0.01;
        ctx.strokeStyle = Math.abs(x) < step * 0.01 ? theme.axisY : isMajor ? theme.gridMajor : theme.gridMinor;
        ctx.beginPath();
        ctx.moveTo(Math.round(sx) + 0.5, 0);
        ctx.lineTo(Math.round(sx) + 0.5, h);
        ctx.stroke();
    }
    const startY = Math.floor(minY / step) * step;
    for (let y = startY; y <= maxY; y += step) {
        const [, sy] = cam.toScreen([0, y]);
        const isMajor = Math.abs(Math.round(y / majorStep) * majorStep - y) < step * 0.01;
        ctx.strokeStyle = Math.abs(y) < step * 0.01 ? theme.axisX : isMajor ? theme.gridMajor : theme.gridMinor;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(sy) + 0.5);
        ctx.lineTo(w, Math.round(sy) + 0.5);
        ctx.stroke();
    }
}
function drawOverlay(ctx, cam, drawing, light, skipWallLayers) {
    if (!drawing || !drawing.entities.length) {
        return;
    }
    const layerMap = new Map(drawing.layers.map(l => [l.name, l]));
    for (const ent of drawing.entities) {
        // When we render native mitered walls/doors/windows, skip duplicate flat lines from architectureModel
        if (skipWallLayers && (ent.layer === 'A-WALL' || ent.layer === 'A-WALL-CORE' ||
            ent.layer === 'A-DOOR' || ent.layer === 'A-GLAZ')) {
            continue;
        }
        const layer = layerMap.get(ent.layer);
        const color = aciToCss(layer?.color ?? 7, light);
        const dashed = layer?.linetype === 'DASHED' || layer?.linetype === 'CENTER';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = ent.layer.startsWith('SAENGINE-PREVIEW') ? 1.75 : 1.1;
        ctx.setLineDash(dashed ? [6, 4] : []);
        switch (ent.kind) {
            case 'line': {
                const [x1, y1] = cam.toScreen(ent.start);
                const [x2, y2] = cam.toScreen(ent.end);
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
                break;
            }
            case 'circle': {
                const [cx, cy] = cam.toScreen(ent.center);
                const r = Math.max(1.5, ent.radius * cam.pxPerMm);
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.stroke();
                break;
            }
            case 'polyline': {
                if (ent.points.length < 2) {
                    break;
                }
                const [x0, y0] = cam.toScreen(ent.points[0]);
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                for (let i = 1; i < ent.points.length; i++) {
                    const [xi, yi] = cam.toScreen(ent.points[i]);
                    ctx.lineTo(xi, yi);
                }
                if (ent.closed) {
                    ctx.closePath();
                }
                ctx.stroke();
                break;
            }
            case 'text': {
                const [tx, ty] = cam.toScreen(ent.position);
                const pxSize = Math.max(9, Math.min(18, ent.height * cam.pxPerMm));
                ctx.font = `500 ${pxSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(ent.text, tx, ty);
                break;
            }
        }
    }
    ctx.setLineDash([]);
}
function drawMiteredWalls(ctx, cam, data, theme) {
    for (const mw of data.miteredWalls) {
        const isSelected = mw.segment.wallId === data.selectedWallId;
        // 1. Fill individual material layers (core vs finish vs insulation)
        for (const layer of mw.layerPolygons) {
            tracePolygon(ctx, cam, layer.polygon);
            if (isSelected) {
                ctx.fillStyle = theme.wallSelectedFill;
            }
            else if (layer.role === 'core') {
                ctx.fillStyle = theme.wallCoreFill;
            }
            else if (layer.role === 'insulation') {
                ctx.fillStyle = theme.wallInsulationFill;
            }
            else {
                ctx.fillStyle = theme.wallFinishFill;
            }
            ctx.fill();
        }
        // 2. Crisp interior layer separator lines (when zoomed in enough to read layers)
        if (mw.segment.thickness * cam.pxPerMm >= 8 && mw.layerPolygons.length > 1) {
            ctx.strokeStyle = theme.wallStroke;
            ctx.globalAlpha = 0.28;
            ctx.lineWidth = 0.75;
            for (const layer of mw.layerPolygons) {
                tracePolygon(ctx, cam, layer.polygon);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }
        // 3. Outer cut-plane boundary stroke
        tracePolygon(ctx, cam, mw.outline);
        ctx.strokeStyle = isSelected ? theme.wallSelectedStroke : theme.wallStroke;
        ctx.lineWidth = isSelected ? 2.2 : 1.5;
        ctx.stroke();
    }
}
function drawOpenings(ctx, cam, data, theme) {
    for (const op of data.openings) {
        const isSelected = op.id === data.selectedOpeningId;
        // Punch clean background cutout through the wall
        tracePolygon(ctx, cam, op.cutout);
        ctx.fillStyle = theme.background;
        ctx.fill();
        const halfW = op.width / 2;
        const jambA = add2D(op.center, scale2D(op.dir, -halfW));
        const jambB = add2D(op.center, scale2D(op.dir, halfW));
        const halfT = op.wallThickness / 2;
        const sign = op.flip ? -1 : 1;
        // Draw jamb end-caps
        ctx.strokeStyle = isSelected ? theme.wallSelectedStroke : theme.wallStroke;
        ctx.lineWidth = isSelected ? 2 : 1.4;
        for (const jamb of [jambA, jambB]) {
            const [x1, y1] = cam.toScreen(add2D(jamb, scale2D(op.normal, halfT)));
            const [x2, y2] = cam.toScreen(add2D(jamb, scale2D(op.normal, -halfT)));
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
        if (op.kind === 'door') {
            ctx.strokeStyle = isSelected ? theme.wallSelectedStroke : theme.doorStroke;
            ctx.lineWidth = isSelected ? 2 : 1.5;
            if (op.style === 'sliding') {
                const mid = op.center;
                const leafA1 = add2D(jambA, scale2D(op.normal, halfT * 0.25));
                const leafA2 = add2D(mid, scale2D(op.normal, halfT * 0.25));
                const leafB1 = add2D(mid, scale2D(op.normal, -halfT * 0.25));
                const leafB2 = add2D(jambB, scale2D(op.normal, -halfT * 0.25));
                for (const [p1, p2] of [[leafA1, leafA2], [leafB1, leafB2]]) {
                    const [x1, y1] = cam.toScreen(p1);
                    const [x2, y2] = cam.toScreen(p2);
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.lineTo(x2, y2);
                    ctx.stroke();
                }
            }
            else if (op.style === 'double') {
                const leafLen = op.width / 2;
                for (const [hinge, toward] of [[jambA, 1], [jambB, -1]]) {
                    const openTip = add2D(hinge, scale2D(op.normal, sign * leafLen));
                    const closedTip = add2D(hinge, scale2D(op.dir, toward * leafLen));
                    const [hx, hy] = cam.toScreen(hinge);
                    const [ox, oy] = cam.toScreen(openTip);
                    ctx.beginPath();
                    ctx.moveTo(hx, hy);
                    ctx.lineTo(ox, oy);
                    ctx.stroke();
                    drawSwingArc(ctx, cam, hinge, closedTip, openTip, isSelected ? theme.wallSelectedStroke : theme.doorSwing);
                }
            }
            else {
                // Single swing door
                const hinge = op.swing === 'right' ? jambB : jambA;
                const latch = op.swing === 'right' ? jambA : jambB;
                const openTip = add2D(hinge, scale2D(op.normal, sign * op.width));
                const [hx, hy] = cam.toScreen(hinge);
                const [ox, oy] = cam.toScreen(openTip);
                ctx.beginPath();
                ctx.moveTo(hx, hy);
                ctx.lineTo(ox, oy);
                ctx.stroke();
                drawSwingArc(ctx, cam, hinge, latch, openTip, isSelected ? theme.wallSelectedStroke : theme.doorSwing);
            }
        }
        else {
            // Window: outer sill lines + glass double-line
            ctx.strokeStyle = isSelected ? theme.wallSelectedStroke : theme.windowStroke;
            ctx.lineWidth = isSelected ? 2 : 1.25;
            for (const off of [halfT * 0.85, -halfT * 0.85]) {
                const [x1, y1] = cam.toScreen(add2D(jambA, scale2D(op.normal, off)));
                const [x2, y2] = cam.toScreen(add2D(jambB, scale2D(op.normal, off)));
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
            }
            // Glass fill band
            const glassPoly = [
                add2D(jambA, scale2D(op.normal, halfT * 0.25)),
                add2D(jambB, scale2D(op.normal, halfT * 0.25)),
                add2D(jambB, scale2D(op.normal, -halfT * 0.25)),
                add2D(jambA, scale2D(op.normal, -halfT * 0.25)),
            ];
            tracePolygon(ctx, cam, glassPoly);
            ctx.fillStyle = theme.windowGlass;
            ctx.fill();
            ctx.stroke();
        }
    }
}
function drawSwingArc(ctx, cam, hinge, startPt, endPt, strokeColor) {
    const [hx, hy] = cam.toScreen(hinge);
    const [sx, sy] = cam.toScreen(startPt);
    const [ex, ey] = cam.toScreen(endPt);
    const r = Math.hypot(sx - hx, sy - hy);
    const a0 = Math.atan2(sy - hy, sx - hx);
    const a1 = Math.atan2(ey - hy, ex - hx);
    let diff = a1 - a0;
    while (diff > Math.PI) {
        diff -= Math.PI * 2;
    }
    while (diff < -Math.PI) {
        diff += Math.PI * 2;
    }
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(hx, hy, r, a0, a1, diff < 0);
    ctx.stroke();
    ctx.restore();
}
function drawGrips(ctx, cam, data, theme) {
    const grips = [];
    // Selected wall grips: endpoint corner nodes + segment midpoint parallel-offset diamond
    if (data.selectedWallId) {
        const seenNodes = new Set();
        for (const mw of data.miteredWalls) {
            if (mw.segment.wallId !== data.selectedWallId) {
                continue;
            }
            for (const [nodeId, pt] of [
                [mw.segment.startNodeId, mw.segment.start],
                [mw.segment.endNodeId, mw.segment.end],
            ]) {
                if (seenNodes.has(nodeId)) {
                    continue;
                }
                seenNodes.add(nodeId);
                const screen = cam.toScreen(pt);
                grips.push({
                    id: `grip:node:${nodeId}`,
                    kind: 'wallNode',
                    targetId: nodeId,
                    wallId: mw.segment.wallId,
                    screen,
                    world: pt,
                    radiusPx: 7,
                });
            }
            // Midpoint parallel-offset diamond grip
            const mid = [
                (mw.segment.start[0] + mw.segment.end[0]) / 2,
                (mw.segment.start[1] + mw.segment.end[1]) / 2,
            ];
            grips.push({
                id: `grip:offset:${mw.segment.id}`,
                kind: 'wallOffset',
                targetId: mw.segment.id,
                wallId: mw.segment.wallId,
                screen: cam.toScreen(mid),
                world: mid,
                radiusPx: 7,
            });
        }
    }
    // Selected opening grips: center slide handle + door swing-flip handle
    if (data.selectedOpeningId) {
        const op = data.openings.find(o => o.id === data.selectedOpeningId);
        if (op) {
            grips.push({
                id: `grip:slide:${op.id}`,
                kind: 'openingSlide',
                targetId: op.id,
                openingKind: op.kind,
                wallId: op.wallId,
                screen: cam.toScreen(op.center),
                world: op.center,
                radiusPx: 7,
            });
            if (op.kind === 'door') {
                const flipWorld = add2D(op.center, scale2D(op.normal, (op.flip ? -1 : 1) * (op.wallThickness * 0.8 + 260)));
                grips.push({
                    id: `grip:flip:${op.id}`,
                    kind: 'openingFlip',
                    targetId: op.id,
                    openingKind: 'door',
                    wallId: op.wallId,
                    screen: cam.toScreen(flipWorld),
                    world: flipWorld,
                    radiusPx: 9,
                });
            }
        }
    }
    // Render handles
    for (const g of grips) {
        const hovered = g.id === data.hoveredGripId;
        const [gx, gy] = g.screen;
        ctx.fillStyle = hovered ? theme.gripHoverFill : theme.gripFill;
        ctx.strokeStyle = theme.gripStroke;
        ctx.lineWidth = 1.75;
        if (g.kind === 'wallOffset') {
            ctx.beginPath();
            ctx.moveTo(gx, gy - g.radiusPx);
            ctx.lineTo(gx + g.radiusPx, gy);
            ctx.lineTo(gx, gy + g.radiusPx);
            ctx.lineTo(gx - g.radiusPx, gy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        else if (g.kind === 'openingFlip') {
            ctx.beginPath();
            ctx.arc(gx, gy, g.radiusPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('⇄', gx, gy + 0.5);
        }
        else {
            ctx.beginPath();
            ctx.arc(gx, gy, g.radiusPx - 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
    }
    return grips;
}
function drawTempDimensions(ctx, cam, dims, theme) {
    const pills = [];
    const offsetPx = 28;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const dim of dims) {
        const [x1, y1] = cam.toScreen(dim.from);
        const [x2, y2] = cam.toScreen(dim.to);
        const segPx = Math.hypot(x2 - x1, y2 - y1);
        if (segPx < 24) {
            continue;
        }
        // Screen-space perpendicular offset (note screen Y is flipped vs world Y)
        const nx = dim.offsetDir[0];
        const ny = -dim.offsetDir[1];
        const ox = nx * offsetPx;
        const oy = ny * offsetPx;
        const dx1 = x1 + ox;
        const dy1 = y1 + oy;
        const dx2 = x2 + ox;
        const dy2 = y2 + oy;
        ctx.strokeStyle = theme.dimLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        // Extension lines
        ctx.moveTo(x1 + nx * 6, y1 + ny * 6);
        ctx.lineTo(dx1 + nx * 4, dy1 + ny * 4);
        ctx.moveTo(x2 + nx * 6, y2 + ny * 6);
        ctx.lineTo(dx2 + nx * 4, dy2 + ny * 4);
        // Dimension line
        ctx.moveTo(dx1, dy1);
        ctx.lineTo(dx2, dy2);
        ctx.stroke();
        // Pill badge at midpoint
        const mx = (dx1 + dx2) / 2;
        const my = (dy1 + dy2) / 2;
        const textW = ctx.measureText(dim.label).width;
        const pw = textW + 14;
        const ph = 20;
        const rx = mx - pw / 2;
        const ry = my - ph / 2;
        ctx.fillStyle = theme.dimPillBg;
        ctx.strokeStyle = theme.dimPillBorder;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.roundRect(rx, ry, pw, ph, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = theme.dimPillText;
        ctx.fillText(dim.label, mx, my + 0.5);
        if (dim.editable) {
            pills.push({ dim, x: rx, y: ry, w: pw, h: ph });
        }
    }
    return pills;
}
function drawSnapFeedback(ctx, cam, snap, theme) {
    if (!snap || snap.kind === 'free') {
        return;
    }
    // Alignment guides
    if (snap.guides.length) {
        ctx.save();
        ctx.strokeStyle = theme.snapGuide;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        for (const g of snap.guides) {
            const [x1, y1] = cam.toScreen(g.from);
            const [x2, y2] = cam.toScreen(g.to);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
        ctx.restore();
    }
    // Snap badge at snapped point
    const [sx, sy] = cam.toScreen(snap.point);
    ctx.strokeStyle = theme.snapMarker;
    ctx.lineWidth = 2;
    if (snap.kind === 'midpoint') {
        ctx.beginPath();
        ctx.moveTo(sx, sy - 6);
        ctx.lineTo(sx + 6, sy + 5);
        ctx.lineTo(sx - 6, sy + 5);
        ctx.closePath();
        ctx.stroke();
    }
    else if (snap.kind === 'intersection' || snap.kind === 'grid') {
        ctx.beginPath();
        ctx.moveTo(sx - 5, sy - 5);
        ctx.lineTo(sx + 5, sy + 5);
        ctx.moveTo(sx + 5, sy - 5);
        ctx.lineTo(sx - 5, sy + 5);
        ctx.stroke();
    }
    else {
        ctx.strokeRect(sx - 5, sy - 5, 10, 10);
    }
}
/** Renders the complete 2D Architectural Plan frame and returns interactive grip & dimension hitboxes. */
export function renderPlanFrame(ctx, cam, data, theme) {
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, cam.widthPx, cam.heightPx);
    drawAdaptiveGrid(ctx, cam, theme);
    drawOverlay(ctx, cam, data.underlay, data.light, data.miteredWalls.length > 0);
    drawMiteredWalls(ctx, cam, data, theme);
    drawOpenings(ctx, cam, data, theme);
    drawOverlay(ctx, cam, data.preview, data.light, false);
    drawSnapFeedback(ctx, cam, data.snap, theme);
    const dimPills = drawTempDimensions(ctx, cam, data.tempDims, theme);
    const grips = drawGrips(ctx, cam, data, theme);
    return { grips, dimPills };
}
/** Renders a live 2D Wall Elevation frame for direct opening/sill dragging. */
export function renderElevationFrame(ctx, widthPx, heightPx, elev, selectedOpeningId, hoveredGripId, theme, unitSystem = 'si') {
    ctx.fillStyle = theme.elevationBg;
    ctx.fillRect(0, 0, widthPx, heightPx);
    const padX = 72;
    const padY = 64;
    const availW = Math.max(80, widthPx - padX * 2);
    const availH = Math.max(80, heightPx - padY * 2);
    const scale = Math.min(availW / Math.max(500, elev.lengthMm), availH / Math.max(500, elev.heightMm));
    const originX = (widthPx - elev.lengthMm * scale) / 2;
    const originY = (heightPx + elev.heightMm * scale) / 2;
    const toScreen = (xMm, yMm) => [originX + xMm * scale, originY - yMm * scale];
    const toElevMm = (sx, sy) => [(sx - originX) / scale, (originY - sy) / scale];
    // Floor and top datum lines
    ctx.strokeStyle = theme.elevationDatum;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]);
    for (const [label, yMm] of [
        [`Floor (${formatLengthMm(elev.baseOffsetMm, unitSystem)})`, 0],
        [`Top (${formatLengthMm(elev.baseOffsetMm + elev.heightMm, unitSystem)})`, elev.heightMm],
    ]) {
        const [, sy] = toScreen(0, yMm);
        ctx.beginPath();
        ctx.moveTo(24, sy);
        ctx.lineTo(widthPx - 24, sy);
        ctx.stroke();
        ctx.fillStyle = theme.roomSubtext;
        ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, 28, sy - 4);
    }
    ctx.setLineDash([]);
    // Wall elevation body
    const [wx0, wyTop] = toScreen(0, elev.heightMm);
    const [wx1, wyBot] = toScreen(elev.lengthMm, 0);
    ctx.fillStyle = theme.wallCoreFill;
    ctx.strokeStyle = theme.wallStroke;
    ctx.lineWidth = 2;
    ctx.fillRect(wx0, wyTop, wx1 - wx0, wyBot - wyTop);
    ctx.strokeRect(wx0, wyTop, wx1 - wx0, wyBot - wyTop);
    // Title header
    ctx.fillStyle = theme.roomText;
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`Wall ${elev.wallId} Elevation — ${formatLengthMm(elev.lengthMm, unitSystem)} × ${formatLengthMm(elev.heightMm, unitSystem)}`, widthPx / 2, 16);
    const grips = [];
    // Draw hosted openings in elevation
    for (const op of elev.openings) {
        const isSelected = op.id === selectedOpeningId;
        const [ox0, oyTop] = toScreen(op.xStartMm, op.yTopMm);
        const [ox1, oyBot] = toScreen(op.xEndMm, op.yBottomMm);
        ctx.fillStyle = op.kind === 'window' ? theme.windowGlass : theme.background;
        ctx.strokeStyle = isSelected ? theme.wallSelectedStroke : op.kind === 'window' ? theme.windowStroke : theme.doorStroke;
        ctx.lineWidth = isSelected ? 2.2 : 1.5;
        ctx.fillRect(ox0, oyTop, ox1 - ox0, oyBot - oyTop);
        ctx.strokeRect(ox0, oyTop, ox1 - ox0, oyBot - oyTop);
        // Opening label
        ctx.fillStyle = theme.roomText;
        ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(op.id, (ox0 + ox1) / 2, (oyTop + oyBot) / 2);
        // Horizontal slide grip at opening center
        const centerScreen = [(ox0 + ox1) / 2, (oyTop + oyBot) / 2];
        grips.push({
            id: `grip:elevSlide:${op.id}`,
            kind: 'elevSlide',
            targetId: op.id,
            openingKind: op.kind,
            wallId: elev.wallId,
            screen: centerScreen,
            world: [(op.xStartMm + op.xEndMm) / 2, (op.yBottomMm + op.yTopMm) / 2],
            radiusPx: 7,
        });
        // Vertical sill grip for windows
        if (op.kind === 'window') {
            const sillScreen = [(ox0 + ox1) / 2, oyBot];
            grips.push({
                id: `grip:elevSill:${op.id}`,
                kind: 'elevSill',
                targetId: op.id,
                openingKind: 'window',
                wallId: elev.wallId,
                screen: sillScreen,
                world: [(op.xStartMm + op.xEndMm) / 2, op.sillMm],
                radiusPx: 7,
            });
            // Sill height label
            ctx.fillStyle = theme.dimPillText;
            ctx.font = '500 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(`Sill ${formatLengthMm(op.sillMm, unitSystem)}`, (ox0 + ox1) / 2, oyBot + 8);
        }
    }
    // Render elevation grips
    for (const g of grips) {
        const hovered = g.id === hoveredGripId;
        const [gx, gy] = g.screen;
        ctx.fillStyle = hovered ? theme.gripHoverFill : theme.gripFill;
        ctx.strokeStyle = theme.gripStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(gx, gy, g.radiusPx - 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
    return { grips, toElevMm };
}
//# sourceMappingURL=renderer.js.map