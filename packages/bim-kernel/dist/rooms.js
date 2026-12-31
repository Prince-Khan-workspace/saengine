/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { dist2D } from './wallGraph.js';
import { formatLengthMm } from './dimensions.js';
const SQM_TO_SQFT = 10.7639104167;
const MIN_ROOM_AREA_MM2 = 250_000; // 0.25 m²
/** Formats an area in m² according to the active unit system. */
export function formatAreaM2(areaM2, unitSystem = 'si') {
    const safe = Math.max(0, areaM2);
    if (unitSystem === 'imperial') {
        return `${(safe * SQM_TO_SQFT).toFixed(1)} ft²`;
    }
    return `${safe.toFixed(2)} m²`;
}
/** Standard ray-casting point-in-polygon test. */
export function pointInPolygon(pt, poly) {
    let inside = false;
    const [px, py] = pt;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
        if (intersect) {
            inside = !inside;
        }
    }
    return inside;
}
/** Signed shoelace area [mm²] (positive = counter-clockwise). */
function signedPolygonAreaMm2(poly) {
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i];
        const [x2, y2] = poly[(i + 1) % poly.length];
        sum += x1 * y2 - x2 * y1;
    }
    return sum * 0.5;
}
/** Computes an interior anchor point (area centroid, falling back to midpoint of longest interior scanline). */
function computeInteriorAnchor(poly, bounds) {
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i];
        const [x2, y2] = poly[(i + 1) % poly.length];
        const cross = x1 * y2 - x2 * y1;
        a += cross;
        cx += (x1 + x2) * cross;
        cy += (y1 + y2) * cross;
    }
    if (Math.abs(a) > 1e-3) {
        const c = [cx / (3 * a), cy / (3 * a)];
        if (pointInPolygon(c, poly)) {
            return c;
        }
    }
    // Fallback: scanline at mid-Y for non-convex L/U-shaped rooms
    const midY = (bounds.minY + bounds.maxY) / 2;
    const xs = [];
    for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i];
        const [x2, y2] = poly[(i + 1) % poly.length];
        if ((y1 <= midY && y2 > midY) || (y2 <= midY && y1 > midY)) {
            xs.push(x1 + ((midY - y1) / (y2 - y1)) * (x2 - x1));
        }
    }
    xs.sort((u, v) => u - v);
    if (xs.length >= 2) {
        return [(xs[0] + xs[1]) / 2, midY];
    }
    return [(bounds.minX + bounds.maxX) / 2, midY];
}
/**
 * Automatically detects enclosed room polygons from a `WallTopologyGraph` using planar face
 * extraction (including automatic T-junction and crossing-wall splitting), computes net clear
 * floor areas (`m²` / `ft²`), and derives interior room clear dimensions.
 */
