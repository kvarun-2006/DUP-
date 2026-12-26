"""Mandi geocoding + farm-to-mandi distance estimation.

Coordinates come only from real geocoder responses (Nominatim) and are
cached in Supabase (``mandi_geo_cache``). Distances come from real road
routing (OSRM); when routing is unavailable a clearly labelled Haversine
x factor straight-line estimate is returned instead. Nothing here ever
fabricates coordinates: unresolved markets simply return no coordinates.
"""

import logging
from typing import Any, Dict, List, Optional
from datetime import datetime, timedelta, timezone

import httpx

from app.core.config import settings
from app.database.session import get_supabase_client
from app.services.incident_service import haversine_distance_km

logger = logging.getLogger(__name__)

_GEO_CACHE_TABLE = "mandi_geo_cache"
_NULL_PLACEHOLDER = ""
_GEO_UA = "DharVani-Mandi/1.0 (agri advisory platform)"

# In-memory cache of resolved market coordinates (per process).
_MEM_CACHE: Dict[tuple, Optional[Dict[str, Any]]] = {}


def _valid_coords(lat: Any, lon: Any) -> bool:
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except (TypeError, ValueError):
        return False
    return -90.0 <= lat_f <= 90.0 and -180.0 <= lon_f <= 180.0


class MandiGeoService:
    """Resolves mandi coordinates and estimates farm -> mandi distances."""

    # ------------------------------------------------------------------ #
    # Coordinate resolution (geocode -> Supabase cache -> memory cache)
    # ------------------------------------------------------------------ #

    async def get_market_coordinates(
        self,
        market: str,
        state: Optional[str] = None,
        district: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """Real geocoded coordinates for a mandi, or None when unresolvable."""
        name = (market or "").strip()
        if not name:
            return None
        st = (state or "").strip() or _NULL_PLACEHOLDER
        di = (district or "").strip() or _NULL_PLACEHOLDER
        key = (name.lower(), st.lower(), di.lower())

        if key in _MEM_CACHE:
            return _MEM_CACHE[key]

        cached = self._cache_read(name, st, di)
        if cached:
            _MEM_CACHE[key] = cached
            return cached

        resolved = await self._geocode(name, st, di)
        if resolved:
            self._cache_write(resolved)
        # Cache negative results in memory too so a failed lookup is not
        # retried on every request within the process lifetime.
        _MEM_CACHE[key] = resolved
        return resolved

    async def _geocode(
        self, market: str, state: str, district: str
    ) -> Optional[Dict[str, Any]]:
        api_base = (getattr(settings, "MANDI_GEOCODE_BASE_URL", "") or "").strip()
        if not api_base:
            return None
        parts = [market]
        if district and district != _NULL_PLACEHOLDER:
            parts.append(district)
        if state and state != _NULL_PLACEHOLDER:
            parts.append(state)
        parts.append("India")
        query = ", ".join(parts)
        params = {"q": query, "format": "json", "limit": 1, "countrycodes": "in"}
        headers = {"User-Agent": _GEO_UA, "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(f"{api_base}/search", params=params, headers=headers)
            if resp.status_code != 200:
                logger.warning(f"[MandiGeo] geocode HTTP {resp.status_code} for {query}")
                return None
            rows = resp.json() or []
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"[MandiGeo] geocode failed for {query}: {exc}")
            return None

        if not rows or not _valid_coords(rows[0].get("lat"), rows[0].get("lon")):
            return None
        row = rows[0]
        return {
            "market": market,
            "state": state,
            "district": district,
            "latitude": float(row["lat"]),
            "longitude": float(row["lon"]),
            "provider": "nominatim",
            "display_name": row.get("display_name") or None,
        }

    def _cache_read(self, market: str, state: str, district: str) -> Optional[Dict[str, Any]]:
        try:
            client = get_supabase_client()
        except Exception:  # noqa: BLE001
            client = None
        if client is None:
            return None
        try:
            ttl_days = int(getattr(settings, "MANDI_GEO_CACHE_TTL_DAYS", 180) or 180)
            cutoff = (datetime.now(timezone.utc) - timedelta(days=ttl_days)).isoformat()
            rows = (
                client.table(_GEO_CACHE_TABLE)
                .select("*")
                .eq("market", market)
                .eq("state", state)
                .eq("district", district)
                .gte("resolved_at", cutoff)
                .limit(1)
                .execute()
                .data
                or []
            )
            if not rows:
                return None
            row = rows[0]
            if not _valid_coords(row.get("latitude"), row.get("longitude")):
                return None
            return {
                "market": row.get("market") or market,
                "state": row.get("state") or state,
                "district": row.get("district") or district,
                "latitude": float(row["latitude"]),
                "longitude": float(row["longitude"]),
                "provider": row.get("provider") or "nominatim",
                "display_name": row.get("display_name"),
            }
        except Exception as exc:  # noqa: BLE001
            logger.debug(f"[MandiGeo] cache read failed (ignored): {exc}")
            return None

    def _cache_write(self, record: Dict[str, Any]) -> None:
        try:
            client = get_supabase_client()
        except Exception:  # noqa: BLE001
            client = None
        if client is None:
            return
        try:
            payload = {
                "market": record.get("market"),
                "state": record.get("state") or _NULL_PLACEHOLDER,
                "district": record.get("district") or _NULL_PLACEHOLDER,
                "latitude": record.get("latitude"),
                "longitude": record.get("longitude"),
                "provider": record.get("provider") or "nominatim",
                "display_name": record.get("display_name"),
                "resolved_at": datetime.now(timezone.utc).isoformat(),
            }
            client.table(_GEO_CACHE_TABLE).upsert(
                payload, on_conflict="market,state,district"
            ).execute()
        except Exception as exc:  # noqa: BLE001
            logger.debug(f"[MandiGeo] cache write failed (ignored): {exc}")

    # ------------------------------------------------------------------ #
    # Distances
    # ------------------------------------------------------------------ #

    async def road_distance_km(
        self, origin_lat: float, origin_lon: float, dest_lat: float, dest_lon: float
    ) -> Optional[float]:
        """Real road-route distance in km via OSRM, or None when routing fails."""
        api_base = (getattr(settings, "OSRM_BASE_URL", "") or "").strip()
        if not api_base:
            return None
        url = f"{api_base}/route/v1/driving/{origin_lon},{origin_lat};{dest_lon},{dest_lat}"
        params = {"overview": "false", "annotations": "false"}
        headers = {"User-Agent": _GEO_UA, "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(url, params=params, headers=headers)
            if resp.status_code != 200:
                return None
            data = resp.json() or {}
            routes = data.get("routes") or []
            if not routes:
                return None
            meters = routes[0].get("distance")
            if meters is None:
                return None
            return round(float(meters) / 1000.0, 2)
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"[MandiGeo] OSRM routing failed: {exc}")
            return None

    def approximate_distance_km(
        self, origin_lat: float, origin_lon: float, dest_lat: float, dest_lon: float
    ) -> float:
        """Labelled straight-line estimate: Haversine x road factor (default 1.3)."""
        factor = float(getattr(settings, "MANDI_DISTANCE_FALLBACK_FACTOR", 1.3) or 1.3)
        straight = haversine_distance_km(origin_lat, origin_lon, dest_lat, dest_lon)
        return round(straight * factor, 2)

    async def estimate_distances(
        self,
        origin_lat: float,
        origin_lon: float,
        targets: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Distance estimate per target market, strictly from resolved coordinates.

        Each entry: market/state/district, latitude/longitude (None when the
        market could not be geocoded), distance_km (None likewise),
        distance_source ('road' | 'approximate' | None) and a note.
        """
        out: List[Dict[str, Any]] = []
        if not _valid_coords(origin_lat, origin_lon):
            return out
        for target in targets or []:
            market = (target.get("market") or "").strip()
            if not market:
                continue
            state = (target.get("state") or "").strip() or None
            district = (target.get("district") or "").strip() or None
            coords = await self.get_market_coordinates(market, state, district)
            entry: Dict[str, Any] = {
                "market": market,
                "state": state,
                "district": district,
                "latitude": coords["latitude"] if coords else None,
                "longitude": coords["longitude"] if coords else None,
                "distance_km": None,
                "distance_source": None,
                "note": None,
            }
            if not coords:
                entry["note"] = (
                    "Mandi coordinates could not be resolved from the geocoder; "
                    "distance not estimated."
                )
                out.append(entry)
                continue
            road = await self.road_distance_km(
                origin_lat, origin_lon, coords["latitude"], coords["longitude"]
            )
            if road is not None:
                entry["distance_km"] = road
                entry["distance_source"] = "road"
            else:
                entry["distance_km"] = self.approximate_distance_km(
                    origin_lat, origin_lon, coords["latitude"], coords["longitude"]
                )
                entry["distance_source"] = "approximate"
                entry["note"] = (
                    "Road routing was unavailable; this is a straight-line "
                    "estimate (Haversine x road factor), not a measured route."
                )
            out.append(entry)
        return out


mandi_geo_service = MandiGeoService()
