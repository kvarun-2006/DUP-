-- ==============================================================================
-- DharVani - Mandi Geo Cache Migration
-- Verified mandi coordinates resolved from real geocoder responses
-- (Nominatim). Coordinates in this table are NEVER invented: rows are only
-- written after a successful geocoder lookup and are reused as a long-lived
-- cache for distance estimation.
-- ==============================================================================

-- 1. TABLE: mandi_geo_cache (verified market coordinates)
CREATE TABLE IF NOT EXISTS mandi_geo_cache (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    market TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT '',
    district TEXT NOT NULL DEFAULT '',
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    provider TEXT NOT NULL DEFAULT 'nominatim',
    display_name TEXT,
    resolved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. UNIQUE KEY: one verified location per market+state+district
--    (used for upsert-on-resolve deduplication)
CREATE UNIQUE INDEX IF NOT EXISTS uniq_mandi_geo_cache_natural_key
    ON mandi_geo_cache (market, state, district);

-- 3. LOOKUP INDEX for the resolution cache path
CREATE INDEX IF NOT EXISTS idx_mandi_geo_cache_resolved_at
    ON mandi_geo_cache (resolved_at DESC);

CREATE INDEX IF NOT EXISTS idx_mandi_geo_cache_market
    ON mandi_geo_cache (market);

-- 4. Coordinate sanity guard: rows must carry real geocoder coordinates
ALTER TABLE mandi_geo_cache DROP CONSTRAINT IF EXISTS chk_mandi_geo_cache_coords;
ALTER TABLE mandi_geo_cache ADD CONSTRAINT chk_mandi_geo_cache_coords
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180);

-- 5. Comments documenting the no-fabrication contract
COMMENT ON TABLE mandi_geo_cache IS
    'Verified mandi coordinates resolved from the Nominatim geocoder. Never populated with guessed or fabricated coordinates; unresolved markets simply have no row.';
COMMENT ON COLUMN mandi_geo_cache.latitude IS
    'Latitude returned by the geocoder for this mandi; validated to the WGS-84 range.';
COMMENT ON COLUMN mandi_geo_cache.provider IS
    'Geocoder that produced the coordinates (currently nominatim).';
