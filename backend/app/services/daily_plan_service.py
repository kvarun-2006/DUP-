"""
DharVani — Per-Crop-Cycle Dynamic Daily Plan Service (24-Hour Lock)

Generates a personalized daily farming plan for a specific crop cycle based on:
- Crop name, field area, and soil/irrigation context
- Exact crop age (days since sowing) and current growth stage
- Current agricultural season (Kharif / Rabi / Zaid)
- Today's weather forecast (temperature, humidity, rain probability, wind)

Persistence & 24-Hour Guarantee:
- Generated ONCE per crop cycle and locked for 24 hours.
- Persisted to Supabase `farm_activities` (activity_type='general',
  title prefix '[DAILY_PLAN]', JSON payload in description) AND cached in memory
  so refreshes, tab switches, and server restarts never regenerate it early.
- Regenerates automatically only after 24 hours have elapsed.
"""

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.services.ai_provider_service import _clean_json_response, call_fireworks_chat
from app.services.crop_lifecycle_service import calculate_crop_age, determine_crop_stage
from app.services.crop_planning_service import resolve_agricultural_season
from app.services.farm_service import (
    get_crop_cycle_by_id,
    get_farm_by_id,
    get_field_by_id,
    get_soil_record_by_field,
    list_activities_by_field,
    record_farm_activity,
)
from app.services.weather_service import get_weather_context

logger = logging.getLogger("dharvani.daily_plan_service")

DAILY_PLAN_PREFIX = "[DAILY_PLAN]"
DAILY_PLAN_TTL = timedelta(hours=24)

# In-memory cache keyed by (crop_cycle_id, language) so each language keeps its own 24h lock
_DAILY_PLAN_CACHE: Dict[str, Dict[str, Any]] = {}


def _normalize_lang(language: Optional[str]) -> str:
    raw = str(language or "en").strip().lower()
    if raw.startswith("te") or "telugu" in raw:
        return "te"
    if raw.startswith("hi") or "hindi" in raw:
        return "hi"
    return "en"


def _lang_display_name(lang: str) -> str:
    if lang == "te":
        return "Telugu (తెలుగు)"
    if lang == "hi":
        return "Hindi (हिंदी)"
    return "English"


def _cache_key(crop_cycle_id: str, lang: str) -> str:
    return f"{crop_cycle_id}::{lang}"


def _plan_title_prefix(lang: str) -> str:
    return f"{DAILY_PLAN_PREFIX}[{lang}]"


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        cleaned = str(ts).replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _is_still_valid(plan: Dict[str, Any], now: datetime) -> bool:
    expires_at = _parse_iso(plan.get("expires_at"))
    if not expires_at:
        gen_at = _parse_iso(plan.get("generated_at"))
        if not gen_at:
            return False
        expires_at = gen_at + DAILY_PLAN_TTL
    return now < expires_at


def _remaining_hours(plan: Dict[str, Any], now: datetime) -> float:
    expires_at = _parse_iso(plan.get("expires_at"))
    if not expires_at:
        return 0.0
    delta_sec = max(0.0, (expires_at - now).total_seconds())
    return round(delta_sec / 3600.0, 1)


