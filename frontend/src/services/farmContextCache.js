/**
 * Phone-scoped in-memory stale-while-revalidate cache for Unified Farm Context.
 *
 * Prevents My Farm (/farm) from flashing blank or reloading every time the
 * farmer switches between routes (My Issues, Community, Plan My Crop, Report).
 *
 * Strictly keyed by normalized 10-digit phone so one farmer can never see
 * another farmer's cached farm data.
 */

const _CACHE = new Map();

function normalizeKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function getCachedFarmContext(phone) {
  const key = normalizeKey(phone);
  if (!key) return null;
  return _CACHE.get(key) || null;
}

export function setCachedFarmContext(phone, ctx) {
  const key = normalizeKey(phone);
  if (!key || !ctx || !ctx.success) return;
  _CACHE.set(key, ctx);
}

export function clearCachedFarmContext(phone = null) {
  if (!phone) {
    _CACHE.clear();
    return;
  }
  const key = normalizeKey(phone);
  if (key) {
    _CACHE.delete(key);
  }
}
