import logging
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.models.mandi_models import MandiAdvisorRequest, MandiDistanceRequest
from app.services.mandi_service import mandi_service
from app.services.mandi_geo_service import mandi_geo_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Mandi Intelligence"])


@router.get(
    "/mandi/commodities",
    summary="List supported mandi commodities",
    description="Commodities supported by the Mandi Intelligence filters (government data: data.gov.in / AGMARKNET).",
)
async def get_mandi_commodities():
    try:
        return await mandi_service.get_commodities()
    except Exception as e:
        logger.error(f"[Mandi API] commodities error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to list commodities: {str(e)}"},
        )


@router.get(
    "/mandi/locations",
    summary="List states / districts / mandi markets for filters",
    description="Distinct states, districts and markets observed in real data.gov.in records (live or cached).",
)
async def get_mandi_locations(
    commodity: Optional[str] = Query(None, description="Filter locations by commodity"),
    state: Optional[str] = Query(None, description="Filter locations by state"),
):
    try:
        return await mandi_service.get_locations(commodity=commodity, state=state)
    except Exception as e:
        logger.error(f"[Mandi API] locations error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to list locations: {str(e)}"},
        )


@router.get(
    "/mandi/prices",
    summary="Current daily mandi prices (data.gov.in / AGMARKNET)",
    description=(
        "Real daily market prices reported by the Ministry of Agriculture & Farmers "
        "Welfare via data.gov.in. Never fabricates prices: when the government feed is "
        "unavailable the response carries available=false instead of sample numbers."
    ),
)
async def get_mandi_prices(
    commodity: Optional[str] = Query(None, description="Commodity, e.g. Tomato, Chilli, Paddy"),
    state: Optional[str] = Query(None, description="State name"),
    district: Optional[str] = Query(None, description="District name"),
    market: Optional[str] = Query(None, description="Mandi / market name"),
    date_from: Optional[str] = Query(None, description="Arrival date from (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Arrival date to (YYYY-MM-DD)"),
    q: Optional[str] = Query(None, description="Free-text search across commodity/variety/market/district"),
):
    try:
        return await mandi_service.get_prices(
            commodity=commodity,
            state=state,
            district=district,
            market=market,
            date_from=date_from,
            date_to=date_to,
            q=q,
        )
    except Exception as e:
        logger.error(f"[Mandi API] prices error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to fetch mandi prices: {str(e)}"},
        )


@router.get(
    "/mandi/history",
    summary="Mandi price history (7d / 30d / 90d / 1y)",
    description=(
        "Aggregated modal/min/max price history for one commodity and market, with a "
        "trend computed strictly from real reported history (never a forecast)."
    ),
)
async def get_mandi_history(
    commodity: str = Query(..., description="Commodity, e.g. Tomato"),
    market: str = Query(..., description="Mandi / market name"),
    range: str = Query("7d", pattern="^(7d|30d|90d|1y)$", description="History window: 7d | 30d | 90d | 1y"),
    state: Optional[str] = Query(None, description="State name"),
    district: Optional[str] = Query(None, description="District name"),
    variety: Optional[str] = Query(None, description="Exact variety name (optional)"),
):
    try:
        return await mandi_service.get_history(
            commodity=commodity,
            market=market,
            range_key=range,
            state=state,
            district=district,
            variety=variety,
        )
    except Exception as e:
        logger.error(f"[Mandi API] history error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to fetch mandi history: {str(e)}"},
        )


@router.get(
    "/mandi/compare",
    summary="Compare modal prices across multiple mandis",
    description="Latest reported modal price per market with deltas versus the baseline (first) market and reporting dates.",
)
async def compare_mandi_prices(
    commodity: str = Query(..., description="Commodity, e.g. Chilli"),
    markets: List[str] = Query(..., description="Two or more market names (repeat the parameter)"),
    state: Optional[str] = Query(None, description="Fallback state name (when a market's own state is not given)"),
    district: Optional[str] = Query(None, description="Fallback district name (when a market's own district is not given)"),
    variety: Optional[str] = Query(None, description="Exact variety name (optional)"),
    market_states: Optional[List[str]] = Query(
        None, description="Per-market state aligned with `markets` (repeat the parameter) for cross-state comparisons"
    ),
    market_districts: Optional[List[str]] = Query(
        None, description="Per-market district aligned with `markets` (repeat the parameter) for cross-district comparisons"
    ),
):
    try:
        return await mandi_service.compare(
            commodity=commodity,
            markets=markets,
            state=state,
            district=district,
            variety=variety,
            market_states=market_states,
            market_districts=market_districts,
        )
    except Exception as e:
        logger.error(f"[Mandi API] compare error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to compare mandi prices: {str(e)}"},
        )


@router.post(
    "/mandi/advisor",
    summary="Mandi trend explanation & transport-cost comparison",
    description=(
        "Deterministic, rule-based mandi advisory built only from real data.gov.in "
        "history: trend explanation, configurable transport-cost estimate and the "
        "mandatory 'historical trend is not a future prediction' disclaimer."
    ),
)
async def mandi_advisor(payload: MandiAdvisorRequest):
    try:
        return await mandi_service.advisor(payload)
    except ValueError as ve:
        logger.warning(f"[Mandi API] advisor validation error: {ve}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"success": False, "message": str(ve)},
        )
    except Exception as e:
        logger.error(f"[Mandi API] advisor error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to build mandi advice: {str(e)}"},
        )


@router.post(
    "/mandi/distances",
    summary="Automatic farm-to-mandi distance detection",
    description=(
        "Resolves verified mandi coordinates through geocoding (cached in Supabase) "
        "and returns road distance from the farm via OSRM. When road routing is "
        "unavailable a clearly labelled Haversine x1.3 straight-line estimate is "
        "returned instead. Markets whose coordinates cannot be resolved report "
        "distance_km=null - coordinates are never fabricated."
    ),
)
async def get_mandi_distances(payload: MandiDistanceRequest):
    try:
        estimates = await mandi_geo_service.estimate_distances(
            origin_lat=payload.origin_latitude,
            origin_lon=payload.origin_longitude,
            targets=[m.model_dump() for m in payload.markets],
        )
        resolvable = [e for e in estimates if e.get("distance_km") is not None]
        return {
            "success": True,
            "available": bool(resolvable),
            "unavailable_reason": (
                None
                if resolvable
                else "No mandi could be geocoded from the current configuration; distances were not estimated."
            ),
            "origin_latitude": payload.origin_latitude,
            "origin_longitude": payload.origin_longitude,
            "estimates": estimates,
        }
    except Exception as e:
        logger.error(f"[Mandi API] distances error: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"success": False, "message": f"Failed to estimate mandi distances: {str(e)}"},
        )
