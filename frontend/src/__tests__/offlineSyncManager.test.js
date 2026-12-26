import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { submitIncident } from '../services/api';
import {
  OFFLINE_STATUS,
  savePendingComplaint,
  getPendingComplaint,
  listPendingComplaints,
  listSyncedConfirmations,
  updateComplaintStatus,
} from '../services/offlineComplaintStore';
import {
  syncPendingComplaints,
  retryFailedComplaint,
  isSyncInProgress,
} from '../services/offlineSyncManager';

function createMockIndexedDB() {
  const stores = new Map();
  function getOrCreateStoreData(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  }
  function makeRequest(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = executor();
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === 'function') req.onerror({ target: req });
      }
    });
    return req;
  }
  return {
    open() {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      const db = {
        objectStoreNames: { contains: (name) => stores.has(name) },
        createObjectStore: (name) => {
          getOrCreateStoreData(name);
          return { createIndex: vi.fn() };
        },
        close: vi.fn(),
        transaction: (storeName) => {
          const data = getOrCreateStoreData(storeName);
          const tx = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: () => ({
              put: (value) => {
                const r = makeRequest(() => {
                  data.set(value.client_submission_id, value);
                  return value.client_submission_id;
                });
                queueMicrotask(() => queueMicrotask(() => tx.oncomplete && tx.oncomplete()));
                return r;
              },
              get: (key) => {
                const r = makeRequest(() => data.get(key));
                queueMicrotask(() => queueMicrotask(() => tx.oncomplete && tx.oncomplete()));
                return r;
              },
              getAll: () => {
                const r = makeRequest(() => Array.from(data.values()));
                queueMicrotask(() => queueMicrotask(() => tx.oncomplete && tx.oncomplete()));
                return r;
              },
              delete: (key) => {
                const r = makeRequest(() => {
                  data.delete(key);
                  return undefined;
                });
                queueMicrotask(() => queueMicrotask(() => tx.oncomplete && tx.oncomplete()));
                return r;
              },
            }),
          };
          return tx;
        },
      };
      queueMicrotask(() => {
        req.result = db;
        if (typeof req.onupgradeneeded === 'function') req.onupgradeneeded({ target: req });
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      });
      return req;
    },
  };
}

