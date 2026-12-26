"""
DharVani — Plan My Crop 2.0 (Stage 1 Portfolio Foundation API)
Additive endpoints; leaves legacy /crop-planning/* endpoints untouched.
"""

import logging
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.models.portfolio_models import (
    AllocationValidationRequest,
    EnterpriseCreateRequest,
    PlotCreateRequest,
    PortfolioApproveRequest,
    PortfolioCreateRequest,
    PortfolioUpdateRequest,
)
from app.services.portfolio_service import (
    approve_portfolio_plan,
    create_enterprise_for_farm,
    create_plot_for_farm,
    create_portfolio_plan,
    get_crop_catalog,
    get_portfolio_plan,
    list_enterprises_for_farm,
    list_plots_for_farm,
    list_portfolios_for_farm,
    update_proposed_portfolio,
    validate_land_allocations,
)

from app.services.portfolio_recommendation_service import generate_portfolio_alternatives
from app.services.portfolio_service import (
    approve_unified_plan_atomic,
    list_crop_cycle_activities,
    list_enterprise_activities,
    record_crop_cycle_activity,
    record_enterprise_activity,
)

logger = logging.getLogger("dharvani.portfolios_api")

router = APIRouter(prefix="/portfolios", tags=["Plan My Crop 2.0 — Portfolios"])


class PortfolioRecommendPlot(BaseModel):
    id: Optional[str] = None
    name: str = "Plot 1"
    area: float = Field(..., gt=0, le=1000)
    soil_type: Optional[str] = "BLACK"
    irrigation_method: Optional[str] = None
    water_availability: Optional[str] = None


class PortfolioRecommendRequest(BaseModel):
    farm_id: Optional[str] = None
    plots: List[PortfolioRecommendPlot] = Field(..., min_length=1)
    target_season: Optional[str] = None
    state: Optional[str] = "Telangana"
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    requested_crop_count: Optional[int] = Field(default=None, ge=1, le=5)
    additional_opportunities_mode: str = Field(default="none", pattern="^(none|low_management|all_suitable)$")
    max_budget: Optional[float] = Field(default=None, ge=0)
    available_labour: Optional[str] = None
    risk_tolerance: Optional[str] = "moderate"
    has_pond: bool = False
    pond_area_acres: float = Field(default=0, ge=0, le=500)
    interested_enterprises: List[str] = Field(default_factory=list)
    language: str = "en"


@router.post("/recommend", summary="Generate 2-3 validated farm portfolio alternatives")
async def recommend_portfolios(payload: PortfolioRecommendRequest):
    try:
        return await generate_portfolio_alternatives(
            plots=[p.model_dump() for p in payload.plots],
            farm_id=payload.farm_id,
            target_season=payload.target_season,
            state=payload.state,
            latitude=payload.latitude,
            longitude=payload.longitude,
            requested_crop_count=payload.requested_crop_count,
            additional_opportunities_mode=payload.additional_opportunities_mode,
            max_budget=payload.max_budget,
            available_labour=payload.available_labour,
            risk_tolerance=payload.risk_tolerance,
            has_pond=payload.has_pond,
            pond_area_acres=payload.pond_area_acres,
            interested_enterprises=payload.interested_enterprises,
            language=payload.language,
        )
    except Exception as exc:
        _handle_error(exc)


def _handle_error(exc: Exception):
    if isinstance(exc, PermissionError):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail={"success": False, "message": str(exc)})
    if isinstance(exc, ValueError):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail={"success": False, "message": str(exc)})
    logger.error(f"[Portfolios API] Unexpected error: {exc}", exc_info=True)
    raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail={"success": False, "message": str(exc)})


@router.get("/crop-catalog", summary="Get grounded structured crop catalog")
async def crop_catalog():
    items = get_crop_catalog()
    return {"success": True, "count": len(items), "crops": items}


@router.get("/farms/{farm_id}/plots", summary="List plots for a farm")
async def get_farm_plots(farm_id: str):
    plots = await list_plots_for_farm(farm_id)
    return {"success": True, "count": len(plots), "plots": plots}


@router.post("/farms/{farm_id}/plots", status_code=status.HTTP_201_CREATED, summary="Create a plot on a farm")
async def add_farm_plot(farm_id: str, payload: PlotCreateRequest):
    try:
        plot = await create_plot_for_farm(
            farm_id=farm_id,
            data=payload.model_dump(),
            farmer_id=payload.farmer_id,
            farmer_phone=payload.farmer_phone,
        )
        return {"success": True, "plot": plot}
    except Exception as exc:
        _handle_error(exc)


