/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { classifyWallHatch, elevationToPaperMm, formatLengthMm, generatePolygonHatchSegments, hasSectionViewport, isPlanAndSectionViewport, isPlanOmittedViewport, modelToPaperMm, resolveSheetLayout, sectionToPaperMm, } from '../../bim-kernel/dist/index.js';
/**
 * Renders a crisp Paper Space architectural sheet preview (paper sheet with drop shadow,
 * architectural border, scaled clipped viewport, mitered walls, doors, windows, scale bar,
 * north arrow, and title block) onto an HTML5 Canvas 2D context.
 */
export function renderSheetFrame(ctx, widthPx, heightPx, config, geom, theme) {
    const hasSchedules = geom.showSchedules !== false && !!geom.schedules && (geom.schedules.rooms.length > 0 || geom.schedules.openings.length > 0);
    const hasSheetIndex = config.showSheetIndex === true && !!geom.sheetIndex && geom.sheetIndex.length > 0;
    const vpMode = config.viewportMode ?? 'plan';
    const activeSection = (vpMode === 'sectionB' || vpMode === 'plan+sectionB') ? (geom.sectionB ?? geom.section) : geom.section;
    const layout = resolveSheetLayout(config, geom.bounds, hasSchedules || hasSheetIndex, activeSection, geom.elevations);
    // Desk backdrop
    ctx.fillStyle = theme.elevationBg;
    ctx.fillRect(0, 0, widthPx, heightPx);
    const pad = 28;
    const availW = Math.max(80, widthPx - pad * 2);
    const availH = Math.max(80, heightPx - pad * 2);
    const pxPerMm = Math.min(availW / layout.widthMm, availH / layout.heightMm);
    const sheetW = layout.widthMm * pxPerMm;
    const sheetH = layout.heightMm * pxPerMm;
    const originX = (widthPx - sheetW) / 2;
    const originY = (heightPx - sheetH) / 2;
    // Paper-space mm (origin bottom-left) -> Canvas CSS px (origin top-left)
    const toPx = (xMm, yMm) => [
        originX + xMm * pxPerMm,
        originY + (layout.heightMm - yMm) * pxPerMm,
    ];
    const lwScale = (typeof config.lineweightScale === 'number' && Number.isFinite(config.lineweightScale) && config.lineweightScale > 0)
        ? Math.min(4, Math.max(0.25, config.lineweightScale))
        : 1;
    const isMono = config.plotStyle === 'monochrome';
    const drawRectMm = (x, y, w, h, fill, stroke, lw = 1) => {
        const [sx, sy] = toPx(x, y + h);
        const sw = w * pxPerMm;
        const sh = h * pxPerMm;
        if (fill) {
            ctx.fillStyle = fill;
            ctx.fillRect(sx, sy, sw, sh);
        }
        if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = lw * lwScale;
            ctx.strokeRect(sx, sy, sw, sh);
        }
    };
    // Paper sheet with soft shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(originX, originY, sheetW, sheetH);
    ctx.restore();
    ctx.save();
    if (isMono) {
        ctx.filter = 'grayscale(100%) contrast(1.12)';
    }
    // Outer & inner architectural borders
    drawRectMm(layout.border.x, layout.border.y, layout.border.w, layout.border.h, undefined, '#0f172a', 1.6);
    drawRectMm(layout.border.x + 1.5, layout.border.y + 1.5, layout.border.w - 3, layout.border.h - 3, undefined, '#334155', 0.7);
    // Plan viewport (omitted in Section-only and Elevation modes)
    if (!isPlanOmittedViewport(vpMode)) {
        drawRectMm(layout.viewport.x, layout.viewport.y, layout.viewport.w, layout.viewport.h, '#fcfdfe', '#cbd5e1', 0.75);
        // Clip to viewport and draw scaled model
        ctx.save();
        const [vpLeft, vpTop] = toPx(layout.viewport.x, layout.viewport.y + layout.viewport.h);
        ctx.beginPath();
        ctx.rect(vpLeft, vpTop, layout.viewport.w * pxPerMm, layout.viewport.h * pxPerMm);
        ctx.clip();
        // Structural grid lines
        if (geom.gridLines && geom.gridLines.length) {
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 0.6;
            ctx.setLineDash([5, 3]);
            ctx.beginPath();
            for (const [a, b] of geom.gridLines) {
                const pa = modelToPaperMm(a, layout);
                const pb = modelToPaperMm(b, layout);
                const [x1, y1] = toPx(pa[0], pa[1]);
                const [x2, y2] = toPx(pb[0], pb[1]);
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
            }
            ctx.stroke();
            ctx.setLineDash([]);
        }
        // Mitered multi-layer walls + clipped architectural hatches
        for (const mw of geom.miteredWalls) {
            for (const layer of mw.layerPolygons) {
                if (layer.polygon.length < 3) {
                    continue;
                }
                const isCore = layer.role === 'core' || /brick|concrete|masonry|cmu|rc/i.test(layer.material);
                ctx.fillStyle = isCore ? '#e2e8f0' : '#f1f5f9';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 0.9;
                ctx.beginPath();
                const p0 = modelToPaperMm(layer.polygon[0], layout);
                const [x0, y0] = toPx(p0[0], p0[1]);
                ctx.moveTo(x0, y0);
                for (let i = 1; i < layer.polygon.length; i++) {
                    const pi = modelToPaperMm(layer.polygon[i], layout);
                    const [xi, yi] = toPx(pi[0], pi[1]);
                    ctx.lineTo(xi, yi);
                }
                ctx.closePath();
                ctx.fill();
                if (geom.showHatch !== false) {
                    const pattern = classifyWallHatch(layer.material, layer.role);
                    if (pattern !== 'none') {
                        const segs = generatePolygonHatchSegments(layer.polygon, pattern, pattern === 'insulation' ? 95 : 130);
                        if (segs.length) {
                            ctx.save();
                            ctx.strokeStyle = '#64748b';
                            ctx.lineWidth = 0.5;
                            ctx.beginPath();
                            for (const seg of segs) {
                                const pa = modelToPaperMm(seg.a, layout);
                                const pb = modelToPaperMm(seg.b, layout);
                                const [hx1, hy1] = toPx(pa[0], pa[1]);
                                const [hx2, hy2] = toPx(pb[0], pb[1]);
                                ctx.moveTo(hx1, hy1);
                                ctx.lineTo(hx2, hy2);
                            }
                            ctx.stroke();
                            ctx.restore();
                        }
                    }
                }
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 0.9;
                ctx.stroke();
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
            const [ax, ay] = toPx(pa[0], pa[1]);
            const [bx, by] = toPx(pb[0], pb[1]);
            if (op.kind === 'door') {
                const sign = op.flip ? -1 : 1;
                const tipPaper = modelToPaperMm([pA[0] + nx * op.width * sign, pA[1] + ny * op.width * sign], layout);
                const [tx, ty] = toPx(tipPaper[0], tipPaper[1]);
                ctx.strokeStyle = '#b45309';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(tx, ty);
                ctx.stroke();
                ctx.strokeStyle = 'rgba(180, 83, 9, 0.55)';
                ctx.lineWidth = 0.8;
                ctx.setLineDash([3, 2]);
                ctx.beginPath();
                ctx.moveTo(bx, by);
                for (let i = 1; i <= 14; i++) {
                    const t = (i / 14) * (Math.PI / 2);
                    const cp = modelToPaperMm([
                        pA[0] + (dx * Math.cos(t) + nx * sign * Math.sin(t)) * op.width,
                        pA[1] + (dy * Math.cos(t) + ny * sign * Math.sin(t)) * op.width,
                    ], layout);
                    const [cx, cy] = toPx(cp[0], cp[1]);
                    ctx.lineTo(cx, cy);
                }
                ctx.stroke();
                ctx.setLineDash([]);
            }
            else {
                ctx.strokeStyle = '#0369a1';
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
                ctx.stroke();
            }
        }
        // Detected room area tags & interior clear dimensions (or fallback plain room labels)
        if (geom.showRooms !== false && geom.detectedRooms && geom.detectedRooms.length) {
            const subFontPx = Math.max(7, Math.min(9.5, 2.0 * pxPerMm));
            const titleFontPx = Math.max(8, Math.min(11.5, 2.5 * pxPerMm));
            for (const rm of geom.detectedRooms) {
                const dxA = modelToPaperMm(rm.clearDimX.start, layout);
                const dxB = modelToPaperMm(rm.clearDimX.end, layout);
                const [x1, y1] = toPx(dxA[0], dxA[1]);
                const [x2, y2] = toPx(dxB[0], dxB[1]);
                if (Math.hypot(x2 - x1, y2 - y1) >= 24) {
                    ctx.strokeStyle = '#94a3b8';
                    ctx.lineWidth = 0.55;
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.lineTo(x2, y2);
                    ctx.moveTo(x1, y1 - 2.5);
                    ctx.lineTo(x1, y1 + 2.5);
                    ctx.moveTo(x2, y2 - 2.5);
                    ctx.lineTo(x2, y2 + 2.5);
                    ctx.stroke();
                    ctx.fillStyle = '#475569';
                    ctx.font = `500 ${subFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'bottom';
                    ctx.fillText(rm.clearDimX.label, (x1 + x2) / 2, y1 - 2);
                }
                const dyA = modelToPaperMm(rm.clearDimY.start, layout);
                const dyB = modelToPaperMm(rm.clearDimY.end, layout);
                const [vx1, vy1] = toPx(dyA[0], dyA[1]);
                const [vx2, vy2] = toPx(dyB[0], dyB[1]);
                if (Math.hypot(vx2 - vx1, vy2 - vy1) >= 24) {
                    ctx.strokeStyle = '#94a3b8';
                    ctx.lineWidth = 0.55;
                    ctx.beginPath();
                    ctx.moveTo(vx1, vy1);
                    ctx.lineTo(vx2, vy2);
                    ctx.moveTo(vx1 - 2.5, vy1);
                    ctx.lineTo(vx1 + 2.5, vy1);
                    ctx.moveTo(vx2 - 2.5, vy2);
                    ctx.lineTo(vx2 + 2.5, vy2);
                    ctx.stroke();
                    ctx.save();
                    ctx.translate(vx1 + 3, (vy1 + vy2) / 2);
                    ctx.rotate(-Math.PI / 2);
                    ctx.fillStyle = '#475569';
                    ctx.font = `500 ${subFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'top';
                    ctx.fillText(rm.clearDimY.label, 0, 0);
                    ctx.restore();
                }
                const p = modelToPaperMm(rm.labelPoint, layout);
                const [lx, ly] = toPx(p[0], p[1]);
                ctx.fillStyle = '#0f172a';
                ctx.font = `600 ${titleFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(rm.name, lx, ly - titleFontPx * 0.55);
                ctx.fillStyle = '#475569';
                ctx.font = `500 ${subFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.fillText(rm.areaLabel, lx, ly + subFontPx * 0.65);
            }
        }
        else if (geom.roomLabels && geom.roomLabels.length) {
            ctx.fillStyle = '#1e293b';
            ctx.font = `600 ${Math.max(8, Math.min(12, 2.8 * pxPerMm))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (const lbl of geom.roomLabels) {
                const p = modelToPaperMm(lbl.position, layout);
                const [lx, ly] = toPx(p[0], p[1]);
                ctx.fillText(lbl.text, lx, ly);
            }
        }
        // Automatic exterior dimension chains
        if (geom.autoDims && geom.autoDims.length) {
            const tick = 3.2;
            ctx.font = `500 ${Math.max(7.5, Math.min(10.5, 2.1 * pxPerMm))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (const d of geom.autoDims) {
                const p1 = modelToPaperMm(d.p1, layout);
                const p2 = modelToPaperMm(d.p2, layout);
                const ds = modelToPaperMm(d.dimStart, layout);
                const de = modelToPaperMm(d.dimEnd, layout);
                const [w1x, w1y] = toPx(p1[0], p1[1]);
                const [w2x, w2y] = toPx(p2[0], p2[1]);
                const [d1x, d1y] = toPx(ds[0], ds[1]);
                const [d2x, d2y] = toPx(de[0], de[1]);
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 0.5;
                ctx.beginPath();
                ctx.moveTo(w1x, w1y);
                ctx.lineTo(d1x, d1y);
                ctx.moveTo(w2x, w2y);
                ctx.lineTo(d2x, d2y);
                ctx.stroke();
                ctx.strokeStyle = '#334155';
                ctx.lineWidth = 0.75;
                ctx.beginPath();
                ctx.moveTo(d1x, d1y);
                ctx.lineTo(d2x, d2y);
                ctx.moveTo(d1x - tick, d1y + tick);
                ctx.lineTo(d1x + tick, d1y - tick);
                ctx.moveTo(d2x - tick, d2y + tick);
                ctx.lineTo(d2x + tick, d2y - tick);
                ctx.stroke();
                if (Math.hypot(d2x - d1x, d2y - d1y) >= 24) {
                    ctx.save();
                    ctx.translate((d1x + d2x) / 2, (d1y + d2y) / 2);
                    if (d.orientation === 'vertical') {
                        ctx.rotate(-Math.PI / 2);
                    }
                    ctx.fillStyle = '#0f172a';
                    ctx.fillText(d.label, 0, -6);
                    ctx.restore();
                }
            }
        }
        // Structural grid bubbles (A, B, C / 1, 2, 3) & Section/Elevation callout markers
        if (geom.showAnnotations !== false) {
            if (geom.gridAxes && geom.gridAxes.length) {
                for (const ax of geom.gridAxes) {
                    const a = modelToPaperMm(ax.lineStart, layout);
                    const b = modelToPaperMm(ax.lineEnd, layout);
                    const bc = modelToPaperMm(ax.bubbleCenter, layout);
                    const [x1, y1] = toPx(a[0], a[1]);
                    const [x2, y2] = toPx(b[0], b[1]);
                    const [bx, by] = toPx(bc[0], bc[1]);
                    const rPx = Math.max(6.5, Math.min(11, (ax.bubbleRadiusMm / layout.scaleDenominator) * pxPerMm));
                    ctx.strokeStyle = '#94a3b8';
                    ctx.lineWidth = 0.6;
                    ctx.setLineDash([6, 2.5, 1.5, 2.5]);
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.lineTo(x2, y2);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.fillStyle = '#ffffff';
                    ctx.strokeStyle = '#0f172a';
                    ctx.lineWidth = 0.9;
                    ctx.beginPath();
                    ctx.arc(bx, by, rPx, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.fillStyle = '#0f172a';
                    ctx.font = `700 ${Math.max(7, rPx * 1.05)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(ax.label, bx, by + 0.5);
                }
            }
            if (geom.callouts && geom.callouts.length) {
                const drawHead = (centerModel, dir, label, sheetRef, rModel) => {
                    const c = modelToPaperMm(centerModel, layout);
                    const [cx, cy] = toPx(c[0], c[1]);
                    const rPx = Math.max(8, Math.min(13, (rModel / layout.scaleDenominator) * pxPerMm));
                    const vx = dir[0];
                    const vy = -dir[1];
                    const px = -vy;
                    const py = vx;
                    ctx.fillStyle = '#0f172a';
                    ctx.beginPath();
                    ctx.moveTo(cx + vx * rPx * 1.65, cy + vy * rPx * 1.65);
                    ctx.lineTo(cx + vx * rPx * 0.72 + px * rPx * 0.78, cy + vy * rPx * 0.72 + py * rPx * 0.78);
                    ctx.lineTo(cx + vx * rPx * 0.72 - px * rPx * 0.78, cy + vy * rPx * 0.72 - py * rPx * 0.78);
                    ctx.closePath();
                    ctx.fill();
                    ctx.fillStyle = '#ffffff';
                    ctx.strokeStyle = '#0f172a';
                    ctx.lineWidth = 0.95;
                    ctx.beginPath();
                    ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(cx - rPx, cy);
                    ctx.lineTo(cx + rPx, cy);
                    ctx.stroke();
                    ctx.fillStyle = '#0f172a';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.font = `700 ${Math.max(6.5, rPx * 0.65)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                    ctx.fillText(label, cx, cy - rPx * 0.42);
                    ctx.fillStyle = '#475569';
                    ctx.font = `500 ${Math.max(5.5, rPx * 0.48)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                    ctx.fillText(sheetRef, cx, cy + rPx * 0.45);
                };
                for (const cm of geom.callouts) {
                    if (cm.kind === 'section' && cm.cutStart && cm.cutEnd) {
                        const cs = modelToPaperMm(cm.cutStart, layout);
                        const ce = modelToPaperMm(cm.cutEnd, layout);
                        const [x1, y1] = toPx(cs[0], cs[1]);
                        const [x2, y2] = toPx(ce[0], ce[1]);
                        ctx.strokeStyle = '#0f172a';
                        ctx.lineWidth = 1.0;
                        ctx.setLineDash([9, 3, 2, 3]);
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
        }
        if (isPlanAndSectionViewport(vpMode)) {
            const [tx, ty] = toPx(layout.viewport.x + 3, layout.viewport.y + 3.2);
            ctx.fillStyle = '#0f172a';
            ctx.font = `700 ${Math.max(8, 2.3 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(`1  FLOOR PLAN  —  SCALE 1:${layout.scaleDenominator}`, tx, ty);
        }
        ctx.restore();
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
        drawRectMm(svp.x, svp.y, svp.w, svp.h, '#fcfdfe', '#cbd5e1', 0.75);
        ctx.save();
        const [sLeft, sTop] = toPx(svp.x, svp.y + svp.h);
        ctx.beginPath();
        ctx.rect(sLeft, sTop, svp.w * pxPerMm, svp.h * pxPerMm);
        ctx.clip();
        const secPx = (xMm, yMm) => {
            const p = sectionToPaperMm([xMm, yMm], layout);
            return toPx(p[0], p[1]);
        };
        // Structural X-grid vertical axes & bubbles
        if (geom.showAnnotations !== false && sec.gridMarkers.length) {
            for (const gm of sec.gridMarkers) {
                const [gx, gTop] = secPx(gm.xMm, parapetTop + 260);
                const [, gBot] = secPx(gm.xMm, groundY - 120);
                const rPx = Math.max(5.5, Math.min(9.5, (220 / secDenom) * pxPerMm));
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 0.55;
                ctx.setLineDash([5, 2.5, 1.5, 2.5]);
                ctx.beginPath();
                ctx.moveTo(gx, gTop + rPx);
                ctx.lineTo(gx, gBot);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 0.8;
                ctx.beginPath();
                ctx.arc(gx, gTop, rPx, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = '#0f172a';
                ctx.font = `700 ${Math.max(6.5, rPx * 1.0)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(gm.label, gx, gTop + 0.5);
            }
        }
        // Elevation datum lines (all stories + roof + parapet)
        const datumFont = Math.max(6.5, Math.min(9, 1.8 * pxPerMm));
        for (const dm of sec.datums) {
            const dLabel = `${dm.label} ${formatLengthMm(dm.elevationMm, unitSys)}`;
            const [x1, sy] = secPx(sec.xMinMm - 800, dm.elevationMm);
            const [x2] = secPx(sec.xMaxMm + 300, dm.elevationMm);
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 0.5;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(x1, sy);
            ctx.lineTo(x2, sy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#475569';
            ctx.font = `500 ${datumFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(dLabel, x1 + 2, sy - 1.5);
        }
        // Ground line & diagonal earth hatch
        const [gLeft, gY] = secPx(sec.xMinMm - 450, groundY);
        const [gRight] = secPx(sec.xMaxMm + 450, groundY);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(gLeft, gY);
        ctx.lineTo(gRight, gY);
        ctx.stroke();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (let gx = gLeft + 5; gx < gRight - 5; gx += 9) {
            ctx.moveTo(gx, gY);
            ctx.lineTo(gx - 4, gY + 5);
        }
        ctx.stroke();
        const drawSecRect = (x1, x2, yBot, yTop, fill, lw, hatch) => {
            const [sx1, syTop] = secPx(x1, yTop);
            const [sx2, syBot] = secPx(x2, yBot);
            const rw = Math.max(1.5, sx2 - sx1);
            const rh = Math.max(1.5, syBot - syTop);
            ctx.fillStyle = fill;
            ctx.fillRect(sx1, syTop, rw, rh);
            if (geom.showHatch !== false && hatch !== 'none') {
                const poly = [[x1, yBot], [x2, yBot], [x2, yTop], [x1, yTop]];
                const hSegs = generatePolygonHatchSegments(poly, hatch, Math.max(80, secDenom * 1.4));
                if (hSegs.length) {
                    ctx.strokeStyle = '#64748b';
                    ctx.lineWidth = 0.45;
                    ctx.beginPath();
                    for (const hs of hSegs) {
                        const [a, b] = secPx(hs.a[0], hs.a[1]);
                        const [c, d] = secPx(hs.b[0], hs.b[1]);
                        ctx.moveTo(a, b);
                        ctx.lineTo(c, d);
                    }
                    ctx.stroke();
                }
            }
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = lw;
            ctx.strokeRect(sx1, syTop, rw, rh);
        };
        // Projected doors & windows
        for (const op of sec.openings) {
            const [ox1, oyTop] = secPx(op.xLeftMm, op.headMm);
            const [ox2, oyBot] = secPx(op.xRightMm, op.sillMm);
            const ow = Math.max(2, ox2 - ox1);
            const oh = Math.max(2, oyBot - oyTop);
            ctx.fillStyle = op.kind === 'window' ? '#e0f2fe' : '#fef3c7';
            ctx.strokeStyle = op.kind === 'window' ? '#0369a1' : '#b45309';
            ctx.lineWidth = 0.9;
            ctx.fillRect(ox1, oyTop, ow, oh);
            ctx.strokeRect(ox1, oyTop, ow, oh);
            if (op.kind === 'window' && ow >= 10) {
                ctx.beginPath();
                ctx.moveTo(ox1 + ow / 2, oyTop);
                ctx.lineTo(ox1 + ow / 2, oyBot);
                ctx.stroke();
            }
            if (ow >= 16) {
                ctx.fillStyle = '#0f172a';
                ctx.font = `600 ${Math.max(6.5, Math.min(9, 1.8 * pxPerMm))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(op.id, ox1 + ow / 2, oyTop + oh / 2);
            }
        }
        // All floor-to-floor slabs & roof slab
        for (const sl of sec.slabs) {
            drawSecRect(sl.xMinMm, sl.xMaxMm, sl.bottomMm, sl.topMm, '#cbd5e1', 1.1, 'concrete');
        }
        // Parapets at outer roof edges
        const roofSlab = sec.slabs[sec.slabs.length - 1];
        const rMinX = roofSlab?.xMinMm ?? sec.xMinMm;
        const rMaxX = roofSlab?.xMaxMm ?? sec.xMaxMm;
        drawSecRect(rMinX, rMinX + 200, roofTop, parapetTop, '#e2e8f0', 0.95, 'brick');
        drawSecRect(rMaxX - 200, rMaxX, roofTop, parapetTop, '#e2e8f0', 0.95, 'brick');
        // Cut walls
        for (const cw of sec.cutWalls) {
            drawSecRect(cw.xLeftMm, cw.xRightMm, cw.baseMm, cw.topMm, '#e2e8f0', 1.25, cw.hatch);
        }
        // Span dimension & viewport title
        const [dx1, dy] = secPx(sec.xMinMm, groundY - 210);
        const [dx2] = secPx(sec.xMaxMm, groundY - 210);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(dx1, dy);
        ctx.lineTo(dx2, dy);
        ctx.moveTo(dx1 - 2.5, dy + 2.5);
        ctx.lineTo(dx1 + 2.5, dy - 2.5);
        ctx.moveTo(dx2 - 2.5, dy + 2.5);
        ctx.lineTo(dx2 + 2.5, dy - 2.5);
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.font = `600 ${Math.max(7, 2.0 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(formatLengthMm(sec.spanMm, unitSys), (dx1 + dx2) / 2, dy + 2.5);
        const [stx, sty] = toPx(svp.x + 3, svp.y + 3.2);
        ctx.fillStyle = '#0f172a';
        ctx.font = `700 ${Math.max(8, 2.3 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const vpNum = isPlanAndSectionViewport(vpMode) ? '2  ' : '';
        ctx.fillText(`${vpNum}${sec.label}  —  SCALE 1:${secDenom}`, stx, sty);
        ctx.restore();
    }
    // Scaled Building Elevation viewport(s) (N / S / E / W or 4-up quad)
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
            drawRectMm(vr.x, vr.y, vr.w, vr.h, '#fcfdfe', '#cbd5e1', 0.75);
            ctx.save();
            const [eLeft, eTop] = toPx(vr.x, vr.y + vr.h);
            ctx.beginPath();
            ctx.rect(eLeft, eTop, vr.w * pxPerMm, vr.h * pxPerMm);
            ctx.clip();
            const elPx = (uMm, zMm) => {
                const p = elevationToPaperMm([uMm, zMm], evp);
                return toPx(p[0], p[1]);
            };
            // Grid axes & top bubbles
            for (const gm of elev.gridMarkers) {
                const [gx, gyTop] = elPx(gm.xMm, parapetTop + 260);
                const [, gyBot] = elPx(gm.xMm, groundY - 120);
                const br = Math.max(5, 2.2 * pxPerMm);
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 0.6;
                ctx.setLineDash([5, 2.5, 1.2, 2.5]);
                ctx.beginPath();
                ctx.moveTo(gx, gyTop + br);
                ctx.lineTo(gx, gyBot);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 0.85;
                ctx.beginPath();
                ctx.arc(gx, gyTop, br, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = '#0f172a';
                ctx.font = `700 ${Math.max(6.5, br * 1.15)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(gm.label, gx, gyTop + 0.5);
            }
            // Ground line
            const [glx1, gly] = elPx(elev.uMinMm - 400, groundY);
            const [glx2] = elPx(elev.uMaxMm + 400, groundY);
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(glx1, gly);
            ctx.lineTo(glx2, gly);
            ctx.stroke();
            // Exterior wall faces (back-to-front with subtle depth shading)
            const maxDepth = Math.max(1, ...elev.wallFaces.map(w => w.depthMm));
            for (const wf of elev.wallFaces) {
                const [x1, yTop] = elPx(wf.uLeftMm, wf.topMm);
                const [x2, yBot] = elPx(wf.uRightMm, wf.baseMm);
                const t = Math.min(1, wf.depthMm / maxDepth);
                const lum = Math.round(248 - t * 24);
                ctx.fillStyle = `rgb(${lum}, ${lum}, ${Math.min(255, lum + 3)})`;
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.0;
                ctx.fillRect(x1, yTop, x2 - x1, yBot - yTop);
                ctx.strokeRect(x1, yTop, x2 - x1, yBot - yTop);
            }
            // Slab band lines & roof parapet coping
            for (const sb of elev.slabBands) {
                const [sx1, sy] = elPx(sb.uMinMm, sb.topMm);
                const [sx2] = elPx(sb.uMaxMm, sb.topMm);
                ctx.strokeStyle = '#475569';
                ctx.lineWidth = 0.7;
                ctx.beginPath();
                ctx.moveTo(sx1, sy);
                ctx.lineTo(sx2, sy);
                ctx.stroke();
                if (sb.isRoof) {
                    const [px1, pyTop] = elPx(sb.uMinMm, parapetTop);
                    const [px2, pyBot] = elPx(sb.uMaxMm, sb.topMm);
                    ctx.fillStyle = '#f1f5f9';
                    ctx.strokeStyle = '#0f172a';
                    ctx.lineWidth = 1.1;
                    ctx.fillRect(px1, pyTop, px2 - px1, pyBot - pyTop);
                    ctx.strokeRect(px1, pyTop, px2 - px1, pyBot - pyTop);
                }
            }
            // Exterior doors & windows
            for (const op of elev.openings) {
                const [ox1, oyTop] = elPx(op.uLeftMm, op.headMm);
                const [ox2, oyBot] = elPx(op.uRightMm, op.sillMm);
                const ow = ox2 - ox1;
                const oh = oyBot - oyTop;
                if (op.kind === 'door') {
                    ctx.fillStyle = '#f5ebe0';
                    ctx.strokeStyle = '#92400e';
                    ctx.lineWidth = 1.0;
                    ctx.fillRect(ox1, oyTop, ow, oh);
                    ctx.strokeRect(ox1, oyTop, ow, oh);
                    ctx.setLineDash([3, 2]);
                    ctx.lineWidth = 0.6;
                    ctx.beginPath();
                    ctx.moveTo(ox1, oyTop);
                    ctx.lineTo(ox2, oyTop + oh / 2);
                    ctx.lineTo(ox1, oyBot);
                    ctx.stroke();
                    ctx.setLineDash([]);
                }
                else {
                    ctx.fillStyle = '#dbeafe';
                    ctx.strokeStyle = '#0369a1';
                    ctx.lineWidth = 1.0;
                    ctx.fillRect(ox1, oyTop, ow, oh);
                    ctx.strokeRect(ox1, oyTop, ow, oh);
                    ctx.lineWidth = 0.65;
                    ctx.beginPath();
                    ctx.moveTo(ox1 + ow / 2, oyTop);
                    ctx.lineTo(ox1 + ow / 2, oyBot);
                    ctx.moveTo(ox1 - 2, oyBot);
                    ctx.lineTo(ox2 + 2, oyBot);
                    ctx.stroke();
                }
            }
            // Elevation datum levels
            for (const d of elev.datums) {
                const [dlx, dy] = elPx(elev.uMinMm - 750, d.elevationMm);
                const [drx] = elPx(elev.uMinMm - 40, d.elevationMm);
                ctx.strokeStyle = '#64748b';
                ctx.lineWidth = 0.6;
                ctx.setLineDash([4, 2]);
                ctx.beginPath();
                ctx.moveTo(dlx, dy);
                ctx.lineTo(drx, dy);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = '#334155';
                ctx.font = `600 ${Math.max(6, 1.6 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'bottom';
                ctx.fillText(`${d.label} +${(d.elevationMm / 1000).toFixed(2)}m`, dlx, dy - 1.5);
            }
            // Viewport title
            const [etx, ety] = toPx(vr.x + 3, vr.y + 3.2);
            ctx.fillStyle = '#0f172a';
            ctx.font = `700 ${Math.max(7.5, 2.1 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const prefix = layout.elevationViewports.length > 1 ? `${idx + 1}  ` : '';
            ctx.fillText(`${prefix}${elev.label} (${elev.sheetRef})  —  SCALE 1:${evp.scaleDenominator}`, etx, ety);
            const [esx, esy] = toPx(vr.x + vr.w - 3, vr.y + 3.2);
            ctx.textAlign = 'right';
            ctx.font = `600 ${Math.max(6.5, 1.7 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.fillStyle = '#475569';
            ctx.fillText(`SPAN ${formatLengthMm(elev.spanMm, unitSys)}`, esx, esy);
            ctx.restore();
        }
    }
    // Automatic Drawing Sheet Index, Room Area & Door/Window Schedule tables (right-hand column above title block)
    if ((hasSchedules || hasSheetIndex) && layout.scheduleRect) {
        const sr = layout.scheduleRect;
        let cursorTop = sr.y + sr.h;
        const rowH = 5.4;
        const hdrH = 6.2;
        const titlePx = Math.max(7.5, Math.min(11, 2.3 * pxPerMm));
        const cellPx = Math.max(6.5, Math.min(9.5, 1.9 * pxPerMm));
        const drawCanvasTable = (title, cols, rows, footer) => {
            if (cursorTop - hdrH - rowH * 2 < sr.y) {
                return;
            }
            const colXs = [sr.x];
            for (const c of cols) {
                colXs.push(colXs[colXs.length - 1] + sr.w * c.frac);
            }
            // Title banner
            cursorTop -= hdrH;
            drawRectMm(sr.x, cursorTop, sr.w, hdrH, '#1e293b', '#0f172a', 0.8);
            ctx.fillStyle = '#ffffff';
            ctx.font = `700 ${titlePx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const [tx, ty] = toPx(sr.x + 2, cursorTop + hdrH / 2);
            ctx.fillText(title, tx, ty);
            const drawRow = (cells, bg, fg, bold, borderColor) => {
                cursorTop -= rowH;
                drawRectMm(sr.x, cursorTop, sr.w, rowH, bg, borderColor, 0.55);
                ctx.strokeStyle = borderColor;
                ctx.lineWidth = 0.5;
                ctx.fillStyle = fg;
                ctx.font = `${bold ? '700' : '500'} ${cellPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                for (let i = 0; i < cols.length; i++) {
                    if (i > 0) {
                        const [lx1, ly1] = toPx(colXs[i], cursorTop);
                        const [lx2, ly2] = toPx(colXs[i], cursorTop + rowH);
                        ctx.beginPath();
                        ctx.moveTo(lx1, ly1);
                        ctx.lineTo(lx2, ly2);
                        ctx.stroke();
                    }
                    const val = (cells[i] ?? '').slice(0, 18);
                    if (val) {
                        const [cx, cy] = toPx(colXs[i] + 1.3, cursorTop + rowH / 2);
                        ctx.fillText(val, cx, cy);
                    }
                }
            };
            drawRow(cols.map(c => c.label), '#e2e8f0', '#0f172a', true, '#475569');
            for (let rIdx = 0; rIdx < rows.length; rIdx++) {
                if (cursorTop - rowH < sr.y + (footer ? rowH : 0)) {
                    break;
                }
                drawRow(rows[rIdx], rIdx % 2 === 1 ? '#f8fafc' : '#ffffff', '#1e293b', false, '#cbd5e1');
            }
            if (footer && cursorTop - rowH >= sr.y) {
                drawRow(footer, '#e2e8f0', '#0f172a', true, '#334155');
            }
            cursorTop -= 5.0;
        };
        if (hasSheetIndex && geom.sheetIndex) {
            drawCanvasTable('DRAWING SHEET INDEX', [{ label: 'SHEET', frac: 0.18 }, { label: 'TITLE', frac: 0.48 }, { label: 'SCALE', frac: 0.20 }, { label: 'REV', frac: 0.14 }], geom.sheetIndex.map(r => [r.sheetNumber, r.sheetTitle, r.scaleLabel, r.revision]), ['', `${geom.sheetIndex.length} SHEETS IN SET`, '', '']);
        }
        if (hasSchedules && geom.schedules && geom.schedules.rooms.length) {
            drawCanvasTable('ROOM AREA SCHEDULE', [{ label: 'NO.', frac: 0.14 }, { label: 'ROOM', frac: 0.34 }, { label: 'CLEAR SIZE', frac: 0.30 }, { label: 'AREA', frac: 0.22 }], geom.schedules.rooms.map(r => [r.number, r.name, r.clearSizeLabel, r.areaLabel]), ['', 'TOTAL NET', '', geom.schedules.totalAreaLabel]);
        }
        if (hasSchedules && geom.schedules && geom.schedules.openings.length) {
            drawCanvasTable('DOOR & WINDOW SCHEDULE', [{ label: 'MARK', frac: 0.14 }, { label: 'TYPE', frac: 0.32 }, { label: 'W × H', frac: 0.28 }, { label: 'SILL', frac: 0.14 }, { label: 'QTY', frac: 0.12 }], geom.schedules.openings.map(o => [o.mark, o.typeName, o.sizeLabel, o.sillLabel, String(o.count)]), ['', `TOTAL (${geom.schedules.totalDoorCount}D / ${geom.schedules.totalWindowCount}W)`, '', '', String(geom.schedules.totalDoorCount + geom.schedules.totalWindowCount)]);
        }
    }
    // Graphical scale bar (bottom-left)
    const sbX = layout.border.x + 8;
    const sbY = layout.border.y + 10;
    const barModelM = layout.scaleDenominator >= 200 ? 10 : layout.scaleDenominator >= 100 ? 5 : 2;
    const barPaperMm = (barModelM * 1000) / layout.scaleDenominator;
    drawRectMm(sbX, sbY, barPaperMm / 2, 2.5, '#0f172a', '#0f172a', 0.8);
    drawRectMm(sbX + barPaperMm / 2, sbY, barPaperMm / 2, 2.5, '#ffffff', '#0f172a', 0.8);
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 ${Math.max(8, 2.4 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const [sblx, sbly] = toPx(sbX, sbY + 3.5);
    ctx.fillText(`0`, sblx, sbly);
    const [sbmx, sbmy] = toPx(sbX + barPaperMm / 2, sbY + 3.5);
    ctx.fillText(`${barModelM / 2} m`, sbmx - 6, sbmy);
    const [sbrx, sbry] = toPx(sbX + barPaperMm, sbY + 3.5);
    ctx.fillText(`${barModelM} m`, sbrx - 8, sbry);
    const [sclx, scly] = toPx(sbX, sbY - 5);
    ctx.fillText(`SCALE 1:${layout.scaleDenominator}`, sclx, scly);
    // Title block (bottom-right)
    const tb = layout.titleBlockRect;
    drawRectMm(tb.x, tb.y, tb.w, tb.h, '#f8fafc', '#0f172a', 1.2);
    const drawLineMm = (x1, y1, x2, y2) => {
        const [a, b] = toPx(x1, y1);
        const [c, d] = toPx(x2, y2);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(a, b);
        ctx.lineTo(c, d);
        ctx.stroke();
    };
    drawLineMm(tb.x, tb.y + tb.h * 0.62, tb.x + tb.w, tb.y + tb.h * 0.62);
    drawLineMm(tb.x, tb.y + tb.h * 0.28, tb.x + tb.w, tb.y + tb.h * 0.28);
    drawLineMm(tb.x + tb.w * 0.68, tb.y, tb.x + tb.w * 0.68, tb.y + tb.h * 0.62);
    const info = config.titleBlock;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const [p1x, p1y] = toPx(tb.x + 4, tb.y + tb.h * 0.81);
    ctx.font = `700 ${Math.max(10, 3.6 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(info.projectName, p1x, p1y);
    const [p2x, p2y] = toPx(tb.x + 4, tb.y + tb.h * 0.45);
    ctx.font = `600 ${Math.max(9, 2.8 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(`${info.sheetTitle} — ${info.storyName}`, p2x, p2y);
    const [p3x, p3y] = toPx(tb.x + 4, tb.y + tb.h * 0.14);
    ctx.fillStyle = '#475569';
    ctx.font = `500 ${Math.max(8, 2.1 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(`${info.drawnBy}  ·  ${info.date}  ·  REV ${info.revision}`, p3x, p3y);
    ctx.fillStyle = '#0f172a';
    const [p4x, p4y] = toPx(tb.x + tb.w * 0.71, tb.y + tb.h * 0.45);
    ctx.font = `600 ${Math.max(8, 2.5 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(`1:${layout.scaleDenominator}`, p4x, p4y);
    const [p5x, p5y] = toPx(tb.x + tb.w * 0.71, tb.y + tb.h * 0.14);
    ctx.font = `700 ${Math.max(11, 4.0 * pxPerMm)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(info.sheetNumber, p5x, p5y);
    ctx.restore();
}
//# sourceMappingURL=sheetRenderer.js.map