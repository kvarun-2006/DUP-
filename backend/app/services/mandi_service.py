"""
Mandi Intelligence Service
==========================
Live government mandi (market) prices from the data.gov.in OGD API:

  Dataset: "Current Daily Price of Various Commodities from Various Markets (Mandi)"
  Publisher: Ministry of Agriculture & Farmers Welfare
  Underlying source: AGMARKNET (Variety-wise Daily Market Price)
  Endpoint: https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070

NEVER FABRICATE PRICES: this service only reports prices that were actually
returned by data.gov.in (or previously cached from it). When the government
data source is unreachable, unconfigured or empty, responses carry
``available: False`` / empty price lists instead of invented numbers.

Registration: create a free account on https://data.gov.in and generate an
API key under "My API Key". Public demo keys are capped at 10 records per
request; the service detects and surfaces that condition.

This module is intentionally separate from ``market_price_service`` (the
hardcoded indicative registry used by the Yield feature).
"""

import asyncio
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.config import settings
from app.database.session import get_supabase_client
from app.models.mandi_models import (
    MANDI_DISCLAIMER,
    MANDI_PRICE_UNIT,
    MANDI_SOURCE,
    MandiAdvisorRequest,
    MandiAdvisorResponse,
    MandiCompareMarket,
    MandiCompareResponse,
    MandiCommoditiesResponse,
    MandiHistoryPoint,
    MandiHistoryResponse,
    MandiLocationsResponse,
    MandiPriceRecord,
    MandiPricesResponse,
    MandiTransportEstimate,
)

logger = logging.getLogger("rythubandhu.mandi_service")

DATAGOV_RESOURCE_URL = (
    "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070"
)
DEFAULT_DATAGOV_RESOURCE_ID = "9ef84268-d588-465a-a308-a864a43d0070"
# Verified AGMARKNET variety-wise daily market prices (13+ years of history).
DEFAULT_HISTORICAL_RESOURCE_ID = "35985678-0d79-46b4-9ed6-6f13308a1d24"
HISTORICAL_RESOURCE_URL = (
    "https://api.data.gov.in/resource/35985678-0d79-46b4-9ed6-6f13308a1d24"
)
PUBLIC_DEMO_KEY_RECORD_CAP = 10

REGISTRATION_URL = "https://data.gov.in (create a free account and generate an API key)"

SUPPORTED_COMMODITIES = ["Tomato", "Potato", "Onion", "Paddy", "Cotton", "Chilli"]

# Canonical commodity name -> AGMARKNET variants seen in the dataset.
COMMODITY_QUERY_VARIANTS: Dict[str, List[str]] = {
    "Tomato": ["Tomato", "TOMATO"],
    "Potato": ["Potato", "POTATO"],
    "Onion": ["Onion", "ONION"],
    "Paddy": [
        "Paddy",
        "PADDY",
        "Paddy(Dhan)",
        "Paddy (Dhan)",
        "Paddy Common",
        "Paddy-Common",
        "Paddy Grade-A",
    ],
    "Cotton": ["Cotton", "COTTON", "Cotton (Raw)", "Cotton(Raw)", "Cotton Raw"],
    "Chilli": [
        "Chilli",
        "CHILLI",
        "Chillies",
        "CHILLIES",
        "Chilli Red",
        "Chilli Green",
        "Red Chilli",
        "Green Chilli",
    ],
}

RANGE_DAYS = {"7d": 7, "30d": 30, "90d": 90, "1y": 365}

_CACHE_TABLE = "mandi_price_snapshots"
_NULL_PLACEHOLDER = ""

# In-memory cache of historical-resource day pages (keyed by commodity+state+date)
# so reopening a history graph never repeats the same day queries.
_HISTORICAL_DAY_CACHE: Dict[Tuple[str, str, str], List[Dict[str, Any]]] = {}


# ==============================================================================
# PURE NORMALISATION HELPERS (no I/O) — unit tested directly
# ==============================================================================

def _slug(value: Optional[str]) -> str:
    if not value:
        return ""
    return re.sub(r"[^a-z0-9]+", " ", str(value).lower()).strip()


def normalise_commodity(raw: Optional[str]) -> Optional[str]:
    """Maps AGMARKNET commodity spellings onto the canonical supported name."""
    if not raw:
        return None
    key = _slug(raw)
    if not key:
        return None
    for canonical, variants in COMMODITY_QUERY_VARIANTS.items():
        for variant in variants:
            v = _slug(variant)
            if not v:
                continue
            if key == v or key.startswith(v + " ") or key.startswith(v):
                return canonical
    return None


def parse_price(value: Any) -> Optional[float]:
    """Sanitises price strings ('1,234.50', 'NA', '-', '') to float or None."""
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        number = float(value)
        return number if number >= 0 else None
    text = str(value).strip()
    if not text:
        return None
    cleaned = text.replace(",", "")
    cleaned = re.sub(r"(?i)^(rs|inr|₹)\s*", "", cleaned).strip()
    if cleaned.upper() in {"NA", "N/A", "NULL", "NONE", "-", "--", "NIL"}:
        return None
    try:
        number = float(cleaned)
    except ValueError:
        return None
    return number if number >= 0 else None