def _build_weather_adjusted_tasks(
    crop_name: str,
    crop_age_days: int,
    stage_info: Dict[str, Any],
    season: str,
    weather: Dict[str, Any],
    soil_type: Optional[str],
    lang: str = "en",
) -> List[Dict[str, Any]]:
    """
    Deterministic, context-specific daily tasks derived strictly from this crop's
    growth stage, age, season, and today's real weather in Telugu, Hindi, or English.
    """
    tasks: List[Dict[str, Any]] = []

    temp = weather.get("temperature_c")
    humidity = weather.get("relative_humidity_pct")
    rain_prob = weather.get("precipitation_probability_pct") or 0
    wind_kmh = weather.get("wind_speed_kmh") or 0
    precip_mm = weather.get("precipitation_mm") or 0

    stage_name = (
        stage_info.get("current_stage_te")
        if lang == "te" and stage_info.get("current_stage_te")
        else stage_info.get("current_stage") or "Early Growth"
    )
    care_list = stage_info.get("stage_care_activities") or []

    if lang == "te":
        tasks.append({
            "time_slot": "ఉదయం (6:30 – 9:00)",
            "title": f"{crop_name} • రోజు {crop_age_days} ({stage_name})",
            "detail": f"{season} సీజన్‌లో {crop_name} పొలంలో మొక్కల ఆరోగ్యం, తేమ మరియు ప్రారంభ పురుగులు/కలుపు ఉన్నాయో పరిశీలించండి.",
            "category": "crop_care",
            "priority": "HIGH",
        })
        if precip_mm > 1.0 or rain_prob >= 60:
            tasks.append({
                "time_slot": "మధ్యాహ్నం తనిఖీ",
                "title": "నీటి తడి & పిచికారీ వాయిదా వేయండి (వర్షం అవకాశం)",
                "detail": f"ఈరోజు వర్షం అవకాశం {rain_prob}% ఉంది. {crop_name} పంటకు నీరు పెట్టడం, ఎరువులు లేదా పిచికారీ ఆపి, నీరు నిల్వ ఉండకుండా కాలువలు శుభ్రంగా ఉంచండి.",
                "category": "weather_alert",
                "priority": "HIGH",
            })
        elif wind_kmh >= 18:
            tasks.append({
                "time_slot": "ఉదయం ఆలస్యంగా",
                "title": "గాలి ఎక్కువగా ఉంది — పిచికారీ నివారించండి",
                "detail": f"ఈరోజు గాలి వేగం {wind_kmh} కి.మీ/గం. మందుల పిచికారీ వాయిదా వేసి, {crop_name} పొలంలో తేమ మరియు కలుపు పరిశీలనపై దృష్టి పెట్టండి.",
                "category": "weather_alert",
                "priority": "MEDIUM",
            })
        elif temp is not None and temp >= 35:
            tasks.append({
                "time_slot": "సాయంత్రం (4:30 – 6:30)",
                "title": "వేడి నుండి రక్షణకు తేలికపాటి నీటి తడి",
                "detail": f"ఈరోజు ఉష్ణోగ్రత {temp}°C ఉంది. వేడి ఒత్తిడిని తగ్గించడానికి {crop_name} పంటకు సాయంత్రం తేలికపాటి నీటి తడి ఇవ్వండి.",
                "category": "irrigation",
                "priority": "HIGH",
            })
        else:
            tasks.append({
                "time_slot": "మధ్యాహ్నానికి ముందు",
                "title": "నేల తేమ & నీటి తడి పరిశీలన",
                "detail": f"ఈరోజు వాతావరణం ({temp}°C, వర్షం అవకాశం {rain_prob}%) సాధారణ పనులకు అనుకూలంగా ఉంది. నీరు పెట్టే ముందు పై 2 అంగుళాల నేల తేమను చెక్ చేయండి.",
                "category": "irrigation",
                "priority": "MEDIUM",
            })
        if humidity is not None and humidity >= 75:
            tasks.append({
                "time_slot": "సాయంత్రం పరిశీలన",
                "title": f"శిలీంధ్ర తెగుళ్లపై అప్రమత్తత ({humidity}% తేమ)",
                "detail": f"గాలిలో తేమ ({humidity}%) ఎక్కువగా ఉన్నందున {crop_name} ఆకులపై మచ్చలు లేదా బూజు లక్షణాలు ఉన్నాయో పరిశీలించండి.",
                "category": "pest_disease",
                "priority": "HIGH",
            })
        else:
            tasks.append({
                "time_slot": "సాయంత్రం (4:30 – 6:00)",
                "title": f"రోజు {crop_age_days} {crop_name} పరిశీలన నమోదు",
                "detail": f"మొలక/పెరుగుదల సమానత్వం, కలుపు మరియు పురుగుల ఉధృతిని గమనించి అవసరమైతే మీ AEO సలహా తీసుకోండి.",
                "category": "monitoring",
                "priority": "LOW",
            })
        return tasks

    if lang == "hi":
        tasks.append({
            "time_slot": "सुबह (6:30 – 9:00)",
            "title": f"{crop_name} • दिन {crop_age_days} ({stage_name})",
            "detail": f"{season} मौसम में {crop_name} की बढ़वार, नमी और शुरुआती कीट/खरपतवार की जाँच करें।",
            "category": "crop_care",
            "priority": "HIGH",
        })
        if precip_mm > 1.0 or rain_prob >= 60:
            tasks.append({
                "time_slot": "दोपहर जाँच",
                "title": "सिंचाई व छिड़काव स्थगित करें (बारिश की संभावना)",
                "detail": f"आज बारिश की संभावना {rain_prob}% है। {crop_name} में सिंचाई व छिड़काव टालें और जल निकासी साफ रखें।",
                "category": "weather_alert",
                "priority": "HIGH",
            })
        else:
            tasks.append({
                "time_slot": "दोपहर से पहले",
                "title": "मिट्टी की नमी व सिंचाई जाँच",
                "detail": f"आज का मौसम ({temp}°C, बारिश {rain_prob}%) सामान्य कार्य के लिए अनुकूल है। सिंचाई से पहले मिट्टी की नमी देखें।",
                "category": "irrigation",
                "priority": "MEDIUM",
            })
        tasks.append({
            "time_slot": "शाम (4:30 – 6:00)",
            "title": f"दिन {crop_age_days} {crop_name} अवलोकन",
            "detail": "पौधों की समान बढ़वार, खरपतवार और कीट लक्षणों का निरीक्षण करें।",
            "category": "monitoring",
            "priority": "LOW",
        })
        return tasks

    # 1. Stage & age-specific primary task (English)
    if care_list:
        tasks.append({
            "time_slot": "Morning (6:30 – 9:00 AM)",
            "title": f"{crop_name} • Day {crop_age_days} ({stage_name})",
            "detail": care_list[0],
            "category": "crop_care",
            "priority": "HIGH",
        })
    else:
        tasks.append({
            "time_slot": "Morning (6:30 – 9:00 AM)",
            "title": f"Inspect {crop_name} field ({stage_name})",
            "detail": f"Check plant vigor, moisture around the root zone, and early pest/weed pressure for Day {crop_age_days} {crop_name} ({season}).",
            "category": "scouting",
            "priority": "HIGH",
        })

    # 2. Weather-driven irrigation / spraying task
    if precip_mm > 1.0 or rain_prob >= 60:
        tasks.append({
            "time_slot": "Mid-Day Check",
            "title": "Hold irrigation & spraying (rain expected)",
            "detail": f"Rain probability is {rain_prob}% today. Skip irrigation, fertilizer top-dressing, and sprays; keep drainage channels clear for {crop_name}.",
            "category": "weather_alert",
            "priority": "HIGH",
        })
    elif wind_kmh >= 18:
        tasks.append({
            "time_slot": "Late Morning",
            "title": "Avoid drift-prone sprays (windy)",
            "detail": f"Wind speed is {wind_kmh} km/h today. Postpone foliar sprays; focus on soil moisture inspection and light weeding in {crop_name}.",
            "category": "weather_alert",
            "priority": "MEDIUM",
        })
    elif temp is not None and temp >= 35:
        tasks.append({
            "time_slot": "Evening (4:30 – 6:30 PM)",
            "title": "Heat protection irrigation check",
            "detail": f"Temperature is {temp}°C today. Schedule light evening irrigation for {crop_name} ({soil_type or 'field soil'}) to reduce heat stress.",
            "category": "irrigation",
            "priority": "HIGH",
        })
    else:
        tasks.append({
            "time_slot": "Late Morning",
            "title": "Soil moisture & irrigation check",
            "detail": (
                f"Today's weather ({temp}°C, {weather.get('weather_condition', 'clear')}, {rain_prob}% rain chance) is suitable for routine {crop_name} care. "
                f"Check top 2 inches of {soil_type or 'soil'} before watering."
            ),
            "category": "irrigation",
            "priority": "MEDIUM",
        })

    # 3. Secondary crop-specific stage/humidity task
    if len(care_list) > 1:
        tasks.append({
            "time_slot": "Afternoon / Evening",
            "title": f"{crop_name} secondary stage task",
            "detail": care_list[1],
            "category": "management",
            "priority": "MEDIUM",
        })
    elif humidity is not None and humidity >= 75:
        tasks.append({
            "time_slot": "Evening Scouting",
            "title": f"Fungal disease watch ({humidity}% humidity)",
            "detail": f"High humidity ({humidity}%) increases fungal risk in {crop_name}. Inspect lower leaves for spots, mildew, or damping-off.",
            "category": "pest_disease",
            "priority": "HIGH",
        })
    else:
        tasks.append({
            "time_slot": "Evening (4:30 – 6:00 PM)",
            "title": f"Log Day {crop_age_days} observation for {crop_name}",
            "detail": f"Note germination/growth uniformity, weeds, or pest sightings in {crop_name} to keep your {season} plan accurate.",
            "category": "monitoring",
            "priority": "LOW",
        })

    return tasks