export function detectRooms(graph, unitSystem = 'si', labelHints) {
    if (graph.segments.length < 3) {
        return [];
    }
    const vertices = [];
    const weldTol = 4.0;
    const getOrAddVertex = (pt) => {
        for (const v of vertices) {
            if (dist2D(v.point, pt) <= weldTol) {
                return v.id;
            }
        }
        const id = vertices.length;
        vertices.push({ id, point: [pt[0], pt[1]] });
        return id;
    };
    // Seed vertices from all wall endpoints
    for (const seg of graph.segments) {
        getOrAddVertex(seg.start);
        getOrAddVertex(seg.end);
    }
    // Collect split parameters along each segment for T-junctions and segment-segment intersections
    const rawSegs = graph.segments.map(s => ({
        a: s.start,
        b: s.end,
        thickness: s.thickness,
        ts: [0, 1],
    }));
    // 1. Segment-segment intersections
    for (let i = 0; i < rawSegs.length; i++) {
        const s1 = rawSegs[i];
        const dx1 = s1.b[0] - s1.a[0];
        const dy1 = s1.b[1] - s1.a[1];
        for (let j = i + 1; j < rawSegs.length; j++) {
            const s2 = rawSegs[j];
            const dx2 = s2.b[0] - s2.a[0];
            const dy2 = s2.b[1] - s2.a[1];
            const denom = dx1 * dy2 - dy1 * dx2;
            if (Math.abs(denom) < 1e-4) {
                continue;
            }
            const qpx = s2.a[0] - s1.a[0];
            const qpy = s2.a[1] - s1.a[1];
            const t = (qpx * dy2 - qpy * dx2) / denom;
            const u = (qpx * dy1 - qpy * dx1) / denom;
            if (t >= -1e-3 && t <= 1 + 1e-3 && u >= -1e-3 && u <= 1 + 1e-3) {
                const ct = Math.max(0, Math.min(1, t));
                const cu = Math.max(0, Math.min(1, u));
                if (ct > 1e-3 && ct < 1 - 1e-3) {
                    s1.ts.push(ct);
                }
                if (cu > 1e-3 && cu < 1 - 1e-3) {
                    s2.ts.push(cu);
                }
                getOrAddVertex([s1.a[0] + ct * dx1, s1.a[1] + ct * dy1]);
            }
        }
    }
    // 2. T-junctions: any vertex lying near the interior of a segment splits that segment
    for (const seg of rawSegs) {
        const dx = seg.b[0] - seg.a[0];
        const dy = seg.b[1] - seg.a[1];
        const len2 = dx * dx + dy * dy;
        if (len2 < 1) {
            continue;
        }
        for (const v of vertices) {
            const t = ((v.point[0] - seg.a[0]) * dx + (v.point[1] - seg.a[1]) * dy) / len2;
            if (t > 1e-3 && t < 1 - 1e-3) {
                const proj = [seg.a[0] + t * dx, seg.a[1] + t * dy];
                if (dist2D(v.point, proj) <= Math.max(weldTol, seg.thickness * 0.35)) {
                    seg.ts.push(t);
                }
            }
        }
    }
    // Build deduplicated planar edges
    const edgeMap = new Map();
    for (const seg of rawSegs) {
        seg.ts.sort((a, b) => a - b);
        for (let i = 0; i < seg.ts.length - 1; i++) {
            const t0 = seg.ts[i];
            const t1 = seg.ts[i + 1];
            if (t1 - t0 < 1e-4) {
                continue;
            }
            const p0 = [seg.a[0] + (seg.b[0] - seg.a[0]) * t0, seg.a[1] + (seg.b[1] - seg.a[1]) * t0];
            const p1 = [seg.a[0] + (seg.b[0] - seg.a[0]) * t1, seg.a[1] + (seg.b[1] - seg.a[1]) * t1];
            const u = getOrAddVertex(p0);
            const v = getOrAddVertex(p1);
            if (u === v) {
                continue;
            }
            const key = u < v ? `${u}:${v}` : `${v}:${u}`;
            if (!edgeMap.has(key)) {
                edgeMap.set(key, { u, v, thickness: seg.thickness });
            }
        }
    }
    const halfEdges = [];
    const outgoing = vertices.map(() => []);
    for (const e of edgeMap.values()) {
        const pu = vertices[e.u].point;
        const pv = vertices[e.v].point;
        const idFwd = halfEdges.length;
        const idRev = idFwd + 1;
        halfEdges.push({
            id: idFwd,
            from: e.u,
            to: e.v,
            twin: idRev,
            angle: Math.atan2(pv[1] - pu[1], pv[0] - pu[0]),
            thickness: e.thickness,
        });
        halfEdges.push({
            id: idRev,
            from: e.v,
            to: e.u,
            twin: idFwd,
            angle: Math.atan2(pu[1] - pv[1], pu[0] - pv[0]),
            thickness: e.thickness,
        });
        outgoing[e.u].push(idFwd);
        outgoing[e.v].push(idRev);
    }
    for (const list of outgoing) {
        list.sort((a, b) => halfEdges[a].angle - halfEdges[b].angle);
    }
    // Extract minimal CCW faces
    const visited = new Uint8Array(halfEdges.length);
    const rooms = [];
    const usedHintIndices = new Set();
    for (let startId = 0; startId < halfEdges.length; startId++) {
        if (visited[startId]) {
            continue;
        }
        const cycle = [];
        let cur = startId;
        let guard = 0;
        while (!visited[cur] && guard < 512) {
            visited[cur] = 1;
            const he = halfEdges[cur];
            cycle.push(he);
            const outList = outgoing[he.to];
            if (!outList.length) {
                break;
            }
            const twinPos = outList.indexOf(he.twin);
            if (twinPos < 0) {
                break;
            }
            // Next edge clockwise from twin -> traces minimal interior face CCW
            cur = outList[(twinPos - 1 + outList.length) % outList.length];
            guard++;
            if (cur === startId) {
                break;
            }
        }
        if (cur !== startId || cycle.length < 3) {
            continue;
        }
        const poly = cycle.map(he => vertices[he.from].point);
        const areaMm2 = signedPolygonAreaMm2(poly);
        if (areaMm2 < MIN_ROOM_AREA_MM2) {
            // Negative area = outer unbounded face; tiny area = sliver
            continue;
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const [x, y] of poly) {
            if (x < minX) {
                minX = x;
            }
            if (y < minY) {
                minY = y;
            }
            if (x > maxX) {
                maxX = x;
            }
            if (y > maxY) {
                maxY = y;
            }
        }
        const bounds = { minX, minY, maxX, maxY };
        // Compute half-wall thickness insets for clear area and clear interior dimensions
        let halfWallAreaMm2 = 0;
        let insetLeft = 0;
        let insetRight = 0;
        let insetBottom = 0;
        let insetTop = 0;
        for (const he of cycle) {
            const p1 = vertices[he.from].point;
            const p2 = vertices[he.to].point;
            const len = dist2D(p1, p2);
            const halfT = he.thickness * 0.5;
            halfWallAreaMm2 += len * halfT;
            const dx = Math.abs(p2[0] - p1[0]);
            const dy = Math.abs(p2[1] - p1[1]);
            if (dy >= dx) {
                const midX = (p1[0] + p2[0]) / 2;
                if (Math.abs(midX - minX) < 120) {
                    insetLeft = Math.max(insetLeft, halfT);
                }
                if (Math.abs(midX - maxX) < 120) {
                    insetRight = Math.max(insetRight, halfT);
                }
            }
            else {
                const midY = (p1[1] + p2[1]) / 2;
                if (Math.abs(midY - minY) < 120) {
                    insetBottom = Math.max(insetBottom, halfT);
                }
                if (Math.abs(midY - maxY) < 120) {
                    insetTop = Math.max(insetTop, halfT);
                }
            }
        }
        const grossAreaM2 = areaMm2 / 1_000_000;
        const clearAreaM2 = Math.max(0.1, (areaMm2 - halfWallAreaMm2) / 1_000_000);
        const clearMinX = minX + insetLeft;
        const clearMaxX = maxX - insetRight;
        const clearMinY = minY + insetBottom;
        const clearMaxY = maxY - insetTop;
        const clearWidthMm = Math.max(0, Math.round(clearMaxX - clearMinX));
        const clearDepthMm = Math.max(0, Math.round(clearMaxY - clearMinY));
        const labelPoint = computeInteriorAnchor(poly, bounds);
        // Match any user-authored room label inside this polygon
        let matchedName;
        if (labelHints) {
            for (let i = 0; i < labelHints.length; i++) {
                if (usedHintIndices.has(i)) {
                    continue;
                }
                if (pointInPolygon(labelHints[i].position, poly)) {
                    matchedName = labelHints[i].name;
                    usedHintIndices.add(i);
                    break;
                }
            }
        }
        const roomIdx = rooms.length + 1;
        const clearDimYPos = clearMinY + Math.min(360, Math.max(140, clearDepthMm * 0.14));
        const clearDimXPos = clearMinX + Math.min(360, Math.max(140, clearWidthMm * 0.14));
        const wLabel = formatLengthMm(clearWidthMm, unitSystem);
        const dLabel = formatLengthMm(clearDepthMm, unitSystem);
        rooms.push({
            id: `room:${roomIdx}`,
            name: matchedName ?? `Room ${roomIdx}`,
            polygon: poly,
            labelPoint,
            bounds,
            grossAreaM2,
            clearAreaM2,
            areaLabel: formatAreaM2(clearAreaM2, unitSystem),
            clearWidthMm,
            clearDepthMm,
            clearSizeLabel: `${wLabel} × ${dLabel}`,
            clearDimX: {
                start: [clearMinX, clearDimYPos],
                end: [clearMaxX, clearDimYPos],
                label: wLabel,
            },
            clearDimY: {
                start: [clearDimXPos, clearMinY],
                end: [clearDimXPos, clearMaxY],
                label: dLabel,
            },
        });
    }
    // Deterministic order (bottom-to-top, left-to-right) so Room 1, Room 2 stay stable
    rooms.sort((a, b) => (Math.abs(a.labelPoint[1] - b.labelPoint[1]) > 250
        ? a.labelPoint[1] - b.labelPoint[1]
        : a.labelPoint[0] - b.labelPoint[0]));
    return rooms.map((r, idx) => ({
        ...r,
        id: `room:${idx + 1}`,
        name: r.name.startsWith('Room ') ? `Room ${idx + 1}` : r.name,
    }));
}
//# sourceMappingURL=rooms.js.map