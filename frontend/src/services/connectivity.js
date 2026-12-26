/**
 * DharVani — Connectivity & Backend Reachability Probe
 *
 * Does NOT rely solely on navigator.onLine. Distinguishes browser network
 * status from actual reachability of the DharVani FastAPI backend via GET /health.
 *
 * Note: GET /health confirms FastAPI reachability only; actual database persistence
 * is confirmed only when POST /api/v1/incidents/upload returns 200/201 with incident_id.
 */

const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:8000';

export const DEFAULT_HEALTH_TIMEOUT_MS = 3500;

export function isBrowserOnline() {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

/**
 * Checks whether both the browser reports online and the FastAPI /health endpoint responds.
 */
export async function checkBackendReachability({
  timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS,
  baseUrl = API_BASE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  const browserOnline = isBrowserOnline();

  if (!browserOnline) {
    return {
      online: false,
      browserOnline: false,
      backendReachable: false,
      reason: 'BROWSER_OFFLINE',
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      online: false,
      browserOnline: true,
      backendReachable: false,
      reason: 'FETCH_UNAVAILABLE',
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timeoutId = null;

  try {
    if (controller) {
      timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    }

    const response = await fetchImpl(`${baseUrl}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    });

    if (response && response.ok) {
      return {
        online: true,
        browserOnline: true,
        backendReachable: true,
        reason: 'OK',
      };
    }

    return {
      online: false,
      browserOnline: true,
      backendReachable: false,
      reason: 'HTTP_ERROR',
      status: response?.status ?? null,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      online: false,
      browserOnline: true,
      backendReachable: false,
      reason: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      error: err?.message || String(err),
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}
