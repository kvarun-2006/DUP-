import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkBackendReachability } from '../services/connectivity';

describe('connectivity probe', () => {
  const originalOnLine = navigator.onLine;

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', {
      value: originalOnLine,
      configurable: true,
    });
    vi.useRealTimers();
  });

  it('returns BROWSER_OFFLINE immediately without probing backend when navigator.onLine is false', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const fetchMock = vi.fn();

    const result = await checkBackendReachability({ fetchImpl: fetchMock });

    expect(result).toEqual({
      online: false,
      browserOnline: false,
      backendReachable: false,
      reason: 'BROWSER_OFFLINE',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns online=true when browser is online and /health responds 200', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    const result = await checkBackendReachability({
      baseUrl: 'http://localhost:8000',
      fetchImpl: fetchMock,
    });

    expect(result.online).toBe(true);
    expect(result.backendReachable).toBe(true);
    expect(result.reason).toBe('OK');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/health',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
  });

  it('detects backend unreachable even when navigator.onLine is true', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await checkBackendReachability({ fetchImpl: fetchMock });

    expect(result.online).toBe(false);
    expect(result.browserOnline).toBe(true);
    expect(result.backendReachable).toBe(false);
    expect(result.reason).toBe('NETWORK_ERROR');
  });

  it('returns TIMEOUT when /health probe exceeds timeoutMs', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const abortErr = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    const fetchMock = vi.fn().mockRejectedValue(abortErr);

    const result = await checkBackendReachability({ fetchImpl: fetchMock, timeoutMs: 1000 });

    expect(result.online).toBe(false);
    expect(result.reason).toBe('TIMEOUT');
  });

  it('returns HTTP_ERROR when /health responds non-2xx', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });

    const result = await checkBackendReachability({ fetchImpl: fetchMock });

    expect(result.online).toBe(false);
    expect(result.reason).toBe('HTTP_ERROR');
    expect(result.status).toBe(503);
  });
});
