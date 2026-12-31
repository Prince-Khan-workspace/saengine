"""Automated structural grid inference engine (orthogonal, skewed, and multi-wing layouts).

Pipeline:
1. Dominant Orientation Detection (local k-NN + Delaunay graph, angle folding mod 90°,
   boundary-edge orientation boost, circular Gaussian KDE + peak finding).
2. 1D Projection & Clustering along U and V axes within ``snap_tol``.
3. Multi-Wing Overlap Resolution (local 2D intersection support scoring, line pruning,
   and extent trimming to assigned columns + configurable overhang).
4. Non-destructive Micro-Snapping & Eccentricity Cleanup (``SnapSuggestion`` deltas).
5. Standard Construction Labeling (``1, 2, 3...`` / ``A, B, C...`` for primary system;
   ``S1-1, S1-2...`` / ``S1-A, S1-B...`` for secondary/skewed systems).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks
from scipy.spatial import Delaunay, cKDTree

from .models import GridLine, GridSystem, InferredGridResult, Point2D, SnapSuggestion


def _alpha_label(index: int) -> str:
    """Convert 0-based index to Excel/CAD style letter label: 0->A, 25->Z, 26->AA."""
    label = ""
    n = index
    while True:
        label = chr(ord("A") + (n % 26)) + label
        n = n // 26 - 1
        if n < 0:
            break
    return label


def _angle_diff_mod90(a: float, b: float) -> float:
    d = abs((a - b) % 90.0)
    return min(d, 90.0 - d)


def _basis(angle_deg: float) -> tuple[np.ndarray, np.ndarray]:
    """Unit vectors ``(e_u, e_v)`` for a grid system rotated by ``angle_deg`` CCW from +X."""
    rad = math.radians(angle_deg)
    c, s = math.cos(rad), math.sin(rad)
    return np.array([c, s], dtype=np.float64), np.array([-s, c], dtype=np.float64)


def _build_local_neighbor_edges(pts: np.ndarray, k_neighbors: int = 6) -> tuple[list[tuple[int, int]], list[set[int]]]:
    """Build a local neighbor graph combining k-NN and Delaunay edges filtered by local spacing."""
    n = len(pts)
    adj: list[set[int]] = [set() for _ in range(n)]
    if n < 2:
        return [], adj

    k = min(k_neighbors + 1, n)
    tree = cKDTree(pts)
    dists, idxs = tree.query(pts, k=k)
    if k == 2:
        dists = dists[:, np.newaxis]
        idxs = idxs[:, np.newaxis]

    nn1 = dists[:, 1]
    median_nn = float(np.median(nn1[nn1 > 1e-6])) if np.any(nn1 > 1e-6) else 1.0
    max_edge_len = max(median_nn * 2.6, 1e-3)

    edges: set[tuple[int, int]] = set()
    for i in range(n):
        for j_pos in range(1, k):
            j = int(idxs[i, j_pos])
            if j == i:
                continue
            d = float(dists[i, j_pos])
            if d <= max_edge_len:
                a, b = (i, j) if i < j else (j, i)
                edges.add((a, b))
                adj[i].add(j)
                adj[j].add(i)

    # Supplement with Delaunay edges (within max_edge_len) to capture clean framing bays
    if n >= 3:
        try:
            tri = Delaunay(pts)
            for simplex in tri.simplices:
                for p, q in ((0, 1), (1, 2), (2, 0)):
                    i, j = int(simplex[p]), int(simplex[q])
                    d = float(np.linalg.norm(pts[i] - pts[j]))
                    if 1e-6 < d <= max_edge_len:
                        a, b = (i, j) if i < j else (j, i)
                        edges.add((a, b))
                        adj[i].add(j)
                        adj[j].add(i)
        except Exception:
            # Degenerate collinear points: k-NN edges are sufficient
            pass

    return sorted(edges), adj


def _detect_dominant_orientations(
    pts: np.ndarray,
    edges: Sequence[tuple[int, int]],
    boundary_edges: Sequence[tuple[Point2D, Point2D]] | None,
    max_systems: int,
) -> list[float]:
    """Detect one or more dominant grid orientations in ``[0, 90)`` degrees via circular KDE."""
    bins_per_deg = 4  # 0.25° resolution
    n_bins = 90 * bins_per_deg
    hist = np.zeros(n_bins, dtype=np.float64)

    edge_angles: list[float] = []
    edge_weights: list[float] = []

    for i, j in edges:
        dx = float(pts[j, 0] - pts[i, 0])
        dy = float(pts[j, 1] - pts[i, 1])
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        ang = math.degrees(math.atan2(dy, dx)) % 90.0
        w = 1.0 / (0.5 + length)
        b = int(round(ang * bins_per_deg)) % n_bins
        hist[b] += w
        edge_angles.append(ang)
        edge_weights.append(w)

    # Boost with site boundary edge angles (high-priority orientation hints)
    if boundary_edges:
        total_col_weight = float(np.sum(hist))
        boundary_boost_scale = max(total_col_weight * 0.22, 1.0)
        b_lengths: list[tuple[float, float]] = []
        for (x1, y1), (x2, y2) in boundary_edges:
            length = math.hypot(x2 - x1, y2 - y1)
            if length > 1e-6:
                ang = math.degrees(math.atan2(y2 - y1, x2 - x1)) % 90.0
                b_lengths.append((ang, length))
        total_b_len = sum(l for _, l in b_lengths)
        if total_b_len > 1e-6:
            for ang, length in b_lengths:
                w = boundary_boost_scale * (length / total_b_len)
                b = int(round(ang * bins_per_deg)) % n_bins
                hist[b] += w

    if float(np.sum(hist)) <= 0.0:
        return [0.0]

    # Circular Gaussian KDE (sigma = 1.25° = 5 bins)
    smooth = gaussian_filter1d(hist, sigma=5.0, mode="wrap")
    max_val = float(np.max(smooth))
    if max_val <= 0.0:
        return [0.0]

    # Pad periodically to catch peaks near 0° / 90°
    pad = 40
    padded = np.concatenate([smooth[-pad:], smooth, smooth[:pad]])
    min_sep_bins = 10 * bins_per_deg  # >= 10° between distinct grid systems
    peaks, props = find_peaks(padded, height=max_val * 0.14, distance=min_sep_bins)

    candidates: list[tuple[float, float]] = []
    for p_idx, height in zip(peaks, props["peak_heights"]):
        if pad <= p_idx < pad + n_bins:
            raw_deg = (p_idx - pad) / bins_per_deg
            # Refine using circular weighted mean of nearby column edges within ±4°
            ang_arr = np.asarray(edge_angles, dtype=np.float64)
            w_arr = np.asarray(edge_weights, dtype=np.float64)
            if len(ang_arr) > 0:
                diffs = np.abs((ang_arr - raw_deg + 45.0) % 90.0 - 45.0)
                mask = diffs <= 4.0
                if np.any(mask):
                    # Fold around raw_deg using 4*theta (period 90°)
                    theta4 = np.radians(4.0 * ang_arr[mask])
                    mean_c = float(np.sum(w_arr[mask] * np.cos(theta4)))
                    mean_s = float(np.sum(w_arr[mask] * np.sin(theta4)))
                    refined = (math.degrees(math.atan2(mean_s, mean_c)) / 4.0) % 90.0
                else:
                    refined = raw_deg
            else:
                refined = raw_deg
            if refined >= 89.95 or refined < 0.05:
                refined = 0.0
            candidates.append((refined, float(height)))

    if not candidates:
        best_bin = int(np.argmax(smooth))
        return [round(best_bin / bins_per_deg, 4) % 90.0]

    # Sort strongest peaks first and deduplicate within 10°
    candidates.sort(key=lambda item: item[1], reverse=True)
    selected: list[float] = []
    for ang, _ in candidates:
        if all(_angle_diff_mod90(ang, existing) >= 10.0 for existing in selected):
            selected.append(ang)
        if len(selected) >= max_systems:
            break

    return selected


def _cluster_1d(values: np.ndarray, indices: Sequence[int], snap_tol: float) -> list[tuple[float, list[int]]]:
    """Cluster 1D projections within ``snap_tol`` and return ``(mean_offset, member_indices)``."""
    if len(indices) == 0:
        return []
    order = np.argsort(values)
    clusters: list[list[int]] = []
    cur: list[int] = [int(order[0])]
    cur_vals: list[float] = [float(values[order[0]])]
    # Use 2*snap_tol gap threshold so jittered points around a mean (±snap_tol) stay together
    max_span = max(snap_tol * 2.2, 1e-6)

    for pos in order[1:]:
        v = float(values[pos])
        mean_cur = sum(cur_vals) / len(cur_vals)
        if abs(v - mean_cur) <= snap_tol * 1.5 and (v - cur_vals[0]) <= max_span:
            cur.append(int(pos))
            cur_vals.append(v)
        else:
            clusters.append(cur)
            cur = [int(pos)]
            cur_vals = [v]
    clusters.append(cur)

    result: list[tuple[float, list[int]]] = []
    for cl in clusters:
        offset = float(np.mean([values[p] for p in cl]))
        member_ids = [indices[p] for p in cl]
        result.append((offset, member_ids))
    return result


@dataclass
class _CandidateSystem:
    angle_deg: float
    e_u: np.ndarray
    e_v: np.ndarray
    u_clusters: list[tuple[float, list[int]]]
    v_clusters: list[tuple[float, list[int]]]
    col_to_u: dict[int, int]
    col_to_v: dict[int, int]


def _build_candidate_system(pts: np.ndarray, angle_deg: float, snap_tol: float) -> _CandidateSystem:
    e_u, e_v = _basis(angle_deg)
    all_idx = list(range(len(pts)))
    u_vals = pts @ e_u
    v_vals = pts @ e_v
    u_clusters = _cluster_1d(u_vals, all_idx, snap_tol)
    v_clusters = _cluster_1d(v_vals, all_idx, snap_tol)
    col_to_u: dict[int, int] = {}
    for cid, (_, members) in enumerate(u_clusters):
        for m in members:
            col_to_u[m] = cid
    col_to_v: dict[int, int] = {}
    for cid, (_, members) in enumerate(v_clusters):
        for m in members:
            col_to_v[m] = cid
    return _CandidateSystem(
        angle_deg=angle_deg,
        e_u=e_u,
        e_v=e_v,
        u_clusters=u_clusters,
        v_clusters=v_clusters,
        col_to_u=col_to_u,
        col_to_v=col_to_v,
    )


def infer_structural_grids(
    columns: Sequence[Point2D] | np.ndarray,
    *,
    column_ids: Sequence[str] | None = None,
    boundary_edges: Sequence[tuple[Point2D, Point2D]] | None = None,
    snap_tol: float = 0.08,
    min_columns_per_line: int = 2,
    overhang_m: float = 1.5,
    max_systems: int = 4,
) -> InferredGridResult:
    """Automatically infer orthogonal, skewed, and multi-wing structural grid systems.

    Parameters
    ----------
    columns:
        ``(N, 2)`` coordinates of column centers in local meters.
    column_ids:
        Optional identifiers for each column (defaults to ``C1, C2, ...``).
    boundary_edges:
        Optional local site boundary edges ``[((x1, y1), (x2, y2)), ...]`` to boost
        building-aligned orientations.
    snap_tol:
        Collinearity clustering tolerance in meters (default ``0.08`` m = 80 mm).
    min_columns_per_line:
        Minimum number of assigned columns required for a valid grid line (default ``2``).
    overhang_m:
        Extension beyond the outermost assigned columns on each grid line (default ``1.5`` m).
    max_systems:
        Maximum number of distinct grid systems to infer (default ``4``).
    """
    pts = np.asarray(columns, dtype=np.float64)
    if pts.size == 0:
        return InferredGridResult()
    if pts.ndim != 2 or pts.shape[1] != 2:
        raise ValueError("columns must be an array-like of shape (N, 2).")

    n = len(pts)
    ids = list(column_ids) if column_ids is not None else [f"C{i + 1}" for i in range(n)]
    if len(ids) != n:
        raise ValueError("column_ids length must match columns length.")
    if n < min_columns_per_line:
        return InferredGridResult(unassigned_columns=ids)

    # 1. Dominant orientation detection via local neighbor graph + boundary hints
    edges, adj = _build_local_neighbor_edges(pts, k_neighbors=6)
    angles = _detect_dominant_orientations(pts, edges, boundary_edges, max_systems=max_systems)

    # 2. Build candidate systems via 1D projection & clustering
    candidates = [_build_candidate_system(pts, ang, snap_tol) for ang in angles]

    # 3. Multi-wing overlap resolution: assign each column to highest-scoring system
    #    based on 2D intersection support & local neighbor alignment
    col_assignment: dict[int, int] = {}
    for i in range(n):
        best_sys = -1
        best_score = 0.0
        for s_idx, cand in enumerate(candidates):
            u_cid = cand.col_to_u[i]
            v_cid = cand.col_to_v[i]
            u_members = set(cand.u_clusters[u_cid][1])
            v_members = set(cand.v_clusters[v_cid][1])
            u_valid = len(u_members) >= min_columns_per_line
            v_valid = len(v_members) >= min_columns_per_line
            if not (u_valid or v_valid):
                continue

            # Inverse-distance weighted local neighbor support so closer orthogonal bays
            # strictly outscore longer diagonal alignments (e.g. 5m vs 7.07m on a 45° square grid)
            local_u_w = sum(
                1.0 / (0.5 + float(np.linalg.norm(pts[i] - pts[nb])))
                for nb in adj[i]
                if nb in u_members
            )
            local_v_w = sum(
                1.0 / (0.5 + float(np.linalg.norm(pts[i] - pts[nb])))
                for nb in adj[i]
                if nb in v_members
            )
            u_off = cand.u_clusters[u_cid][0]
            v_off = cand.v_clusters[v_cid][0]
            snapped = u_off * cand.e_u + v_off * cand.e_v
            dist = float(np.linalg.norm(pts[i] - snapped))

            # Strong reward for local 2D intersection (neighbors along BOTH U and V)
            both_local = 12.0 if (local_u_w > 0.0 and local_v_w > 0.0) else 0.0
            both_valid = 6.0 if (u_valid and v_valid) else 0.0
            score = (
                both_local
                + both_valid
                + 15.0 * (local_u_w + local_v_w)
                + 0.25 * (len(u_members) + len(v_members))
                - 4.0 * dist
                - 0.05 * s_idx  # tiny tie-break toward stronger orientation peak
            )
            if score > best_score:
                best_score = score
                best_sys = s_idx
        if best_sys >= 0:
            col_assignment[i] = best_sys

    # Group assigned columns per system, re-cluster strictly on assigned columns, and prune
    sys_columns: dict[int, list[int]] = {}
    for col_i, s_idx in col_assignment.items():
        sys_columns.setdefault(s_idx, []).append(col_i)

    raw_systems: list[tuple[int, float, np.ndarray, np.ndarray, list[tuple[float, list[int]]], list[tuple[float, list[int]]], set[int]]] = []
    assigned_final: set[int] = set()

    for s_idx, member_cols in sys_columns.items():
        if len(member_cols) < min_columns_per_line:
            continue
        cand = candidates[s_idx]
        sub_pts = pts[member_cols]
        u_vals = sub_pts @ cand.e_u
        v_vals = sub_pts @ cand.e_v
        u_cl = [(off, m) for off, m in _cluster_1d(u_vals, member_cols, snap_tol) if len(m) >= min_columns_per_line]
        v_cl = [(off, m) for off, m in _cluster_1d(v_vals, member_cols, snap_tol) if len(m) >= min_columns_per_line]
        if not u_cl and not v_cl:
            continue
        surviving_cols: set[int] = set()
        for _, m in u_cl:
            surviving_cols.update(m)
        for _, m in v_cl:
            surviving_cols.update(m)
        if len(surviving_cols) < min_columns_per_line:
            continue
        assigned_final.update(surviving_cols)
        raw_systems.append((len(surviving_cols), cand.angle_deg, cand.e_u, cand.e_v, u_cl, v_cl, surviving_cols))

    # Rescue pass: if any column was orphaned by pruning (e.g. initially assigned to a
    # pruned line of another wing), attach it to a surviving system's line(s) within tolerance.
    rescue_tol = snap_tol * 1.5
    for i in range(n):
        if i in assigned_final:
            continue
        best_rescue: tuple[int, float, int, int | None, int | None] | None = None
        for r_idx, (_, _, e_u, e_v, u_cl, v_cl, _) in enumerate(raw_systems):
            u_val = float(pts[i] @ e_u)
            v_val = float(pts[i] @ e_v)
            u_match: tuple[int, float] | None = None
            for ui, (u_off, _) in enumerate(u_cl):
                du = abs(u_val - u_off)
                if du <= rescue_tol and (u_match is None or du < u_match[1]):
                    u_match = (ui, du)
            v_match: tuple[int, float] | None = None
            for vi, (v_off, _) in enumerate(v_cl):
                dv = abs(v_val - v_off)
                if dv <= rescue_tol and (v_match is None or dv < v_match[1]):
                    v_match = (vi, dv)
            if u_match is None and v_match is None:
                continue
            matches = (1 if u_match is not None else 0) + (1 if v_match is not None else 0)
            err = (u_match[1] if u_match is not None else 0.0) + (v_match[1] if v_match is not None else 0.0)
            cand_key = (matches, -err, -r_idx)
            if best_rescue is None or cand_key > (best_rescue[0], -best_rescue[1], -best_rescue[2]):
                best_rescue = (
                    matches,
                    err,
                    r_idx,
                    u_match[0] if u_match is not None else None,
                    v_match[0] if v_match is not None else None,
                )
        if best_rescue is not None:
            _, _, r_idx, ui, vi = best_rescue
            _, angle_deg, e_u, e_v, u_cl, v_cl, surviving_cols = raw_systems[r_idx]
            if ui is not None:
                _, members = u_cl[ui]
                members.append(i)
                u_cl[ui] = (float(np.mean(pts[members] @ e_u)), members)
            if vi is not None:
                _, members = v_cl[vi]
                members.append(i)
                v_cl[vi] = (float(np.mean(pts[members] @ e_v)), members)
            surviving_cols.add(i)
            assigned_final.add(i)
            raw_systems[r_idx] = (len(surviving_cols), angle_deg, e_u, e_v, u_cl, v_cl, surviving_cols)

    # Sort systems: primary = most assigned columns (tie-break closest to 0°)
    raw_systems.sort(key=lambda item: (-item[0], item[1]))

    # 4 & 5. Trim visual extents, assign standard construction labels, and build SnapSuggestions
    systems: list[GridSystem] = []
    snap_suggestions: list[SnapSuggestion] = []

    for rank, (_, angle_deg, e_u, e_v, u_cl, v_cl, surviving_cols) in enumerate(raw_systems):
        system_id = "G1" if rank == 0 else f"S{rank}"
        prefix = "" if rank == 0 else f"S{rank}-"

        # Sort lines along their perpendicular offset
        u_cl_sorted = sorted(u_cl, key=lambda item: item[0])
        v_cl_sorted = sorted(v_cl, key=lambda item: item[0])

        # U-lines (constant u_offset -> run parallel to e_v, labeled 1, 2, 3...)
        u_lines: list[GridLine] = []
        col_u_info: dict[int, tuple[float, str]] = {}
        u_line_angle = (angle_deg + 90.0) % 180.0
        for idx_u, (u_off, members) in enumerate(u_cl_sorted):
            label = f"{prefix}{idx_u + 1}"
            v_projs = pts[members] @ e_v
            v_min = float(np.min(v_projs)) - overhang_m
            v_max = float(np.max(v_projs)) + overhang_m
            start_pt = u_off * e_u + v_min * e_v
            end_pt = u_off * e_u + v_max * e_v
            sorted_members = sorted(members, key=lambda m: float(pts[m] @ e_v))
            u_lines.append(
                GridLine(
                    id=f"{system_id}-U{idx_u + 1}",
                    label=label,
                    angle_deg=u_line_angle,
                    offset=u_off,
                    start_pt=(float(start_pt[0]), float(start_pt[1])),
                    end_pt=(float(end_pt[0]), float(end_pt[1])),
                    column_ids=[ids[m] for m in sorted_members],
                )
            )
            for m in members:
                col_u_info[m] = (u_off, label)

        # V-lines (constant v_offset -> run parallel to e_u, labeled A, B, C...)
        v_lines: list[GridLine] = []
        col_v_info: dict[int, tuple[float, str]] = {}
        v_line_angle = angle_deg % 180.0
        for idx_v, (v_off, members) in enumerate(v_cl_sorted):
            label = f"{prefix}{_alpha_label(idx_v)}"
            u_projs = pts[members] @ e_u
            u_min = float(np.min(u_projs)) - overhang_m
            u_max = float(np.max(u_projs)) + overhang_m
            start_pt = u_min * e_u + v_off * e_v
            end_pt = u_max * e_u + v_off * e_v
            sorted_members = sorted(members, key=lambda m: float(pts[m] @ e_u))
            v_lines.append(
                GridLine(
                    id=f"{system_id}-V{idx_v + 1}",
                    label=label,
                    angle_deg=v_line_angle,
                    offset=v_off,
                    start_pt=(float(start_pt[0]), float(start_pt[1])),
                    end_pt=(float(end_pt[0]), float(end_pt[1])),
                    column_ids=[ids[m] for m in sorted_members],
                )
            )
            for m in members:
                col_v_info[m] = (v_off, label)

        # System origin: intersection of first U-line and first V-line (or min projection)
        u0 = u_cl_sorted[0][0] if u_cl_sorted else float(np.min(pts[list(surviving_cols)] @ e_u))
        v0 = v_cl_sorted[0][0] if v_cl_sorted else float(np.min(pts[list(surviving_cols)] @ e_v))
        origin_vec = u0 * e_u + v0 * e_v

        systems.append(
            GridSystem(
                system_id=system_id,
                origin=(float(origin_vec[0]), float(origin_vec[1])),
                rotation_deg=round(angle_deg, 4),
                u_lines=u_lines,
                v_lines=v_lines,
            )
        )

        # Micro-snapping suggestions for columns on 2D intersections
        for m in sorted(surviving_cols):
            if m in col_u_info and m in col_v_info:
                u_off, u_lbl = col_u_info[m]
                v_off, v_lbl = col_v_info[m]
                snapped_vec = u_off * e_u + v_off * e_v
                dx = float(snapped_vec[0] - pts[m, 0])
                dy = float(snapped_vec[1] - pts[m, 1])
                dist = math.hypot(dx, dy)
                if 1e-6 < dist <= snap_tol * 2.0:
                    snap_suggestions.append(
                        SnapSuggestion(
                            column_id=ids[m],
                            original_xy=(float(pts[m, 0]), float(pts[m, 1])),
                            snapped_xy=(float(snapped_vec[0]), float(snapped_vec[1])),
                            delta_m=(dx, dy),
                            distance_m=dist,
                            system_id=system_id,
                            u_label=u_lbl,
                            v_label=v_lbl,
                        )
                    )

    unassigned = [ids[i] for i in range(n) if i not in assigned_final]
    return InferredGridResult(
        systems=systems,
        unassigned_columns=unassigned,
        snap_suggestions=snap_suggestions,
    )