async def _try_generate_ai_plan(
    crop_name: str,
    crop_age_days: int,
    stage_name: str,
    season: str,
    soil_type: Optional[str],
    irrigation_method: Optional[str],
    area_acres: Optional[float],
    weather: Dict[str, Any],
    stage_activities: List[str],
    language: str,
) -> Optional[Dict[str, Any]]:
    """
    Uses Fireworks AI to synthesize a concise, crop-specific daily plan grounded
    strictly in the provided context. Returns None gracefully on error/missing key.
    """
    lang_code = _normalize_lang(language)
    lang_label = _lang_display_name(lang_code)
    prompt = f"""Generate a practical TODAY'S DAILY PLAN for ONE specific crop cycle.

IMPORTANT LANGUAGE REQUIREMENT:
Write ALL farmer-facing values ("summary", "title", "detail", "time_slot") strictly in {lang_label}.
Do NOT mix English sentences when {lang_label} is Telugu or Hindi.

Context (use ONLY these facts, do NOT invent soil NPK numbers or chemical doses):
- Crop: {crop_name}
- Area: {area_acres or 'Not specified'} acres
- Days since sowing: Day {crop_age_days}
- Growth stage: {stage_name}
- Agricultural season: {season}
- Soil type: {soil_type or 'Not specified'}
- Irrigation method: {irrigation_method or 'Not specified'}
- Today's weather: {weather.get('temperature_c')}°C, {weather.get('weather_condition')}, humidity {weather.get('relative_humidity_pct')}%, rain chance {weather.get('precipitation_probability_pct')}%, wind {weather.get('wind_speed_kmh')} km/h
- Stage reference activities: {', '.join(stage_activities[:3]) if stage_activities else 'None'}

Return ONLY valid JSON matching:
{{
  "summary": "1 concise sentence in {lang_label} explaining today's focus for this specific crop, day, season, and weather",
  "tasks": [
    {{
      "time_slot": "Morning / Mid-Day / Evening translated into {lang_label}",
      "title": "Short specific action title in {lang_label}",
      "detail": "Practical 1-2 sentence instruction in {lang_label} grounded in today's weather and Day {crop_age_days}",
      "category": "crop_care | irrigation | pest_disease | weather_alert | monitoring",
      "priority": "HIGH | MEDIUM | LOW"
    }}
  ]
}}
Provide exactly 3 tasks tailored strictly to {crop_name} on Day {crop_age_days}.
"""
    raw = await call_fireworks_chat(prompt=prompt, temperature=0.25, max_tokens=900)
    parsed = _clean_json_response(raw or "")
    if not isinstance(parsed, dict):
        return None
    tasks = parsed.get("tasks")
    if not isinstance(tasks, list) or len(tasks) == 0:
        return None
    return {
        "summary": str(parsed.get("summary") or "").strip(),
        "tasks": tasks[:4],
    }


