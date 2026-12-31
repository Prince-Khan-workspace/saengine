/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
	AutoDimensionItem,
	CalloutMarker,
	DetectedRoom,
	MiteredWallSegment,
	StructuralGridAxis,
	Point2D,
	ResolvedOpening,
	SnapResult,
	TempDimension,
	WallElevationProjection,
	WallNode,
} from '../../bim-kernel/dist/index.js';
import {
	add2D,
	classifyWallHatch,
	formatLengthMm,
	generatePolygonHatchSegments,
	scale2D,
} from '../../bim-kernel/dist/index.js';
import { Camera2D } from './camera.js';
import { aciToCss, ArchPlannerTheme } from './theme.js';

/** Compatible with SAEngine's CadLayerSpec / CadEntitySpec for structural underlays & previews. */
export interface OverlayLayer {
	readonly name: string;
	readonly color: number;
	readonly linetype?: string;
}

export type OverlayEntity =
	| { readonly kind: 'line'; readonly layer: string; readonly start: Point2D; readonly end: Point2D }
	| { readonly kind: 'circle'; readonly layer: string; readonly center: Point2D; readonly radius: number }
	| { readonly kind: 'polyline'; readonly layer: string; readonly points: readonly Point2D[]; readonly closed?: boolean }
	| { readonly kind: 'text'; readonly layer: string; readonly position: Point2D; readonly height: number; readonly text: string };

export interface OverlayDrawing {
	readonly layers: readonly OverlayLayer[];
	readonly entities: readonly OverlayEntity[];
}

export interface GripHandle {
	readonly id: string;
	readonly kind: 'wallNode' | 'wallOffset' | 'openingSlide' | 'openingFlip' | 'elevSill' | 'elevSlide';
	readonly targetId: string;
	readonly openingKind?: 'door' | 'window';
	readonly wallId?: string;
	readonly screen: Point2D;
	readonly world: Point2D;
	readonly radiusPx: number;
}

export interface DimPillHitbox {
	readonly dim: TempDimension;
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
}

export interface PlanRenderData {
	readonly miteredWalls: readonly MiteredWallSegment[];
	readonly openings: readonly ResolvedOpening[];
	readonly nodes: readonly WallNode[];
	readonly selectedWallId?: string;
	readonly selectedOpeningId?: string;
	readonly underlay?: OverlayDrawing;
	readonly preview?: OverlayDrawing;
	readonly tempDims: readonly TempDimension[];
	readonly autoDims?: readonly AutoDimensionItem[];
	readonly detectedRooms?: readonly DetectedRoom[];
	readonly gridAxes?: readonly StructuralGridAxis[];
	readonly callouts?: readonly CalloutMarker[];
	readonly showHatch?: boolean;
	readonly snap?: SnapResult;
	readonly hoveredGripId?: string;
	readonly light: boolean;
}

export interface RenderResult {
	readonly grips: readonly GripHandle[];
	readonly dimPills: readonly DimPillHitbox[];
}

