/**
 * Per-Tab Account Isolation Shim (sessionStorage backed, localStorage seeded)
 *
 * Allows opening 2+ different accounts (e.g., Farmer A in Tab 1, Farmer B or
 * AEO Officer in Tab 2) simultaneously without tabs overwriting each other.
 *
 * How it works:
 * - Auth/session keys are stored per-tab inside `sessionStorage`.
 * - On a brand-new tab's first load, if a key is not yet in `sessionStorage`,
 *   it seeds once from `localStorage` so fresh tabs inherit the last login.
 * - Subsequent logins/logouts in one tab update that tab's `sessionStorage`
 *   (and `localStorage` for future new tabs) without affecting other open tabs.
 * - Non-auth keys (theme, language, offline complaint queue, etc.) continue
 *   using standard shared `localStorage` untouched.
 */

export const TAB_ISOLATED_KEYS = new Set([
  'kisaansathi_farmer_profile',
  'aeo_officer_session',
  'dharvani_approved_plan_cycle_ids',
]);

let installed = false;

export function installTabSessionShim() {
  if (installed) return;
  if (typeof window === 'undefined' || !window.localStorage || !window.sessionStorage) return;

  const origGet = Storage.prototype.getItem;
  const origSet = Storage.prototype.setItem;
  const origRemove = Storage.prototype.removeItem;

  const ls = window.localStorage;
  const ss = window.sessionStorage;

  // Seed this tab's sessionStorage once from localStorage for any missing auth keys
  // (marker avoids re-seeding after this tab explicitly logs out).
  const seededMarker = '__dharvani_tab_seeded__';
  if (!origGet.call(ss, seededMarker)) {
    TAB_ISOLATED_KEYS.forEach((key) => {
      if (origGet.call(ss, key) === null) {
        const sharedVal = origGet.call(ls, key);
        if (sharedVal !== null) {
          origSet.call(ss, key, sharedVal);
        }
      }
    });
    origSet.call(ss, seededMarker, '1');
  }

  Storage.prototype.getItem = function (key) {
    if (this === ls && TAB_ISOLATED_KEYS.has(key)) {
      return origGet.call(ss, key);
    }
    return origGet.call(this, key);
  };

  Storage.prototype.setItem = function (key, value) {
    if (this === ls && TAB_ISOLATED_KEYS.has(key)) {
      origSet.call(ss, key, value);
      // Also update shared localStorage as the default for newly opened tabs
      origSet.call(ls, key, value);
      return;
    }
    return origSet.call(this, key, value);
  };

  Storage.prototype.removeItem = function (key) {
    if (this === ls && TAB_ISOLATED_KEYS.has(key)) {
      origRemove.call(ss, key);
      // Only remove from this tab's sessionStorage so other open tabs stay logged in
      return;
    }
    return origRemove.call(this, key);
  };

  installed = true;
}