def parse_arrival_date(value: Any) -> Optional[str]:
    """Parses AGMARKNET 'DD/MM/YYYY' (also D/M/YYYY, DD-MM-YYYY, ISO) to ISO string."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    text = str(value).strip()
    if not text:
        return None
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _iso_to_ddmmyyyy(date_iso: str) -> str:
    try:
        return datetime.strptime(date_iso, "%Y-%m-%d").strftime("%d/%m/%Y")
    except (ValueError, TypeError):
        return date_iso


def _clean_text(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    if not text or text.upper() in {"NA", "N/A", "NULL", "NONE", "-"}:
        return None
    return text


def _market_name_normalised(name: Any) -> str:
    """Lowercases and strips spacing/punctuation so AGMARKNET spelling variants
    ('Harj APMC', 'HARJ  APMC', 'Harj (APMC)') compare equal."""
    return re.sub(r"[^a-z0-9]+", " ", str(name or "").lower()).strip()


def _market_name_matches(record_market: Any, query_market: Any) -> bool:
    """Tolerant market-name match used only when no exact match exists.

    The daily feed's market filter is fuzzy, and the AGMARKNET historical
    resource often spells market names slightly differently. A record matches
    when normalised names are equal or one name contains the other - never
    inventing data, only deciding which real rows belong to the requested
    mandi.
    """
    rec_norm = _market_name_normalised(record_market)
    qry_norm = _market_name_normalised(query_market)
    if not rec_norm or not qry_norm:
        return False
    if rec_norm == qry_norm:
        return True
    return len(qry_norm) >= 4 and len(rec_norm) >= 4 and (qry_norm in rec_norm or rec_norm in qry_norm)


def filter_market_records(records: List[Dict[str, Any]], market: str) -> List[Dict[str, Any]]:
    """Keeps records belonging to `market`.

    Exact name matches always win; tolerant matching is the fallback for
    AGMARKNET naming variants, so a query like 'Harj APMC' still keeps rows
    reported as 'HARJ' instead of silently dropping every point.
    """
    mkt = (market or "").strip().lower()
    exact = [r for r in records if (r.get("market") or "").strip().lower() == mkt]
    if exact:
        return exact
    return [r for r in records if _market_name_matches(r.get("market"), market)]


def normalise_record(raw: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Converts one raw data.gov.in record into a clean price dict (or None)."""
    market = _clean_text(raw.get("market"))
    if not market:
        return None
    commodity_raw = _clean_text(raw.get("commodity"))
    commodity = normalise_commodity(commodity_raw) or commodity_raw
    if not commodity:
        return None
    return {
        "commodity": commodity,
        "variety": _clean_text(raw.get("variety")),
        "grade": _clean_text(raw.get("grade")),
        "market": market,
        "district": _clean_text(raw.get("district")),
        "state": _clean_text(raw.get("state")),
        "arrival_date": parse_arrival_date(raw.get("arrival_date")),
        "min_price": parse_price(raw.get("min_price")),
        "max_price": parse_price(raw.get("max_price")),
        "modal_price": parse_price(raw.get("modal_price")),
        "unit": MANDI_PRICE_UNIT,
        "source": MANDI_SOURCE,
    }


def _get_field(raw: Dict[str, Any], *names: str) -> Any:
    for name in names:
        if name in raw and raw[name] is not None:
            return raw[name]
    return None


