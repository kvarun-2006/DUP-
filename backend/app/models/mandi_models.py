from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field


MANDI_PRICE_UNIT = "\u20b9/quintal"
MANDI_SOURCE = "data.gov.in (AGMARKNET)"
MANDI_DISCLAIMER = (
    "Historical trend \u2260 future prediction. Mandi prices are daily reported "
    "market prices from data.gov.in (AGMARKNET) and can change without notice. "
    "Verify current rates at your local APMC/mandi before any sale decision."
)


# ==============================================================================
# RECORD / PRICES MODELS
# ==============================================================================

class MandiPriceRecord(BaseModel):
    commodity: str
    variety: Optional[str] = None
    grade: Optional[str] = None
    market: str
    district: Optional[str] = None
    state: Optional[str] = None
    arrival_date: Optional[str] = Field(None, description="ISO date YYYY-MM-DD of mandi arrival report")
    min_price: Optional[float] = Field(None, description="Minimum price in INR per quintal")
    max_price: Optional[float] = Field(None, description="Maximum price in INR per quintal")
    modal_price: Optional[float] = Field(None, description="Modal (most reported) price in INR per quintal")
    unit: str = MANDI_PRICE_UNIT
    source: str = MANDI_SOURCE

    class Config:
        extra = "allow"


class MandiPricesResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    source: str = MANDI_SOURCE
    unit: str = MANDI_PRICE_UNIT
    prices: List[MandiPriceRecord] = []
    count: int = 0
    last_updated: Optional[str] = None
    from_cache: bool = False
    quota_capped: bool = False
    quota_notice: Optional[str] = None

    class Config:
        extra = "allow"


# ==============================================================================
# COMMODITIES / LOCATIONS MODELS
# ==============================================================================

class MandiCommoditiesResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    commodities: List[str] = []
    source: str = MANDI_SOURCE

    class Config:
        extra = "allow"


class MandiMarketOption(BaseModel):
    market: str
    district: Optional[str] = None
    state: Optional[str] = None

    class Config:
        extra = "allow"


class MandiLocationsResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    states: List[str] = []
    districts: List[str] = []
    markets: List[str] = []
    market_details: List[MandiMarketOption] = []
    from_cache: bool = False
    source: str = MANDI_SOURCE

    class Config:
        extra = "allow"


# ==============================================================================
# HISTORY MODELS
# ==============================================================================

class MandiHistoryPoint(BaseModel):
    arrival_date: str
    avg_modal_price: Optional[float] = None
    avg_min_price: Optional[float] = None
    avg_max_price: Optional[float] = None
    records: int = 0

    class Config:
        extra = "allow"


class MandiHistoryResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    commodity: Optional[str] = None
    market: Optional[str] = None
    state: Optional[str] = None
    district: Optional[str] = None
    range: str = "7d"
    points: List[MandiHistoryPoint] = []
    trend: str = Field("insufficient_data", description="increase | decrease | stable | insufficient_data")
    trend_pct: Optional[float] = None
    unit: str = MANDI_PRICE_UNIT
    source: str = MANDI_SOURCE
    last_updated: Optional[str] = None
    note: Optional[str] = None
    disclaimer: str = MANDI_DISCLAIMER

    class Config:
        extra = "allow"


# ==============================================================================
# COMPARISON MODELS
# ==============================================================================

class MandiCompareMarket(BaseModel):
    market: str
    variety: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    arrival_date: Optional[str] = None
    min_price: Optional[float] = None
    max_price: Optional[float] = None
    modal_price: Optional[float] = None
    delta_vs_baseline: Optional[float] = None
    delta_pct: Optional[float] = None
    unit: str = MANDI_PRICE_UNIT

    class Config:
        extra = "allow"


class MandiCompareResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    commodity: Optional[str] = None
    baseline_market: Optional[str] = None
    markets: List[MandiCompareMarket] = []
    unit: str = MANDI_PRICE_UNIT
    source: str = MANDI_SOURCE
    last_updated: Optional[str] = None

    class Config:
        extra = "allow"


