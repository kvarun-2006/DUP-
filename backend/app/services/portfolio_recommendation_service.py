"""
DharVani — Plan My Crop 2.0 (Stage 2: Smart Farm Portfolio Recommendation Engine)

Hybrid deterministic + AI architecture:
- Deterministic layer owns suitability filtering, seasonal checks, water
  constraints, intercropping compatibility, pond/enterprise preconditions,
  strict budget limits, and financial arithmetic.
- AI layer (Fireworks GLM-5.3-Flash) is used ONLY to enrich farmer-friendly
  explanations grounded in already-validated portfolios; never overrides rules
  or fabricates soil tests, market prices, yields, or guaranteed profits.
"""

import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.services.crop_planning_service import (
    OFFLINE_AGRONOMIC_KNOWLEDGE,
    get_verified_crop_schemes,
    resolve_agricultural_season,
)
from app.services.llm_service import _call_fireworks_chat
from app.services.portfolio_service import (
    GROUNDED_CROP_CATALOG,
    _find_catalog_entry,
    _normalize_crop_key,
    list_fields_by_farm,
    validate_land_allocations,
)

logger = logging.getLogger("dharvani.portfolio_recommender")

# Baseline per-acre estimates derived strictly from OFFLINE_AGRONOMIC_KNOWLEDGE
def _get_cost_return_reference(crop_name: str, soil_type: str, season: str) -> Dict[str, Any]:
    soil_key = "BLACK" if "BLACK" in (soil_type or "").upper() else "RED"
    season_key = season if season in ("KHARIF", "RABI", "ZAID") else "KHARIF"
    target_key = _normalize_crop_key(crop_name)

    for s_key in (season_key, "KHARIF", "RABI", "ZAID"):
        entries = OFFLINE_AGRONOMIC_KNOWLEDGE.get(soil_key, {}).get(s_key, [])
        for c in entries:
            if _normalize_crop_key(c["crop_name"]) == target_key:
                inv = int(c["investment_per_acre"])
                rev_min = int(c["return_min_per_acre"])
                rev_max = int(c["return_max_per_acre"])
                return {
                    "investment_per_acre": inv,
                    "gross_revenue_min_per_acre": rev_min,
                    "gross_revenue_max_per_acre": rev_max,
                    "duration": c.get("duration_en") or "90 – 120 days",
                    "risk_note": c.get("risk_en") or "Monitor pests and moisture regularly.",
                    "data_quality": "estimated",
                }

    return {
        "investment_per_acre": 18000,
        "gross_revenue_min_per_acre": 28000,
        "gross_revenue_max_per_acre": 40000,
        "duration": "100 – 130 days",
        "risk_note": "Verify exact local input costs and market prices with your AEO before sowing.",
        "data_quality": "assumption",
    }


def _build_factor_completeness(
    plots: List[Dict[str, Any]],
    preferences: Dict[str, Any],
    state: Optional[str],
) -> Dict[str, Any]:
    missing: List[str] = []
    factors = {
        "location": "farmer_provided" if state else "missing",
        "plots": "farmer_provided" if len(plots) > 0 else "missing",
        "soil_type": "farmer_provided" if all(p.get("soil_type") for p in plots) else "missing",
        "soil_lab_test": "missing",  # Always honest unless verified soil_records supplied
        "water_availability": "farmer_provided" if all(p.get("water_availability") or p.get("irrigation_method") for p in plots) else "missing",
        "budget": "farmer_provided" if preferences.get("max_budget") is not None else "missing",
        "labour": "farmer_provided" if preferences.get("available_labour") else "missing",
        "pond_water_body": "farmer_provided" if preferences.get("has_pond") or float(preferences.get("pond_area_acres") or 0) > 0 else "missing",
    }
    for k, status in factors.items():
        if status == "missing":
            missing.append(k)

    critical_missing = [k for k in ("soil_type", "water_availability") if k in missing]
    confidence = "provisional" if critical_missing else "moderate"
    return {
        "factors": factors,
        "missing_factors": missing,
        "confidence": confidence,
        "note": (
            "Some critical plot details (soil/water) are missing; recommendations are provisional."
            if critical_missing
            else "Grounded in provided plot details and ICAR/state university baseline estimates. Soil lab tests and live mandi prices remain unverified."
        ),
    }