async def _find_persisted_daily_plan(crop_cycle_id: str, field_id: Optional[str], lang: str = "en") -> Optional[Dict[str, Any]]:
    if not field_id:
        return None
    target_prefix = _plan_title_prefix(lang)
    try:
        activities = await list_activities_by_field(str(field_id), limit=60)
        for act in activities:
            title = str(act.get("title") or "")
            if (
                str(act.get("crop_cycle_id")) == str(crop_cycle_id)
                and (title.startswith(target_prefix) or (lang == "en" and title.startswith(f"{DAILY_PLAN_PREFIX} ")))
                and act.get("description")
            ):
                parsed = json.loads(act["description"])
                if isinstance(parsed, dict) and parsed.get("tasks"):
                    stored_lang = _normalize_lang(parsed.get("language") or "en")
                    if stored_lang == lang:
                        return parsed
    except Exception as exc:
        logger.warning(f"[DailyPlan] Error reading persisted daily plan: {exc}")
    return None


async def get_or_generate_daily_plan(
    crop_cycle_id: str,
    language: str = "en",
) -> Dict[str, Any]:
    """
    Returns the active 24-hour locked daily plan for `(crop_cycle_id, language)`.
    Generates a fresh plan ONLY if none exists for that language or the previous
    plan is older than 24 hours.
    """
    now = _now_utc()
    lang = _normalize_lang(language)
    ckey = _cache_key(str(crop_cycle_id), lang)

    # 1. Fast in-memory 24-hour cache check
    cached = _DAILY_PLAN_CACHE.get(ckey)
    if cached and _is_still_valid(cached, now):
        return {
            **cached,
            "from_cache": True,
            "next_refresh_in_hours": _remaining_hours(cached, now),
        }

    # 2. Load authoritative crop cycle, field, farm, soil
    cycle = await get_crop_cycle_by_id(str(crop_cycle_id))
    if not cycle:
        raise ValueError(f"Crop cycle '{crop_cycle_id}' not found.")

    field_id = cycle.get("field_id")
    field = await get_field_by_id(str(field_id)) if field_id else None
    farm = await get_farm_by_id(str(field["farm_id"])) if (field and field.get("farm_id")) else None
    soil_record = await get_soil_record_by_field(str(field_id)) if field_id else None

    # 3. Check persisted Supabase `farm_activities` for a still-valid 24-hour plan in this language
    persisted = await _find_persisted_daily_plan(str(crop_cycle_id), str(field_id) if field_id else None, lang=lang)
    if persisted and _is_still_valid(persisted, now):
        _DAILY_PLAN_CACHE[ckey] = persisted
        return {
            **persisted,
            "from_cache": True,
            "next_refresh_in_hours": _remaining_hours(persisted, now),
        }

    # 4. Generate a fresh dynamic daily plan
    crop_name = cycle.get("crop_name") or "Crop"
    crop_age_days, age_source = calculate_crop_age(
        sowing_date=cycle.get("sowing_date"),
        planting_date=cycle.get("planting_date"),
        stated_age_days=cycle.get("crop_age_days"),
    )
    age_val = crop_age_days if crop_age_days is not None else 1

    stage_info = determine_crop_stage(
        crop_name=crop_name,
        crop_age_days=age_val,
        stated_stage=cycle.get("current_stage"),
    )
    stage_name = (
        stage_info.get("current_stage_te")
        if lang == "te" and stage_info.get("current_stage_te")
        else stage_info.get("current_stage") or "Early Growth"
    )
    season_info = resolve_agricultural_season()
    season = season_info.get("season") if isinstance(season_info, dict) else str(season_info or "RABI")

    lat = (field or {}).get("latitude") or (farm or {}).get("latitude")
    lon = (field or {}).get("longitude") or (farm or {}).get("longitude")
    weather = await get_weather_context(lat, lon)

    soil_type = (soil_record or {}).get("soil_type") or (farm or {}).get("default_soil_type")
    irrigation_method = (field or {}).get("irrigation_method")
    area_acres = cycle.get("area") or (field or {}).get("area")

    ai_result = await _try_generate_ai_plan(
        crop_name=crop_name,
        crop_age_days=age_val,
        stage_name=stage_name,
        season=season,
        soil_type=soil_type,
        irrigation_method=irrigation_method,
        area_acres=area_acres,
        weather=weather,
        stage_activities=stage_info.get("stage_care_activities") or [],
        language=lang,
    )

    if ai_result:
        summary = ai_result["summary"] or f"Day {age_val} {crop_name} ({stage_name}) plan for {season}."
        tasks = ai_result["tasks"]
        source = "ai_weather_stage"
    else:
        if lang == "te":
            summary = f"{season} సీజన్‌లో {crop_name} ({stage_name}) రోజు {age_val} ప్రణాళిక — ఈరోజు వాతావరణం ({weather.get('temperature_c', '--')}°C) ఆధారంగా."
        elif lang == "hi":
            summary = f"{season} मौसम में {crop_name} ({stage_name}) दिन {age_val} की योजना — आज के मौसम ({weather.get('temperature_c', '--')}°C) के अनुसार।"
        else:
            summary = (
                f"Day {age_val} plan for {crop_name} ({stage_name}) in {season} season, "
                f"adjusted for {weather.get('temperature_c', '--')}°C • {weather.get('weather_condition', 'current weather')}."
            )
        tasks = _build_weather_adjusted_tasks(
            crop_name=crop_name,
            crop_age_days=age_val,
            stage_info=stage_info,
            season=season,
            weather=weather,
            soil_type=soil_type,
            lang=lang,
        )
        source = "weather_stage_rules"

    generated_at = now.isoformat()
    expires_at = (now + DAILY_PLAN_TTL).isoformat()

    plan_payload: Dict[str, Any] = {
        "success": True,
        "crop_cycle_id": str(crop_cycle_id),
        "language": lang,
        "crop_name": crop_name,
        "crop_age_days": age_val,
        "age_source": age_source,
        "stage": stage_name,
        "season": season,
        "soil_type": soil_type,
        "weather_snapshot": {
            "temperature_c": weather.get("temperature_c"),
            "humidity_pct": weather.get("relative_humidity_pct"),
            "rain_prob_pct": weather.get("precipitation_probability_pct"),
            "wind_kmh": weather.get("wind_speed_kmh"),
            "condition": weather.get("weather_condition"),
            "source": weather.get("source"),
        },
        "summary": summary,
        "tasks": tasks,
        "source": source,
        "generated_at": generated_at,
        "expires_at": expires_at,
        "valid_for_hours": 24,
    }

    # 5. Persist in memory + Supabase `farm_activities`
    _DAILY_PLAN_CACHE[ckey] = plan_payload
    if field_id:
        try:
            await record_farm_activity(
                field_id=str(field_id),
                crop_cycle_id=str(crop_cycle_id),
                activity_type="general",
                title=f"{_plan_title_prefix(lang)} {crop_name} • Day {age_val}",
                description=json.dumps(plan_payload, ensure_ascii=False),
                event_date=generated_at,
            )
        except Exception as exc:
            logger.warning(f"[DailyPlan] Could not persist daily plan to farm_activities: {exc}")

    return {
        **plan_payload,
        "from_cache": False,
        "next_refresh_in_hours": 24.0,
    }


