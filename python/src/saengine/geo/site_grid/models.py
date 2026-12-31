"""Data models for geolocated site-to-local transforms and automated structural grid inference."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from typing import Any, Literal

Point2D = tuple[float, float]
LatLon = tuple[float, float]


@dataclass(frozen=True)
class SiteBoundaryTransform:
    """Result of transforming a WGS84 site boundary polygon into a local Cartesian canvas."""

    origin_lat_lon: LatLon
    true_north_angle_deg: float
    local_polygon_m: list[Point2D]
    boundary_edge_angles_deg: list[float]
    area_m2: float
    perimeter_m: float
    bbox_m: tuple[float, float, float, float]

    def to_dict(self) -> dict[str, Any]:
        return {
            "origin_lat_lon": list(self.origin_lat_lon),
            "true_north_angle_deg": round(self.true_north_angle_deg, 6),
            "local_polygon_m": [[round(x, 6), round(y, 6)] for x, y in self.local_polygon_m],
            "boundary_edge_angles_deg": [round(a, 4) for a in self.boundary_edge_angles_deg],
            "area_m2": round(self.area_m2, 4),
            "perimeter_m": round(self.perimeter_m, 4),
            "bbox_m": [round(v, 6) for v in self.bbox_m],
        }

    def to_json(self, indent: int = 2) -> str:
        return json.dumps(self.to_dict(), indent=indent)


@dataclass(frozen=True)
class GridLine:
    """A single inferred structural grid line trimmed to its assigned columns plus overhang."""

    id: str
    label: str
    angle_deg: float
    offset: float
    start_pt: Point2D
    end_pt: Point2D
    column_ids: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "label": self.label,
            "angle_deg": round(self.angle_deg, 4),
            "offset": round(self.offset, 6),
            "start_pt": [round(self.start_pt[0], 6), round(self.start_pt[1], 6)],
            "end_pt": [round(self.end_pt[0], 6), round(self.end_pt[1], 6)],
            "column_ids": list(self.column_ids),
        }


@dataclass(frozen=True)
class GridSystem:
    """An orthogonal pair of U/V grid line families sharing a common origin and rotation."""

    system_id: str
    origin: Point2D
    rotation_deg: float
    u_lines: list[GridLine] = field(default_factory=list)
    v_lines: list[GridLine] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "system_id": self.system_id,
            "origin": [round(self.origin[0], 6), round(self.origin[1], 6)],
            "rotation_deg": round(self.rotation_deg, 4),
            "u_lines": [line.to_dict() for line in self.u_lines],
            "v_lines": [line.to_dict() for line in self.v_lines],
        }


@dataclass(frozen=True)
class SnapSuggestion:
    """Non-destructive micro-snap recommendation to eliminate solver eccentricity."""

    column_id: str
    original_xy: Point2D
    snapped_xy: Point2D
    delta_m: Point2D
    distance_m: float = 0.0
    system_id: str = ""
    u_label: str = ""
    v_label: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "column_id": self.column_id,
            "original_xy": [round(self.original_xy[0], 6), round(self.original_xy[1], 6)],
            "snapped_xy": [round(self.snapped_xy[0], 6), round(self.snapped_xy[1], 6)],
            "delta_m": [round(self.delta_m[0], 6), round(self.delta_m[1], 6)],
            "distance_m": round(self.distance_m, 6),
            "system_id": self.system_id,
            "u_label": self.u_label,
            "v_label": self.v_label,
        }


@dataclass(frozen=True)
class InferredGridResult:
    """Complete output of automated structural grid inference, ready for CAD or ETABS export."""

    systems: list[GridSystem] = field(default_factory=list)
    unassigned_columns: list[str] = field(default_factory=list)
    snap_suggestions: list[SnapSuggestion] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "systems": [sys.to_dict() for sys in self.systems],
            "unassigned_columns": list(self.unassigned_columns),
            "snap_suggestions": [snap.to_dict() for snap in self.snap_suggestions],
        }

    def to_json(self, indent: int = 2) -> str:
        return json.dumps(self.to_dict(), indent=indent)


OriginMode = Literal["bottom_left", "centroid", "first_vertex"]
