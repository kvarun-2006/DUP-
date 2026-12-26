-- ==============================================================================
-- DharVani — Additive Migration: Incident Submission Idempotency
-- ==============================================================================
-- Purpose:
--   Prevent duplicate incident rows when a verified complaint is retried after
--   a network failure, timeout, or uncertain gateway response (502/503/504).
--
-- Safety:
--   - Nullable column so all existing rows and legacy requests remain valid.
--   - Partial unique index enforces uniqueness only when client_submission_id
--     is provided (NOT NULL).
--   - Do NOT apply automatically; run manually in Supabase SQL Editor after
--     verifying the live `incidents` table schema.
-- ==============================================================================

ALTER TABLE incidents
    ADD COLUMN IF NOT EXISTS client_submission_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_incidents_client_submission_id
    ON incidents (client_submission_id)
    WHERE client_submission_id IS NOT NULL;
