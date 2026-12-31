/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { add2D, classifyWallHatch, formatLengthMm, generatePolygonHatchSegments, scale2D, } from '../../bim-kernel/dist/index.js';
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
function drawOverlay(ctx, cam, drawing, light, skipWallLayers, skipRoomText = false) {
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
        if (skipRoomText && ent.kind === 'text' && /room|area|space|anno/i.test(ent.layer)) {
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
        // 1. Fill individual material layers (core vs finish vs insulation) + clipped architectural hatch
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
            if (data.showHatch !== false && cam.pxPerMm >= 0.025) {
                const pattern = classifyWallHatch(layer.material, layer.role);
                if (pattern !== 'none') {
                    const segs = generatePolygonHatchSegments(layer.polygon, pattern, pattern === 'insulation' ? 95 : 130);
                    if (segs.length) {
                        ctx.save();
                        ctx.strokeStyle = isSelected ? theme.wallSelectedStroke : theme.wallStroke;
                        ctx.globalAlpha = 0.32;
                        ctx.lineWidth = 0.75;
                        ctx.beginPath();
                        for (const seg of segs) {
                            const [x1, y1] = cam.toScreen(seg.a);
                            const [x2, y2] = cam.toScreen(seg.b);
                            ctx.moveTo(x1, y1);
                            ctx.lineTo(x2, y2);
                        }
                        ctx.stroke();
                        ctx.restore();
                    }
                }
            }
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
    // Draggable Section A-A / B-B cut-line handles & clickable N/S/E/W Elevation callout markers
    if (data.callouts?.length) {
        for (const c of data.callouts) {
            if (c.kind === 'elevation' && (c.label === 'N' || c.label === 'S' || c.label === 'E' || c.label === 'W')) {
                grips.push({
                    id: `grip:elevCallout:${c.label}`,
                    kind: 'elevCallout',
                    targetId: c.id,
                    direction: c.label,
                    screen: cam.toScreen(c.center),
                    world: c.center,
                    radiusPx: 15,
                });
                continue;
            }
            if (c.kind !== 'section' || !c.cutStart || !c.cutEnd) {
                continue;
            }
            const isB = c.id === 'callout:section:B';
            const kind = isB ? 'sectionCutB' : 'sectionCut';
            const prefix = isB ? 'grip:sectionCutB' : 'grip:sectionCut';
            const midWorld = isB
                ? [c.cutStart[0], (c.cutStart[1] + c.cutEnd[1]) / 2]
                : [(c.cutStart[0] + c.cutEnd[0]) / 2, c.cutStart[1]];
            grips.push({
                id: `${prefix}:mid`,
                kind,
                targetId: c.id,
                screen: cam.toScreen(midWorld),
                world: midWorld,
                radiusPx: 9,
            });
            grips.push({
                id: `${prefix}:head1`,
                kind,
                targetId: c.id,
                screen: cam.toScreen(c.center),
                world: c.center,
                radiusPx: 14,
            });
            if (c.secondaryCenter) {
                grips.push({
                    id: `${prefix}:head2`,
                    kind,
                    targetId: c.id,
                    screen: cam.toScreen(c.secondaryCenter),
                    world: c.secondaryCenter,
                    radiusPx: 14,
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
        if (g.kind === 'elevCallout') {
            if (hovered) {
                ctx.strokeStyle = theme.gripHoverFill;
                ctx.lineWidth = 2.4;
                ctx.beginPath();
                ctx.arc(gx, gy, g.radiusPx + 2, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        else if (g.kind === 'sectionCut' || g.kind === 'sectionCutB') {
            if (g.id.endsWith(':mid')) {
                ctx.fillStyle = hovered ? theme.gripHoverFill : theme.background;
                ctx.strokeStyle = hovered ? theme.gripStroke : theme.wallStroke;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(gx, gy, g.radiusPx, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = hovered ? '#ffffff' : theme.roomText;
                ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(g.kind === 'sectionCutB' ? '↔' : '↕', gx, gy + 0.5);
            }
            else if (hovered) {
                ctx.strokeStyle = theme.gripHoverFill;
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.arc(gx, gy, g.radiusPx + 2, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        else if (g.kind === 'wallOffset') {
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
function drawAutoDimensions(ctx, cam, dims, theme) {
    if (!dims || !dims.length) {
        return;
    }
    ctx.save();
    const tick = 4.5;
    ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const d of dims) {
        const [w1x, w1y] = cam.toScreen(d.p1);
        const [w2x, w2y] = cam.toScreen(d.p2);
        const [d1x, d1y] = cam.toScreen(d.dimStart);
        const [d2x, d2y] = cam.toScreen(d.dimEnd);
        const spanPx = Math.hypot(d2x - d1x, d2y - d1y);
        if (spanPx < 18) {
            continue;
        }
        // Extension lines
        ctx.strokeStyle = theme.roomSubtext;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(w1x, w1y);
        ctx.lineTo(d1x, d1y);
        ctx.moveTo(w2x, w2y);
        ctx.lineTo(d2x, d2y);
        ctx.stroke();
        // Dimension line + 45° architectural ticks
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(d1x, d1y);
        ctx.lineTo(d2x, d2y);
        ctx.moveTo(d1x - tick, d1y + tick);
        ctx.lineTo(d1x + tick, d1y - tick);
        ctx.moveTo(d2x - tick, d2y + tick);
        ctx.lineTo(d2x + tick, d2y - tick);
        ctx.stroke();
        // Centered label
        if (spanPx >= 34) {
            const mx = (d1x + d2x) / 2;
            const my = (d1y + d2y) / 2;
            ctx.save();
            ctx.translate(mx, my);
            if (d.orientation === 'vertical') {
                ctx.rotate(-Math.PI / 2);
            }
            ctx.fillStyle = theme.roomText;
            ctx.globalAlpha = 0.95;
            ctx.fillText(d.label, 0, -9);
            ctx.restore();
        }
    }
    ctx.restore();
}
function drawDetectedRooms(ctx, cam, rooms, theme, light) {
    if (!rooms || !rooms.length) {
        return;
    }
    ctx.save();
    for (const rm of rooms) {
        // Subtle room floor tint
        tracePolygon(ctx, cam, rm.polygon);
        ctx.fillStyle = light ? 'rgba(14, 165, 233, 0.045)' : 'rgba(56, 189, 248, 0.05)';
        ctx.fill();
        // Interior room clear dimensions (horizontal & vertical inside inner wall faces)
        const [x1, y1] = cam.toScreen(rm.clearDimX.start);
        const [x2, y2] = cam.toScreen(rm.clearDimX.end);
        const spanXPx = Math.hypot(x2 - x1, y2 - y1);
        if (spanXPx >= 44) {
            ctx.strokeStyle = theme.roomSubtext;
            ctx.globalAlpha = 0.45;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.moveTo(x1, y1 - 3.5);
            ctx.lineTo(x1, y1 + 3.5);
            ctx.moveTo(x2, y2 - 3.5);
            ctx.lineTo(x2, y2 + 3.5);
            ctx.stroke();
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = theme.roomSubtext;
            ctx.font = '500 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(rm.clearDimX.label, (x1 + x2) / 2, y1 - 3);
        }
        const [vx1, vy1] = cam.toScreen(rm.clearDimY.start);
        const [vx2, vy2] = cam.toScreen(rm.clearDimY.end);
        const spanYPx = Math.hypot(vx2 - vx1, vy2 - vy1);
        if (spanYPx >= 44) {
            ctx.strokeStyle = theme.roomSubtext;
            ctx.globalAlpha = 0.45;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(vx1, vy1);
            ctx.lineTo(vx2, vy2);
            ctx.moveTo(vx1 - 3.5, vy1);
            ctx.lineTo(vx1 + 3.5, vy1);
            ctx.moveTo(vx2 - 3.5, vy2);
            ctx.lineTo(vx2 + 3.5, vy2);
            ctx.stroke();
            ctx.save();
            ctx.translate(vx1 + 4, (vy1 + vy2) / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = theme.roomSubtext;
            ctx.font = '500 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(rm.clearDimY.label, 0, 0);
            ctx.restore();
        }
        // Centered room name + area tag (m² / ft²)
        if (spanXPx >= 32 || spanYPx >= 32) {
            const [cx, cy] = cam.toScreen(rm.labelPoint);
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = theme.roomText;
            ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(rm.name, cx, cy - 7);
            ctx.fillStyle = theme.roomSubtext;
            ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.fillText(rm.areaLabel, cx, cy + 7);
        }
    }
    ctx.restore();
}
function drawStructuralGridsAndCallouts(ctx, cam, gridAxes, callouts, theme) {
    ctx.save();
    if (gridAxes && gridAxes.length) {
        for (const ax of gridAxes) {
            const [x1, y1] = cam.toScreen(ax.lineStart);
            const [x2, y2] = cam.toScreen(ax.lineEnd);
            const [bx, by] = cam.toScreen(ax.bubbleCenter);
            const rPx = Math.max(10, Math.min(16, ax.bubbleRadiusMm * cam.pxPerMm));
            ctx.strokeStyle = theme.roomSubtext;
            ctx.globalAlpha = 0.42;
            ctx.lineWidth = 0.9;
            ctx.setLineDash([10, 4, 2, 4]);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = theme.background;
            ctx.strokeStyle = theme.wallStroke;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(bx, by, rPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = theme.roomText;
            ctx.font = `700 ${Math.max(9.5, rPx * 0.9)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(ax.label, bx, by + 0.5);
        }
    }
    if (callouts && callouts.length) {
        const drawHead = (centerModel, viewDir, label, sheetRef, rModel) => {
            const [cx, cy] = cam.toScreen(centerModel);
            const rPx = Math.max(12, Math.min(18, rModel * cam.pxPerMm));
            // Screen Y is inverted relative to world Y
            const vx = viewDir[0];
            const vy = -viewDir[1];
            const px = -vy;
            const py = vx;
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = theme.wallStroke;
            ctx.beginPath();
            ctx.moveTo(cx + vx * rPx * 1.65, cy + vy * rPx * 1.65);
            ctx.lineTo(cx + vx * rPx * 0.72 + px * rPx * 0.78, cy + vy * rPx * 0.72 + py * rPx * 0.78);
            ctx.lineTo(cx + vx * rPx * 0.72 - px * rPx * 0.78, cy + vy * rPx * 0.72 - py * rPx * 0.78);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = theme.background;
            ctx.strokeStyle = theme.wallStroke;
            ctx.lineWidth = 1.35;
            ctx.beginPath();
            ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - rPx, cy);
            ctx.lineTo(cx + rPx, cy);
            ctx.stroke();
            ctx.fillStyle = theme.roomText;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `700 ${Math.max(8.5, rPx * 0.62)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.fillText(label, cx, cy - rPx * 0.42);
            ctx.fillStyle = theme.roomSubtext;
            ctx.font = `500 ${Math.max(7, rPx * 0.46)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.fillText(sheetRef, cx, cy + rPx * 0.45);
        };
        for (const cm of callouts) {
            if (cm.kind === 'section' && cm.cutStart && cm.cutEnd) {
                const [x1, y1] = cam.toScreen(cm.cutStart);
                const [x2, y2] = cam.toScreen(cm.cutEnd);
                ctx.strokeStyle = theme.wallStroke;
                ctx.globalAlpha = 0.72;
                ctx.lineWidth = 1.4;
                ctx.setLineDash([14, 5, 3, 5]);
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            drawHead(cm.center, cm.viewDir, cm.label, cm.sheetRef, cm.radiusMm);
            if (cm.secondaryCenter) {
                drawHead(cm.secondaryCenter, cm.viewDir, cm.label, cm.sheetRef, cm.radiusMm);
            }
        }
    }
    ctx.restore();
}
/** Renders the strict Soil site boundary (Property Line) with edge lengths and corner markers. */
function drawSiteBoundary(ctx, cam, boundary, light) {
    if (!boundary || boundary.length < 3) {
        return;
    }
    ctx.save();
    tracePolygon(ctx, cam, boundary);
    ctx.fillStyle = light ? 'rgba(180, 45, 130, 0.035)' : 'rgba(232, 121, 249, 0.05)';
    ctx.fill();
    ctx.strokeStyle = light ? '#a21caf' : '#e879f9';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 5, 3, 5, 3, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = light ? '#86198f' : '#f0abfc';
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let topX = 0;
    let topY = Infinity;
    for (let i = 0; i < boundary.length; i++) {
        const a = boundary[i];
        const b = boundary[(i + 1) % boundary.length];
        const [ax, ay] = cam.toScreen(a);
        const [bx, by] = cam.toScreen(b);
        if (ay < topY) {
            topY = ay;
            topX = (ax + bx) * 0.5;
        }
        ctx.beginPath();
        ctx.moveTo(ax, ay - 4);
        ctx.lineTo(ax + 4, ay);
        ctx.lineTo(ax, ay + 4);
        ctx.lineTo(ax - 4, ay);
        ctx.closePath();
        ctx.fill();
        const lenPx = Math.hypot(bx - ax, by - ay);
        if (lenPx >= 56) {
            const lenM = Math.hypot(b[0] - a[0], b[1] - a[1]) / 1000;
            ctx.fillText(`${lenM.toFixed(2)} m`, (ax + bx) * 0.5, (ay + by) * 0.5 - 9);
        }
    }
    ctx.fillStyle = light ? '#86198f' : '#f5d0fe';
    ctx.fillText('STRICT SITE BOUNDARY (SOIL)', topX, Math.max(24, topY - 14));
    ctx.restore();
}
/** Renders the complete 2D Architectural Plan frame and returns interactive grip & dimension hitboxes. */
export function renderPlanFrame(ctx, cam, data, theme) {
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, cam.widthPx, cam.heightPx);
    drawAdaptiveGrid(ctx, cam, theme);
    drawSiteBoundary(ctx, cam, data.siteBoundaryMm, data.light);
    drawDetectedRooms(ctx, cam, data.detectedRooms, theme, data.light);
    drawOverlay(ctx, cam, data.underlay, data.light, data.miteredWalls.length > 0, (data.detectedRooms?.length ?? 0) > 0);
    drawMiteredWalls(ctx, cam, data, theme);
    drawOpenings(ctx, cam, data, theme);
    drawAutoDimensions(ctx, cam, data.autoDims, theme);
    drawStructuralGridsAndCallouts(ctx, cam, data.gridAxes, data.callouts, theme);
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
/** Renders a live 2D Building Section along Section A-A showing cut walls, slabs, parapets, datums, grids, and projected openings. */
export function renderSectionFrame(ctx, widthPx, heightPx, section, theme, unitSystem = 'si', showHatch = true) {
    ctx.fillStyle = theme.elevationBg;
    ctx.fillRect(0, 0, widthPx, heightPx);
    const padLeft = 118;
    const padRight = 48;
    const padTop = 74;
    const padBottom = 56;
    const availW = Math.max(80, widthPx - padLeft - padRight);
    const availH = Math.max(80, heightPx - padTop - padBottom);
    const roofTopMm = section.roofElevationMm;
    const parapetTopMm = roofTopMm + section.parapetHeightMm;
    const groundYMm = section.baseElevationMm - section.slabThicknessMm;
    const worldMinX = section.xMinMm - 400;
    const worldMaxX = section.xMaxMm + 400;
    const worldMinY = groundYMm - 260;
    const worldMaxY = parapetTopMm + 300;
    const worldW = Math.max(1000, worldMaxX - worldMinX);
    const worldH = Math.max(1000, worldMaxY - worldMinY);
    const scale = Math.min(availW / worldW, availH / worldH);
    const originX = padLeft + (availW - worldW * scale) / 2 - worldMinX * scale;
    const originY = padTop + (availH + worldH * scale) / 2 + worldMinY * scale;
    const toScreen = (xMm, yMm) => [originX + xMm * scale, originY - yMm * scale];
    // Title header
    ctx.fillStyle = theme.roomText;
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const dirTag = section.viewDirectionLabel || 'Looking North';
    const storyTag = section.storyCount > 1 ? `${section.storyCount} Stories, ${dirTag}` : dirTag;
    ctx.fillText(`${section.label} (${storyTag}) — Span ${formatLengthMm(section.spanMm, unitSystem)} × Height ${formatLengthMm(section.totalHeightMm, unitSystem)}`, widthPx / 2, 14);
    // Structural X-grid vertical axes and top bubbles (A, B, C...)
    const [, gridTopY] = toScreen(section.xMinMm, parapetTopMm + 220);
    const [, gridBotY] = toScreen(section.xMinMm, groundYMm - 140);
    for (const gm of section.gridMarkers) {
        const [gx] = toScreen(gm.xMm, 0);
        ctx.save();
        ctx.strokeStyle = theme.roomSubtext;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 0.9;
        ctx.setLineDash([8, 4, 2, 4]);
        ctx.beginPath();
        ctx.moveTo(gx, gridTopY + 12);
        ctx.lineTo(gx, gridBotY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = theme.background;
        ctx.strokeStyle = theme.wallStroke;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(gx, gridTopY, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = theme.roomText;
        ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(gm.label, gx, gridTopY + 0.5);
        ctx.restore();
    }
    // Elevation datum levels on the left (all stories + roof + parapet)
    ctx.save();
    for (const dm of section.datums) {
        const label = `${dm.label} ${formatLengthMm(dm.elevationMm, unitSystem)}`;
        const yMm = dm.elevationMm;
        const [, sy] = toScreen(section.xMinMm, yMm);
        ctx.strokeStyle = theme.elevationDatum;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 0.85;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(20, sy);
        ctx.lineTo(widthPx - 24, sy);
        ctx.stroke();
        ctx.setLineDash([]);
        // Small datum triangle marker
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = theme.wallStroke;
        ctx.beginPath();
        ctx.moveTo(24, sy);
        ctx.lineTo(29, sy - 6);
        ctx.lineTo(19, sy - 6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = theme.roomSubtext;
        ctx.font = '500 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, 33, sy - 2);
    }
    ctx.restore();
    // Ground line & diagonal earth hatch below floor slab
    const [gLeft, gY] = toScreen(section.xMinMm - 500, groundYMm);
    const [gRight] = toScreen(section.xMaxMm + 500, groundYMm);
    ctx.save();
    ctx.strokeStyle = theme.wallStroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gLeft, gY);
    ctx.lineTo(gRight, gY);
    ctx.stroke();
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    for (let x = gLeft + 6; x < gRight - 6; x += 12) {
        ctx.moveTo(x, gY);
        ctx.lineTo(x - 6, gY + 8);
    }
    ctx.stroke();
    ctx.restore();
    // Helper to draw a hatched section rectangle (floor slab, roof slab, parapet, or cut wall)
    const drawSectionRect = (x1Mm, x2Mm, yBotMm, yTopMm, fill, stroke, lineWidth, hatch) => {
        const [sx1, syTop] = toScreen(x1Mm, yTopMm);
        const [sx2, syBot] = toScreen(x2Mm, yBotMm);
        const rw = Math.max(2, sx2 - sx1);
        const rh = Math.max(2, syBot - syTop);
        ctx.fillStyle = fill;
        ctx.fillRect(sx1, syTop, rw, rh);
        if (showHatch && hatch !== 'none') {
            const poly = [
                [x1Mm, yBotMm],
                [x2Mm, yBotMm],
                [x2Mm, yTopMm],
                [x1Mm, yTopMm],
            ];
            const spacingMm = Math.max(40, 8 / Math.max(0.01, scale));
            const segs = generatePolygonHatchSegments(poly, hatch, spacingMm);
            ctx.save();
            ctx.strokeStyle = theme.wallStroke;
            ctx.globalAlpha = 0.4;
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            for (const seg of segs) {
                const [a, b] = toScreen(seg.a[0], seg.a[1]);
                const [c, d] = toScreen(seg.b[0], seg.b[1]);
                ctx.moveTo(a, b);
                ctx.lineTo(c, d);
            }
            ctx.stroke();
            ctx.restore();
        }
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.strokeRect(sx1, syTop, rw, rh);
    };
    // Interior background elevation box between outer walls across all stories
    const [bgX1, bgYTop] = toScreen(section.xMinMm, roofTopMm - section.slabThicknessMm);
    const [bgX2, bgYBot] = toScreen(section.xMaxMm, section.baseElevationMm);
    ctx.fillStyle = theme.background;
    ctx.fillRect(bgX1, bgYTop, bgX2 - bgX1, bgYBot - bgYTop);
    // Projected doors & windows (elevation behind Section A-A cut plane)
    for (const op of section.openings) {
        const [ox1, oyTop] = toScreen(op.xLeftMm, op.headMm);
        const [ox2, oyBot] = toScreen(op.xRightMm, op.sillMm);
        const ow = Math.max(4, ox2 - ox1);
        const oh = Math.max(4, oyBot - oyTop);
        ctx.save();
        ctx.fillStyle = op.kind === 'window' ? theme.windowGlass : theme.elevationBg;
        ctx.strokeStyle = op.kind === 'window' ? theme.windowStroke : theme.doorStroke;
        ctx.lineWidth = op.isCut ? 2.0 : 1.3;
        ctx.fillRect(ox1, oyTop, ow, oh);
        ctx.strokeRect(ox1, oyTop, ow, oh);
        // Architectural detail inside opening
        if (op.kind === 'window' && ow >= 14) {
            ctx.beginPath();
            ctx.moveTo(ox1 + ow / 2, oyTop);
            ctx.lineTo(ox1 + ow / 2, oyBot);
            ctx.stroke();
        }
        else if (op.kind === 'door' && ow >= 12) {
            ctx.beginPath();
            ctx.arc(ox2 - Math.min(6, ow * 0.2), oyTop + oh * 0.52, 2, 0, Math.PI * 2);
            ctx.fillStyle = theme.doorStroke;
            ctx.fill();
        }
        // Opening tag & head/sill height callout
        if (ow >= 24) {
            ctx.fillStyle = theme.roomText;
            ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(op.id, ox1 + ow / 2, oyTop + oh / 2);
            ctx.fillStyle = theme.roomSubtext;
            ctx.font = '500 8.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textBaseline = 'bottom';
            ctx.fillText(`H ${formatLengthMm(op.headMm, unitSystem)}`, ox1 + ow / 2, oyTop - 3);
            if (op.kind === 'window' && op.sillMm > 0) {
                ctx.textBaseline = 'top';
                ctx.fillText(`S ${formatLengthMm(op.sillMm, unitSystem)}`, ox1 + ow / 2, oyBot + 3);
            }
        }
        ctx.restore();
    }
    // All floor-to-floor slabs & roof slab (concrete cross-hatch)
    for (const sl of section.slabs) {
        drawSectionRect(sl.xMinMm, sl.xMaxMm, sl.bottomMm, sl.topMm, theme.wallCoreFill, theme.wallStroke, 2.0, 'concrete');
    }
    // Parapet walls at outer left & right roof edges
    const roofSlab = section.slabs[section.slabs.length - 1];
    const rMinX = roofSlab?.xMinMm ?? section.xMinMm;
    const rMaxX = roofSlab?.xMaxMm ?? section.xMaxMm;
    drawSectionRect(rMinX, rMinX + 200, roofTopMm, parapetTopMm, theme.wallCoreFill, theme.wallStroke, 1.8, 'brick');
    drawSectionRect(rMaxX - 200, rMaxX, roofTopMm, parapetTopMm, theme.wallCoreFill, theme.wallStroke, 1.8, 'brick');
    // Cut walls along Section A-A
    for (const cw of section.cutWalls) {
        drawSectionRect(cw.xLeftMm, cw.xRightMm, cw.baseMm, cw.topMm, theme.wallCoreFill, theme.wallStroke, 2.2, cw.hatch);
    }
    // Overall span dimension at bottom
    const [dimX1, dimY] = toScreen(section.xMinMm, groundYMm - 190);
    const [dimX2] = toScreen(section.xMaxMm, groundYMm - 190);
    ctx.save();
    ctx.strokeStyle = theme.roomSubtext;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(dimX1, dimY);
    ctx.lineTo(dimX2, dimY);
    ctx.moveTo(dimX1 - 4, dimY + 4);
    ctx.lineTo(dimX1 + 4, dimY - 4);
    ctx.moveTo(dimX2 - 4, dimY + 4);
    ctx.lineTo(dimX2 + 4, dimY - 4);
    ctx.stroke();
    ctx.fillStyle = theme.roomText;
    ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(formatLengthMm(section.spanMm, unitSystem), (dimX1 + dimX2) / 2, dimY + 5);
    ctx.restore();
}
/** Renders a live 2D Exterior Building Elevation (North / South / East / West) with depth-shaded facades, openings, slabs, parapets, datums, and grid bubbles. */
export function renderBuildingElevationFrame(ctx, widthPx, heightPx, elevation, theme, unitSystem = 'si') {
    ctx.fillStyle = theme.elevationBg;
    ctx.fillRect(0, 0, widthPx, heightPx);
    const padLeft = 118;
    const padRight = 48;
    const padTop = 74;
    const padBottom = 56;
    const availW = Math.max(80, widthPx - padLeft - padRight);
    const availH = Math.max(80, heightPx - padTop - padBottom);
    const roofTopMm = elevation.roofElevationMm;
    const parapetTopMm = roofTopMm + elevation.parapetHeightMm;
    const groundYMm = elevation.baseElevationMm - elevation.slabThicknessMm;
    const worldMinU = elevation.uMinMm - 400;
    const worldMaxU = elevation.uMaxMm + 400;
    const worldMinZ = groundYMm - 260;
    const worldMaxZ = parapetTopMm + 300;
    const worldW = Math.max(1000, worldMaxU - worldMinU);
    const worldH = Math.max(1000, worldMaxZ - worldMinZ);
    const scale = Math.min(availW / worldW, availH / worldH);
    const originX = padLeft + (availW - worldW * scale) / 2 - worldMinU * scale;
    const originY = padTop + (availH + worldH * scale) / 2 + worldMinZ * scale;
    const toScreen = (uMm, zMm) => [originX + uMm * scale, originY - zMm * scale];
    // Header
    ctx.fillStyle = theme.roomText;
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const storyTag = elevation.storyCount > 1 ? `${elevation.storyCount} Stories, ${elevation.sheetRef}` : elevation.sheetRef;
    ctx.fillText(`${elevation.label} (${storyTag}) — Span ${formatLengthMm(elevation.spanMm, unitSystem)} × Height ${formatLengthMm(elevation.totalHeightMm, unitSystem)}`, widthPx / 2, 14);
    // Structural grid bubbles on top
    const [, gridTopY] = toScreen(elevation.uMinMm, parapetTopMm + 220);
    const [, gridBotY] = toScreen(elevation.uMinMm, groundYMm - 140);
    for (const gm of elevation.gridMarkers) {
        const [gx] = toScreen(gm.xMm, 0);
        ctx.save();
        ctx.strokeStyle = theme.roomSubtext;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 0.9;
        ctx.setLineDash([8, 4, 2, 4]);
        ctx.beginPath();
        ctx.moveTo(gx, gridTopY + 12);
        ctx.lineTo(gx, gridBotY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = theme.background;
        ctx.strokeStyle = theme.wallStroke;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(gx, gridTopY, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = theme.roomText;
        ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(gm.label, gx, gridTopY + 0.5);
        ctx.restore();
    }
    // Elevation datum levels on left
    const [datumX] = toScreen(elevation.uMinMm - 320, 0);
    const [rightExtX] = toScreen(elevation.uMaxMm + 240, 0);
    for (const dm of elevation.datums) {
        const [, dy] = toScreen(0, dm.elevationMm);
        ctx.save();
        ctx.strokeStyle = theme.roomSubtext;
        ctx.globalAlpha = 0.4;
        ctx.lineWidth = 0.85;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(datumX, dy);
        ctx.lineTo(rightExtX, dy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = theme.roomText;
        ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${dm.label} +${(dm.elevationMm / 1000).toFixed(2)}m`, datumX - 6, dy);
        ctx.restore();
    }
    // Ground line
    const [gL, gY] = toScreen(elevation.uMinMm - 350, groundYMm);
    const [gR] = toScreen(elevation.uMaxMm + 350, groundYMm);
    ctx.save();
    ctx.strokeStyle = theme.wallStroke;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(gL, gY);
    ctx.lineTo(gR, gY);
    ctx.stroke();
    ctx.restore();
    // Exterior wall faces (back-to-front with subtle depth attenuation)
    const maxDepth = Math.max(1, ...elevation.wallFaces.map(w => w.depthMm));
    for (const wf of elevation.wallFaces) {
        const [x1, yTop] = toScreen(wf.uLeftMm, wf.topMm);
        const [x2, yBot] = toScreen(wf.uRightMm, wf.baseMm);
        ctx.save();
        ctx.fillStyle = theme.wallFinishFill;
        ctx.globalAlpha = 0.96 - Math.min(0.28, (wf.depthMm / maxDepth) * 0.25);
        ctx.fillRect(x1, yTop, x2 - x1, yBot - yTop);
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = theme.wallStroke;
        ctx.lineWidth = wf.depthMm < 150 ? 1.8 : 1.1;
        ctx.strokeRect(x1, yTop, x2 - x1, yBot - yTop);
        ctx.restore();
    }
    // Floor slab bands & roof parapet coping
    for (const sb of elevation.slabBands) {
        const [sx1, sy] = toScreen(sb.uMinMm, sb.topMm);
        const [sx2] = toScreen(sb.uMaxMm, sb.topMm);
        ctx.save();
        ctx.strokeStyle = theme.wallStroke;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(sx1, sy);
        ctx.lineTo(sx2, sy);
        ctx.stroke();
        if (sb.isRoof) {
            const [px1, pyTop] = toScreen(sb.uMinMm, parapetTopMm);
            const [px2, pyBot] = toScreen(sb.uMaxMm, sb.topMm);
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = theme.wallCoreFill;
            ctx.strokeStyle = theme.wallStroke;
            ctx.lineWidth = 1.8;
            ctx.fillRect(px1, pyTop, px2 - px1, pyBot - pyTop);
            ctx.strokeRect(px1, pyTop, px2 - px1, pyBot - pyTop);
        }
        ctx.restore();
    }
    // Projected exterior doors & windows
    for (const op of elevation.openings) {
        const [ox1, oyTop] = toScreen(op.uLeftMm, op.headMm);
        const [ox2, oyBot] = toScreen(op.uRightMm, op.sillMm);
        const ow = Math.max(4, ox2 - ox1);
        const oh = Math.max(4, oyBot - oyTop);
        ctx.save();
        ctx.fillStyle = op.kind === 'window' ? theme.windowGlass : theme.wallFinishFill;
        ctx.strokeStyle = op.kind === 'window' ? theme.windowStroke : theme.doorStroke;
        ctx.lineWidth = 1.5;
        ctx.fillRect(ox1, oyTop, ow, oh);
        ctx.strokeRect(ox1, oyTop, ow, oh);
        if (op.kind === 'window' && ow >= 12) {
            ctx.beginPath();
            ctx.moveTo(ox1 + ow / 2, oyTop);
            ctx.lineTo(ox1 + ow / 2, oyBot);
            ctx.moveTo(ox1 - 3, oyBot);
            ctx.lineTo(ox2 + 3, oyBot);
            ctx.stroke();
        }
        else if (op.kind === 'door' && ow >= 12) {
            ctx.setLineDash([4, 3]);
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(ox1, oyTop);
            ctx.lineTo(ox2, oyTop + oh / 2);
            ctx.lineTo(ox1, oyBot);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        if (ow >= 24) {
            ctx.fillStyle = theme.roomText;
            ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(op.id, ox1 + ow / 2, oyTop + oh / 2);
        }
        ctx.restore();
    }
    // Overall span dimension at bottom
    const [dimX1, dimY] = toScreen(elevation.uMinMm, groundYMm - 190);
    const [dimX2] = toScreen(elevation.uMaxMm, groundYMm - 190);
    ctx.save();
    ctx.strokeStyle = theme.roomSubtext;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(dimX1, dimY);
    ctx.lineTo(dimX2, dimY);
    ctx.moveTo(dimX1 - 4, dimY + 4);
    ctx.lineTo(dimX1 + 4, dimY - 4);
    ctx.moveTo(dimX2 - 4, dimY + 4);
    ctx.lineTo(dimX2 + 4, dimY - 4);
    ctx.stroke();
    ctx.fillStyle = theme.roomText;
    ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(formatLengthMm(elevation.spanMm, unitSystem), (dimX1 + dimX2) / 2, dimY + 5);
    ctx.restore();
}
//# sourceMappingURL=renderer.js.map