from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "RythuBandhu API"
    APP_ENV: str = "development"
    API_V1_PREFIX: str = "/api/v1"
    
    # CORS Configuration
    CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:5175",
        "http://127.0.0.1:5175",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    
    # Supabase Configuration
    SUPABASE_URL: str = ""
    SUPABASE_KEY: str = ""
    
    # Fireworks AI Configuration (accounts/fireworks/models/glm-5p3-flash)
    FIREWORKS_API_KEY: str = ""
    FIREWORKS_BASE_URL: str = "https://api.fireworks.ai/inference/v1"
    FIREWORKS_MODEL_NAME: str = "accounts/fireworks/models/glm-5p3-flash"
    GOOGLE_API_KEY: str = ""

    # Mandi Intelligence (data.gov.in OGD API — AGMARKNET daily mandi prices)
    # Free API key: register at https://data.gov.in and generate a key ("My API Key").
    DATA_GOV_API_KEY: str = ""
    DATAGOV_RESOURCE_ID: str = "9ef84268-d588-465a-a308-a864a43d0070"
    # Configurable transport-cost estimate rate (clearly labelled in API responses).
    MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL: float = 1.5
    MANDI_CACHE_TTL_HOURS: int = 12
    # Max missing days to backfill per history query from the AGMARKNET
    # historical resource (0 disables backfill).
    MANDI_HISTORY_BACKFILL_MAX_DAYS: int = 92

    # Automatic distance detection (Mandi Advisor)
    # Forward geocoder used to resolve verified mandi coordinates (Nominatim).
    # Leave empty to disable geocoding entirely (no coordinates, no estimates).
    MANDI_GEOCODE_BASE_URL: str = "https://nominatim.openstreetmap.org"
    # Road routing service (OSRM). Leave empty to use only the labelled
    # straight-line fallback estimate.
    OSRM_BASE_URL: str = "https://router.project-osrm.org"
    # Straight-line (Haversine) multiplier used when road routing is
    # unavailable; results are always labelled as approximate estimates.
    MANDI_DISTANCE_FALLBACK_FACTOR: float = 1.3
    # Days to reuse verified geocoded mandi coordinates before re-resolving.
    MANDI_GEO_CACHE_TTL_DAYS: int = 180

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