def _filter_suitable_crops_for_plot(plot: Dict[str, Any], season_code: str) -> List[Dict[str, Any]]:
    soil = str(plot.get("soil_type") or "BLACK").strip().upper()
    water = str(plot.get("water_availability") or plot.get("irrigation_method") or "moderate").strip().lower()

    suitable: List[Dict[str, Any]] = []
    for entry in GROUNDED_CROP_CATALOG:
        if season_code not in (entry.get("suitable_seasons") or []):
            continue
        prefs = [s.upper() for s in (entry.get("soil_preferences") or [])]
        if prefs and not any(soil in p or p in soil for p in prefs):
            continue
        # Hard water rule: block very_high water crops on rainfed/limited plots
        if entry.get("water_requirement") == "very_high" and water in ("rainfed", "limited"):
            continue
        suitable.append(entry)

    return suitable


def _build_option_financials(allocations: List[Dict[str, Any]]) -> Dict[str, Any]:
    total_cost = 0
    total_gross_min = 0
    total_gross_max = 0
    has_estimated_only = False

    for a in allocations:
        cost = round(float(a.get("estimated_cost") or 0))
        total_cost += cost
        total_gross_min += round(float(a.get("estimated_gross_revenue_min") or 0))
        total_gross_max += round(float(a.get("estimated_gross_revenue_max") or 0))
        if a.get("data_quality") == "assumption":
            has_estimated_only = True

    return {
        "estimated_total_investment": total_cost,
        "estimated_gross_revenue_min": total_gross_min,
        "estimated_gross_revenue_max": total_gross_max,
        "estimated_net_return_min": total_gross_min - total_cost,
        "estimated_net_return_max": total_gross_max - total_cost,
        "financial_disclaimer": (
            "Gross revenue and net return ranges are estimates only (NOT guaranteed profit). "
            "Net return = Gross revenue minus estimated cultivation investment; excludes unforeseen weather/market shocks."
        ),
        "data_quality": "assumption" if has_estimated_only else "estimated",
    }


