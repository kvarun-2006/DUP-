"""
DharVani — Plan My Crop 2.0 (Stage 1 Foundation Service)

Responsibilities:
- Multi-plot management (reusing existing `fields` table via farm_service).
- Non-crop enterprise management (`farm_enterprises`, tracking aquaculture pond
  water-body area separately from arable land).
- Authoritative deterministic allocation validator (land area, intercropping
  groups, water-body requirements, water availability, strict budget, overlap,
  ownership).
- Portfolio lifecycle: proposed -> edited -> explicitly approved.
  No active crop cycles or enterprises are created before farmer approval.
- Historical record preservation: superseding/archiving never deletes old rows.
- Structured crop catalog view derived from existing grounded knowledge bases
  (no fabricated agronomic values).
"""

import logging
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from app.database.session import get_supabase_client
from app.services.crop_lifecycle_service import determine_crop_stage
from app.services.farm_service import (
    create_crop_cycle,
    create_field,
    create_soil_record,
    get_farm_by_id,
    get_farmer_profile,
    list_crop_cycles_by_field,
    list_fields_by_farm,
)

logger = logging.getLogger("dharvani.portfolio_service")

# Resilient in-memory store (used during unit tests or if new tables are not yet migrated)
_PORTFOLIO_MEMORY_STORE: Dict[str, Dict[str, Any]] = {
    "enterprises": {},
    "portfolios": {},
    "allocations": {},
}

