"""Minimal end-to-end example: Geolocated Soil site boundary -> Local (0,0) canvas -> Multi-wing grid inference."""

from __future__ import annotations

import math

import numpy as np

from saengine.geo.site_grid import GeolocatedSiteCanvas, infer_structural_grids


def main() -> None:
    # 1. Synthetic Dhaka-area site boundary polygon (WGS84 lat, lon) as defined in 01 Soil Report
    soil_json = {
        "site": {
            "lat": 23.7937,
            "lon": 90.4066,
            "rotation": 0.0,
            # GeoJSON [lon, lat] order matching SAEngine's 01 Soil Report/soil.json
            "boundary": [
                [90.40660, 23.79370],
                [90.40710, 23.79370],
                [90.40725, 23.79400],
                [90.40700, 23.79425],
                [90.40660, 23.79410],
            ],
        }
    }

    canvas = GeolocatedSiteCanvas.from_soil_json(soil_json, origin_mode="bottom_left")
    print("=== Local Site Boundary Metadata ===")
    print(f"Origin (lat, lon): {canvas.origin_lat_lon}")
    print(f"Area: {canvas.metadata.area_m2:.1f} m² | Perimeter: {canvas.metadata.perimeter_m:.1f} m")
    print(f"Boundary edge angles (mod 90°): {[round(a, 2) for a in canvas.boundary_edge_angles_deg]}")

    # 2. Synthetic multi-wing column layout inside the local site boundary:
    #    - Main Wing (0°): 4x3 orthogonal grid (6m x 5m bays)
    #    - Skewed Wing (45°): 3x3 grid rotated 45°, offset to the east
    cols: list[tuple[float, float]] = []
    col_ids: list[str] = []

    # Main wing (0°)
    for ix, x in enumerate([4.0, 10.0, 16.0, 22.0]):
        for iy, y in enumerate([4.0, 9.0, 14.0]):
            cols.append((x, y))
            col_ids.append(f"M-{ix + 1}{chr(65 + iy)}")

    # Skewed wing (45°)
    ang = math.radians(45.0)
    origin_s = np.array([32.0, 14.0])
    eu = np.array([math.cos(ang), math.sin(ang)])
    ev = np.array([-math.sin(ang), math.cos(ang)])
    for iu, u in enumerate([0.0, 5.5, 11.0]):
        for iv, v in enumerate([0.0, 5.0, 10.0]):
            p = origin_s + u * eu + v * ev
            cols.append((float(p[0]), float(p[1])))
            col_ids.append(f"W-{iu + 1}{chr(65 + iv)}")

    # 3. Infer structural grid systems
    result = infer_structural_grids(
        cols,
        column_ids=col_ids,
        boundary_edges=canvas.boundary_edges,
        snap_tol=0.08,
        min_columns_per_line=2,
        overhang_m=1.5,
    )

    print(f"\n=== Inferred {len(result.systems)} Grid System(s) ===")
    for sys in result.systems:
        u_labels = [l.label for l in sys.u_lines]
        v_labels = [l.label for l in sys.v_lines]
        print(f"  {sys.system_id}: rotation={sys.rotation_deg:.2f}°, U={u_labels}, V={v_labels}")
    print(f"Unassigned columns: {result.unassigned_columns}")
    print(f"Snap suggestions: {len(result.snap_suggestions)}")

    print("\n=== JSON Output ===")
    print(result.to_json())


if __name__ == "__main__":
    main()