def _find_intercrop_partner(primary_entry: Dict[str, Any], suitable_entries: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    compat = set(primary_entry.get("intercrop_compatible_with") or [])
    for candidate in suitable_entries:
        if candidate["crop_code"] in compat:
            return candidate
    return None


def _make_crop_allocation(plot: Dict[str, Any], entry: Dict[str, Any], area: float, soil: str, season: str, alloc_type: str = "sole", intercrop_group_id: Optional[str] = None) -> Dict[str, Any]:
    ref = _get_cost_return_reference(entry["crop_name"], soil, season)
    area_rounded = round(float(area), 2)
    est_cost = round(ref["investment_per_acre"] * area_rounded)
    rev_min = round(ref["gross_revenue_min_per_acre"] * area_rounded)
    rev_max = round(ref["gross_revenue_max_per_acre"] * area_rounded)
    return {
        "plot_id": plot.get("id"),
        "plot_name": plot.get("name") or "Plot",
        "item_kind": "crop",
        "item_name": entry["crop_name"],
        "crop_code": entry["crop_code"],
        "crop_category": entry["crop_category"],
        "allocation_type": alloc_type,
        "intercrop_group_id": intercrop_group_id,
        "allocated_area_acres": area_rounded,
        "water_body_area_acres": 0,
        "season": season,
        "soil_type": soil,
        "water_requirement": entry.get("water_requirement"),
        "rotation_benefits": entry.get("rotation_benefits"),
        "source_reference": entry.get("source_reference"),
        "estimated_cost": est_cost,
        "estimated_gross_revenue_min": rev_min,
        "estimated_gross_revenue_max": rev_max,
        "estimated_duration": ref["duration"],
        "risk_note": ref["risk_note"],
        "data_quality": ref["data_quality"],
    }


# Grounded optional non-crop enterprise opportunities (never forced; never auto-suggest aquaculture)
ADDITIONAL_OPPORTUNITIES_CATALOG: List[Dict[str, Any]] = [
    {
        "enterprise_type": "beekeeping",
        "name": "Beekeeping (Apiculture)",
        "management_effort": "low",
        "why_suitable": "Complements flowering crops (cotton, pulses, sunflower, horticulture) through natural pollination while using minimal land.",
        "required_space": "Small shaded corner / bund space (~2–5 bee boxes); no arable land reduction.",
        "estimated_investment": 12000,
        "investment_note": "Provisional estimate for starter boxes/training; confirm local KVIC/Horticulture subsidy.",
        "important_risks": "Pesticide spray drift can harm bee colonies; coordinate sprays and avoid midday spraying.",
        "missing_information": ["Nearby flowering flora availability", "Farmer training/interest"],
        "requires_pond": False,
        "optional": True,
    },
    {
        "enterprise_type": "mushroom",
        "name": "Mushroom Cultivation (Oyster)",
        "management_effort": "moderate",
        "why_suitable": "Uses agricultural residues (paddy straw) and minimal land for a short-cycle supplemental income stream.",
        "required_space": "Small shaded/ventilated room or thatched shed (~100–200 sq ft).",
        "estimated_investment": 15000,
        "investment_note": "Provisional estimate for spawn, bags, and basic shed humidity setup.",
        "important_risks": "Requires daily humidity/cleanliness checks; contamination risk in poor ventilation.",
        "missing_information": ["Shade/indoor room availability", "Local buyer demand"],
        "requires_pond": False,
        "optional": True,
    },
    {
        "enterprise_type": "poultry",
        "name": "Small-Scale Backyard Poultry",
        "management_effort": "moderate",
        "why_suitable": "Provides supplemental eggs/meat income and nutrient-rich manure that supports soil health.",
        "required_space": "Small fenced shelter / homestead space (~100–150 sq ft).",
        "estimated_investment": 18000,
        "investment_note": "Provisional starter estimate for chicks, basic coop, and initial feed.",
        "important_risks": "Daily feeding, vaccination schedule, and predator/biosecurity management required.",
        "missing_information": ["Homestead shelter space", "Veterinary access"],
        "requires_pond": False,
        "optional": True,
    },
    {
        "enterprise_type": "dairy",
        "name": "Dairy / Small Livestock",
        "management_effort": "high",
        "why_suitable": "Regular cash flow when fodder/crop residues are available from cereal or maize cultivation.",
        "required_space": "Dedicated ventilated shed with clean water and fodder storage.",
        "estimated_investment": 55000,
        "investment_note": "Provisional estimate; varies strongly by breed and local market.",
        "important_risks": "High daily labour commitment, fodder cost volatility, and animal health care.",
        "missing_information": ["Daily labour availability", "Shed infrastructure", "Fodder supply"],
        "requires_pond": False,
        "optional": True,
    },
    {
        "enterprise_type": "aquaculture",
        "name": "Aquaculture / Fish Farming",
        "management_effort": "moderate",
        "why_suitable": "Productively utilizes an existing farm pond or water body without reducing arable crop area.",
        "required_space": "Dedicated pond / water body (explicitly declared).",
        "estimated_investment": None,
        "investment_note": "Depends on pond size, fingerling density, and water depth; confirm with Fisheries Dept.",
        "important_risks": "Requires water-quality monitoring (pH, dissolved oxygen) and assured seasonal water.",
        "missing_information": ["Pond depth & seasonal water retention", "Water quality test"],
        "requires_pond": True,
        "optional": True,
    },
]


def build_additional_opportunities(
    mode: str = "none",
    has_pond: bool = False,
    pond_area_acres: float = 0.0,
    max_budget: Optional[float] = None,
) -> List[Dict[str, Any]]:
    """
    Returns strictly optional additional farm activities matching farmer preference.
    - 'none' -> []
    - 'low_management' -> only activities genuinely rated 'low' effort
    - 'all_suitable' -> all eligible activities (aquaculture ONLY if pond declared!)
    """
    clean_mode = (mode or "none").strip().lower()
    if clean_mode == "none":
        return []

    pond_declared = bool(has_pond and float(pond_area_acres or 0) > 0)
    results: List[Dict[str, Any]] = []

    for item in ADDITIONAL_OPPORTUNITIES_CATALOG:
        if item["requires_pond"] and not pond_declared:
            continue
        if clean_mode == "low_management" and item["management_effort"] != "low":
            continue

        entry = dict(item)
        if item["requires_pond"]:
            pond_area = round(float(pond_area_acres), 2)
            entry["water_body_area_acres"] = pond_area
            entry["estimated_investment"] = round(pond_area * 35000)
        if max_budget is not None and entry.get("estimated_investment") is not None:
            entry["within_budget"] = entry["estimated_investment"] <= float(max_budget)
        else:
            entry["within_budget"] = True
        results.append(entry)

    return results


async def generate_portfolio_alternatives(
    plots: List[Dict[str, Any]],
    farm_id: Optional[str] = None,
    target_season: Optional[str] = None,
    state: Optional[str] = "Telangana",
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    requested_crop_count: Optional[int] = None,
    additional_opportunities_mode: str = "none",
    max_budget: Optional[float] = None,
    available_labour: Optional[str] = None,
    risk_tolerance: Optional[str] = "moderate",
    has_pond: bool = False,
    pond_area_acres: float = 0.0,
    interested_enterprises: Optional[List[str]] = None,
    language: str = "en",
) -> Dict[str, Any]:
    """
    Generates up to 2–3 practical, deterministically validated farm portfolio alternatives.
    Never recommends aquaculture unless pond/water-body area is explicitly available.
    """
    if not plots or len(plots) == 0:
        raise ValueError("At least one plot is required to generate portfolio recommendations.")

    # Resolve target season
    if target_season and target_season.strip().upper() in ("KHARIF", "RABI", "ZAID"):
        season_code = target_season.strip().upper()
        season_display = f"{season_code.title()} Season (Farmer Selected)"
    else:
        season_info = resolve_agricultural_season(datetime.now(timezone.utc), state)
        season_code = season_info["season"]
        season_display = season_info["season_name"]

    preferences = {
        "max_budget": max_budget,
        "available_labour": available_labour,
        "risk_tolerance": risk_tolerance,
        "has_pond": has_pond,
        "pond_area_acres": pond_area_acres,
        "interested_enterprises": interested_enterprises or [],
    }
    completeness = _build_factor_completeness(plots, preferences, state)

    # Optional live weather context (Stage 5) — never fabricated if unavailable
    weather_summary: Optional[Dict[str, Any]] = None
    if latitude is not None and longitude is not None:
        try:
            from app.services.weather_service import get_weather_context
            w = await get_weather_context(float(latitude), float(longitude))
            if w and w.get("available"):
                weather_summary = {
                    "available": True,
                    "source": w.get("source") or "Open-Meteo",
                    "temperature_c": w.get("temperature_c") or w.get("temperature"),
                    "humidity_pct": w.get("humidity_pct") or w.get("humidity"),
                    "precipitation_probability": w.get("precipitation_probability"),
                    "hints": w.get("agricultural_hints") or w.get("hints") or [],
                }
                completeness["factors"]["weather"] = "verified"
            else:
                completeness["factors"]["weather"] = "missing"
                if "weather" not in completeness["missing_factors"]:
                    completeness["missing_factors"].append("weather")
        except Exception as w_err:
            logger.warning(f"[PortfolioRecommender] Live weather unavailable: {w_err}")
            completeness["factors"]["weather"] = "missing"
            if "weather" not in completeness["missing_factors"]:
                completeness["missing_factors"].append("weather")
    else:
        completeness["factors"]["weather"] = "missing"
        if "weather" not in completeness["missing_factors"]:
            completeness["missing_factors"].append("weather")

    # Filter suitable crops per plot deterministically
    per_plot_candidates: List[tuple] = []
    for plot in plots:
        candidates = _filter_suitable_crops_for_plot(plot, season_code)
        if candidates:
            per_plot_candidates.append((plot, candidates))

    if not per_plot_candidates:
        return {
            "success": True,
            "season": season_code,
            "season_display": season_display,
            "completeness": completeness,
            "alternatives": [],
            "message": f"No grounded crop candidates matched your plot soil/water conditions for {season_display}.",
        }

    alternatives: List[Dict[str, Any]] = []

    # ------------------------------------------------------------------
    # Option A: Lower Investment (lowest estimated cost crop per plot)
    # ------------------------------------------------------------------
    opt_a_allocs: List[Dict[str, Any]] = []
    for plot, candidates in per_plot_candidates:
        soil = str(plot.get("soil_type") or "BLACK").upper()
        cheapest = min(
            candidates,
            key=lambda c: _get_cost_return_reference(c["crop_name"], soil, season_code)["investment_per_acre"],
        )
        opt_a_allocs.append(_make_crop_allocation(plot, cheapest, float(plot.get("area") or 1), soil, season_code))

    opt_a_fin = _build_option_financials(opt_a_allocs)
    if max_budget is None or opt_a_fin["estimated_total_investment"] <= float(max_budget):
        alternatives.append({
            "option_id": "option_a_lower_investment",
            "title": "Option A — Lower Investment",
            "strategy": "lower_investment",
            "summary": "Prioritizes lower upfront cultivation cost per plot while matching soil, season, and water availability.",
            "why_selected": "Selected the lowest-input suitable crop on each plot to reduce financial exposure.",
            "allocations": opt_a_allocs,
            "financials": opt_a_fin,
            "risk_level": "low",
            "assumptions": [
                "Costs use regional ICAR/state university baseline averages, not live dealer quotes.",
                "Soil lab nutrient values (pH/NPK) are unverified.",
            ],
            "source_references": ["ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog"],
        })

    # ------------------------------------------------------------------
    # Option B: Balanced Diversification (multi-plot or intercropping)
    # ------------------------------------------------------------------
    opt_b_allocs: List[Dict[str, Any]] = []
    used_codes = set()
    for plot, candidates in per_plot_candidates:
        soil = str(plot.get("soil_type") or "BLACK").upper()
        area = float(plot.get("area") or 1)
        primary = next((c for c in candidates if c["crop_code"] not in used_codes), candidates[0])
        used_codes.add(primary["crop_code"])

        partner = _find_intercrop_partner(primary, candidates)
        if len(per_plot_candidates) == 1 and partner:
            # Single plot -> propose grounded intercropping pair sharing plot area
            group_id = f"ic-{plot.get('id') or 'plot1'}"
            opt_b_allocs.append(_make_crop_allocation(plot, primary, area, soil, season_code, alloc_type="intercropping", intercrop_group_id=group_id))
            opt_b_allocs.append(_make_crop_allocation(plot, partner, area, soil, season_code, alloc_type="intercropping", intercrop_group_id=group_id))
        else:
            opt_b_allocs.append(_make_crop_allocation(plot, primary, area, soil, season_code))

    # Avoid duplicating Option A identically
    sig_a = [(a["plot_id"], a["crop_code"]) for a in opt_a_allocs]
    sig_b = [(a["plot_id"], a["crop_code"]) for a in opt_b_allocs]
    opt_b_fin = _build_option_financials(opt_b_allocs)
    if sig_b != sig_a and (max_budget is None or opt_b_fin["estimated_total_investment"] <= float(max_budget)):
        alternatives.append({
            "option_id": "option_b_diversified",
            "title": "Option B — Balanced Diversification",
            "strategy": "balanced_diversification",
            "summary": "Diversifies across plots or compatible intercropping pairs to spread pest and market risk.",
            "why_selected": "Avoids monoculture by combining complementary crops suited to each plot.",
            "allocations": opt_b_allocs,
            "financials": opt_b_fin,
            "risk_level": "moderate",
            "assumptions": [
                "Intercropping requires appropriate row spacing and compatible pest management.",
                "Yields and market prices fluctuate seasonally.",
            ],
            "source_references": ["ICAR / PJTSAU / ANGRAU existing DharVani agronomic catalog"],
        })

    # ------------------------------------------------------------------
    # Option C: Integrated Farming (ONLY when explicit resources provided)
    # ------------------------------------------------------------------
    interested = {str(x).lower() for x in (interested_enterprises or [])}
    can_suggest_aquaculture = bool(has_pond and float(pond_area_acres or 0) > 0)
    non_aqua_interest = [e for e in interested if e in ("poultry", "dairy", "goat_rearing", "beekeeping", "mushroom")]

    if can_suggest_aquaculture or non_aqua_interest:
        base_allocs = list(opt_b_allocs if opt_b_allocs else opt_a_allocs)
        enterprise_notes: List[str] = []

        if can_suggest_aquaculture:
            pond_area = round(float(pond_area_acres), 2)
            base_allocs.append({
                "plot_id": None,
                "plot_name": "Dedicated Pond / Water Body",
                "item_kind": "enterprise",
                "enterprise_type": "aquaculture",
                "item_name": "Integrated Aquaculture (Fish Pond)",
                "allocation_type": "water_body",
                "allocated_area_acres": 0,
                "water_body_area_acres": pond_area,
                "season": season_code,
                "estimated_cost": round(pond_area * 35000),
                "estimated_gross_revenue_min": round(pond_area * 55000),
                "estimated_gross_revenue_max": round(pond_area * 85000),
                "estimated_duration": "6 – 9 months",
                "risk_note": "Requires pond water-quality monitoring (DO/pH) and local Fisheries Dept. guidance.",
                "data_quality": "assumption",
            })
            enterprise_notes.append(f"Aquaculture uses {pond_area} acres of separate pond area (does not reduce arable land).")
        elif non_aqua_interest:
            ent_type = non_aqua_interest[0]
            base_allocs.append({
                "plot_id": None,
                "plot_name": "Farm Homestead / Facility",
                "item_kind": "enterprise",
                "enterprise_type": ent_type,
                "item_name": f"Integrated {ent_type.replace('_', ' ').title()}",
                "allocation_type": "facility",
                "allocated_area_acres": 0,
                "water_body_area_acres": 0,
                "season": season_code,
                "estimated_cost": 20000,
                "estimated_gross_revenue_min": 30000,
                "estimated_gross_revenue_max": 48000,
                "estimated_duration": "Ongoing / seasonal",
                "risk_note": "Maintain biosecurity and verify local veterinary/extension guidance.",
                "data_quality": "assumption",
            })
            enterprise_notes.append("Manure and crop residues can complement soil health via nutrient recycling.")

        opt_c_fin = _build_option_financials(base_allocs)
        if max_budget is None or opt_c_fin["estimated_total_investment"] <= float(max_budget):
            alternatives.append({
                "option_id": "option_c_integrated",
                "title": "Option C — Integrated Farming",
                "strategy": "integrated_farming",
                "summary": "Combines crop cultivation with an eligible non-crop enterprise based on your declared farm resources.",
                "why_selected": " ".join(enterprise_notes),
                "allocations": base_allocs,
                "financials": opt_c_fin,
                "risk_level": "moderate",
                "assumptions": [
                    "Enterprise figures are provisional planning estimates; confirm species/breeds with local Fisheries or Livestock departments.",
                ],
                "source_references": ["DharVani IFS planning model (provisional enterprise baselines)"],
            })

    # Attach grounded government scheme guidance (marked guidance-only)
    all_schemes = []
    seen_schemes = set()
    for alt in alternatives:
        for alloc in alt["allocations"]:
            if alloc["item_kind"] == "crop":
                for sc in get_verified_crop_schemes(alloc["item_name"], state or "Telangana", "BLACK", season_code):
                    if sc["name"] not in seen_schemes:
                        seen_schemes.add(sc["name"])
                        all_schemes.append(sc)

    # Build requested primary crop plan note if requested_crop_count cannot be met
    requested_crop_count_note: Optional[str] = None
    unique_suitable_codes = {}
    for _, cands in per_plot_candidates:
        for c in cands:
            unique_suitable_codes[c["crop_code"]] = c
    max_feasible_crops = len(unique_suitable_codes)

    if requested_crop_count is not None and requested_crop_count > max_feasible_crops:
        requested_crop_count_note = (
            f"You requested {requested_crop_count} main crops, but only {max_feasible_crops} suitable crop(s) "
            f"passed your soil, season, and water constraints. DharVani will not force unsuitable crops."
        )

    # Optional separate additional income opportunities (never mixed with main crops!)
    additional_opportunities = build_additional_opportunities(
        mode=additional_opportunities_mode,
        has_pond=has_pond,
        pond_area_acres=pond_area_acres,
        max_budget=max_budget,
    )

    # Build a unified main crop plan respecting requested_crop_count when provided
    main_crop_plan: List[Dict[str, Any]] = []
    if requested_crop_count is not None and requested_crop_count >= 1:
        desired = min(requested_crop_count, max_feasible_crops)
        chosen_codes = set()
        if len(per_plot_candidates) >= desired:
            # Separate plot allocation
            for i in range(desired):
                plot, cands = per_plot_candidates[i]
                soil = str(plot.get("soil_type") or "BLACK").upper()
                pick = next((c for c in cands if c["crop_code"] not in chosen_codes), cands[0])
                chosen_codes.add(pick["crop_code"])
                main_crop_plan.append(_make_crop_allocation(plot, pick, float(plot.get("area") or 1), soil, season_code, alloc_type="sole"))
        else:
            # Fewer plots than requested crops -> split first plot area or intercrop compatibly
            base_plot, base_cands = per_plot_candidates[0]
            soil = str(base_plot.get("soil_type") or "BLACK").upper()
            base_area = float(base_plot.get("area") or 1)
            picked = []
            for c in base_cands:
                if c["crop_code"] not in chosen_codes and len(picked) < desired:
                    chosen_codes.add(c["crop_code"])
                    picked.append(c)

            if len(picked) == 1:
                main_crop_plan.append(_make_crop_allocation(base_plot, picked[0], base_area, soil, season_code, alloc_type="sole"))
            else:
                share = round(base_area / len(picked), 2)
                for idx, entry in enumerate(picked):
                    alloc_type = "sole"
                    group_id = None
                    if idx == 1 and entry["crop_code"] in set(picked[0].get("intercrop_compatible_with") or []):
                        alloc_type = "intercropping"
                        group_id = f"ic-{base_plot.get('id') or 'plot1'}"
                        alloc_area = base_area
                        main_crop_plan[0]["allocation_type"] = "intercropping"
                        main_crop_plan[0]["intercrop_group_id"] = group_id
                        main_crop_plan[0]["allocated_area_acres"] = base_area
                    else:
                        alloc_area = share
                    main_crop_plan.append(
                        _make_crop_allocation(base_plot, entry, alloc_area, soil, season_code, alloc_type=alloc_type, intercrop_group_id=group_id)
                    )

    # All grounded suitable crop options so the farmer can choose instead of us fixing one crop
    suitable_main_crop_options: List[Dict[str, Any]] = []
    seen_option_codes = set()
    for plot, cands in per_plot_candidates:
        soil = str(plot.get("soil_type") or "BLACK").upper()
        area = float(plot.get("area") or 1)
        for entry in cands:
            if entry["crop_code"] in seen_option_codes:
                continue
            seen_option_codes.add(entry["crop_code"])
            suitable_main_crop_options.append(
                _make_crop_allocation(plot, entry, area, soil, season_code, alloc_type="sole")
            )

    return {
        "success": True,
        "farm_id": farm_id,
        "season": season_code,
        "season_display": season_display,
        "state": state,
        "weather": weather_summary,
        "completeness": completeness,
        "requested_crop_count": requested_crop_count,
        "requested_crop_count_note": requested_crop_count_note,
        "suitable_main_crop_options": suitable_main_crop_options,
        "main_crop_plan": main_crop_plan,
        "additional_opportunities_mode": additional_opportunities_mode,
        "additional_opportunities": additional_opportunities,
        "alternatives": alternatives,
        "government_support": all_schemes,
        "government_note": "Scheme listings are for guidance only; final eligibility is verified by the Agriculture Department.",
        "engine": "DharVani Hybrid Deterministic Portfolio Engine v2.0",
        "disclaimer": (
            "All investments, gross revenues, and net return ranges are estimates, NOT guaranteed profits. "
            "No crop cycles are activated until you explicitly approve a portfolio."
        ),
    }
