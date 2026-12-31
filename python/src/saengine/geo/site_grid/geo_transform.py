"""WGS84 geolocation-to-local Cartesian site boundary transform and strict boundary utilities.

Converts a WGS84 ``(lat, lon)`` site boundary polygon (such as the plot boundary defined in
SAEngine's ``01 Soil Report/soil.json``) into a clean local 2D Cartesian coordinate system in
meters anchored at ``(0, 0)``, with exact inverse transforms, boundary edge orientation hints,
strict point-in-polygon clamping, and edge-parallel snapping.
"""

from __future__ import annotations

import math
from typing import Any, Sequence

import numpy as np

from .models import LatLon, OriginMode, Point2D, SiteBoundaryTransform

# WGS84 ellipsoid constants
_WGS84_A = 6378137.0
_WGS84_F = 1.0 / 298.257223563
_WGS84_E2 = 2.0 * _WGS84_F - _WGS84_F * _WGS84_F


def _meters_per_deg(lat_deg: float) -> tuple[float, float]:
    """Return ``(meters_per_deg_lat, meters_per_deg_lon)`` on the WGS84 ellipsoid."""
    phi = math.radians(lat_deg)
    sin_phi = math.sin(phi)
    cos_phi = math.cos(phi)
    denom = 1.0 - _WGS84_E2 * sin_phi * sin_phi
    m_radius = _WGS84_A * (1.0 - _WGS84_E2) / (denom**1.5)
    n_radius = _WGS84_A / math.sqrt(denom)
    rad = math.pi / 180.0
    return m_radius * rad, n_radius * cos_phi * rad


def _clean_open_ring(points: Sequence[Sequence[float]]) -> list[tuple[float, float]]:
    """Strip duplicate closing vertex and validate at least 3 vertices."""
    ring = [(float(p[0]), float(p[1])) for p in points]
    if len(ring) >= 2 and math.hypot(ring[0][0] - ring[-1][0], ring[0][1] - ring[-1][1]) < 1e-12:
        ring = ring[:-1]
    if len(ring) < 3:
        raise ValueError("Site boundary polygon must contain at least 3 distinct vertices.")
    return ring


def _polygon_area_perimeter(poly: Sequence[Point2D]) -> tuple[float, float]:
    pts = np.asarray(poly, dtype=np.float64)
    nxt = np.roll(pts, -1, axis=0)
    area = 0.5 * abs(float(np.sum(pts[:, 0] * nxt[:, 1] - nxt[:, 0] * pts[:, 1])))
    diffs = nxt - pts
    perimeter = float(np.sum(np.hypot(diffs[:, 0], diffs[:, 1])))
    return area, perimeter


def extract_boundary_edges(local_polygon_m: Sequence[Point2D]) -> list[tuple[Point2D, Point2D]]:
    """Return closed list of ``((x1, y1), (x2, y2))`` boundary edges in local meters."""
    n = len(local_polygon_m)
    return [(local_polygon_m[i], local_polygon_m[(i + 1) % n]) for i in range(n)]


def extract_boundary_edge_angles_deg(local_polygon_m: Sequence[Point2D]) -> list[float]:
    """Return unique dominant boundary edge angles folded to ``[0, 90)`` degrees, longest first."""
    edges = extract_boundary_edges(local_polygon_m)
    weighted: list[tuple[float, float]] = []
    for (x1, y1), (x2, y2) in edges:
        dx, dy = x2 - x1, y2 - y1
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        angle = math.degrees(math.atan2(dy, dx)) % 90.0
        if angle >= 89.999:
            angle = 0.0
        weighted.append((angle, length))
    # Sort longest edges first and deduplicate within 0.5°
    weighted.sort(key=lambda item: item[1], reverse=True)
    unique: list[float] = []
    for angle, _ in weighted:
        if all(min(abs(angle - u), 90.0 - abs(angle - u)) > 0.5 for u in unique):
            unique.append(angle)
    return unique


