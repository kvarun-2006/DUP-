"""
Pydantic models for DharVani Plan My Crop 2.0 (Stage 1 Foundation).
Supports multiple plots, farming enterprises, portfolio plans, and land allocations.
"""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


EnterpriseType = Literal[
    "aquaculture",
    "poultry",
    "dairy",
    "goat_rearing",
    "horticulture",
    "mushroom",
    "agroforestry",
    "beekeeping",
    "other",
]

AllocationType = Literal["sole", "intercropping", "rotation", "water_body", "facility"]
ItemKind = Literal["crop", "enterprise"]
PortfolioStatus = Literal["proposed", "approved", "superseded", "rejected", "archived"]


class PlotCreateRequest(BaseModel):
    farmer_id: Optional[str] = None
    farmer_phone: Optional[str] = None
    name: str = Field(..., min_length=1, max_length=120)
    area: float = Field(..., gt=0, le=1000)
    area_unit: str = "acres"
    soil_type: Optional[str] = None
    irrigation_method: Optional[str] = None
    water_availability: Optional[str] = None
    water_body_area: float = Field(default=0, ge=0, le=1000)
    slope: Optional[str] = None
    current_land_use: Optional[str] = None
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    notes: Optional[str] = None


class EnterpriseCreateRequest(BaseModel):
    farmer_id: Optional[str] = None
    farmer_phone: Optional[str] = None
    plot_id: Optional[str] = None
    enterprise_type: EnterpriseType
    name: str = Field(..., min_length=1, max_length=120)
    land_area_acres: float = Field(default=0, ge=0, le=1000)
    water_body_area_acres: float = Field(default=0, ge=0, le=1000)
    capacity_label: Optional[str] = None
    estimated_investment: Optional[float] = Field(default=None, ge=0)
    notes: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


class AllocationItemRequest(BaseModel):
    plot_id: Optional[str] = None
    item_kind: ItemKind
    item_name: str = Field(..., min_length=1, max_length=120)
    enterprise_type: Optional[EnterpriseType] = None
    allocation_type: AllocationType = "sole"
    allocated_area_acres: float = Field(default=0, ge=0, le=1000)
    water_body_area_acres: float = Field(default=0, ge=0, le=1000)
    season: Optional[str] = None
    estimated_cost: Optional[float] = Field(default=None, ge=0)
    intercrop_group_id: Optional[str] = None
    water_requirement: Optional[Literal["low", "medium", "high", "very_high"]] = None


class AllocationValidationRequest(BaseModel):
    farm_id: str
    farmer_id: Optional[str] = None
    farmer_phone: Optional[str] = None
    max_budget: Optional[float] = Field(default=None, ge=0)
    allocations: List[AllocationItemRequest] = Field(..., min_length=1)


class PortfolioCreateRequest(BaseModel):
    farm_id: str
    farmer_id: Optional[str] = None
    farmer_phone: Optional[str] = None
    plan_name: str = "Farm Portfolio Plan"
    target_season: Optional[str] = None
    selected_alternative: Optional[str] = None
    max_budget: Optional[float] = Field(default=None, ge=0)
    assumptions: List[str] = Field(default_factory=list)
    source_references: List[str] = Field(default_factory=list)
    allocations: List[AllocationItemRequest] = Field(..., min_length=1)


class PortfolioUpdateRequest(BaseModel):
    farmer_id: Optional[str] = None
    farmer_phone: Optional[str] = None
    plan_name: Optional[str] = None
    target_season: Optional[str] = None
    selected_alternative: Optional[str] = None
    max_budget: Optional[float] = Field(default=None, ge=0)
    assumptions: Optional[List[str]] = None
    allocations: Optional[List[AllocationItemRequest]] = None


class PortfolioApproveRequest(BaseModel):
    farmer_id: Optional[str] = None
    farmer_phone: Optional[str] = None
    planting_start_date: Optional[str] = None
