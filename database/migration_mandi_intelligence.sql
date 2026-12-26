-- ==============================================================================
-- KisaanSaathi - Mandi Intelligence Migration
-- Cached data.gov.in (AGMARKNET) daily mandi price snapshots.
-- Prices in this table are ONLY ever written from real data.gov.in API
-- responses (upsert-on-fetch) and are reused as a TTL-aware read cache.
-- ==============================================================================

-- 1. TABLE: mandi_price_snapshots (cache of real government daily mandi prices)
CREATE TABLE IF NOT EXISTS mandi_price_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    commodity TEXT NOT NULL,
    variety TEXT,
    grade TEXT,
    market TEXT NOT NULL,
    district TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    arrival_date DATE NOT NULL,
    min_price DOUBLE PRECISION,
    max_price DOUBLE PRECISION,
    modal_price DOUBLE PRECISION,
    unit TEXT NOT NULL DEFAULT 'INR/quintal',
    source TEXT NOT NULL DEFAULT 'data.gov.in (AGMARKNET)',
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. UNIQUE KEY: one snapshot per commodity+state+district+market+arrival_date
--    (used for upsert-on-fetch deduplication)
CREATE UNIQUE INDEX IF NOT EXISTS uniq_mandi_price_snapshots_natural_key
    ON mandi_price_snapshots (commodity, state, district, market, arrival_date);

-- 3. INDEXES for history queries (commodity + market over time)
CREATE INDEX IF NOT EXISTS idx_mandi_snapshots_commodity_market_date
    ON mandi_price_snapshots (commodity, market, arrival_date DESC);

CREATE INDEX IF NOT EXISTS idx_mandi_snapshots_arrival_date
    ON mandi_price_snapshots (arrival_date DESC);

CREATE INDEX IF NOT EXISTS idx_mandi_snapshots_state_district
    ON mandi_price_snapshots (state, district);

-- 4. TTL-aware cache reads look at fetched_at recency
CREATE INDEX IF NOT EXISTS idx_mandi_snapshots_fetched_at
    ON mandi_price_snapshots (fetched_at DESC);

-- 5. Comments documenting the no-fabrication contract
COMMENT ON TABLE mandi_price_snapshots IS
    'Cache of daily mandi prices fetched live from data.gov.in (AGMARKNET). Never populated with fabricated or estimated prices.';
COMMENT ON COLUMN mandi_price_snapshots.modal_price IS
    'Modal price reported by AGMARKNET in INR per quintal; NULL when the source reported NA.';
