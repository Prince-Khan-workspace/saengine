"""Unit tests for geolocated site-to-local transform and automated structural grid inference."""

from __future__ import annotations

import json
import math

import numpy as np
import pytest

from saengine.geo.site_grid import GeolocatedSiteCanvas, infer_structural_grids


# ─────────────────────────── Geolocation Transform Tests ───────────────────────────


def test_wgs84_to_local_roundtrip_and_soil_json() -> None:
    # ~40m x 30m plot in Dhaka stored in SAEngine soil.json [lon, lat] order
    soil_json = {
        "site": {
            "lat": 23.8000,
            "lon": 90.4000,
            "rotation": 15.0,
            "boundary": [
                [90.4000, 23.8000],
                [90.4004, 23.8000],
                [90.4004, 23.8003],
                [90.4000, 23.8003],
            ],
        }
    }
    canvas = GeolocatedSiteCanvas.from_soil_json(soil_json, origin_mode="bottom_left")

    # Local origin is anchored at (0, 0) bottom-left
    assert canvas.metadata.bbox_m[0] == pytest.approx(0.0, abs=1e-9)
    assert canvas.metadata.bbox_m[1] == pytest.approx(0.0, abs=1e-9)
    assert canvas.metadata.area_m2 > 1000.0
    assert len(canvas.boundary_edge_angles_deg) >= 1

    # Round-trip local <-> WGS84 is sub-millimeter accurate
    for x, y in canvas.local_polygon_m:
        lat, lon = canvas.local_to_wgs84(x, y)
        rx, ry = canvas.wgs84_to_local(lat, lon)
        assert rx == pytest.approx(x, abs=1e-6)
        assert ry == pytest.approx(y, abs=1e-6)

    # Strict boundary containment & clamping
    cx = float(np.mean([p[0] for p in canvas.local_polygon_m]))
    cy = float(np.mean([p[1] for p in canvas.local_polygon_m]))
    assert canvas.contains_point(cx, cy)
    assert not canvas.contains_point(-10.0, -10.0)
    clamped = canvas.clamp_point_to_boundary(-10.0, -10.0)
    assert canvas.contains_point(clamped[0], clamped[1], tol_m=1e-5)


# ─────────────────────────── Grid Inference Tests ───────────────────────────


def test_orthogonal_rectangular_building() -> None:
    xs = [0.0, 6.0, 12.0, 18.0]
    ys = [0.0, 5.0, 10.0]
    cols = [(x, y) for x in xs for y in ys]

    res = infer_structural_grids(cols, snap_tol=0.08, min_columns_per_line=2, overhang_m=1.5)

    assert len(res.systems) == 1
    assert res.unassigned_columns == []
    assert res.snap_suggestions == []

    sys = res.systems[0]
    assert sys.system_id == "G1"
    assert sys.rotation_deg == pytest.approx(0.0, abs=0.5)
    assert [l.label for l in sys.u_lines] == ["1", "2", "3", "4"]
    assert [l.label for l in sys.v_lines] == ["A", "B", "C"]

    # Check trimmed extents include 1.5m overhang
    first_u = sys.u_lines[0]
    assert first_u.start_pt[1] == pytest.approx(-1.5, abs=1e-4)
    assert first_u.end_pt[1] == pytest.approx(11.5, abs=1e-4)

    # JSON serialization round-trip
    parsed = json.loads(res.to_json())
    assert len(parsed["systems"]) == 1
    assert len(parsed["systems"][0]["u_lines"]) == 4


def test_single_skewed_building_30_deg() -> None:
    angle_deg = 30.0
    rad = math.radians(angle_deg)
    eu = np.array([math.cos(rad), math.sin(rad)])
    ev = np.array([-math.sin(rad), math.cos(rad)])

    cols: list[tuple[float, float]] = []
    # Trapezoidal / skewed 4x3 layout rotated 30°
    for u in [0.0, 5.0, 10.0, 15.0]:
        for v in [0.0, 6.0, 12.0]:
            if u == 15.0 and v == 12.0:
                continue  # trapezoidal corner cut
            p = np.array([10.0, 5.0]) + u * eu + v * ev
            cols.append((float(p[0]), float(p[1])))

    # Provide boundary edges aligned to 30°
    p0 = np.array([8.0, 3.0])
    b_edges = [
        ((float(p0[0]), float(p0[1])), (float((p0 + 20 * eu)[0]), float((p0 + 20 * eu)[1]))),
        ((float(p0[0]), float(p0[1])), (float((p0 + 16 * ev)[0]), float((p0 + 16 * ev)[1]))),
    ]

    res = infer_structural_grids(cols, boundary_edges=b_edges, snap_tol=0.08, min_columns_per_line=2)

    assert len(res.systems) == 1
    assert res.unassigned_columns == []
    sys = res.systems[0]
    assert sys.rotation_deg == pytest.approx(30.0, abs=0.5)
    assert [l.label for l in sys.u_lines] == ["1", "2", "3", "4"]
    assert [l.label for l in sys.v_lines] == ["A", "B", "C"]