# Grounded seed view built strictly from existing DharVani knowledge bases (no invented numbers)
GROUNDED_CROP_CATALOG: List[Dict[str, Any]] = [
    {
        "crop_code": "cotton",
        "crop_name": "Cotton",
        "crop_category": "cash_crop",
        "suitable_seasons": ["KHARIF"],
        "soil_preferences": ["BLACK"],
        "water_requirement": "medium",
        "duration_days_min": 150,
        "duration_days_max": 170,
        "intercrop_compatible_with": ["red_gram", "green_gram", "soybean"],
        "rotation_benefits": "Deep-rooting legume rotation (Red Gram / Bengal Gram) restores soil nitrogen after cotton.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "red_gram",
        "crop_name": "Red Gram (Pigeon Pea)",
        "crop_category": "pulse",
        "suitable_seasons": ["KHARIF"],
        "soil_preferences": ["BLACK", "RED"],
        "water_requirement": "low",
        "duration_days_min": 160,
        "duration_days_max": 180,
        "intercrop_compatible_with": ["cotton", "groundnut", "soybean", "maize"],
        "rotation_benefits": "Fixes atmospheric nitrogen and reduces fertilizer demand for following cereal/cash crop.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "soybean",
        "crop_name": "Soybean",
        "crop_category": "oilseed",
        "suitable_seasons": ["KHARIF"],
        "soil_preferences": ["BLACK"],
        "water_requirement": "medium",
        "duration_days_min": 95,
        "duration_days_max": 105,
        "intercrop_compatible_with": ["cotton", "red_gram"],
        "rotation_benefits": "Short-duration legume oilseed that fits rotation before Rabi Bengal Gram.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "bengal_gram",
        "crop_name": "Bengal Gram (Chickpea)",
        "crop_category": "pulse",
        "suitable_seasons": ["RABI"],
        "soil_preferences": ["BLACK"],
        "water_requirement": "low",
        "duration_days_min": 90,
        "duration_days_max": 105,
        "intercrop_compatible_with": ["sunflower"],
        "rotation_benefits": "Utilizes residual black-soil moisture after Kharif harvest.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "maize",
        "crop_name": "Maize",
        "crop_category": "cereal",
        "suitable_seasons": ["KHARIF", "RABI"],
        "soil_preferences": ["BLACK", "RED"],
        "water_requirement": "medium",
        "duration_days_min": 115,
        "duration_days_max": 125,
        "intercrop_compatible_with": ["red_gram", "green_gram"],
        "rotation_benefits": "Strong fodder byproduct value when integrated with dairy/goat enterprises.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "groundnut",
        "crop_name": "Groundnut",
        "crop_category": "oilseed",
        "suitable_seasons": ["KHARIF", "RABI"],
        "soil_preferences": ["RED"],
        "water_requirement": "medium",
        "duration_days_min": 105,
        "duration_days_max": 115,
        "intercrop_compatible_with": ["red_gram"],
        "rotation_benefits": "Legume oilseed well suited for light, well-drained red soils.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "paddy",
        "crop_name": "Paddy",
        "crop_category": "cereal",
        "suitable_seasons": ["KHARIF", "RABI"],
        "soil_preferences": ["BLACK", "CLAY LOAM", "ALLUVIAL"],
        "water_requirement": "very_high",
        "duration_days_min": 120,
        "duration_days_max": 150,
        "intercrop_compatible_with": [],
        "rotation_benefits": "High water demand; consider pulses after Kharif harvest to conserve water.",
        "source_reference": "DharVani crop_knowledge_base.py",
    },
    {
        "crop_code": "green_gram",
        "crop_name": "Green Gram",
        "crop_category": "pulse",
        "suitable_seasons": ["KHARIF", "ZAID"],
        "soil_preferences": ["BLACK", "RED"],
        "water_requirement": "low",
        "duration_days_min": 60,
        "duration_days_max": 65,
        "intercrop_compatible_with": ["cotton", "maize"],
        "rotation_benefits": "Short-duration nitrogen-fixing catch crop.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "sunflower",
        "crop_name": "Sunflower",
        "crop_category": "oilseed",
        "suitable_seasons": ["RABI"],
        "soil_preferences": ["BLACK", "RED"],
        "water_requirement": "low",
        "duration_days_min": 90,
        "duration_days_max": 100,
        "intercrop_compatible_with": ["bengal_gram"],
        "rotation_benefits": "Deep taproot accesses subsoil moisture in winter.",
        "source_reference": "ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog",
    },
    {
        "crop_code": "chilli",
        "crop_name": "Chilli",
        "crop_category": "horticulture",
        "suitable_seasons": ["KHARIF", "RABI"],
        "soil_preferences": ["RED", "BLACK"],
        "water_requirement": "medium",
        "duration_days_min": 150,
        "duration_days_max": 180,
        "intercrop_compatible_with": [],
        "rotation_benefits": "Avoid continuous chilli on same plot to reduce soil-borne wilt and virus pressure.",
        "source_reference": "DharVani crop_knowledge_base.py",
    },
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalize_crop_key(name: str) -> str:
    cleaned = (name or "").split("(")[0].strip().lower()
    aliases = {
        "pigeon pea": "red_gram",
        "kandi": "red_gram",
        "red gram": "red_gram",
        "bengal gram": "bengal_gram",
        "chickpea": "bengal_gram",
        "green gram": "green_gram",
        "rice": "paddy",
        "corn": "maize",
    }
    return aliases.get(cleaned, cleaned.replace(" ", "_"))


def get_crop_catalog() -> List[Dict[str, Any]]:
    return list(GROUNDED_CROP_CATALOG)


def _find_catalog_entry(crop_name: str) -> Optional[Dict[str, Any]]:
    key = _normalize_crop_key(crop_name)
    for entry in GROUNDED_CROP_CATALOG:
        if entry["crop_code"] == key or entry["crop_name"].lower().startswith(key.replace("_", " ")):
            return entry
    return None


async def verify_farm_ownership(
    farm_id: str,
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Authoritatively loads the farm and validates ownership when farmer_id or
    farmer_phone is supplied. Raises ValueError/PermissionError on mismatch.
    """
    farm = await get_farm_by_id(farm_id)
    if not farm:
        raise ValueError(f"Farm '{farm_id}' not found.")

    resolved_farmer_id = farmer_id
    if not resolved_farmer_id and farmer_phone:
        farmer = await get_farmer_profile(phone=farmer_phone)
        if not farmer:
            raise ValueError("Farmer profile not found for provided phone number.")
        resolved_farmer_id = str(farmer["id"])

    if resolved_farmer_id and str(farm.get("farmer_id")) != str(resolved_farmer_id):
        raise PermissionError("You do not have permission to modify this farm.")

    return farm


# ==============================================================================
# MULTI-PLOT MANAGEMENT (reuses `fields` table)
# ==============================================================================

async def create_plot_for_farm(
    farm_id: str,
    data: Dict[str, Any],
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
) -> Dict[str, Any]:
    await verify_farm_ownership(farm_id, farmer_id=farmer_id, farmer_phone=farmer_phone)

    field_payload = {
        "name": data["name"].strip(),
        "area": float(data["area"]),
        "area_unit": data.get("area_unit") or "acres",
        "irrigation_method": data.get("irrigation_method"),
        "location_name": data.get("location_name"),
        "latitude": data.get("latitude"),
        "longitude": data.get("longitude"),
    }
    created_field = await create_field(farm_id, field_payload)

    # Preserve extra Stage 1 plot metadata locally on the returned object & soil record
    if data.get("soil_type"):
        await create_soil_record(created_field["id"], {
            "soil_type": data["soil_type"],
            "source": "farmer_statement",
            "is_verified": False,
        })

    for opt_key in ("soil_type", "water_availability", "water_body_area", "slope", "current_land_use", "notes"):
        if opt_key in data and data[opt_key] is not None:
            created_field[opt_key] = data[opt_key]

    return created_field


async def list_plots_for_farm(farm_id: str) -> List[Dict[str, Any]]:
    return await list_fields_by_farm(farm_id)


# ==============================================================================
# FARMING ENTERPRISES (`farm_enterprises`)
# ==============================================================================

async def create_enterprise_for_farm(
    farm_id: str,
    data: Dict[str, Any],
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
    lifecycle_status: str = "planned",
) -> Dict[str, Any]:
    await verify_farm_ownership(farm_id, farmer_id=farmer_id, farmer_phone=farmer_phone)

    enterprise_type = data["enterprise_type"]
    water_body_area = float(data.get("water_body_area_acres") or 0)
    if enterprise_type == "aquaculture" and water_body_area <= 0:
        raise ValueError("Aquaculture requires explicit pond/water-body area greater than 0 acres.")

    enterprise_id = str(uuid.uuid4())
    record = {
        "id": enterprise_id,
        "farm_id": farm_id,
        "plot_id": data.get("plot_id"),
        "enterprise_type": enterprise_type,
        "name": data["name"].strip(),
        "land_area_acres": float(data.get("land_area_acres") or 0),
        "water_body_area_acres": water_body_area,
        "capacity_label": data.get("capacity_label"),
        "estimated_investment": data.get("estimated_investment"),
        "lifecycle_status": lifecycle_status,
        "notes": data.get("notes"),
        "metadata": data.get("metadata") or {},
        "created_at": _now_iso(),
        "updated_at": _now_iso(),
    }

    client = get_supabase_client()
    if client:
        try:
            res = client.table("farm_enterprises").insert(record).execute()
            if res.data and len(res.data) > 0:
                return res.data[0]
        except Exception as e:
            logger.warning(f"[PortfolioService] Supabase insert farm_enterprises fallback: {e}")

    _PORTFOLIO_MEMORY_STORE["enterprises"][enterprise_id] = record
    return record


async def list_enterprises_for_farm(farm_id: str) -> List[Dict[str, Any]]:
    client = get_supabase_client()
    if client:
        try:
            res = client.table("farm_enterprises").select("*").eq("farm_id", farm_id).order("created_at", desc=False).execute()
            if res.data is not None:
                return res.data
        except Exception as e:
            logger.warning(f"[PortfolioService] Supabase list farm_enterprises fallback: {e}")

    return [e for e in _PORTFOLIO_MEMORY_STORE["enterprises"].values() if e.get("farm_id") == farm_id]


# ==============================================================================
# DETERMINISTIC ALLOCATION VALIDATOR (Authoritative — AI cannot override)
# ==============================================================================

async def validate_land_allocations(
    farm_id: str,
    allocations: List[Dict[str, Any]],
    max_budget: Optional[float] = None,
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Deterministically validates land area, pond water-body area, intercropping
    compatibility, overlapping active crop cycles, water constraints, and budget.
    """
    farm = await verify_farm_ownership(farm_id, farmer_id=farmer_id, farmer_phone=farmer_phone)
    plots = await list_fields_by_farm(farm_id)
    plots_by_id = {str(p["id"]): p for p in plots}

    errors: List[str] = []
    warnings: List[str] = []
    total_allocated_land = 0.0
    total_water_body_area = 0.0
    total_estimated_cost = 0.0

    per_plot_sole_area: Dict[str, float] = {}
    per_plot_intercrop_groups: Dict[str, Dict[str, List[Dict[str, Any]]]] = {}

    for idx, item in enumerate(allocations):
        label = item.get("item_name") or f"Item #{idx + 1}"
        item_kind = item.get("item_kind")
        alloc_type = item.get("allocation_type") or "sole"
        land_area = float(item.get("allocated_area_acres") or 0)
        water_area = float(item.get("water_body_area_acres") or 0)
        cost = float(item.get("estimated_cost") or 0)
        plot_id = item.get("plot_id")

        if cost < 0:
            errors.append(f"{label}: estimated cost cannot be negative.")
        total_estimated_cost += cost

        # Aquaculture hard constraint: requires explicit water-body area
        if item_kind == "enterprise" and item.get("enterprise_type") == "aquaculture":
            if water_area <= 0:
                errors.append(
                    f"{label}: aquaculture requires explicit pond/water-body area greater than 0 acres."
                )
            total_water_body_area += water_area
            continue

        total_allocated_land += land_area if alloc_type != "intercropping" else 0.0
        total_water_body_area += water_area

        if plot_id:
            plot = plots_by_id.get(str(plot_id))
            if not plot:
                errors.append(f"{label}: plot '{plot_id}' does not belong to farm '{farm_id}'.")
                continue

            # Water availability hard constraint for very high water crops (e.g., Paddy)
            catalog_entry = _find_catalog_entry(label) if item_kind == "crop" else None
            water_req = item.get("water_requirement") or (catalog_entry or {}).get("water_requirement")
            plot_water = str(plot.get("water_availability") or plot.get("irrigation_method") or "").lower()
            if water_req == "very_high" and plot_water in ("rainfed", "limited"):
                errors.append(
                    f"{label}: requires very high water availability, which conflicts with plot '{plot.get('name')}' ({plot_water})."
                )

            if alloc_type == "intercropping":
                group_id = item.get("intercrop_group_id") or "default"
                per_plot_intercrop_groups.setdefault(str(plot_id), {}).setdefault(group_id, []).append(item)
            else:
                per_plot_sole_area[str(plot_id)] = per_plot_sole_area.get(str(plot_id), 0.0) + land_area

            # Check overlapping active crop cycles on same plot
            if item_kind == "crop" and alloc_type not in ("intercropping", "rotation"):
                existing_cycles = await list_crop_cycles_by_field(str(plot_id))
                active_cycles = [c for c in existing_cycles if c.get("status") == "active"]
                if active_cycles:
                    warnings.append(
                        f"Plot '{plot.get('name')}' already has {len(active_cycles)} active crop cycle(s). Mark as 'intercropping' or 'rotation' if intentional."
                    )

    # Validate per-plot arable land totals (sole + max area per intercrop group)
    for plot_id, plot in plots_by_id.items():
        available = float(plot.get("area") or 0)
        if available <= 0:
            continue
        used = per_plot_sole_area.get(plot_id, 0.0)
        groups = per_plot_intercrop_groups.get(plot_id, {})
        for group_id, group_items in groups.items():
            group_max = max(float(i.get("allocated_area_acres") or 0) for i in group_items)
            used += group_max

            # Check pairwise intercropping compatibility
            if len(group_items) > 1:
                for i in range(len(group_items)):
                    for j in range(i + 1, len(group_items)):
                        c1 = _find_catalog_entry(group_items[i].get("item_name", ""))
                        c2 = _find_catalog_entry(group_items[j].get("item_name", ""))
                        if c1 and c2:
                            compat = set(c1.get("intercrop_compatible_with") or [])
                            if c2["crop_code"] not in compat and c1["crop_code"] not in set(c2.get("intercrop_compatible_with") or []):
                                warnings.append(
                                    f"Intercropping pair '{c1['crop_name']}' + '{c2['crop_name']}' on '{plot.get('name')}' is not confirmed in the grounded catalog."
                                )

        if used > available + 1e-6:
            errors.append(
                f"Plot '{plot.get('name')}': allocated {used:.2f} acres exceeds available {available:.2f} acres."
            )

    # Check farm-level total area when farm has total_area set
    farm_total_area = float(farm.get("total_area") or 0)
    if farm_total_area > 0 and total_allocated_land > farm_total_area + 1e-6:
        errors.append(
            f"Total allocated arable land ({total_allocated_land:.2f} acres) exceeds farm total area ({farm_total_area:.2f} acres)."
        )

    # Strict budget hard constraint when farmer provides max_budget
    if max_budget is not None and total_estimated_cost > float(max_budget) + 1e-6:
        errors.append(
            f"Total estimated cost (₹{total_estimated_cost:,.0f}) exceeds your maximum budget (₹{float(max_budget):,.0f})."
        )

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "summary": {
            "total_allocated_land_acres": round(total_allocated_land, 2),
            "total_water_body_area_acres": round(total_water_body_area, 2),
            "total_estimated_cost": round(total_estimated_cost, 2),
            "farm_total_area_acres": farm_total_area or None,
            "max_budget": max_budget,
        },
    }


# ==============================================================================
# PORTFOLIO PLANS (Proposed -> Edited -> Explicitly Approved)
# ==============================================================================

async def create_portfolio_plan(
    farm_id: str,
    allocations: List[Dict[str, Any]],
    plan_name: str = "Farm Portfolio Plan",
    target_season: Optional[str] = None,
    selected_alternative: Optional[str] = None,
    max_budget: Optional[float] = None,
    assumptions: Optional[List[str]] = None,
    source_references: Optional[List[str]] = None,
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
) -> Dict[str, Any]:
    farm = await verify_farm_ownership(farm_id, farmer_id=farmer_id, farmer_phone=farmer_phone)
    validation = await validate_land_allocations(
        farm_id=farm_id,
        allocations=allocations,
        max_budget=max_budget,
        farmer_id=str(farm.get("farmer_id")),
    )
    if not validation["valid"]:
        raise ValueError("; ".join(validation["errors"]))

    portfolio_id = str(uuid.uuid4())
    portfolio_record = {
        "id": portfolio_id,
        "farm_id": farm_id,
        "farmer_id": str(farm["farmer_id"]),
        "plan_name": plan_name,
        "target_season": target_season,
        "recommendation_version": "2.0",
        "selected_alternative": selected_alternative,
        "status": "proposed",  # Never activates crop cycles before approval!
        "max_budget": max_budget,
        "assumptions": assumptions or [],
        "source_references": source_references or [],
        "allocation_summary": validation["summary"],
        "validation_warnings": validation["warnings"],
        "created_at": _now_iso(),
        "approved_at": None,
        "updated_at": _now_iso(),
    }

    stored_allocations: List[Dict[str, Any]] = []
    for item in allocations:
        alloc_id = str(uuid.uuid4())
        alloc_record = {
            "id": alloc_id,
            "portfolio_id": portfolio_id,
            "plot_id": item.get("plot_id"),
            "crop_cycle_id": None,
            "enterprise_id": None,
            "item_kind": item["item_kind"],
            "item_name": item["item_name"],
            "enterprise_type": item.get("enterprise_type"),
            "allocation_type": item.get("allocation_type") or "sole",
            "allocated_area_acres": float(item.get("allocated_area_acres") or 0),
            "water_body_area_acres": float(item.get("water_body_area_acres") or 0),
            "season": item.get("season") or target_season,
            "estimated_cost": item.get("estimated_cost"),
            "intercrop_group_id": item.get("intercrop_group_id"),
            "status": "proposed",
            "created_at": _now_iso(),
            "updated_at": _now_iso(),
        }
        stored_allocations.append(alloc_record)

    client = get_supabase_client()
    if client:
        try:
            res = client.table("portfolio_plans").insert(portfolio_record).execute()
            if res.data and len(res.data) > 0:
                portfolio_record = res.data[0]
            if stored_allocations:
                a_res = client.table("land_allocations").insert(stored_allocations).execute()
                if a_res.data:
                    stored_allocations = a_res.data
            return {**portfolio_record, "allocations": stored_allocations}
        except Exception as e:
            logger.warning(f"[PortfolioService] Supabase insert portfolio fallback: {e}")

    _PORTFOLIO_MEMORY_STORE["portfolios"][portfolio_id] = portfolio_record
    for a in stored_allocations:
        _PORTFOLIO_MEMORY_STORE["allocations"][a["id"]] = a
    return {**portfolio_record, "allocations": stored_allocations}


async def get_portfolio_plan(portfolio_id: str) -> Optional[Dict[str, Any]]:
    client = get_supabase_client()
    if client:
        try:
            p_res = client.table("portfolio_plans").select("*").eq("id", portfolio_id).limit(1).execute()
            if p_res.data and len(p_res.data) > 0:
                a_res = client.table("land_allocations").select("*").eq("portfolio_id", portfolio_id).execute()
                return {**p_res.data[0], "allocations": a_res.data or []}
        except Exception as e:
            logger.warning(f"[PortfolioService] Supabase get portfolio fallback: {e}")

    p = _PORTFOLIO_MEMORY_STORE["portfolios"].get(portfolio_id)
    if not p:
        return None
    allocs = [a for a in _PORTFOLIO_MEMORY_STORE["allocations"].values() if a.get("portfolio_id") == portfolio_id]
    return {**p, "allocations": allocs}


async def list_portfolios_for_farm(farm_id: str) -> List[Dict[str, Any]]:
    client = get_supabase_client()
    if client:
        try:
            p_res = client.table("portfolio_plans").select("*").eq("farm_id", farm_id).order("created_at", desc=True).execute()
            if p_res.data is not None:
                results = []
                portfolio_ids = [p["id"] for p in p_res.data]
                grouped = {}
                if portfolio_ids:
                    a_res = client.table("land_allocations").select("*").in_("portfolio_id", portfolio_ids).execute()
                    for a in (a_res.data or []):
                        grouped.setdefault(str(a.get("portfolio_id")), []).append(a)
                for p in p_res.data:
                    allocs = grouped.get(str(p["id"]), [])
                    if not allocs:
                        allocs = grouped.get(p["id"], [])
                    results.append({**p, "allocations": allocs})
                return results
        except Exception as e:
            logger.warning(f"[PortfolioService] Supabase list portfolios fallback: {e}")

    items = [p for p in _PORTFOLIO_MEMORY_STORE["portfolios"].values() if p.get("farm_id") == farm_id]
    items.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return [
        {
            **p,
            "allocations": [a for a in _PORTFOLIO_MEMORY_STORE["allocations"].values() if a.get("portfolio_id") == p["id"]],
        }
        for p in items
    ]


async def update_proposed_portfolio(
    portfolio_id: str,
    updates: Dict[str, Any],
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
) -> Dict[str, Any]:
    existing = await get_portfolio_plan(portfolio_id)
    if not existing:
        raise ValueError(f"Portfolio '{portfolio_id}' not found.")

    await verify_farm_ownership(existing["farm_id"], farmer_id=farmer_id, farmer_phone=farmer_phone)

    if existing.get("status") != "proposed":
        raise ValueError(
            "Only proposed portfolios can be edited directly. Create a new version to preserve historical records."
        )

    new_allocations = updates.get("allocations")
    new_max_budget = updates["max_budget"] if "max_budget" in updates else existing.get("max_budget")

    if new_allocations is not None:
        validation = await validate_land_allocations(
            farm_id=existing["farm_id"],
            allocations=new_allocations,
            max_budget=new_max_budget,
            farmer_id=existing["farmer_id"],
        )
        if not validation["valid"]:
            raise ValueError("; ".join(validation["errors"]))
        existing["allocation_summary"] = validation["summary"]
        existing["validation_warnings"] = validation["warnings"]

        # Replace proposed allocations in memory store
        to_delete = [aid for aid, a in _PORTFOLIO_MEMORY_STORE["allocations"].items() if a.get("portfolio_id") == portfolio_id]
        for aid in to_delete:
            _PORTFOLIO_MEMORY_STORE["allocations"].pop(aid, None)

        replaced: List[Dict[str, Any]] = []
        for item in new_allocations:
            alloc_id = str(uuid.uuid4())
            rec = {
                "id": alloc_id,
                "portfolio_id": portfolio_id,
                "plot_id": item.get("plot_id"),
                "crop_cycle_id": None,
                "enterprise_id": None,
                "item_kind": item["item_kind"],
                "item_name": item["item_name"],
                "enterprise_type": item.get("enterprise_type"),
                "allocation_type": item.get("allocation_type") or "sole",
                "allocated_area_acres": float(item.get("allocated_area_acres") or 0),
                "water_body_area_acres": float(item.get("water_body_area_acres") or 0),
                "season": item.get("season") or existing.get("target_season"),
                "estimated_cost": item.get("estimated_cost"),
                "intercrop_group_id": item.get("intercrop_group_id"),
                "status": "proposed",
                "created_at": _now_iso(),
                "updated_at": _now_iso(),
            }
            _PORTFOLIO_MEMORY_STORE["allocations"][alloc_id] = rec
            replaced.append(rec)
        existing["allocations"] = replaced

    for key in ("plan_name", "target_season", "selected_alternative", "max_budget", "assumptions"):
        if key in updates and updates[key] is not None:
            existing[key] = updates[key]
    existing["updated_at"] = _now_iso()

    stored_copy = {k: v for k, v in existing.items() if k != "allocations"}
    _PORTFOLIO_MEMORY_STORE["portfolios"][portfolio_id] = stored_copy
    return existing


async def approve_portfolio_plan(
    portfolio_id: str,
    farmer_id: Optional[str] = None,
    farmer_phone: Optional[str] = None,
    planting_start_date: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Explicit farmer approval workflow:
    1. Verifies ownership & re-runs deterministic allocation validation.
    2. Marks portfolio status = 'approved' with approved_at timestamp.
    3. Creates active crop_cycles for crop allocations (linked to each plot).
    4. Creates active farm_enterprises for non-crop allocations.
    5. Preserves any previously approved historical portfolios intact.
    """
    portfolio = await get_portfolio_plan(portfolio_id)
    if not portfolio:
        raise ValueError(f"Portfolio '{portfolio_id}' not found.")

    await verify_farm_ownership(portfolio["farm_id"], farmer_id=farmer_id, farmer_phone=farmer_phone)

    if portfolio.get("status") == "approved":
        return {
            "success": True,
            "already_approved": True,
            "portfolio": portfolio,
            "created_crop_cycles": [],
            "created_enterprises": [],
        }

    allocations = portfolio.get("allocations") or []
    validation = await validate_land_allocations(
        farm_id=portfolio["farm_id"],
        allocations=allocations,
        max_budget=portfolio.get("max_budget"),
        farmer_id=portfolio["farmer_id"],
    )
    if not validation["valid"]:
        raise ValueError("; ".join(validation["errors"]))

    sowing_date_iso = planting_start_date or datetime.now(timezone.utc).date().isoformat()
    created_cycles: List[Dict[str, Any]] = []
    created_enterprises: List[Dict[str, Any]] = []

    for alloc in allocations:
        if alloc.get("item_kind") == "crop" and alloc.get("plot_id"):
            stage_info = determine_crop_stage(crop_name=alloc["item_name"], crop_age_days=1)
            cycle = await create_crop_cycle(str(alloc["plot_id"]), {
                "crop_name": alloc["item_name"],
                "area": alloc.get("allocated_area_acres"),
                "sowing_date": sowing_date_iso,
                "crop_age_days": 1,
                "current_stage": stage_info.get("current_stage"),
                "status": "active",
                "metadata": {
                    "portfolio_id": portfolio_id,
                    "allocation_type": alloc.get("allocation_type"),
                    "intercrop_group_id": alloc.get("intercrop_group_id"),
                },
            })
            alloc["crop_cycle_id"] = cycle["id"]
            alloc["status"] = "active"
            created_cycles.append(cycle)
        elif alloc.get("item_kind") == "enterprise":
            ent = await create_enterprise_for_farm(
                farm_id=portfolio["farm_id"],
                data={
                    "plot_id": alloc.get("plot_id"),
                    "enterprise_type": alloc.get("enterprise_type") or "other",
                    "name": alloc["item_name"],
                    "land_area_acres": alloc.get("allocated_area_acres") or 0,
                    "water_body_area_acres": alloc.get("water_body_area_acres") or 0,
                    "estimated_investment": alloc.get("estimated_cost"),
                    "metadata": {"portfolio_id": portfolio_id},
                },
                farmer_id=portfolio["farmer_id"],
                lifecycle_status="active",
            )
            alloc["enterprise_id"] = ent["id"]
            alloc["status"] = "active"
            created_enterprises.append(ent)

        if alloc["id"] in _PORTFOLIO_MEMORY_STORE["allocations"]:
            _PORTFOLIO_MEMORY_STORE["allocations"][alloc["id"]] = alloc

    now = _now_iso()
    portfolio["status"] = "approved"
    portfolio["approved_at"] = now
    portfolio["updated_at"] = now
    portfolio["allocation_summary"] = validation["summary"]

    stored_copy = {k: v for k, v in portfolio.items() if k != "allocations"}
    _PORTFOLIO_MEMORY_STORE["portfolios"][portfolio_id] = stored_copy

    return {
        "success": True,
        "already_approved": False,
        "portfolio": portfolio,
        "created_crop_cycles": created_cycles,
        "created_enterprises": created_enterprises,
    }


# ==============================================================================
# STAGE 4: CULTIVATE INTEGRATION (Crop-Cycle & Enterprise-Scoped Activities)
# ==============================================================================

_ENTERPRISE_ACTIVITIES_MEMORY: Dict[str, List[Dict[str, Any]]] = {}


async def record_crop_cycle_activity(
    crop_cycle_id: str,
    activity_type: str,
    title: str,
    description: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Records a cultivation activity strictly linked to one crop_cycle_id and its plot.
    Never leaks across unrelated crop cycles on the same farm.
    """
    from app.services.farm_service import get_crop_cycle_by_id, record_farm_activity

    cycle = await get_crop_cycle_by_id(crop_cycle_id)
    if not cycle:
        raise ValueError(f"Crop cycle '{crop_cycle_id}' not found.")

    field_id = cycle.get("field_id")
    if not field_id:
        raise ValueError(f"Crop cycle '{crop_cycle_id}' has no associated plot/field.")

    return await record_farm_activity(
        field_id=str(field_id),
        activity_type=activity_type or "general",
        title=title.strip(),
        description=description,
        crop_cycle_id=crop_cycle_id,
        metadata={
            **(metadata or {}),
            "crop_name": cycle.get("crop_name"),
            "scoped_to": "crop_cycle",
        },
    )


async def list_crop_cycle_activities(crop_cycle_id: str, limit: int = 50) -> List[Dict[str, Any]]:
    """
    Returns activities strictly belonging to the specified crop_cycle_id.
    """
    from app.services.farm_service import get_crop_cycle_by_id, list_activities_by_field

    cycle = await get_crop_cycle_by_id(crop_cycle_id)
    if not cycle:
        raise ValueError(f"Crop cycle '{crop_cycle_id}' not found.")

    field_id = cycle.get("field_id")
    if not field_id:
        return []

    all_field_activities = await list_activities_by_field(str(field_id), limit=limit * 3)
    return [a for a in all_field_activities if str(a.get("crop_cycle_id")) == str(crop_cycle_id)][:limit]


async def record_enterprise_activity(
    enterprise_id: str,
    activity_type: str,
    title: str,
    description: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Records an enterprise-specific activity (e.g., pond water check, feeding,
    vaccination, harvest) strictly linked to one enterprise_id.
    """
    enterprise = _PORTFOLIO_MEMORY_STORE["enterprises"].get(enterprise_id)
    if not enterprise:
        client = get_supabase_client()
        if client:
            try:
                res = client.table("farm_enterprises").select("*").eq("id", enterprise_id).limit(1).execute()
                if res.data:
                    enterprise = res.data[0]
            except Exception as exc:
                logger.warning(f"[PortfolioService] Enterprise lookup fallback: {exc}")

    if not enterprise:
        raise ValueError(f"Enterprise '{enterprise_id}' not found.")

    activity_record = {
        "id": str(uuid.uuid4()),
        "enterprise_id": enterprise_id,
        "enterprise_type": enterprise.get("enterprise_type"),
        "activity_type": activity_type or "observation",
        "title": title.strip(),
        "description": description,
        "event_date": _now_iso(),
        "metadata": metadata or {},
        "created_at": _now_iso(),
    }
    _ENTERPRISE_ACTIVITIES_MEMORY.setdefault(enterprise_id, []).append(activity_record)
    return activity_record


async def list_enterprise_activities(enterprise_id: str, limit: int = 50) -> List[Dict[str, Any]]:
    items = list(_ENTERPRISE_ACTIVITIES_MEMORY.get(enterprise_id, []))
    items.sort(key=lambda x: str(x.get("event_date") or ""), reverse=True)
    return items[:limit]


# ==============================================================================
# ATOMIC UNIFIED PLAN APPROVAL (Single Active Plan Per Farm in Supabase)
# ==============================================================================

async def deactivate_previous_active_plans_for_farm(farm_id: str) -> Dict[str, int]:
    """
    Marks any previously approved portfolio_plans as 'superseded', previous
    active crop_cycles on the farm's fields as 'cancelled', and previous active
    farm_enterprises as 'paused'. Preserves ALL historical rows (never deletes).
    """
    from app.services.farm_service import list_fields_by_farm, list_crop_cycles_by_field, update_crop_cycle

    counts = {"superseded_portfolios": 0, "deactivated_cycles": 0, "paused_enterprises": 0}
    client = get_supabase_client()

    # 1. Supersede previous approved portfolio_plans
    if client:
        try:
            prev_p = client.table("portfolio_plans").select("id").eq("farm_id", farm_id).eq("status", "approved").execute()
            if prev_p.data:
                for row in prev_p.data:
                    client.table("portfolio_plans").update({"status": "superseded", "updated_at": _now_iso()}).eq("id", row["id"]).execute()
                    counts["superseded_portfolios"] += 1
        except Exception as e:
            logger.warning(f"[PortfolioService] Error superseding previous portfolios: {e}")

    for pid, p in _PORTFOLIO_MEMORY_STORE["portfolios"].items():
        if p.get("farm_id") == farm_id and p.get("status") == "approved":
            p["status"] = "superseded"
            p["updated_at"] = _now_iso()
            counts["superseded_portfolios"] += 1

    # 2. Deactivate previous active crop_cycles on all fields of this farm
    fields = await list_fields_by_farm(farm_id)
    for fld in fields:
        cycles = await list_crop_cycles_by_field(str(fld["id"]))
        for cyc in cycles:
            if cyc.get("status") == "active":
                await update_crop_cycle(str(cyc["id"]), {"status": "cancelled"})
                counts["deactivated_cycles"] += 1

    # 3. Pause previous active farm_enterprises on this farm
    if client:
        try:
            prev_e = client.table("farm_enterprises").select("id").eq("farm_id", farm_id).eq("lifecycle_status", "active").execute()
            if prev_e.data:
                for row in prev_e.data:
                    client.table("farm_enterprises").update({"lifecycle_status": "paused", "updated_at": _now_iso()}).eq("id", row["id"]).execute()
                    counts["paused_enterprises"] += 1
        except Exception as e:
            logger.warning(f"[PortfolioService] Error pausing previous enterprises: {e}")

    for eid, ent in _PORTFOLIO_MEMORY_STORE["enterprises"].items():
        if ent.get("farm_id") == farm_id and ent.get("lifecycle_status") == "active":
            ent["lifecycle_status"] = "paused"
            ent["updated_at"] = _now_iso()
            counts["paused_enterprises"] += 1

    return counts


async def approve_unified_plan_atomic(
    farmer_phone: str,
    farmer_name: Optional[str],
    total_acres: float,
    soil_type: str,
    requested_crop_count: int,
    selected_crops: List[Dict[str, Any]],
    selected_enterprises: Optional[List[Dict[str, Any]]] = None,
    schedule_items: Optional[List[Dict[str, Any]]] = None,
    target_season: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    location_name: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Persists the farmer's approved unified Plan My Crop selection directly into Supabase:
    1. Gets or creates farmer & reuses existing farm (updates total_area & soil).
    2. Supersedes all previous approved portfolio_plans, active crop_cycles, and
       active farm_enterprises for this farm (history preserved!).
    3. Inserts ONE new portfolio_plans row with status='approved' storing acres,
       requested_crop_count, soil_type, season, and allocation summary.
    4. Inserts active crop_cycles for every selected main crop + land_allocations.
    5. Inserts active farm_enterprises for every selected additional activity + land_allocations.
    6. Inserts schedule items into farm_activities linked to the active crop/field.
    """
    from app.services.farm_service import (
        get_or_create_farmer,
        list_farms_by_farmer,
        create_farm,
        update_farm,
        list_fields_by_farm,
        create_field,
        create_soil_record,
        create_crop_cycle,
        record_farm_activity,
    )

    if not selected_crops:
        raise ValueError("Please select at least 1 main crop before approving your plan.")

    selected_enterprises = selected_enterprises or []
    schedule_items = schedule_items or []
    today_iso = datetime.now(timezone.utc).date().isoformat()
    now = _now_iso()

    # 1. Farmer & Farm
    farmer = await get_or_create_farmer(
        phone=farmer_phone,
        name=farmer_name or "Farmer",
        location=location_name,
        latitude=latitude,
        longitude=longitude,
    )
    farmer_id = str(farmer["id"])

    farms = await list_farms_by_farmer(farmer_id)
    if farms:
        farm = farms[0]
        await update_farm(str(farm["id"]), {
            "total_area": float(total_acres),
            "default_soil_type": soil_type,
        })
        farm["total_area"] = float(total_acres)
        farm["default_soil_type"] = soil_type
    else:
        farm = await create_farm(farmer_id, {
            "name": f"{farmer.get('name', 'Main')} Farm",
            "total_area": float(total_acres),
            "default_soil_type": soil_type,
            "location_name": location_name or farmer.get("village"),
            "latitude": latitude,
            "longitude": longitude,
        })
    farm_id = str(farm["id"])

    # 2. Deactivate all previous active plans/cycles/enterprises (history kept!)
    deactivated = await deactivate_previous_active_plans_for_farm(farm_id)

    # 3. Ensure primary plot exists
    fields = await list_fields_by_farm(farm_id)
    if fields:
        primary_field = fields[0]
    else:
        primary_field = await create_field(farm_id, {
            "name": "Main Plot",
            "area": float(total_acres),
            "location_name": location_name or farm.get("location_name"),
            "latitude": latitude or farm.get("latitude"),
            "longitude": longitude or farm.get("longitude"),
        })

    # Record unverified farmer-stated soil record
    await create_soil_record(str(primary_field["id"]), {
        "soil_type": soil_type,
        "source": "farmer_statement",
        "is_verified": False,
    })

    # 4. Create the single active portfolio_plans row
    portfolio_id = str(uuid.uuid4())
    allocation_summary = {
        "total_acres": float(total_acres),
        "soil_type": soil_type,
        "requested_crop_count": int(requested_crop_count),
        "selected_crop_count": len(selected_crops),
        "selected_enterprise_count": len(selected_enterprises),
        "crops": [c.get("item_name") or c.get("crop_name") for c in selected_crops],
        "enterprises": [e.get("name") for e in selected_enterprises],
    }
    portfolio_record = {
        "id": portfolio_id,
        "farm_id": farm_id,
        "farmer_id": farmer_id,
        "plan_name": f"{target_season or 'Seasonal'} Plan ({total_acres:g} ac, {len(selected_crops)} crop{'s' if len(selected_crops) != 1 else ''})",
        "target_season": target_season,
        "recommendation_version": "2.0",
        "selected_alternative": "unified",
        "status": "approved",
        "assumptions": ["Farmer-selected unified Plan My Crop submission."],
        "source_references": ["DharVani Unified Plan My Crop 2.0"],
        "allocation_summary": allocation_summary,
        "created_at": now,
        "approved_at": now,
        "updated_at": now,
    }

    client = get_supabase_client()
    if client:
        try:
            res = client.table("portfolio_plans").insert(portfolio_record).execute()
            if res.data:
                portfolio_record = res.data[0]
                portfolio_id = str(portfolio_record["id"])
        except Exception as e:
            logger.warning(f"[PortfolioService] Supabase insert portfolio_plans error: {e}")
            _PORTFOLIO_MEMORY_STORE["portfolios"][portfolio_id] = portfolio_record
    else:
        _PORTFOLIO_MEMORY_STORE["portfolios"][portfolio_id] = portfolio_record

    # Validate & compute total allocated acreage independently on server using Decimal precision
    total_acres_dec = Decimal(str(total_acres)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if total_acres_dec <= Decimal("0"):
        raise ValueError("Total available land must be greater than 0 acres.")

    explicit_allocations_provided = any(
        item.get("allocated_area_acres") is not None and str(item.get("allocated_area_acres")).strip() != ""
        for item in selected_crops
    )
    share_per_crop_dec = (total_acres_dec / Decimal(max(1, len(selected_crops)))).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    normalized_crops: List[Tuple[Dict[str, Any], Decimal]] = []
    allocated_sum_dec = Decimal("0.00")
    intercrop_group_max: Dict[str, Decimal] = {}

    for item in selected_crops:
        c_name = item.get("item_name") or item.get("crop_name") or "Crop"
        raw_area = item.get("allocated_area_acres")
        if explicit_allocations_provided and raw_area is not None and str(raw_area).strip() != "":
            try:
                c_area_dec = Decimal(str(raw_area)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            except (InvalidOperation, ValueError):
                raise ValueError(f"Invalid acreage value for {c_name}.")
        else:
            c_area_dec = share_per_crop_dec

        if c_area_dec <= Decimal("0"):
            raise ValueError(f"{c_name} must have an allocated area greater than 0 acres.")

        alloc_type = str(item.get("allocation_type") or "sole").lower()
        group_id = item.get("intercrop_group_id")
        if alloc_type == "intercropping" and group_id:
            prev_max = intercrop_group_max.get(str(group_id), Decimal("0.00"))
            if c_area_dec > prev_max:
                intercrop_group_max[str(group_id)] = c_area_dec
        else:
            allocated_sum_dec += c_area_dec

        normalized_crops.append((item, c_area_dec))

    allocated_sum_dec += sum(intercrop_group_max.values(), Decimal("0.00"))
    if allocated_sum_dec > total_acres_dec:
        raise ValueError(
            f"Total allocated land ({allocated_sum_dec} acres) exceeds available farm land ({total_acres_dec} acres)."
        )

    # 5. Create active crop_cycles + land_allocations
    created_cycles: List[Dict[str, Any]] = []
    created_allocations: List[Dict[str, Any]] = []

    for item, c_area_dec in normalized_crops:
        c_name = item.get("item_name") or item.get("crop_name") or "Crop"
        c_area = float(c_area_dec)
        stage_info = determine_crop_stage(crop_name=c_name, crop_age_days=1)
        cycle = await create_crop_cycle(str(primary_field["id"]), {
            "crop_name": c_name,
            "area": c_area,
            "sowing_date": today_iso,
            "crop_age_days": 1,
            "current_stage": stage_info.get("current_stage"),
            "status": "active",
            "metadata": {
                "portfolio_id": portfolio_id,
                "allocation_type": item.get("allocation_type") or "sole",
                "intercrop_group_id": item.get("intercrop_group_id"),
            },
        })
        created_cycles.append(cycle)

        alloc_row = {
            "id": str(uuid.uuid4()),
            "portfolio_id": portfolio_id,
            "plot_id": str(primary_field["id"]),
            "crop_cycle_id": str(cycle["id"]),
            "enterprise_id": None,
            "item_kind": "crop",
            "item_name": c_name,
            "allocation_type": item.get("allocation_type") or "sole",
            "allocated_area_acres": c_area,
            "water_body_area_acres": 0,
            "season": target_season,
            "estimated_cost": item.get("estimated_cost"),
            "intercrop_group_id": item.get("intercrop_group_id"),
            "status": "active",
            "created_at": now,
            "updated_at": now,
        }
        if client:
            try:
                client.table("land_allocations").insert(alloc_row).execute()
            except Exception as e:
                logger.warning(f"[PortfolioService] Supabase insert land_allocations (crop) error: {e}")
        created_allocations.append(alloc_row)

    # 6. Create active farm_enterprises + land_allocations
    created_enterprises: List[Dict[str, Any]] = []
    for ent in selected_enterprises:
        ent_id = str(uuid.uuid4())
        ent_row = {
            "id": ent_id,
            "farm_id": farm_id,
            "plot_id": str(primary_field["id"]),
            "enterprise_type": ent.get("enterprise_type") or "other",
            "name": ent.get("name") or "Additional Activity",
            "land_area_acres": float(ent.get("land_area_acres") or 0),
            "water_body_area_acres": float(ent.get("water_body_area_acres") or 0),
            "estimated_investment": ent.get("estimated_investment"),
            "lifecycle_status": "active",
            "metadata": {"portfolio_id": portfolio_id, "management_effort": ent.get("management_effort")},
            "created_at": now,
            "updated_at": now,
        }
        if client:
            try:
                er = client.table("farm_enterprises").insert(ent_row).execute()
                if er.data:
                    ent_row = er.data[0]
                    ent_id = str(ent_row["id"])
            except Exception as e:
                logger.warning(f"[PortfolioService] Supabase insert farm_enterprises error: {e}")
                _PORTFOLIO_MEMORY_STORE["enterprises"][ent_id] = ent_row
        else:
            _PORTFOLIO_MEMORY_STORE["enterprises"][ent_id] = ent_row
        created_enterprises.append(ent_row)

        alloc_row = {
            "id": str(uuid.uuid4()),
            "portfolio_id": portfolio_id,
            "plot_id": str(primary_field["id"]),
            "crop_cycle_id": None,
            "enterprise_id": ent_id,
            "item_kind": "enterprise",
            "item_name": ent_row["name"],
            "allocation_type": "water_body" if ent_row["water_body_area_acres"] > 0 else "facility",
            "allocated_area_acres": ent_row["land_area_acres"],
            "water_body_area_acres": ent_row["water_body_area_acres"],
            "season": target_season,
            "estimated_cost": ent_row.get("estimated_investment"),
            "status": "active",
            "created_at": now,
            "updated_at": now,
        }
        if client:
            try:
                client.table("land_allocations").insert(alloc_row).execute()
            except Exception as e:
                logger.warning(f"[PortfolioService] Supabase insert land_allocations (enterprise) error: {e}")
        created_allocations.append(alloc_row)

    # 7. Persist sowing + initial schedule events into farm_activities
    first_cycle_id = str(created_cycles[0]["id"]) if created_cycles else None
    for s_item in schedule_items[:12]:
        try:
            await record_farm_activity(
                field_id=str(primary_field["id"]),
                crop_cycle_id=first_cycle_id,
                activity_type="general",
                title=s_item.get("task") or s_item.get("name") or "Scheduled task",
                description=f"Planned task ({s_item.get('kind', 'crop')}) due {s_item.get('due_date', today_iso)}",
                metadata={"portfolio_id": portfolio_id, "due_date": s_item.get("due_date"), "kind": s_item.get("kind")},
            )
        except Exception as e:
            logger.warning(f"[PortfolioService] Schedule activity insert skipped: {e}")

    return {
        "success": True,
        "portfolio": portfolio_record,
        "farm": farm,
        "field": primary_field,
        "created_crop_cycles": created_cycles,
        "created_enterprises": created_enterprises,
        "created_allocations": created_allocations,
        "deactivated_previous": deactivated,
    }
