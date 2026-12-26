-- ==============================================================================
-- DharVani — Plan My Crop 2.0 (Stage 1 Additive Migration)
-- Smart Farm Portfolio Planning: Enterprises, Portfolios, Allocations, Catalog
-- ==============================================================================
-- Safety:
--   - Strictly additive; preserves all existing farms, fields, crop_cycles,
--     soil_records, farm_activities, and incidents.
--   - Do NOT apply automatically to live Supabase. Review and run manually.
--   - Rollback: DROP TABLE IF EXISTS land_allocations, portfolio_plans,
--     farm_enterprises, crop_catalog; (plus optional column cleanup on fields).
-- ==============================================================================

-- 1. Optional additive plot metadata on existing `fields` table
ALTER TABLE fields
    ADD COLUMN IF NOT EXISTS slope TEXT,
    ADD COLUMN IF NOT EXISTS water_availability TEXT,
    ADD COLUMN IF NOT EXISTS current_land_use TEXT,
    ADD COLUMN IF NOT EXISTS soil_type TEXT,
    ADD COLUMN IF NOT EXISTS water_body_area NUMERIC(8,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS notes TEXT;

-- 2. Structured Crop Catalog (source-referenced; no fabricated agronomy)
CREATE TABLE IF NOT EXISTS crop_catalog (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    crop_code TEXT UNIQUE NOT NULL,
    crop_name TEXT NOT NULL,
    crop_category TEXT NOT NULL CHECK (
        crop_category IN ('cereal', 'pulse', 'oilseed', 'vegetable', 'horticulture', 'cash_crop', 'fodder', 'other')
    ),
    suitable_regions JSONB DEFAULT '[]'::jsonb,
    suitable_seasons JSONB DEFAULT '[]'::jsonb,
    soil_preferences JSONB DEFAULT '[]'::jsonb,
    water_requirement TEXT CHECK (water_requirement IN ('low', 'medium', 'high', 'very_high')),
    duration_days_min INTEGER,
    duration_days_max INTEGER,
    intercrop_compatible_with JSONB DEFAULT '[]'::jsonb,
    rotation_benefits TEXT,
    source_reference TEXT,
    last_verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Non-Crop Farming Enterprises (Aquaculture, Poultry, Dairy, etc.)
CREATE TABLE IF NOT EXISTS farm_enterprises (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id UUID NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    plot_id UUID REFERENCES fields(id) ON DELETE SET NULL,
    enterprise_type TEXT NOT NULL CHECK (
        enterprise_type IN (
            'aquaculture', 'poultry', 'dairy', 'goat_rearing',
            'horticulture', 'mushroom', 'agroforestry', 'beekeeping', 'other'
        )
    ),
    name TEXT NOT NULL,
    land_area_acres NUMERIC(8,2) DEFAULT 0,
    water_body_area_acres NUMERIC(8,2) DEFAULT 0,
    capacity_label TEXT,
    estimated_investment NUMERIC(12,2),
    lifecycle_status TEXT NOT NULL DEFAULT 'planned' CHECK (
        lifecycle_status IN ('planned', 'active', 'paused', 'completed', 'cancelled')
    ),
    notes TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. Portfolio Plans (separates proposed plans from farmer-approved active plans)
CREATE TABLE IF NOT EXISTS portfolio_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id UUID NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    farmer_id UUID NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    plan_name TEXT NOT NULL DEFAULT 'Farm Portfolio Plan',
    target_season TEXT,
    recommendation_version TEXT DEFAULT '2.0',
    selected_alternative TEXT,
    status TEXT NOT NULL DEFAULT 'proposed' CHECK (
        status IN ('proposed', 'approved', 'superseded', 'rejected', 'archived')
    ),
    max_budget NUMERIC(12,2),
    assumptions JSONB DEFAULT '[]'::jsonb,
    source_references JSONB DEFAULT '[]'::jsonb,
    allocation_summary JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    approved_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. Land Allocations (connects plots/water-bodies to crop cycles or enterprises)
CREATE TABLE IF NOT EXISTS land_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    portfolio_id UUID NOT NULL REFERENCES portfolio_plans(id) ON DELETE CASCADE,
    plot_id UUID REFERENCES fields(id) ON DELETE SET NULL,
    crop_cycle_id UUID REFERENCES crop_cycles(id) ON DELETE SET NULL,
    enterprise_id UUID REFERENCES farm_enterprises(id) ON DELETE SET NULL,
    item_kind TEXT NOT NULL CHECK (item_kind IN ('crop', 'enterprise')),
    item_name TEXT NOT NULL,
    allocation_type TEXT NOT NULL DEFAULT 'sole' CHECK (
        allocation_type IN ('sole', 'intercropping', 'rotation', 'water_body', 'facility')
    ),
    allocated_area_acres NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (allocated_area_acres >= 0),
    water_body_area_acres NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (water_body_area_acres >= 0),
    season TEXT,
    estimated_cost NUMERIC(12,2),
    intercrop_group_id TEXT,
    status TEXT NOT NULL DEFAULT 'proposed' CHECK (
        status IN ('proposed', 'active', 'completed', 'cancelled')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. Indexes
CREATE INDEX IF NOT EXISTS idx_farm_enterprises_farm_id ON farm_enterprises(farm_id);
CREATE INDEX IF NOT EXISTS idx_farm_enterprises_status ON farm_enterprises(lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_portfolio_plans_farm_id ON portfolio_plans(farm_id);
CREATE INDEX IF NOT EXISTS idx_portfolio_plans_farmer_id ON portfolio_plans(farmer_id);
CREATE INDEX IF NOT EXISTS idx_portfolio_plans_status ON portfolio_plans(status);
CREATE INDEX IF NOT EXISTS idx_land_allocations_portfolio_id ON land_allocations(portfolio_id);
CREATE INDEX IF NOT EXISTS idx_land_allocations_plot_id ON land_allocations(plot_id);

-- 7. Updated_at triggers (reusing existing update_updated_at_column())
DROP TRIGGER IF EXISTS trigger_crop_catalog_updated_at ON crop_catalog;
CREATE TRIGGER trigger_crop_catalog_updated_at
    BEFORE UPDATE ON crop_catalog
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_farm_enterprises_updated_at ON farm_enterprises;
CREATE TRIGGER trigger_farm_enterprises_updated_at
    BEFORE UPDATE ON farm_enterprises
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_portfolio_plans_updated_at ON portfolio_plans;
CREATE TRIGGER trigger_portfolio_plans_updated_at
    BEFORE UPDATE ON portfolio_plans
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_land_allocations_updated_at ON land_allocations;
CREATE TRIGGER trigger_land_allocations_updated_at
    BEFORE UPDATE ON land_allocations
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 8. Row Level Security (enable RLS; tighten policies to authenticated farmer/service role in production)
ALTER TABLE crop_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE farm_enterprises ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE land_allocations ENABLE ROW LEVEL SECURITY;

-- Note: Replace public policies with farmer-scoped auth.uid() policies before
-- exposing these tables directly to unauthenticated browser clients.
DROP POLICY IF EXISTS "Allow read on crop_catalog" ON crop_catalog;
CREATE POLICY "Allow read on crop_catalog" ON crop_catalog FOR SELECT USING (true);