/** Draws a closed world-space polygon onto the 2D canvas. */
function tracePolygon(ctx: CanvasRenderingContext2D, cam: Camera2D, pts: readonly Point2D[]): void {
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

function drawAdaptiveGrid(ctx: CanvasRenderingContext2D, cam: Camera2D, theme: ArchPlannerTheme): void {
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

function drawOverlay(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	drawing: OverlayDrawing | undefined,
	light: boolean,
	skipWallLayers: boolean,
	skipRoomText = false,
): void {
	if (!drawing || !drawing.entities.length) {
		return;
	}
	const layerMap = new Map<string, OverlayLayer>(drawing.layers.map(l => [l.name, l]));

	for (const ent of drawing.entities) {
		// When we render native mitered walls/doors/windows, skip duplicate flat lines from architectureModel
		if (skipWallLayers && (
			ent.layer === 'A-WALL' || ent.layer === 'A-WALL-CORE' ||
			ent.layer === 'A-DOOR' || ent.layer === 'A-GLAZ'
		)) {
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

function drawMiteredWalls(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	data: PlanRenderData,
	theme: ArchPlannerTheme,
): void {
	for (const mw of data.miteredWalls) {
		const isSelected = mw.segment.wallId === data.selectedWallId;

		// 1. Fill individual material layers (core vs finish vs insulation) + clipped architectural hatch
		for (const layer of mw.layerPolygons) {
			tracePolygon(ctx, cam, layer.polygon);
			if (isSelected) {
				ctx.fillStyle = theme.wallSelectedFill;
			} else if (layer.role === 'core') {
				ctx.fillStyle = theme.wallCoreFill;
			} else if (layer.role === 'insulation') {
				ctx.fillStyle = theme.wallInsulationFill;
			} else {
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

function drawOpenings(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	data: PlanRenderData,
	theme: ArchPlannerTheme,
): void {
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
				for (const [p1, p2] of [[leafA1, leafA2], [leafB1, leafB2]] as const) {
					const [x1, y1] = cam.toScreen(p1);
					const [x2, y2] = cam.toScreen(p2);
					ctx.beginPath();
					ctx.moveTo(x1, y1);
					ctx.lineTo(x2, y2);
					ctx.stroke();
				}
			} else if (op.style === 'double') {
				const leafLen = op.width / 2;
				for (const [hinge, toward] of [[jambA, 1], [jambB, -1]] as const) {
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
			} else {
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
		} else {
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
			const glassPoly: Point2D[] = [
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

function drawSwingArc(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	hinge: Point2D,
	startPt: Point2D,
	endPt: Point2D,
	strokeColor: string,
): void {
	const [hx, hy] = cam.toScreen(hinge);
	const [sx, sy] = cam.toScreen(startPt);
	const [ex, ey] = cam.toScreen(endPt);
	const r = Math.hypot(sx - hx, sy - hy);
	const a0 = Math.atan2(sy - hy, sx - hx);
	const a1 = Math.atan2(ey - hy, ex - hx);
	let diff = a1 - a0;
	while (diff > Math.PI) { diff -= Math.PI * 2; }
	while (diff < -Math.PI) { diff += Math.PI * 2; }

	ctx.save();
	ctx.strokeStyle = strokeColor;
	ctx.lineWidth = 1;
	ctx.setLineDash([4, 3]);
	ctx.beginPath();
	ctx.arc(hx, hy, r, a0, a1, diff < 0);
	ctx.stroke();
	ctx.restore();
}

function drawGrips(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	data: PlanRenderData,
	theme: ArchPlannerTheme,
): GripHandle[] {
	const grips: GripHandle[] = [];

	// Selected wall grips: endpoint corner nodes + segment midpoint parallel-offset diamond
	if (data.selectedWallId) {
		const seenNodes = new Set<string>();
		for (const mw of data.miteredWalls) {
			if (mw.segment.wallId !== data.selectedWallId) {
				continue;
			}
			for (const [nodeId, pt] of [
				[mw.segment.startNodeId, mw.segment.start],
				[mw.segment.endNodeId, mw.segment.end],
			] as const) {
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
			const mid: Point2D = [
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
		} else if (g.kind === 'openingFlip') {
			ctx.beginPath();
			ctx.arc(gx, gy, g.radiusPx, 0, Math.PI * 2);
			ctx.fill();
			ctx.stroke();
			ctx.fillStyle = '#ffffff';
			ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillText('⇄', gx, gy + 0.5);
		} else {
			ctx.beginPath();
			ctx.arc(gx, gy, g.radiusPx - 1, 0, Math.PI * 2);
			ctx.fill();
			ctx.stroke();
		}
	}

	return grips;
}

function drawTempDimensions(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	dims: readonly TempDimension[],
	theme: ArchPlannerTheme,
): DimPillHitbox[] {
	const pills: DimPillHitbox[] = [];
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

function drawSnapFeedback(ctx: CanvasRenderingContext2D, cam: Camera2D, snap: SnapResult | undefined, theme: ArchPlannerTheme): void {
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
	} else if (snap.kind === 'intersection' || snap.kind === 'grid') {
		ctx.beginPath();
		ctx.moveTo(sx - 5, sy - 5);
		ctx.lineTo(sx + 5, sy + 5);
		ctx.moveTo(sx + 5, sy - 5);
		ctx.lineTo(sx - 5, sy + 5);
		ctx.stroke();
	} else {
		ctx.strokeRect(sx - 5, sy - 5, 10, 10);
	}
}

function drawAutoDimensions(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	dims: readonly AutoDimensionItem[] | undefined,
	theme: ArchPlannerTheme,
): void {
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

function drawDetectedRooms(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	rooms: readonly DetectedRoom[] | undefined,
	theme: ArchPlannerTheme,
	light: boolean,
): void {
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

function drawStructuralGridsAndCallouts(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	gridAxes: readonly StructuralGridAxis[] | undefined,
	callouts: readonly CalloutMarker[] | undefined,
	theme: ArchPlannerTheme,
): void {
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
		const drawHead = (centerModel: Point2D, viewDir: Point2D, label: string, sheetRef: string, rModel: number) => {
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

/** Renders the complete 2D Architectural Plan frame and returns interactive grip & dimension hitboxes. */
export function renderPlanFrame(
	ctx: CanvasRenderingContext2D,
	cam: Camera2D,
	data: PlanRenderData,
	theme: ArchPlannerTheme,
): RenderResult {
	ctx.fillStyle = theme.background;
	ctx.fillRect(0, 0, cam.widthPx, cam.heightPx);

	drawAdaptiveGrid(ctx, cam, theme);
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
export function renderElevationFrame(
	ctx: CanvasRenderingContext2D,
	widthPx: number,
	heightPx: number,
	elev: WallElevationProjection,
	selectedOpeningId: string | undefined,
	hoveredGripId: string | undefined,
	theme: ArchPlannerTheme,
	unitSystem: 'si' | 'imperial' = 'si',
): { readonly grips: readonly GripHandle[]; readonly toElevMm: (sx: number, sy: number) => Point2D } {
	ctx.fillStyle = theme.elevationBg;
	ctx.fillRect(0, 0, widthPx, heightPx);

	const padX = 72;
	const padY = 64;
	const availW = Math.max(80, widthPx - padX * 2);
	const availH = Math.max(80, heightPx - padY * 2);
	const scale = Math.min(availW / Math.max(500, elev.lengthMm), availH / Math.max(500, elev.heightMm));
	const originX = (widthPx - elev.lengthMm * scale) / 2;
	const originY = (heightPx + elev.heightMm * scale) / 2;

	const toScreen = (xMm: number, yMm: number): Point2D => [originX + xMm * scale, originY - yMm * scale];
	const toElevMm = (sx: number, sy: number): Point2D => [(sx - originX) / scale, (originY - sy) / scale];

	// Floor and top datum lines
	ctx.strokeStyle = theme.elevationDatum;
	ctx.lineWidth = 1;
	ctx.setLineDash([6, 4]);
	for (const [label, yMm] of [
		[`Floor (${formatLengthMm(elev.baseOffsetMm, unitSystem)})`, 0],
		[`Top (${formatLengthMm(elev.baseOffsetMm + elev.heightMm, unitSystem)})`, elev.heightMm],
	] as const) {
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

	const grips: GripHandle[] = [];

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
		const centerScreen: Point2D = [(ox0 + ox1) / 2, (oyTop + oyBot) / 2];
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
			const sillScreen: Point2D = [(ox0 + ox1) / 2, oyBot];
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