@router.get("/farms/{farm_id}/enterprises", summary="List non-crop farming enterprises for a farm")
async def get_farm_enterprises(farm_id: str):
    enterprises = await list_enterprises_for_farm(farm_id)
    return {"success": True, "count": len(enterprises), "enterprises": enterprises}


@router.post("/farms/{farm_id}/enterprises", status_code=status.HTTP_201_CREATED, summary="Add a farming enterprise")
async def add_farm_enterprise(farm_id: str, payload: EnterpriseCreateRequest):
    try:
        enterprise = await create_enterprise_for_farm(
            farm_id=farm_id,
            data=payload.model_dump(),
            farmer_id=payload.farmer_id,
            farmer_phone=payload.farmer_phone,
        )
        return {"success": True, "enterprise": enterprise}
    except Exception as exc:
        _handle_error(exc)


@router.post("/validate-allocations", summary="Deterministically validate land, water, compatibility, and budget")
async def validate_allocations_endpoint(payload: AllocationValidationRequest):
    try:
        result = await validate_land_allocations(
            farm_id=payload.farm_id,
            allocations=[a.model_dump() for a in payload.allocations],
            max_budget=payload.max_budget,
            farmer_id=payload.farmer_id,
            farmer_phone=payload.farmer_phone,
        )
        return {"success": True, **result}
    except Exception as exc:
        _handle_error(exc)


@router.get("/farms/{farm_id}", summary="List portfolio plans for a farm")
async def list_farm_portfolios(farm_id: str):
    portfolios = await list_portfolios_for_farm(farm_id)
    return {"success": True, "count": len(portfolios), "portfolios": portfolios}


@router.get("/{portfolio_id}", summary="Get a single portfolio plan with allocations")
async def get_single_portfolio(portfolio_id: str):
    portfolio = await get_portfolio_plan(portfolio_id)
    if not portfolio:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"success": False, "message": "Portfolio not found."})
    return {"success": True, "portfolio": portfolio}


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a proposed portfolio plan (no active cycles yet)")
async def create_portfolio(payload: PortfolioCreateRequest):
    try:
        portfolio = await create_portfolio_plan(
            farm_id=payload.farm_id,
            allocations=[a.model_dump() for a in payload.allocations],
            plan_name=payload.plan_name,
            target_season=payload.target_season,
            selected_alternative=payload.selected_alternative,
            max_budget=payload.max_budget,
            assumptions=payload.assumptions,
            source_references=payload.source_references,
            farmer_id=payload.farmer_id,
            farmer_phone=payload.farmer_phone,
        )
        return {"success": True, "portfolio": portfolio}
    except Exception as exc:
        _handle_error(exc)


@router.patch("/{portfolio_id}", summary="Edit a proposed portfolio plan (re-validates deterministically)")
async def edit_portfolio(portfolio_id: str, payload: PortfolioUpdateRequest):
    try:
        updates = payload.model_dump(exclude_unset=True)
        if "allocations" in updates and updates["allocations"] is not None:
            updates["allocations"] = [a.model_dump() for a in payload.allocations]
        portfolio = await update_proposed_portfolio(
            portfolio_id=portfolio_id,
            updates=updates,
            farmer_id=payload.farmer_id,
            farmer_phone=payload.farmer_phone,
        )
        return {"success": True, "portfolio": portfolio}
    except Exception as exc:
        _handle_error(exc)


@router.post("/{portfolio_id}/approve", summary="Explicitly approve a portfolio plan to activate crop cycles and enterprises")
async def approve_portfolio(portfolio_id: str, payload: PortfolioApproveRequest = PortfolioApproveRequest()):
    try:
        result = await approve_portfolio_plan(
            portfolio_id=portfolio_id,
            farmer_id=payload.farmer_id,
            farmer_phone=payload.farmer_phone,
            planting_start_date=payload.planting_start_date,
        )
        return result
    except Exception as exc:
        _handle_error(exc)


class ScopedActivityRequest(BaseModel):
    activity_type: str = Field(default="general", min_length=1, max_length=60)
    title: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = None
    metadata: Optional[dict] = None


