/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { add2D, dist2D, dot2D, intersectLines, scale2D, sub2D } from './wallGraph.js';
export const DEFAULT_SNAP_SETTINGS = {
    enabled: true,
    endpoint: true,
    midpoint: true,
    intersection: true,
    perpendicular: true,
    grid: true,
    ortho: false,
    polar: true,
    polarStepDeg: 45,
    otrack: true,
    radiusMm: 250,
};
/**
 * Resolves the highest-priority precision object snap, plus Polar/Ortho/OTRACK alignment guides,
 * for a raw pointer position in world millimetres.
 */
export function resolveSnap(rawPoint, ctx, settings = DEFAULT_SNAP_SETTINGS) {
    if (!settings.enabled) {
        return { point: rawPoint, kind: 'free', label: '', guides: [] };
    }
    const r = Math.max(1, settings.radiusMm);
    let bestPoint;
    let bestKind = 'free';
    let bestLabel = '';
    let bestScore = Infinity;
    const consider = (pt, kind, label, priorityBonusMm) => {
        const d = dist2D(rawPoint, pt);
        if (d <= r) {
            const score = d - priorityBonusMm;
            if (score < bestScore) {
                bestScore = score;
                bestPoint = pt;
                bestKind = kind;
                bestLabel = label;
            }
        }
    };
    // 1. Grid intersections (highest priority when inside radius)
    if (settings.grid && ctx.gridPoints) {
        for (const gp of ctx.gridPoints) {
            consider(gp, 'grid', 'Grid', r * 0.25);
        }
    }
    // 2. Wall endpoints (topology nodes)
    if (settings.endpoint) {
        for (const node of ctx.graph.nodes) {
            consider(node.point, 'endpoint', 'Endpoint', r * 0.22);
        }
        if (ctx.extraSegments) {
            for (const [a, b] of ctx.extraSegments) {
                consider(a, 'endpoint', 'Endpoint', r * 0.18);
                consider(b, 'endpoint', 'Endpoint', r * 0.18);
            }
        }
    }
    // 3. Wall midpoints
    if (settings.midpoint) {
        for (const seg of ctx.graph.segments) {
            const mid = [(seg.start[0] + seg.end[0]) / 2, (seg.start[1] + seg.end[1]) / 2];
            consider(mid, 'midpoint', 'Midpoint', r * 0.14);
        }
    }
    // 4. Perpendicular from basePoint onto wall segments
    if (settings.perpendicular && ctx.basePoint) {
        for (const seg of ctx.graph.segments) {
            const rel = sub2D(ctx.basePoint, seg.start);
            const t = dot2D(rel, seg.dir);
            if (t >= 0 && t <= seg.length) {
                const foot = add2D(seg.start, scale2D(seg.dir, t));
                consider(foot, 'perpendicular', 'Perpendicular', r * 0.12);
            }
        }
    }
    // 5. Segment-segment intersections (wall vs extraSegments)
    if (settings.intersection && ctx.extraSegments && ctx.extraSegments.length) {
        for (const seg of ctx.graph.segments) {
            for (const [a, b] of ctx.extraSegments) {
                const d2 = sub2D(b, a);
                const hit = intersectLines(seg.start, seg.dir, a, d2);
                if (!hit) {
                    continue;
                }
                const t1 = dot2D(sub2D(hit, seg.start), seg.dir);
                if (t1 < -1 || t1 > seg.length + 1) {
                    continue;
                }
                const len2 = Math.hypot(d2[0], d2[1]);
                if (len2 < 1e-6) {
                    continue;
                }
                const t2 = dot2D(sub2D(hit, a), [d2[0] / len2, d2[1] / len2]);
                if (t2 >= -1 && t2 <= len2 + 1) {
                    consider(hit, 'intersection', 'Intersection', r * 0.2);
                }
            }
        }
    }
    if (bestPoint) {
        return { point: bestPoint, kind: bestKind, label: bestLabel, guides: [] };
    }
    // 6. Ortho / Polar angle locking from basePoint + OTRACK alignment guides
    const guides = [];
    let candidate = rawPoint;
    let kind = 'free';
    let label = '';
    if (ctx.basePoint) {
        const delta = sub2D(rawPoint, ctx.basePoint);
        const len = Math.hypot(delta[0], delta[1]);
        if (len > 1e-3) {
            if (settings.ortho) {
                if (Math.abs(delta[0]) >= Math.abs(delta[1])) {
                    candidate = [rawPoint[0], ctx.basePoint[1]];
                }
                else {
                    candidate = [ctx.basePoint[0], rawPoint[1]];
                }
                kind = 'ortho';
                label = 'Ortho';
                guides.push({ kind: 'ortho', from: ctx.basePoint, to: candidate });
            }
            else if (settings.polar) {
                const stepRad = (Math.max(5, settings.polarStepDeg) * Math.PI) / 180;
                const angle = Math.atan2(delta[1], delta[0]);
                const snappedAngle = Math.round(angle / stepRad) * stepRad;
                const angleDiff = Math.abs(angle - snappedAngle);
                const perpError = len * Math.sin(angleDiff);
                if (perpError <= r * 0.55) {
                    const proj = len * Math.cos(angleDiff);
                    candidate = [
                        ctx.basePoint[0] + proj * Math.cos(snappedAngle),
                        ctx.basePoint[1] + proj * Math.sin(snappedAngle),
                    ];
                    const deg = Math.round(((snappedAngle * 180) / Math.PI + 360) % 360);
                    kind = 'polar';
                    label = `Polar ${deg}°`;
                    guides.push({ kind: 'polar', from: ctx.basePoint, to: candidate });
                }
            }
        }
    }
    // 7. OTRACK: horizontal / vertical alignment against existing wall nodes
    if (settings.otrack && ctx.graph.nodes.length) {
        const trackTol = r * 0.45;
        let bestXNode;
        let bestXErr = trackTol;
        let bestYNode;
        let bestYErr = trackTol;
        for (const node of ctx.graph.nodes) {
            if (ctx.basePoint && dist2D(node.point, ctx.basePoint) < 1) {
                continue;
            }
            const ex = Math.abs(candidate[0] - node.point[0]);
            if (ex < bestXErr) {
                bestXErr = ex;
                bestXNode = node.point;
            }
            const ey = Math.abs(candidate[1] - node.point[1]);
            if (ey < bestYErr) {
                bestYErr = ey;
                bestYNode = node.point;
            }
        }
        let nx = candidate[0];
        let ny = candidate[1];
        if (bestXNode) {
            nx = bestXNode[0];
            guides.push({ kind: 'otrack', from: bestXNode, to: [nx, ny] });
        }
        if (bestYNode) {
            ny = bestYNode[1];
            guides.push({ kind: 'otrack', from: bestYNode, to: [nx, ny] });
        }
        if (bestXNode || bestYNode) {
            candidate = [nx, ny];
            if (kind === 'free') {
                kind = 'otrack';
                label = 'Track';
            }
        }
    }
    return { point: candidate, kind, label, guides };
}
//# sourceMappingURL=snapping.js.map