def _build_enterprise_fallback_tasks(
    ent_name: str,
    ent_type: str,
    season: str,
    weather: Dict[str, Any],
    lang: str = "en",
) -> List[Dict[str, Any]]:
    temp = weather.get("temperature_c")
    rain_prob = weather.get("precipitation_probability_pct") or 0
    et = (ent_type or "").lower()

    if "aqua" in et or "fish" in et:
        if lang == "te":
            return [
                {"time_slot": "ఉదయం (6:30 – 8:00)", "title": f"{ent_name} • నీటి నాణ్యత & ఆక్సిజన్ పరిశీలన", "detail": f"ఈరోజు ఉష్ణోగ్రత {temp}°C ఉన్నందున చెరువు నీటి రంగు, నీటి మట్టం మరియు చేపల కదలికను తనిఖీ చేయండి.", "category": "water_quality", "priority": "HIGH"},
                {"time_slot": "మధ్యాహ్నం", "title": "మేత యాజమాన్యం & గట్ల పరిశీలన", "detail": f"వర్షం అవకాశం {rain_prob}% ఆధారంగా మితంగా మేత వేయండి; చెరువు గట్లు, జాలీలు దెబ్బతినకుండా చూసుకోండి.", "category": "feeding", "priority": "MEDIUM"},
                {"time_slot": "సాయంత్రం (4:30 – 6:00)", "title": "వ్యాధి నివారణ & గమనికలు", "detail": "చేపలు నీటి ఉపరితలంపైకి ఎగరడం లేదా మందగించడం కనిపిస్తే ఏరియేషన్ పెంచి మత్స్య శాఖ అధికారిని సంప్రదించండి.", "category": "monitoring", "priority": "LOW"},
            ]
        return [
            {"time_slot": "Morning (6:30 – 8:00 AM)", "title": f"{ent_name} • Dissolved oxygen & water check", "detail": f"At {temp}°C today, check pond water color, level, and fish surface activity before morning feeding.", "category": "water_quality", "priority": "HIGH"},
            {"time_slot": "Mid-Day", "title": "Controlled feeding & bund inspection", "detail": f"With {rain_prob}% rain chance, feed in measured portions and avoid overfeeding; inspect pond bunds and inlet screens.", "category": "feeding", "priority": "MEDIUM"},
            {"time_slot": "Evening (4:30 – 6:00 PM)", "title": "Biosecurity & evening aeration log", "detail": "Watch for gasping or sluggish fish behavior during warm spells; log observations for Fisheries Dept. follow-up.", "category": "monitoring", "priority": "LOW"},
        ]

    if "bee" in et or "api" in et:
        if lang == "te":
            return [
                {"time_slot": "ఉదయం", "title": f"{ent_name} • పెట్టెల నీడ & గాలి తనిఖీ", "detail": f"{temp}°C వాతావరణంలో తేనెటీగల పెట్టెలు నీడలో, చల్లగా ఉండేలా చూసుకోండి.", "category": "care", "priority": "HIGH"},
                {"time_slot": "మధ్యాహ్నం", "title": "నీటి అందుబాటు & మందుల జాగ్రత్త", "detail": "పెట్టెల దగ్గర శుభ్రమైన తాగునీరు ఉంచి, మధ్యాహ్నం పొలంలో పురుగుమందులు పిచికారీ చేయవద్దు.", "category": "safety", "priority": "MEDIUM"},
                {"time_slot": "సాయంత్రం", "title": "తేనెటీగల రాకపోకల పరిశీలన", "detail": "సాయంత్రం తేనెటీగల చురుకుదనం మరియు పెట్టెల ప్రవేశద్వారం శుభ్రంగా ఉందో గమనించండి.", "category": "monitoring", "priority": "LOW"},
            ]
        return [
            {"time_slot": "Morning", "title": f"{ent_name} • Hive shade & entrance check", "detail": f"Check hive shade and ventilation for {temp}°C {season} weather; keep entrances clear of debris.", "category": "care", "priority": "HIGH"},
            {"time_slot": "Mid-Day", "title": "Clean water & spray safety", "detail": "Keep shallow fresh water nearby and avoid midday pesticide spraying in adjacent flowering crops.", "category": "safety", "priority": "MEDIUM"},
            {"time_slot": "Evening", "title": "Foraging activity observation", "detail": "Observe colony return activity and note signs of ants, wax moth, or disturbed frames.", "category": "monitoring", "priority": "LOW"},
        ]

    if lang == "te":
        return [
            {"time_slot": "ఉదయం", "title": f"{ent_name} • రోజువారీ శుభ్రత & తనిఖీ", "detail": f"ఈరోజు ({temp}°C, {season}) షెడ్/స్థలం శుభ్రంగా ఉంచి, తాగునీరు మరియు ఆరోగ్య స్థితిని తనిఖీ చేయండి.", "category": "care", "priority": "HIGH"},
            {"time_slot": "మధ్యాహ్నం", "title": "మేత & వాతావరణ రక్షణ", "detail": f"వర్షం అవకాశం {rain_prob}% దృష్ట్యా మేత తడి కాకుండా జాగ్రత్త పడి తగినంత గాలి/నీడ అందించండి.", "category": "feeding", "priority": "MEDIUM"},
            {"time_slot": "సాయంత్రం", "title": "ఆరోగ్య నమోదు", "detail": "రోజువారీ ఉత్పత్తి మరియు ఏవైనా మార్పులను నమోదు చేసుకోండి.", "category": "monitoring", "priority": "LOW"},
        ]
    return [
        {"time_slot": "Morning", "title": f"{ent_name} • Routine hygiene & health check", "detail": f"Clean the facility and verify fresh water and general condition under today's {temp}°C ({season}) weather.", "category": "care", "priority": "HIGH"},
        {"time_slot": "Mid-Day", "title": "Feed & weather protection", "detail": f"With {rain_prob}% rain chance, keep feed dry and maintain good ventilation/shade.", "category": "feeding", "priority": "MEDIUM"},
        {"time_slot": "Evening", "title": "Daily log & biosecurity check", "detail": "Note feed intake, daily output, and any early signs of stress or disease.", "category": "monitoring", "priority": "LOW"},
    ]