def normalise_historical_record(raw: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """
    Converts one raw record from the variety-wise historical resource
    (capitalised field names, prices may be strings) into a clean price dict.
    Tolerant of both key casings so cached shapes also parse.
    """
    market = _clean_text(_get_field(raw, "Market", "market"))
    if not market:
        return None
    commodity_raw = _clean_text(_get_field(raw, "Commodity", "commodity"))
    commodity = normalise_commodity(commodity_raw) or commodity_raw
    if not commodity:
        return None
    return {
        "commodity": commodity,
        "variety": _clean_text(_get_field(raw, "Variety", "variety")),
        "grade": _clean_text(_get_field(raw, "Grade", "grade")),
        "market": market,
        "district": _clean_text(_get_field(raw, "District", "district")),
        "state": _clean_text(_get_field(raw, "State", "state")),
        "arrival_date": parse_arrival_date(_get_field(raw, "Arrival_Date", "arrival_date")),
        "min_price": parse_price(_get_field(raw, "Min_Price", "min_price")),
        "max_price": parse_price(_get_field(raw, "Max_Price", "max_price")),
        "modal_price": parse_price(_get_field(raw, "Modal_Price", "modal_price")),
        "unit": MANDI_PRICE_UNIT,
        "source": MANDI_SOURCE,
    }


def compute_trend(points: List[Dict[str, Any]]) -> Tuple[str, Optional[float]]:
    """
    Deterministic trend from real reported history only.
    Compares the mean modal price of the first half vs second half of the
    reported dates. Requires >= 2 dated points, else 'insufficient_data'.
    """
    dated = [p for p in points if p.get("avg_modal_price") is not None]
    if len(dated) < 2:
        return "insufficient_data", None
    mid = len(dated) // 2
    first, second = dated[:mid], dated[mid:]
    first_vals = [p["avg_modal_price"] for p in first if p.get("avg_modal_price") is not None]
    second_vals = [p["avg_modal_price"] for p in second if p.get("avg_modal_price") is not None]
    if not first_vals or not second_vals:
        return "insufficient_data", None
    first_avg = sum(first_vals) / len(first_vals)
    second_avg = sum(second_vals) / len(second_vals)
    if first_avg == 0:
        return "insufficient_data", None
    pct = ((second_avg - first_avg) / first_avg) * 100.0
    if pct >= 2.0:
        return "increase", round(pct, 2)
    if pct <= -2.0:
        return "decrease", round(pct, 2)
    return "stable", round(pct, 2)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_ts(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        text = str(value).replace("Z", "+00:00")
        parsed = datetime.fromisoformat(text)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    except (ValueError, TypeError):
        return None


# ==============================================================================
# SERVICE
# ==============================================================================

class MandiService:
    """Client for data.gov.in mandi prices with Supabase snapshot cache."""

    # ------------------------------------------------------------------ #
    # data.gov.in HTTP layer
    # ------------------------------------------------------------------ #
    async def _request_page(
        self,
        params: Dict[str, Any],
        timeout: float = 15.0,
        url: Optional[str] = None,
    ) -> Dict[str, Any]:
        if not url:
            resource_id = getattr(settings, "DATAGOV_RESOURCE_ID", "") or DEFAULT_DATAGOV_RESOURCE_ID
            url = f"https://api.data.gov.in/resource/{resource_id}"
        # api.data.gov.in stalls requests carrying the default python-httpx
        # User-Agent; an application-identifying User-Agent is required.
        headers = {"User-Agent": "DharVani-Mandi/1.0 (agri advisory platform)", "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                last_error = None
                for attempt in range(2):
                    resp = await client.get(url, params=params, headers=headers)
                    if resp.status_code == 200:
                        try:
                            return {"ok": True, "data": resp.json()}
                        except Exception as exc:  # noqa: BLE001
                            return {"ok": False, "error": f"data.gov.in returned invalid JSON: {exc}"}
                    last_error = f"data.gov.in returned HTTP {resp.status_code}"
                    if resp.status_code in (429, 500, 502, 503) and attempt == 0:
                        await asyncio.sleep(0.5)
                        continue
                    break
                return {"ok": False, "error": last_error or "data.gov.in request failed"}
        except httpx.TimeoutException:
            return {"ok": False, "error": "data.gov.in request timed out"}
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "error": f"data.gov.in request failed: {exc}"}

    async def _fetch_historical_day(
        self,
        *,
        commodity: str,
        state: Optional[str],
        date_iso: str,
    ) -> List[Dict[str, Any]]:
        """One day of real AGMARKNET variety-wise records from the historical resource."""
        cache_key = ((commodity or "").lower(), (state or "").lower(), date_iso)
        if cache_key in _HISTORICAL_DAY_CACHE:
            return _HISTORICAL_DAY_CACHE[cache_key]
        api_key = (getattr(settings, "DATA_GOV_API_KEY", "") or "").strip()
        if not api_key:
            return []
        base_params: Dict[str, Any] = {
            "api-key": api_key,
            "format": "json",
            "filters[Commodity]": commodity,
            "filters[Arrival_Date]": _iso_to_ddmmyyyy(date_iso),
        }
        if state:
            base_params["filters[State]"] = state

        records: List[Dict[str, Any]] = []
        offset = 0
        page_limit = 100
        max_rows = 2000
        while len(records) < max_rows:
            params = dict(base_params)
            params["limit"] = page_limit
            params["offset"] = offset
            page = await self._request_page(params, url=HISTORICAL_RESOURCE_URL)
            if not page.get("ok"):
                if not records:
                    return []  # first page failed: retry possible, don't cache
                break  # keep the real partial pages we already collected
            batch = (page.get("data") or {}).get("records") or []
            for raw in batch:
                clean = normalise_historical_record(raw)
                if clean:
                    records.append(clean)
            if len(batch) < page_limit:
                break
            offset += len(batch)
        _HISTORICAL_DAY_CACHE[cache_key] = records
        return records

    async def _backfill_history(
        self,
        *,
        commodity: str,
        market: str,
        state: Optional[str],
        variety: Optional[str],
        dates: List[str],
    ) -> List[Dict[str, Any]]:
        """
        Fills missing history dates with real records from the AGMARKNET
        historical resource. Never invents rows: dates with no reported data
        simply contribute nothing.
        """
        max_days = int(getattr(settings, "MANDI_HISTORY_BACKFILL_MAX_DAYS", 92) or 0)
        if max_days <= 0 or not dates:
            return []
        wanted_dates = sorted(dates, reverse=True)[:max_days]
        semaphore = asyncio.Semaphore(6)

        async def _one(date_iso: str) -> List[Dict[str, Any]]:
            async with semaphore:
                return await self._fetch_historical_day(
                    commodity=commodity, state=state, date_iso=date_iso
                )

        results = await asyncio.gather(*[_one(d) for d in wanted_dates])
        var = (variety or "").strip().lower()
        out: List[Dict[str, Any]] = []
        for day_rows in results:
            for rec in filter_market_records(day_rows, market):
                if var and (rec.get("variety") or "").strip().lower() != var:
                    continue
                out.append(rec)
        return out

    async def _fetch_records(
        self,
        *,
        commodity: Optional[str] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        max_records: int = 500,
    ) -> Dict[str, Any]:
        """
        Fetches and normalises raw records from data.gov.in with offset
        pagination. Returns {'available', 'records', 'unavailable_reason',
        'quota_capped', 'quota_notice'}.
        """
        api_key = (getattr(settings, "DATA_GOV_API_KEY", "") or "").strip()
        if not api_key:
            return {
                "available": False,
                "records": [],
                "quota_capped": False,
                "quota_notice": None,
                "unavailable_reason": (
                    "DATA_GOV_API_KEY is not configured. Get a free API key from "
                    f"{REGISTRATION_URL} and set DATA_GOV_API_KEY in backend/.env."
                ),
            }

        async def _pull(state_field: str) -> Dict[str, Any]:
            params: Dict[str, Any] = {"api-key": api_key, "format": "json"}
            if commodity:
                params["filters[commodity]"] = commodity
            if market:
                params["filters[market]"] = market
            if district:
                params["filters[district]"] = district
            if state:
                params[f"filters[{state_field}]"] = state

            records: List[Dict[str, Any]] = []
            offset = 0
            page_limit = min(100, max_records)
            quota_capped = False
            quota_notice = None

            while len(records) < max_records:
                params["limit"] = page_limit
                params["offset"] = offset
                page = await self._request_page(params)
                if not page.get("ok"):
                    return {
                        "available": False,
                        "records": records,
                        "quota_capped": quota_capped,
                        "quota_notice": quota_notice,
                        "unavailable_reason": page.get("error") or "data.gov.in request failed",
                    }
                data = page.get("data") or {}
                total = data.get("total")
                batch = data.get("records") or []
                if (
                    page_limit > PUBLIC_DEMO_KEY_RECORD_CAP
                    and len(batch) == PUBLIC_DEMO_KEY_RECORD_CAP
                    and (total is None or total > PUBLIC_DEMO_KEY_RECORD_CAP)
                ):
                    quota_capped = True
                    quota_notice = (
                        "The configured data.gov.in API key appears to be a public demo key "
                        f"(capped at {PUBLIC_DEMO_KEY_RECORD_CAP} records per request). "
                        f"Register your own free key at {REGISTRATION_URL} for full results."
                    )
                for raw in batch:
                    clean = normalise_record(raw)
                    if clean:
                        records.append(clean)
                if len(batch) < page_limit:
                    break
                offset += len(batch)
                if isinstance(total, int) and total and offset >= total:
                    break
                if quota_capped:
                    break

            return {
                "available": True,
                "records": records[:max_records],
                "quota_capped": quota_capped,
                "quota_notice": quota_notice,
                "unavailable_reason": None,
            }

        result = await _pull("state")
        if (
            state
            and result.get("available")
            and not result.get("records")
        ):
            # Some OGD deployments require `filters[state.keyword]` instead of
            # `filters[state]` — verified live at runtime rather than assumed.
            retry = await _pull("state.keyword")
            if retry.get("available"):
                result = retry
        return result

    # ------------------------------------------------------------------ #
    # Supabase snapshot cache (upsert on fetch, TTL-aware read)
    # ------------------------------------------------------------------ #
    def _cache_read(
        self,
        *,
        commodity: Optional[str] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
    ) -> Optional[List[Dict[str, Any]]]:
        """
        Returns fresh cached snapshots (fetched within MANDI_CACHE_TTL_HOURS),
        or None when there is no usable cache entry for this query.
        """
        try:
            client = get_supabase_client()
        except Exception:  # noqa: BLE001
            client = None
        if client is None:
            return None
        try:
            query = client.table(_CACHE_TABLE).select("*")
            if commodity:
                query = query.eq("commodity", commodity)
            if state:
                query = query.eq("state", state)
            if district:
                query = query.eq("district", district)
            if market:
                query = query.eq("market", market)
            if date_from:
                query = query.gte("arrival_date", date_from)
            if date_to:
                query = query.lte("arrival_date", date_to)
            query = query.order("arrival_date", desc=True).limit(2000)
            rows = query.execute().data or []
            if not rows:
                return None
            ttl_hours = float(getattr(settings, "MANDI_CACHE_TTL_HOURS", 12) or 12)
            cutoff = datetime.now(timezone.utc) - timedelta(hours=ttl_hours)
            fetched_values = [_parse_ts(r.get("fetched_at")) for r in rows]
            newest = max([f for f in fetched_values if f], default=None)
            if newest is None or newest < cutoff:
                return None
            return [self._row_to_record(r) for r in rows]
        except Exception as exc:  # noqa: BLE001
            logger.debug(f"[MandiService] cache read failed (ignored): {exc}")
            return None

    def _cache_write(self, records: List[Dict[str, Any]]) -> None:
        if not records:
            return
        try:
            client = get_supabase_client()
        except Exception:  # noqa: BLE001
            client = None
        if client is None:
            return
        fetched_at = _utc_now_iso()
        payloads = []
        for rec in records:
            payloads.append({
                "commodity": rec.get("commodity"),
                "variety": rec.get("variety"),
                "grade": rec.get("grade"),
                "market": rec.get("market"),
                "district": rec.get("district") or _NULL_PLACEHOLDER,
                "state": rec.get("state") or _NULL_PLACEHOLDER,
                "arrival_date": rec.get("arrival_date"),
                "min_price": rec.get("min_price"),
                "max_price": rec.get("max_price"),
                "modal_price": rec.get("modal_price"),
                "unit": MANDI_PRICE_UNIT,
                "source": MANDI_SOURCE,
                "fetched_at": fetched_at,
            })
        try:
            table = client.table(_CACHE_TABLE)
            for start in range(0, len(payloads), 200):
                chunk = payloads[start:start + 200]
                table.upsert(
                    chunk,
                    on_conflict="commodity,state,district,market,arrival_date",
                ).execute()
        except Exception as exc:  # noqa: BLE001
            logger.debug(f"[MandiService] cache write failed (ignored): {exc}")

    @staticmethod
    def _row_to_record(row: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "commodity": row.get("commodity"),
            "variety": _clean_text(row.get("variety")),
            "grade": _clean_text(row.get("grade")),
            "market": row.get("market"),
            "district": _clean_text(row.get("district")),
            "state": _clean_text(row.get("state")),
            "arrival_date": parse_arrival_date(row.get("arrival_date")),
            "min_price": parse_price(row.get("min_price")),
            "max_price": parse_price(row.get("max_price")),
            "modal_price": parse_price(row.get("modal_price")),
            "unit": MANDI_PRICE_UNIT,
            "source": MANDI_SOURCE,
            "fetched_at": row.get("fetched_at"),
        }

    # ------------------------------------------------------------------ #
    # Unified record resolution (cache first, then live, never fabricated)
    # ------------------------------------------------------------------ #
    async def _resolve_records(
        self,
        *,
        commodity: Optional[str] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        q: Optional[str] = None,
        max_records: int = 500,
    ) -> Dict[str, Any]:
        cached = self._cache_read(
            commodity=commodity, state=state, district=district,
            market=market, date_from=date_from, date_to=date_to,
        )
        if cached is not None:
            records = self._apply_text_filters(cached, date_from=date_from, date_to=date_to, q=q)
            return {
                "records": records,
                "available": True,
                "from_cache": True,
                "quota_capped": False,
                "quota_notice": None,
                "unavailable_reason": None,
            }

        fetch = await self._fetch_records(
            commodity=commodity, state=state, district=district,
            market=market, max_records=max_records,
        )
        if not fetch.get("available"):
            # Live source down: fall back to any (stale) cached snapshots rather
            # than inventing numbers. They are real previously fetched prices.
            stale = self._cache_read_ttl_disabled(
                commodity=commodity, state=state, district=district,
                market=market, date_from=date_from, date_to=date_to,
            )
            if stale:
                records = self._apply_text_filters(stale, date_from=date_from, date_to=date_to, q=q)
                return {
                    "records": records,
                    "available": True,
                    "from_cache": True,
                    "quota_capped": False,
                    "quota_notice": None,
                    "unavailable_reason": (
                        "Live government feed unreachable; showing previously "
                        f"fetched data.gov.in snapshots. ({fetch.get('unavailable_reason')})"
                    ),
                }
            return {
                "records": [],
                "available": False,
                "from_cache": False,
                "quota_capped": False,
                "quota_notice": None,
                "unavailable_reason": fetch.get("unavailable_reason") or "Government mandi data unavailable.",
            }

        records = self._apply_text_filters(
            fetch.get("records") or [], date_from=date_from, date_to=date_to, q=q
        )
        self._cache_write(fetch.get("records") or [])
        return {
            "records": records,
            "available": True,
            "from_cache": False,
            "quota_capped": bool(fetch.get("quota_capped")),
            "quota_notice": fetch.get("quota_notice"),
            "unavailable_reason": None,
        }

    def _cache_read_ttl_disabled(
        self,
        *,
        commodity: Optional[str] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
    ) -> Optional[List[Dict[str, Any]]]:
        try:
            client = get_supabase_client()
        except Exception:  # noqa: BLE001
            client = None
        if client is None:
            return None
        try:
            query = client.table(_CACHE_TABLE).select("*")
            if commodity:
                query = query.eq("commodity", commodity)
            if state:
                query = query.eq("state", state)
            if district:
                query = query.eq("district", district)
            if market:
                query = query.eq("market", market)
            if date_from:
                query = query.gte("arrival_date", date_from)
            if date_to:
                query = query.lte("arrival_date", date_to)
            query = query.order("arrival_date", desc=True).limit(2000)
            rows = query.execute().data or []
        except Exception:  # noqa: BLE001
            return None
        return [self._row_to_record(r) for r in rows] or None

    @staticmethod
    def _apply_text_filters(
        records: List[Dict[str, Any]],
        *,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        q: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        out = records
        if date_from:
            out = [r for r in out if r.get("arrival_date") and r["arrival_date"] >= date_from]
        if date_to:
            out = [r for r in out if r.get("arrival_date") and r["arrival_date"] <= date_to]
        if q:
            needle = q.strip().lower()
            if needle:
                out = [
                    r for r in out
                    if needle in (r.get("commodity") or "").lower()
                    or needle in (r.get("variety") or "").lower()
                    or needle in (r.get("market") or "").lower()
                    or needle in (r.get("district") or "").lower()
                    or needle in (r.get("state") or "").lower()
                ]
        return out

    # ------------------------------------------------------------------ #
    # Public API
    # ------------------------------------------------------------------ #
    async def get_commodities(self) -> Dict[str, Any]:
        return {
            "success": True,
            "available": True,
            "unavailable_reason": None,
            "commodities": list(SUPPORTED_COMMODITIES),
            "source": MANDI_SOURCE,
        }

    async def get_locations(
        self,
        *,
        commodity: Optional[str] = None,
        state: Optional[str] = None,
    ) -> Dict[str, Any]:
        resolved = await self._resolve_records(
            commodity=commodity, state=state, max_records=300,
        )
        records = resolved.get("records") or []
        if not records and not resolved.get("available"):
            return {
                "success": True,
                "available": False,
                "unavailable_reason": resolved.get("unavailable_reason"),
                "states": [],
                "districts": [],
                "markets": [],
                "market_details": [],
                "from_cache": bool(resolved.get("from_cache")),
                "source": MANDI_SOURCE,
            }
        states = sorted({r["state"] for r in records if r.get("state")})
        districts = sorted({r["district"] for r in records if r.get("district")})
        markets = sorted({r["market"] for r in records if r.get("market")})
        detail_keys = sorted({
            (r.get("market"), r.get("district") or "", r.get("state") or "")
            for r in records if r.get("market")
        })
        market_details = [
            {"market": m, "district": d or None, "state": s or None}
            for (m, d, s) in detail_keys
        ]
        return {
            "success": True,
            "available": True,
            "unavailable_reason": None,
            "states": states,
            "districts": districts,
            "markets": markets,
            "market_details": market_details,
            "from_cache": bool(resolved.get("from_cache")),
            "source": MANDI_SOURCE,
        }

    async def get_prices(
        self,
        *,
        commodity: Optional[str] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        q: Optional[str] = None,
    ) -> Dict[str, Any]:
        resolved = await self._resolve_records(
            commodity=commodity, state=state, district=district, market=market,
            date_from=date_from, date_to=date_to, q=q,
        )
        records = sorted(
            resolved.get("records") or [],
            key=lambda r: (r.get("arrival_date") or "", r.get("market") or ""),
            reverse=True,
        )
        last_updated = None
        fetched_values = [_parse_ts(r.get("fetched_at")) for r in records if r.get("fetched_at")]
        if fetched_values:
            newest = max(fetched_values)
            last_updated = newest.isoformat()
        else:
            last_updated = _utc_now_iso() if records else None
        return {
            "success": True,
            "available": bool(resolved.get("available")),
            "unavailable_reason": resolved.get("unavailable_reason"),
            "source": MANDI_SOURCE,
            "unit": MANDI_PRICE_UNIT,
            "prices": records,
            "count": len(records),
            "last_updated": last_updated,
            "from_cache": bool(resolved.get("from_cache")),
            "quota_capped": bool(resolved.get("quota_capped")),
            "quota_notice": resolved.get("quota_notice"),
        }

    async def get_history(
        self,
        *,
        commodity: str,
        market: str,
        range_key: str = "7d",
        state: Optional[str] = None,
        district: Optional[str] = None,
        variety: Optional[str] = None,
    ) -> Dict[str, Any]:
        days = RANGE_DAYS.get(range_key, 7)
        today = datetime.now(timezone.utc).date()
        date_from = (today - timedelta(days=days)).isoformat()
        resolved = await self._resolve_records(
            commodity=commodity, market=market, state=state,
            district=district, date_from=date_from,
        )
        records = resolved.get("records") or []

        # Market / variety match (the daily feed's market filter is fuzzy and
        # AGMARKNET spells market names slightly differently between resources)
        records = filter_market_records(records, market)
        if variety:
            var = (variety or "").strip().lower()
            records = [r for r in records if (r.get("variety") or "").strip().lower() == var]

        # Backfill missing dates with real records from the verified AGMARKNET
        # historical resource (no invented rows: uncovered dates stay missing).
        have_dates = {r.get("arrival_date") for r in records if r.get("arrival_date")}
        window_dates = [
            (datetime.fromisoformat(date_from).date() + timedelta(days=i)).isoformat()
            for i in range((today - datetime.fromisoformat(date_from).date()).days + 1)
        ]
        missing_dates = [d for d in window_dates if d not in have_dates]
        backfilled = await self._backfill_history(
            commodity=commodity, market=market, state=state,
            variety=variety, dates=missing_dates,
        )
        if backfilled:
            seen = {
                (r.get("arrival_date"), (r.get("market") or "").lower(),
                 (r.get("variety") or "").lower(), (r.get("grade") or "").lower())
                for r in records
            }
            added: List[Dict[str, Any]] = []
            for rec in backfilled:
                key = (rec.get("arrival_date"), (rec.get("market") or "").lower(),
                       (rec.get("variety") or "").lower(), (rec.get("grade") or "").lower())
                if key not in seen:
                    seen.add(key)
                    records.append(rec)
                    added.append(rec)
            # Persist real backfilled rows to the snapshot cache so repeat
            # history queries skip the per-date backfill fan-out entirely.
            if added:
                self._cache_write(added)

        if not records and not resolved.get("available"):
            return {
                "success": True,
                "available": False,
                "unavailable_reason": resolved.get("unavailable_reason"),
                "commodity": commodity,
                "market": market,
                "state": state,
                "district": district,
                "range": range_key,
                "points": [],
                "trend": "insufficient_data",
                "trend_pct": None,
                "unit": MANDI_PRICE_UNIT,
                "source": MANDI_SOURCE,
                "last_updated": None,
                "note": None,
                "disclaimer": MANDI_DISCLAIMER,
            }

        by_date: Dict[str, Dict[str, Any]] = {}
        for rec in records:
            key = rec.get("arrival_date")
            if not key:
                continue
            bucket = by_date.setdefault(key, {
                "arrival_date": key,
                "_modal": [], "_min": [], "_max": [], "records": 0,
            })
            if rec.get("modal_price") is not None:
                bucket["_modal"].append(rec["modal_price"])
            if rec.get("min_price") is not None:
                bucket["_min"].append(rec["min_price"])
            if rec.get("max_price") is not None:
                bucket["_max"].append(rec["max_price"])
            bucket["records"] += 1

        points = []
        for key in sorted(by_date.keys()):
            bucket = by_date[key]
            points.append({
                "arrival_date": key,
                "avg_modal_price": round(sum(bucket["_modal"]) / len(bucket["_modal"]), 2) if bucket["_modal"] else None,
                "avg_min_price": round(sum(bucket["_min"]) / len(bucket["_min"]), 2) if bucket["_min"] else None,
                "avg_max_price": round(sum(bucket["_max"]) / len(bucket["_max"]), 2) if bucket["_max"] else None,
                "records": bucket["records"],
            })

        trend, trend_pct = compute_trend(points)
        note = None
        if range_key == "1y":
            note = (
                "History is aggregated from cached daily snapshots and on-demand "
                "AGMARKNET backfill (capped at "
                f"{int(getattr(settings, 'MANDI_HISTORY_BACKFILL_MAX_DAYS', 92) or 0)} "
                "days per query); days without reported prices are left empty."
            )
        last_updated = _utc_now_iso() if points else None
        return {
            "success": True,
            "available": True,
            "unavailable_reason": None,
            "commodity": commodity,
            "market": market,
            "state": state,
            "district": district,
            "range": range_key,
            "points": points,
            "trend": trend,
            "trend_pct": trend_pct,
            "unit": MANDI_PRICE_UNIT,
            "source": MANDI_SOURCE,
            "last_updated": last_updated,
            "note": note,
            "disclaimer": MANDI_DISCLAIMER,
        }

    async def compare(
        self,
        *,
        commodity: str,
        markets: List[str],
        state: Optional[str] = None,
        district: Optional[str] = None,
        variety: Optional[str] = None,
        market_states: Optional[List[str]] = None,
        market_districts: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        clean_markets = [m.strip() for m in (markets or []) if m and m.strip()]
        if not clean_markets:
            return {
                "success": True,
                "available": False,
                "unavailable_reason": "At least one market must be provided for comparison.",
                "commodity": commodity,
                "baseline_market": None,
                "markets": [],
                "unit": MANDI_PRICE_UNIT,
                "source": MANDI_SOURCE,
                "last_updated": None,
            }

        def _scope_for(index: int) -> Tuple[Optional[str], Optional[str]]:
            # Per-market region scope allows cross-state / cross-district
            # comparisons; falls back to the shared state/district filter.
            m_state = None
            if market_states and index < len(market_states):
                m_state = (market_states[index] or "").strip() or None
            m_district = None
            if market_districts and index < len(market_districts):
                m_district = (market_districts[index] or "").strip() or None
            return (m_state or state, m_district or district)

        async def _latest_for(index: int, market_name: str) -> Optional[Dict[str, Any]]:
            m_state, m_district = _scope_for(index)
            resolved = await self._resolve_records(
                commodity=commodity, market=market_name, state=m_state, district=m_district,
            )
            records = filter_market_records(resolved.get("records") or [], market_name)
            if variety:
                var = (variety or "").strip().lower()
                records = [r for r in records if (r.get("variety") or "").strip().lower() == var]
            dated = [r for r in records if r.get("arrival_date")]
            if not dated:
                return None
            return max(dated, key=lambda r: r["arrival_date"])

        latest_list = await asyncio.gather(
            *[_latest_for(i, m) for i, m in enumerate(clean_markets)]
        )

        entries: List[MandiCompareMarket] = []
        baseline_modal = None
        baseline_market = clean_markets[0]
        for market_name, latest in zip(clean_markets, latest_list):
            if latest is None:
                entries.append(MandiCompareMarket(
                    market=market_name,
                    variety=None,
                    district=None,
                    state=None,
                    arrival_date=None,
                    modal_price=None,
                    min_price=None,
                    max_price=None,
                    delta_vs_baseline=None,
                    delta_pct=None,
                ))
                continue
            modal = latest.get("modal_price")
            if baseline_modal is None and modal is not None:
                baseline_modal = modal
            delta = round(modal - baseline_modal, 2) if (modal is not None and baseline_modal is not None) else None
            pct = (
                round(((modal - baseline_modal) / baseline_modal) * 100.0, 2)
                if (modal is not None and baseline_modal not in (None, 0))
                else None
            )
            entries.append(MandiCompareMarket(
                market=market_name,
                variety=latest.get("variety"),
                district=latest.get("district"),
                state=latest.get("state"),
                arrival_date=latest.get("arrival_date"),
                modal_price=modal,
                min_price=latest.get("min_price"),
                max_price=latest.get("max_price"),
                delta_vs_baseline=delta,
                delta_pct=pct,
            ))

        any_priced = any(e.modal_price is not None for e in entries)
        return {
            "success": True,
            "available": any_priced,
            "unavailable_reason": (
                None if any_priced
                else "No reported modal prices found for the requested markets from data.gov.in."
            ),
            "commodity": commodity,
            "baseline_market": baseline_market,
            "markets": [e.model_dump() for e in entries],
            "unit": MANDI_PRICE_UNIT,
            "source": MANDI_SOURCE,
            "last_updated": _utc_now_iso() if any_priced else None,
        }

    async def advisor(self, payload: MandiAdvisorRequest) -> Dict[str, Any]:
        commodity = (payload.commodity or "").strip()
        home_market = (payload.home_market or "").strip()
        if not commodity or not home_market:
            return {
                "success": False,
                "available": False,
                "unavailable_reason": "commodity and home_market are required.",
                "commodity": commodity or None,
                "home_market": home_market or None,
                "trend": "insufficient_data",
                "trend_pct": None,
                "trend_explanation": "",
                "transport_rate_per_km_per_quintal": None,
                "transport_estimates": [],
                "recommended_market": None,
                "advisor_text": MANDI_DISCLAIMER,
                "used_llm": False,
                "unit": MANDI_PRICE_UNIT,
                "source": MANDI_SOURCE,
                "disclaimer": MANDI_DISCLAIMER,
                "last_updated": None,
            }

        canonical = normalise_commodity(commodity) or commodity
        history = await self.get_history(
            commodity=canonical, market=home_market, range_key="30d",
            state=payload.state, district=payload.district,
        )
        trend = history.get("trend") or "insufficient_data"
        trend_pct = history.get("trend_pct")
        points = history.get("points") or []
        priced_points = [p for p in points if p.get("avg_modal_price") is not None]

        first_price = priced_points[0]["avg_modal_price"] if priced_points else None
        last_price = priced_points[-1]["avg_modal_price"] if priced_points else None

        if not priced_points:
            trend_explanation = (
                f"No reported data.gov.in price history is available for {canonical} "
                f"in {home_market} over the last 30 days, so no trend can be stated."
            )
        else:
            direction_word = {
                "increase": "an upward trend (prices rising)",
                "decrease": "a downward trend (prices falling)",
                "stable": "a broadly stable trend",
                "insufficient_data": "an inconclusive trend (too few reporting days)",
            }.get(trend, "an inconclusive trend")
            pct_text = f" ({trend_pct:+.1f}%)" if trend_pct is not None else ""
            trend_explanation = (
                f"Over the last 30 days, {canonical} modal prices in {home_market} show "
                f"{direction_word}{pct_text}, moving from \u20b9{first_price:.0f} to "
                f"\u20b9{last_price:.0f} per quintal across {len(priced_points)} reporting "
                f"days (data.gov.in / AGMARKNET)."
            )

        target_markets = [m.strip() for m in (payload.target_markets or []) if m and m.strip()]
        candidate_markets = [home_market] + [m for m in target_markets if m != home_market]
        comparison = await self.compare(
            commodity=canonical, markets=candidate_markets,
            state=payload.state, district=payload.district,
        )
        market_rows = {row["market"]: row for row in (comparison.get("markets") or [])}

        rate = float(getattr(settings, "MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL", 1.5) or 1.5)
        quantity = float(payload.quantity_quintal or 1.0)
        distances = dict(payload.distances_km or {})

        # Automatic distance detection: user-entered distances always win;
        # missing ones are filled from verified coordinates when the farm GPS
        # is known. Source labels are kept so results stay honest.
        distance_sources: Dict[str, str] = {m: "manual" for m in distances}
        farm_lat = getattr(payload, "farm_latitude", None)
        farm_lon = getattr(payload, "farm_longitude", None)
        if farm_lat is not None and farm_lon is not None:
            missing = [m for m in candidate_markets if m not in distances]
            if missing:
                try:
                    from app.services.mandi_geo_service import mandi_geo_service
                    detected = await mandi_geo_service.estimate_distances(
                        origin_lat=float(farm_lat),
                        origin_lon=float(farm_lon),
                        targets=[
                            {"market": m, "state": payload.state, "district": payload.district}
                            for m in missing
                        ],
                    )
                    for entry in detected:
                        if entry.get("distance_km") is not None:
                            distances[entry["market"]] = entry["distance_km"]
                            distance_sources[entry["market"]] = entry.get("distance_source") or "approximate"
                except Exception as exc:  # noqa: BLE001
                    logger.warning(f"[MandiService] auto distance detection failed (ignored): {exc}")

        estimates: List[MandiTransportEstimate] = []
        home_net: Optional[float] = None
        best_market: Optional[str] = None
        best_net: Optional[float] = None

        for market_name in candidate_markets:
            row = market_rows.get(market_name) or {}
            modal = row.get("modal_price")
            distance = distances.get(market_name)
            distance_val = None
            note = None
            transport_cost = None
            gross = None
            net = None
            if distance is not None:
                try:
                    distance_val = float(distance)
                except (TypeError, ValueError):
                    distance_val = None
            if distance_val is not None and distance_val >= 0:
                transport_cost = round(rate * distance_val * quantity, 2)
                source = distance_sources.get(market_name)
                if source == "approximate":
                    note = (
                        "Distance auto-detected as an approximate straight-line "
                        "estimate (road routing unavailable)."
                    )
                elif source == "road":
                    note = "Distance auto-detected from road routing (OSRM)."
            else:
                note = "Distance not provided; transport cost not estimated."
            if modal is not None:
                gross = round(modal * quantity, 2)
                if transport_cost is not None:
                    net = round(gross - transport_cost, 2)
            delta_vs_home = None
            if market_name == home_market and net is not None:
                home_net = net
            estimates.append(MandiTransportEstimate(
                market=market_name,
                distance_km=distance_val,
                modal_price=modal,
                arrival_date=row.get("arrival_date"),
                gross_value=gross,
                transport_cost=transport_cost,
                net_value=net,
                delta_vs_home=None,
                note=note,
            ))
            if net is not None and (best_net is None or net > best_net):
                best_net = net
                best_market = market_name

        for est in estimates:
            if est.market != home_market and est.net_value is not None and home_net is not None:
                est.delta_vs_home = round(est.net_value - home_net, 2)

        if best_market is None:
            # Fall back to highest modal price where transport could not be computed.
            priced = [e for e in estimates if e.modal_price is not None]
            if priced:
                best = max(priced, key=lambda e: e.modal_price or 0)
                best_market = best.market

        transport_lines = []
        for est in estimates:
            if est.market == home_market:
                continue
            if est.net_value is not None and home_net is not None:
                direction = "ahead of" if (est.delta_vs_home or 0) > 0 else ("behind" if (est.delta_vs_home or 0) < 0 else "level with")
                transport_lines.append(
                    f"{est.market}: modal \u20b9{est.modal_price:.0f}/quintal, estimated transport "
                    f"\u20b9{est.transport_cost:.0f} for {quantity:g} quintal over "
                    f"{est.distance_km:g} km, net \u20b9{est.net_value:.0f} "
                    f"({abs(est.delta_vs_home or 0):.0f} {direction} {home_market})."
                )
            elif est.modal_price is not None:
                transport_lines.append(
                    f"{est.market}: modal \u20b9{est.modal_price:.0f}/quintal "
                    f"(transport cost needs a distance in km)."
                )
            else:
                transport_lines.append(f"{est.market}: no reported price from data.gov.in.")

        deterministic_parts = [trend_explanation]
        if transport_lines:
            deterministic_parts.append(
                "Transport-cost comparison at the configured rate of "
                f"\u20b9{rate:g}/km/quintal (configurable via MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL): "
                + " ".join(transport_lines)
            )
        if best_market:
            deterministic_parts.append(
                f"Based on the reported prices and estimated transport costs above, "
                f"{best_market} currently shows the best net outcome."
            )
        deterministic_text = " ".join(deterministic_parts) + " " + MANDI_DISCLAIMER

        advisor_text = deterministic_text
        used_llm = False
        llm_text = await self._llm_rephrase(
            commodity=canonical,
            home_market=home_market,
            deterministic_text=deterministic_text,
            language=payload.language or "en",
        )
        if llm_text:
            advisor_text = f"{llm_text} {MANDI_DISCLAIMER}"
            used_llm = True

        return {
            "success": True,
            "available": bool(history.get("available")) or bool(comparison.get("available")),
            "unavailable_reason": (
                None if (history.get("available") or comparison.get("available"))
                else (history.get("unavailable_reason") or comparison.get("unavailable_reason"))
            ),
            "commodity": canonical,
            "home_market": home_market,
            "trend": trend,
            "trend_pct": trend_pct,
            "trend_explanation": trend_explanation,
            "transport_rate_per_km_per_quintal": rate,
            "transport_estimates": [e.model_dump() for e in estimates],
            "recommended_market": best_market,
            "advisor_text": advisor_text,
            "used_llm": used_llm,
            "unit": MANDI_PRICE_UNIT,
            "source": MANDI_SOURCE,
            "disclaimer": MANDI_DISCLAIMER,
            "last_updated": _utc_now_iso(),
        }

    async def _llm_rephrase(
        self, *, commodity: str, home_market: str, deterministic_text: str, language: str
    ) -> Optional[str]:
        """Optional LLM phrasing only — numbers are pre-computed and must not be changed."""
        if not getattr(settings, "FIREWORKS_API_KEY", ""):
            return None
        try:
            from app.services.ai_provider_service import call_fireworks_chat
        except Exception:  # noqa: BLE001
            return None
        prompt = (
            "Rephrase the following verified mandi price analysis for a farmer. "
            "Do NOT invent, change or add any numbers or prices. "
            "Always keep the final sentence about historical trend not being a "
            "future prediction. Respond as JSON: {\"summary\": \"...\"}\n\n"
            f"Language: {language}\nCommodity: {commodity}\nHome market: {home_market}\n"
            f"Analysis: {deterministic_text}"
        )
        try:
            raw = await call_fireworks_chat(prompt, system_prompt="You are a helpful agricultural market explainer. Never fabricate prices.")
            if not raw:
                return None
            try:
                import json
                parsed = json.loads(raw) if isinstance(raw, str) else None
                if isinstance(parsed, dict):
                    summary = parsed.get("summary") or parsed.get("text") or parsed.get("response")
                    if isinstance(summary, str) and summary.strip():
                        return summary.strip()
            except Exception:  # noqa: BLE001
                pass
            if isinstance(raw, str) and raw.strip():
                return raw.strip()
        except Exception as exc:  # noqa: BLE001
            logger.debug(f"[MandiService] optional LLM phrasing failed (ignored): {exc}")
        return None


mandi_service = MandiService()