class GeolocatedSiteCanvas:
    """Geolocated WGS84 <-> Local Cartesian ``(0, 0)`` canvas with strict site boundary rules.

    Parameters
    ----------
    boundary_lat_lon:
        Site boundary vertices as ``(lat, lon)`` in WGS84 degrees.
    origin_mode:
        Where to anchor local ``(0, 0)``: ``"bottom_left"`` (default, keeps coordinates positive),
        ``"centroid"``, or ``"first_vertex"``.
    true_north_angle_deg:
        Clockwise rotation of the local ``+Y`` axis from true North in degrees (matches SAEngine's
        ``site.rotation``). ``0.0`` means ``+Y`` is true North and ``+X`` is true East.
    """

    def __init__(
        self,
        boundary_lat_lon: Sequence[LatLon],
        *,
        origin_mode: OriginMode = "bottom_left",
        true_north_angle_deg: float = 0.0,
    ) -> None:
        ring = _clean_open_ring(boundary_lat_lon)
        self.true_north_angle_deg = float(true_north_angle_deg)
        self._rad = math.radians(self.true_north_angle_deg)
        self._cos = math.cos(self._rad)
        self._sin = math.sin(self._rad)

        # Preliminary tangent-plane projection around polygon mean lat/lon
        mean_lat = float(np.mean([p[0] for p in ring]))
        mean_lon = float(np.mean([p[1] for p in ring]))
        self._ref_lat = mean_lat
        self._ref_lon = mean_lon
        self._m_per_lat, self._m_per_lon = _meters_per_deg(mean_lat)

        raw_local = [self._raw_wgs84_to_rot(lat, lon) for lat, lon in ring]
        xs = [p[0] for p in raw_local]
        ys = [p[1] for p in raw_local]

        if origin_mode == "centroid":
            ox = float(np.mean(xs))
            oy = float(np.mean(ys))
        elif origin_mode == "first_vertex":
            ox, oy = raw_local[0]
        else:  # bottom_left
            ox = float(min(xs))
            oy = float(min(ys))

        self._offset_x = ox
        self._offset_y = oy
        self.origin_lat_lon: LatLon = self.local_to_wgs84(0.0, 0.0)
        self.local_polygon_m: list[Point2D] = [(x - ox, y - oy) for x, y in raw_local]
        self.boundary_edges: list[tuple[Point2D, Point2D]] = extract_boundary_edges(self.local_polygon_m)
        self.boundary_edge_angles_deg: list[float] = extract_boundary_edge_angles_deg(self.local_polygon_m)

        area, perimeter = _polygon_area_perimeter(self.local_polygon_m)
        lxs = [p[0] for p in self.local_polygon_m]
        lys = [p[1] for p in self.local_polygon_m]
        self.metadata = SiteBoundaryTransform(
            origin_lat_lon=self.origin_lat_lon,
            true_north_angle_deg=self.true_north_angle_deg,
            local_polygon_m=list(self.local_polygon_m),
            boundary_edge_angles_deg=list(self.boundary_edge_angles_deg),
            area_m2=area,
            perimeter_m=perimeter,
            bbox_m=(min(lxs), min(lys), max(lxs), max(lys)),
        )

    @classmethod
    def from_soil_json(
        cls,
        soil_data: dict[str, Any],
        *,
        origin_mode: OriginMode = "bottom_left",
    ) -> GeolocatedSiteCanvas:
        """Build a canvas directly from SAEngine's ``01 Soil Report/soil.json`` payload.

        SAEngine stores ``site.boundary`` as GeoJSON-order ``[[lon, lat], ...]`` pairs alongside
        ``site.rotation`` (degrees clockwise from true north).
        """
        site = soil_data.get("site") if isinstance(soil_data, dict) else None
        if not isinstance(site, dict):
            raise ValueError("soil.json does not contain a valid 'site' object.")
        raw_boundary = site.get("boundary")
        if not isinstance(raw_boundary, list) or len(raw_boundary) < 3:
            raise ValueError("soil.json 'site.boundary' must have at least 3 [lon, lat] vertices.")
        # soil.json uses [lon, lat]; convert to (lat, lon)
        lat_lon_ring: list[LatLon] = [(float(pt[1]), float(pt[0])) for pt in raw_boundary]
        rotation = float(site.get("rotation") or 0.0)
        return cls(lat_lon_ring, origin_mode=origin_mode, true_north_angle_deg=rotation)

    def _raw_wgs84_to_rot(self, lat: float, lon: float) -> Point2D:
        east = (lon - self._ref_lon) * self._m_per_lon
        north = (lat - self._ref_lat) * self._m_per_lat
        # +Y rotated clockwise by true_north_angle_deg from true North:
        # x =  east * cos(a) - north * sin(a)
        # y =  east * sin(a) + north * cos(a)
        x = east * self._cos - north * self._sin
        y = east * self._sin + north * self._cos
        return (x, y)

    def wgs84_to_local(self, lat: float, lon: float) -> Point2D:
        """Transform a WGS84 ``(lat, lon)`` coordinate into local Cartesian ``(x, y)`` meters."""
        rx, ry = self._raw_wgs84_to_rot(lat, lon)
        return (rx - self._offset_x, ry - self._offset_y)

    def local_to_wgs84(self, x: float, y: float) -> LatLon:
        """Transform a local Cartesian ``(x, y)`` meter coordinate back to WGS84 ``(lat, lon)``."""
        rx = x + self._offset_x
        ry = y + self._offset_y
        east = rx * self._cos + ry * self._sin
        north = -rx * self._sin + ry * self._cos
        lat = self._ref_lat + north / self._m_per_lat
        lon = self._ref_lon + east / self._m_per_lon
        return (lat, lon)

    def contains_point(self, x: float, y: float, tol_m: float = 1e-6) -> bool:
        """Return ``True`` if ``(x, y)`` lies strictly inside or on the site boundary polygon."""
        for (x1, y1), (x2, y2) in self.boundary_edges:
            if _point_segment_distance(x, y, x1, y1, x2, y2) <= tol_m:
                return True
        inside = False
        for (x1, y1), (x2, y2) in self.boundary_edges:
            if (y1 > y) != (y2 > y):
                x_int = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
                if x < x_int:
                    inside = not inside
        return inside

    def clamp_point_to_boundary(self, x: float, y: float) -> Point2D:
        """Enforce the strict site boundary by clamping outside points onto the nearest edge."""
        if self.contains_point(x, y):
            return (float(x), float(y))
        best_pt: Point2D = (float(x), float(y))
        best_d = float("inf")
        for (x1, y1), (x2, y2) in self.boundary_edges:
            px, py = _closest_point_on_segment(x, y, x1, y1, x2, y2)
            d = math.hypot(x - px, y - py)
            if d < best_d:
                best_d = d
                best_pt = (px, py)
        return best_pt

    def edge_parallel_snap(self, x: float, y: float, tol_m: float = 0.25) -> tuple[Point2D, float | None]:
        """Snap ``(x, y)`` onto the nearest boundary edge if within ``tol_m``, returning edge angle."""
        best_pt: Point2D = (float(x), float(y))
        best_angle: float | None = None
        best_d = tol_m
        for (x1, y1), (x2, y2) in self.boundary_edges:
            px, py = _closest_point_on_segment(x, y, x1, y1, x2, y2)
            d = math.hypot(x - px, y - py)
            if d <= best_d:
                best_d = d
                best_pt = (px, py)
                best_angle = math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180.0
        return best_pt, best_angle


def _closest_point_on_segment(
    px: float, py: float, x1: float, y1: float, x2: float, y2: float
) -> Point2D:
    dx, dy = x2 - x1, y2 - y1
    len2 = dx * dx + dy * dy
    if len2 < 1e-18:
        return (x1, y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / len2))
    return (x1 + t * dx, y1 + t * dy)


def _point_segment_distance(
    px: float, py: float, x1: float, y1: float, x2: float, y2: float
) -> float:
    cx, cy = _closest_point_on_segment(px, py, x1, y1, x2, y2)
    return math.hypot(px - cx, py - cy)