@router.post("/crop-cycles/{crop_cycle_id}/activities", status_code=status.HTTP_201_CREATED, summary="Log activity scoped to one crop cycle")
async def add_crop_cycle_activity(crop_cycle_id: str, payload: ScopedActivityRequest):
    try:
        activity = await record_crop_cycle_activity(
            crop_cycle_id=crop_cycle_id,
            activity_type=payload.activity_type,
            title=payload.title,
            description=payload.description,
            metadata=payload.metadata,
        )
        return {"success": True, "activity": activity}
    except Exception as exc:
        _handle_error(exc)


@router.get("/crop-cycles/{crop_cycle_id}/activities", summary="List activities scoped strictly to one crop cycle")
async def get_crop_cycle_activities(crop_cycle_id: str, limit: int = Query(50, ge=1, le=200)):
    try:
        activities = await list_crop_cycle_activities(crop_cycle_id=crop_cycle_id, limit=limit)
        return {"success": True, "count": len(activities), "activities": activities}
    except Exception as exc:
        _handle_error(exc)


@router.get("/crop-cycles/{crop_cycle_id}/daily-plan", summary="Get 24-hour locked dynamic daily plan for a crop cycle")
async def get_crop_cycle_daily_plan(
    crop_cycle_id: str,
    language: str = Query("en", description="Language code (en, te, hi)"),
):
    try:
        from app.services.daily_plan_service import get_or_generate_daily_plan

        return await get_or_generate_daily_plan(crop_cycle_id=crop_cycle_id, language=language)
    except Exception as exc:
        _handle_error(exc)


@router.post("/enterprises/{enterprise_id}/activities", status_code=status.HTTP_201_CREATED, summary="Log activity scoped to one farming enterprise")
async def add_enterprise_activity(enterprise_id: str, payload: ScopedActivityRequest):
    try:
        activity = await record_enterprise_activity(
            enterprise_id=enterprise_id,
            activity_type=payload.activity_type,
            title=payload.title,
            description=payload.description,
            metadata=payload.metadata,
        )
        return {"success": True, "activity": activity}
    except Exception as exc:
        _handle_error(exc)


@router.get("/enterprises/{enterprise_id}/activities", summary="List activities scoped strictly to one farming enterprise")
async def get_enterprise_activities(enterprise_id: str, limit: int = Query(50, ge=1, le=200)):
    try:
        activities = await list_enterprise_activities(enterprise_id=enterprise_id, limit=limit)
        return {"success": True, "count": len(activities), "activities": activities}
    except Exception as exc:
        _handle_error(exc)


@router.get("/enterprises/{enterprise_id}/daily-plan", summary="Get 24-hour locked dynamic daily plan for a farming enterprise")
async def get_enterprise_daily_plan(
    enterprise_id: str,
    language: str = Query("en", description="Language code (en, te, hi)"),
):
    try:
        from app.services.daily_plan_service import get_or_generate_enterprise_daily_plan

        return await get_or_generate_enterprise_daily_plan(enterprise_id=enterprise_id, language=language)
    except Exception as exc:
        _handle_error(exc)


class ApproveUnifiedPlanRequest(BaseModel):
    farmer_phone: str
    farmer_name: Optional[str] = "Farmer"
    total_acres: float = Field(..., gt=0, le=500)
    soil_type: str = "BLACK"
    requested_crop_count: int = Field(default=1, ge=1, le=5)
    selected_crops: List[dict] = Field(..., min_length=1)
    selected_enterprises: List[dict] = Field(default_factory=list)
    schedule_items: List[dict] = Field(default_factory=list)
    target_season: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    location_name: Optional[str] = None


@router.post("/approve-unified", status_code=status.HTTP_201_CREATED, summary="Atomically persist approved plan and deactivate previous active plans")
async def approve_unified_plan_endpoint(payload: ApproveUnifiedPlanRequest):
    try:
        return await approve_unified_plan_atomic(
            farmer_phone=payload.farmer_phone,
            farmer_name=payload.farmer_name,
            total_acres=payload.total_acres,
            soil_type=payload.soil_type,
            requested_crop_count=payload.requested_crop_count,
            selected_crops=payload.selected_crops,
            selected_enterprises=payload.selected_enterprises,
            schedule_items=payload.schedule_items,
            target_season=payload.target_season,
            latitude=payload.latitude,
            longitude=payload.longitude,
            location_name=payload.location_name,
        )
    except Exception as exc:
        _handle_error(exc)