# ==============================================================================
# DISTANCE DETECTION MODELS
# ==============================================================================

class MandiDistanceTarget(BaseModel):
    market: str
    state: Optional[str] = None
    district: Optional[str] = None

    class Config:
        extra = "allow"


class MandiDistanceEstimate(BaseModel):
    market: str
    state: Optional[str] = None
    district: Optional[str] = None
    latitude: Optional[float] = Field(None, description="Verified geocoded latitude; None when unresolvable")
    longitude: Optional[float] = Field(None, description="Verified geocoded longitude; None when unresolvable")
    distance_km: Optional[float] = Field(None, description="Road distance in km (approximate when distance_source='approximate')")
    distance_source: Optional[str] = Field(None, description="road | approximate | None")
    note: Optional[str] = None

    class Config:
        extra = "allow"


class MandiDistanceRequest(BaseModel):
    origin_latitude: float = Field(..., ge=-90, le=90, description="Farm latitude (e.g. from GPS)")
    origin_longitude: float = Field(..., ge=-180, le=180, description="Farm longitude (e.g. from GPS)")
    markets: List[MandiDistanceTarget] = Field(default_factory=list)

    class Config:
        extra = "allow"


class MandiDistanceResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    origin_latitude: Optional[float] = None
    origin_longitude: Optional[float] = None
    estimates: List[MandiDistanceEstimate] = []
    source: str = "Nominatim geocoding + OSRM road routing (labelled estimate fallback)"
    disclaimer: str = (
        "Distances are computed from verified geocoder coordinates and road "
        "routing when available; approximate values are labelled as such and "
        "are estimates only."
    )

    class Config:
        extra = "allow"


# ==============================================================================
# ADVISOR MODELS
# ==============================================================================

class MandiAdvisorRequest(BaseModel):
    commodity: str = Field(..., description="Commodity name, e.g. Tomato, Chilli, Paddy")
    home_market: str = Field(..., description="Nearest / home mandi market name")
    target_markets: List[str] = Field(default_factory=list, description="Alternative mandi markets to compare against")
    distances_km: Dict[str, float] = Field(
        default_factory=dict,
        description="Road distance in km from farm to each target market (keyed by market name)"
    )
    quantity_quintal: float = Field(1.0, gt=0, le=10000.0, description="Quantity to sell in quintals")
    state: Optional[str] = None
    district: Optional[str] = None
    language: Optional[str] = "en"
    farm_latitude: Optional[float] = Field(None, ge=-90, le=90, description="Farm latitude for automatic distance detection")
    farm_longitude: Optional[float] = Field(None, ge=-180, le=180, description="Farm longitude for automatic distance detection")

    class Config:
        extra = "allow"


class MandiTransportEstimate(BaseModel):
    market: str
    distance_km: Optional[float] = None
    modal_price: Optional[float] = None
    arrival_date: Optional[str] = None
    gross_value: Optional[float] = None
    transport_cost: Optional[float] = None
    net_value: Optional[float] = None
    delta_vs_home: Optional[float] = None
    note: Optional[str] = None

    class Config:
        extra = "allow"


class MandiAdvisorResponse(BaseModel):
    success: bool = True
    available: bool = True
    unavailable_reason: Optional[str] = None
    commodity: Optional[str] = None
    home_market: Optional[str] = None
    trend: str = "insufficient_data"
    trend_pct: Optional[float] = None
    trend_explanation: str = ""
    transport_rate_per_km_per_quintal: Optional[float] = None
    transport_estimates: List[MandiTransportEstimate] = []
    recommended_market: Optional[str] = None
    advisor_text: str = ""
    used_llm: bool = False
    unit: str = MANDI_PRICE_UNIT
    source: str = MANDI_SOURCE
    disclaimer: str = MANDI_DISCLAIMER
    last_updated: Optional[str] = None

    class Config:
        extra = "allow"