async def get_or_generate_enterprise_daily_plan(
    enterprise_id: str,
    language: str = "en",
) -> Dict[str, Any]:
    """
    Returns the active 24-hour locked daily plan for a non-crop farming enterprise
    (e.g. aquaculture, beekeeping, poultry, dairy, mushroom) keyed by
    `(enterprise:{enterprise_id}, language)`.
    """
    from app.database.session import get_supabase_client
    from app.services.portfolio_service import _PORTFOLIO_MEMORY_STORE

    now = _now_utc()
    lang = _normalize_lang(language)
    ckey = f"enterprise::{enterprise_id}::{lang}"

    cached = _DAILY_PLAN_CACHE.get(ckey)
    if cached and _is_still_valid(cached, now):
        return {
            **cached,
            "from_cache": True,
            "next_refresh_in_hours": _remaining_hours(cached, now),
        }

    enterprise = _PORTFOLIO_MEMORY_STORE["enterprises"].get(str(enterprise_id))
    if not enterprise:
        client = get_supabase_client()
        if client:
            try:
                res = client.table("farm_enterprises").select("*").eq("id", str(enterprise_id)).limit(1).execute()
                if res.data:
                    enterprise = res.data[0]
            except Exception as exc:
                logger.warning(f"[DailyPlan] Enterprise lookup failed: {exc}")

    if not enterprise:
        raise ValueError(f"Enterprise '{enterprise_id}' not found.")

    ent_name = enterprise.get("name") or "Farming Enterprise"
    ent_type = enterprise.get("enterprise_type") or "other"
    water_area = float(enterprise.get("water_body_area_acres") or 0)
    land_area = float(enterprise.get("land_area_acres") or 0)
    capacity_label = f"{water_area} ac pond" if water_area > 0 else (f"{land_area} ac" if land_area > 0 else "Standard setup")

    season_info = resolve_agricultural_season()
    season = season_info.get("season") if isinstance(season_info, dict) else str(season_info or "RABI")
    weather = await get_weather_context(None, None)

    lang_label = _lang_display_name(lang)
    prompt = f"""Generate a practical TODAY'S DAILY PLAN for ONE integrated farming enterprise.

IMPORTANT LANGUAGE REQUIREMENT:
Write ALL farmer-facing values ("summary", "title", "detail", "time_slot") strictly in {lang_label}.

Context (use ONLY these facts):
- Enterprise: {ent_name} ({ent_type})
- Size/Capacity: {capacity_label}
- Agricultural season: {season}
- Today's weather: {weather.get('temperature_c')}°C, {weather.get('weather_condition')}, humidity {weather.get('relative_humidity_pct')}%, rain chance {weather.get('precipitation_probability_pct')}%

Return ONLY valid JSON:
{{
  "summary": "1 concise sentence in {lang_label} explaining today's focus for {ent_name}",
  "tasks": [
    {{
      "time_slot": "Morning / Mid-Day / Evening translated into {lang_label}",
      "title": "Short specific action title in {lang_label}",
      "detail": "Practical 1-2 sentence instruction in {lang_label}",
      "category": "water_quality | feeding | care | safety | monitoring",
      "priority": "HIGH | MEDIUM | LOW"
    }}
  ]
}}
Provide exactly 3 tasks tailored strictly to {ent_name}.
"""
    raw = await call_fireworks_chat(prompt=prompt, temperature=0.25, max_tokens=800)
    parsed = _clean_json_response(raw or "")
    if isinstance(parsed, dict) and isinstance(parsed.get("tasks"), list) and len(parsed["tasks"]) > 0:
        summary = str(parsed.get("summary") or "").strip()
        tasks = parsed["tasks"][:3]
        source = "ai_enterprise_weather"
    else:
        summary = (
            f"{season} సీజన్‌లో {ent_name} కోసం ఈరోజు వాతావరణం ({weather.get('temperature_c', '--')}°C) ఆధారిత రోజువారీ ప్రణాళిక."
            if lang == "te"
            else f"Today's {ent_name} ({season}) care plan adjusted for {weather.get('temperature_c', '--')}°C • {weather.get('weather_condition', 'current weather')}."
        )
        tasks = _build_enterprise_fallback_tasks(ent_name, ent_type, season, weather, lang=lang)
        source = "enterprise_weather_rules"

    generated_at = now.isoformat()
    expires_at = (now + DAILY_PLAN_TTL).isoformat()
    plan_payload: Dict[str, Any] = {
        "success": True,
        "item_kind": "enterprise",
        "enterprise_id": str(enterprise_id),
        "enterprise_type": ent_type,
        "language": lang,
        "crop_name": ent_name,
        "crop_age_days": None,
        "stage": capacity_label,
        "season": season,
        "weather_snapshot": {
            "temperature_c": weather.get("temperature_c"),
            "humidity_pct": weather.get("relative_humidity_pct"),
            "rain_prob_pct": weather.get("precipitation_probability_pct"),
            "wind_kmh": weather.get("wind_speed_kmh"),
            "condition": weather.get("weather_condition"),
            "source": weather.get("source"),
        },
        "summary": summary,
        "tasks": tasks,
        "source": source,
        "generated_at": generated_at,
        "expires_at": expires_at,
        "valid_for_hours": 24,
    }
    _DAILY_PLAN_CACHE[ckey] = plan_payload
    return {
        **plan_payload,
        "from_cache": False,
        "next_refresh_in_hours": 24.0,
    }