def test_multi_wing_building_0_and_45_deg_extent_trimming() -> None:
    cols: list[tuple[float, float]] = []
    col_ids: list[str] = []

    # Main wing (0°): 4 x 3 = 12 columns in x=[0..18], y=[0..10]
    for ix, x in enumerate([0.0, 6.0, 12.0, 18.0]):
        for iy, y in enumerate([0.0, 5.0, 10.0]):
            cols.append((x, y))
            col_ids.append(f"M-{ix}-{iy}")

    # Skewed wing (45°): 3 x 3 = 9 columns anchored at (30, 8)
    rad = math.radians(45.0)
    eu = np.array([math.cos(rad), math.sin(rad)])
    ev = np.array([-math.sin(rad), math.cos(rad)])
    origin_s = np.array([30.0, 8.0])
    for iu, u in enumerate([0.0, 5.0, 10.0]):
        for iv, v in enumerate([0.0, 5.0, 10.0]):
            p = origin_s + u * eu + v * ev
            cols.append((float(p[0]), float(p[1])))
            col_ids.append(f"S-{iu}-{iv}")

    res = infer_structural_grids(cols, column_ids=col_ids, snap_tol=0.08, min_columns_per_line=2, overhang_m=1.5)

    assert len(res.systems) == 2
    assert res.unassigned_columns == []

    primary, secondary = res.systems[0], res.systems[1]
    assert primary.system_id == "G1"
    assert primary.rotation_deg == pytest.approx(0.0, abs=0.75)
    assert [l.label for l in primary.u_lines] == ["1", "2", "3", "4"]
    assert [l.label for l in primary.v_lines] == ["A", "B", "C"]

    assert secondary.system_id == "S1"
    assert secondary.rotation_deg == pytest.approx(45.0, abs=0.75)
    assert [l.label for l in secondary.u_lines] == ["S1-1", "S1-2", "S1-3"]
    assert [l.label for l in secondary.v_lines] == ["S1-A", "S1-B", "S1-C"]

    # Verify NO cross-wing contamination and proper extent trimming:
    # Primary V-lines must stop at x <= 18 + 1.5 = 19.5 (never cutting into skewed wing at x >= 22)
    for line in primary.v_lines:
        assert all(cid.startswith("M-") for cid in line.column_ids)
        assert max(line.start_pt[0], line.end_pt[0]) == pytest.approx(19.5, abs=0.05)

    # Secondary lines must contain ONLY skewed wing columns and stay strictly outside main wing x <= 18
    for line in secondary.u_lines + secondary.v_lines:
        assert all(cid.startswith("S-") for cid in line.column_ids)
        assert min(line.start_pt[0], line.end_pt[0]) > 20.0


def test_noisy_column_input_jitter_and_snap_suggestions() -> None:
    rng = np.random.default_rng(42)
    true_cols: list[tuple[float, float]] = []
    noisy_cols: list[tuple[float, float]] = []
    col_ids: list[str] = []

    for ix, x in enumerate([0.0, 6.0, 12.0, 18.0]):
        for iy, y in enumerate([0.0, 5.5, 11.0]):
            true_cols.append((x, y))
            # ±25 mm uniform jitter on each axis
            jx = float(rng.uniform(-0.025, 0.025))
            jy = float(rng.uniform(-0.025, 0.025))
            noisy_cols.append((x + jx, y + jy))
            col_ids.append(f"C-{ix + 1}-{iy + 1}")

    res = infer_structural_grids(noisy_cols, column_ids=col_ids, snap_tol=0.08, min_columns_per_line=2)

    assert len(res.systems) == 1
    assert res.unassigned_columns == []
    sys = res.systems[0]
    assert len(sys.u_lines) == 4
    assert len(sys.v_lines) == 3

    # Every jittered column should receive an accurate non-destructive SnapSuggestion
    assert len(res.snap_suggestions) == len(noisy_cols)
    for snap in res.snap_suggestions:
        # Delta must equal snapped - original and be within reasonable jitter bound (< 60mm)
        assert snap.delta_m[0] == pytest.approx(snap.snapped_xy[0] - snap.original_xy[0], abs=1e-6)
        assert snap.delta_m[1] == pytest.approx(snap.snapped_xy[1] - snap.original_xy[1], abs=1e-6)
        assert 0.0 < snap.distance_m <= 0.06