describe('offlineSyncManager', () => {
  beforeEach(() => {
    globalThis.indexedDB = createMockIndexedDB();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('processes pending complaints strictly FIFO and strips Blobs only after confirmation', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-2',
      payload: { farmer_name: 'Ramesh', farmer_phone: '9876543210', description: 'Second', crop: 'Paddy' },
      photos: [{ name: 'p2.jpg', type: 'image/jpeg', blob: new Blob(['img2'], { type: 'image/jpeg' }) }],
      created_at: '2026-12-26T09:00:00.000Z',
    });
    await savePendingComplaint({
      client_submission_id: 'sub-1',
      payload: { farmer_name: 'Ramesh', farmer_phone: '9876543210', description: 'First', crop: 'Cotton' },
      photos: [{ name: 'p1.jpg', type: 'image/jpeg', blob: new Blob(['img1'], { type: 'image/jpeg' }) }],
      audio: { name: 'a1.webm', type: 'audio/webm', blob: new Blob(['aud1'], { type: 'audio/webm' }) },
      created_at: '2026-12-26T08:00:00.000Z',
    });

    const callOrder = [];
    const submitFn = vi.fn(async (params) => {
      callOrder.push(params.client_submission_id);
      expect(params.photo_files).toHaveLength(1);
      expect(params.photo_files[0]).toBeInstanceOf(File);
      return {
        success: true,
        incident_id: `inc-${params.client_submission_id}`,
        reference_id: `RB-${params.client_submission_id.toUpperCase()}`,
      };
    });

    const result = await syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
    });

    expect(callOrder).toEqual(['sub-1', 'sub-2']);
    expect(result.synced).toHaveLength(2);
    expect(await listPendingComplaints()).toHaveLength(0);

    const confirmations = await listSyncedConfirmations();
    expect(confirmations).toHaveLength(2);
    expect(confirmations[0].photos).toEqual([]);
    expect(confirmations[0].audio).toBeNull();
    expect(confirmations[0].server_incident_id).toBe('inc-sub-1');
    expect(confirmations[0].reference_id).toBe('RB-SUB-1');
    expect(confirmations[0].synced_at).toBeTruthy();
  });

  it('uses mutex to prevent concurrent sync runs', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-mutex',
      payload: { description: 'Mutex test' },
      created_at: '2026-12-26T08:00:00.000Z',
    });

    let resolveSubmit;
    const submitFn = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );

    const firstRun = syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
    });

    // Give first run a microtask tick to acquire lock and start submit
    await new Promise((r) => setTimeout(r, 10));
    expect(isSyncInProgress()).toBe(true);

    const secondRun = await syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
    });
    expect(secondRun.skipped).toBe(true);
    expect(secondRun.reason).toBe('SYNC_IN_PROGRESS');

    resolveSubmit({ success: true, incident_id: 'inc-mutex', reference_id: 'RB-MUTEX' });
    const firstResult = await firstRun;
    expect(firstResult.synced).toHaveLength(1);
    expect(submitFn).toHaveBeenCalledTimes(1);
    expect(isSyncInProgress()).toBe(false);
  });

  it('recovers stale SYNCING records and retries them with the exact same client_submission_id', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-stale-recover',
      payload: { description: 'Stale item' },
      created_at: '2026-12-26T08:00:00.000Z',
    });
    await updateComplaintStatus('sub-stale-recover', {
      status: OFFLINE_STATUS.SYNCING,
      last_attempt_at: '2026-12-26T08:00:00.000Z',
    });

    const submitFn = vi.fn(async (params) => {
      expect(params.client_submission_id).toBe('sub-stale-recover');
      return { success: true, incident_id: 'inc-recovered', reference_id: 'RB-RECOV' };
    });

    const result = await syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
      staleAfterMs: 60_000,
      nowMs: Date.parse('2026-12-26T08:05:00.000Z'),
    });

    expect(result.recovered).toHaveLength(1);
    expect(result.synced).toHaveLength(1);
    expect(submitFn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['network TypeError', () => new TypeError('Failed to fetch')],
    ['AbortError timeout', () => Object.assign(new Error('Timeout'), { name: 'AbortError' })],
    ['HTTP 502', () => Object.assign(new Error('Bad Gateway'), { status: 502 })],
    ['HTTP 503', () => Object.assign(new Error('Service Unavailable'), { status: 503 })],
    ['HTTP 504', () => Object.assign(new Error('Gateway Timeout'), { status: 504 })],
  ])('treats %s as uncertain outcome, preserves same ID and Blobs, and pauses batch', async (_label, makeErr) => {
    await savePendingComplaint({
      client_submission_id: 'sub-uncertain-1',
      payload: { description: 'First' },
      photos: [{ name: 'p1.jpg', type: 'image/jpeg', blob: new Blob(['img'], { type: 'image/jpeg' }) }],
      created_at: '2026-12-26T08:00:00.000Z',
    });
    await savePendingComplaint({
      client_submission_id: 'sub-uncertain-2',
      payload: { description: 'Second' },
      created_at: '2026-12-26T08:01:00.000Z',
    });

    const submitFn = vi.fn().mockRejectedValue(makeErr());

    const result = await syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
    });

    expect(submitFn).toHaveBeenCalledTimes(1);
    expect(result.synced).toHaveLength(0);
    expect(result.deferred).toEqual(['sub-uncertain-1', 'sub-uncertain-2']);

    const item = await getPendingComplaint('sub-uncertain-1');
    expect(item.status).toBe(OFFLINE_STATUS.PENDING_SYNC);
    expect(item.client_submission_id).toBe('sub-uncertain-1');
    expect(item.retry_count).toBe(1);
    expect(item.photos).toHaveLength(1);
  });

  it('marks non-retryable 4xx as FAILED without deleting and continues syncing remaining items', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-bad-400',
      payload: { description: 'Bad photo' },
      created_at: '2026-12-26T08:00:00.000Z',
    });
    await savePendingComplaint({
      client_submission_id: 'sub-good-next',
      payload: { description: 'Good complaint' },
      created_at: '2026-12-26T08:01:00.000Z',
    });

    const submitFn = vi.fn(async (params) => {
      if (params.client_submission_id === 'sub-bad-400') {
        throw Object.assign(new Error('Photo does not match crop'), {
          status: 400,
          isOfflineError: false,
          isUncertainOutcome: false,
        });
      }
      return { success: true, incident_id: 'inc-good', reference_id: 'RB-GOOD' };
    });

    const result = await syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
    });

    expect(result.failed).toHaveLength(1);
    expect(result.synced).toHaveLength(1);

    const failedItem = await getPendingComplaint('sub-bad-400');
    expect(failedItem.status).toBe(OFFLINE_STATUS.FAILED);
    expect(failedItem.last_error).toContain('Photo does not match crop');

    // Manual retry reuses the exact same client_submission_id
    const retrySubmit = vi.fn(async (params) => {
      expect(params.client_submission_id).toBe('sub-bad-400');
      return { success: true, incident_id: 'inc-retried', reference_id: 'RB-RETRY' };
    });
    const retryResult = await retryFailedComplaint('sub-bad-400', {
      submitFn: retrySubmit,
      checkReachabilityFn: async () => ({ online: true }),
    });
    expect(retryResult.synced).toHaveLength(1);
  });
});

describe('api.submitIncident error classification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tags 503 as uncertain offline error and 400 as non-retryable business error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({ detail: 'Service unavailable' }),
    });

    await expect(
      submitIncident({
        farmer_name: 'Ramesh',
        farmer_phone: '9876543210',
        description: 'Leaf issue',
        client_submission_id: 'cid-503',
      })
    ).rejects.toMatchObject({
      status: 503,
      isOfflineError: true,
      isUncertainOutcome: true,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        detail: { message: 'Wrong crop photo', photo_retry_required: true },
      }),
    });

    await expect(
      submitIncident({
        farmer_name: 'Ramesh',
        farmer_phone: '9876543210',
        description: 'Leaf issue',
        client_submission_id: 'cid-400',
      })
    ).rejects.toMatchObject({
      status: 400,
      isOfflineError: false,
      isUncertainOutcome: false,
      photo_retry_required: true,
    });
  });

  it('tags network TypeError as uncertain offline error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(
      submitIncident({
        farmer_name: 'Ramesh',
        farmer_phone: '9876543210',
        description: 'Leaf issue',
        client_submission_id: 'cid-net',
      })
    ).rejects.toMatchObject({
      isOfflineError: true,
      isUncertainOutcome: true,
    });
  });
});
