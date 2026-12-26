import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  OFFLINE_STATUS,
  savePendingComplaint,
  getPendingComplaint,
  listPendingComplaints,
  listSyncedConfirmations,
  updateComplaintStatus,
  markComplaintSynced,
  recoverStaleSyncingComplaints,
  deleteOfflineComplaint,
  isIndexedDbAvailable,
} from '../services/offlineComplaintStore';

/**
 * Minimal in-memory IndexedDB mock sufficient to exercise offlineComplaintStore.
 */
function createMockIndexedDB() {
  const stores = new Map();

  function getOrCreateStoreData(name) {
    if (!stores.has(name)) {
      stores.set(name, new Map());
    }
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
        objectStoreNames: {
          contains: (name) => stores.has(name),
        },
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

describe('offlineComplaintStore', () => {
  beforeEach(() => {
    globalThis.indexedDB = createMockIndexedDB();
  });

  it('detects IndexedDB availability', () => {
    expect(isIndexedDbAvailable()).toBe(true);
  });

  it('saves and retrieves a pending complaint with binary photo and audio Blobs', async () => {
    const photoBlob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' });
    const audioBlob = new Blob(['fake-audio-bytes'], { type: 'audio/webm' });

    const saved = await savePendingComplaint({
      client_submission_id: 'sub-100',
      payload: {
        farmer_name: 'Ramesh',
        farmer_phone: '9876543210',
        description: 'Yellow leaf spots',
        crop: 'Cotton',
        language: 'Telugu',
        latitude: 17.45,
        longitude: 78.66,
      },
      photos: [{ name: 'leaf.jpg', type: 'image/jpeg', blob: photoBlob }],
      audio: { name: 'voice.webm', type: 'audio/webm', blob: audioBlob },
      created_at: '2026-12-26T08:00:00.000Z',
    });

    expect(saved.status).toBe(OFFLINE_STATUS.PENDING_SYNC);

    const fetched = await getPendingComplaint('sub-100');
    expect(fetched).not.toBeNull();
    expect(fetched.payload.crop).toBe('Cotton');
    expect(fetched.photos).toHaveLength(1);
    expect(fetched.photos[0].blob).toBeInstanceOf(Blob);
    expect(fetched.audio.blob).toBeInstanceOf(Blob);
  });

  it('lists pending complaints in FIFO order', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-second',
      payload: { description: 'Second' },
      created_at: '2026-12-26T09:00:00.000Z',
    });
    await savePendingComplaint({
      client_submission_id: 'sub-first',
      payload: { description: 'First' },
      created_at: '2026-12-26T08:00:00.000Z',
    });

    const pending = await listPendingComplaints();
    expect(pending.map((item) => item.client_submission_id)).toEqual(['sub-first', 'sub-second']);
  });

  it('strips large Blobs on markComplaintSynced while retaining confirmation metadata', async () => {
    const photoBlob = new Blob(['large-photo'], { type: 'image/jpeg' });
    const audioBlob = new Blob(['large-audio'], { type: 'audio/webm' });

    await savePendingComplaint({
      client_submission_id: 'sub-sync-1',
      payload: { farmer_name: 'Ramesh', farmer_phone: '9876543210', description: 'Pest', crop: 'Chilli' },
      photos: [{ name: 'p1.jpg', type: 'image/jpeg', blob: photoBlob }],
      audio: { name: 'a1.webm', type: 'audio/webm', blob: audioBlob },
    });

    const synced = await markComplaintSynced('sub-sync-1', {
      server_incident_id: '12345678-aaaa-bbbb-cccc-ddddeeeeffff',
      reference_id: 'RB-12345678',
      synced_at: '2026-12-26T10:00:00.000Z',
    });

    expect(synced.status).toBe(OFFLINE_STATUS.SYNCED);
    expect(synced.photos).toEqual([]);
    expect(synced.audio).toBeNull();
    expect(synced.attachment_count).toBe(2);
    expect(synced.server_incident_id).toBe('12345678-aaaa-bbbb-cccc-ddddeeeeffff');
    expect(synced.reference_id).toBe('RB-12345678');
    expect(synced.synced_at).toBe('2026-12-26T10:00:00.000Z');

    expect(await listPendingComplaints()).toHaveLength(0);
    const confirmations = await listSyncedConfirmations();
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0].reference_id).toBe('RB-12345678');
  });

  it('refuses to mark synced without a server_incident_id', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-no-id',
      payload: { description: 'Issue' },
    });

    await expect(markComplaintSynced('sub-no-id', {})).rejects.toThrow(/server_incident_id/i);
  });

  it('recovers stale SYNCING records back to PENDING_SYNC without losing data', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-stale',
      payload: { description: 'Stale sync test' },
      photos: [{ name: 'leaf.jpg', type: 'image/jpeg', blob: new Blob(['img'], { type: 'image/jpeg' }) }],
    });
    await updateComplaintStatus('sub-stale', {
      status: OFFLINE_STATUS.SYNCING,
      last_attempt_at: '2026-12-26T08:00:00.000Z',
    });

    await savePendingComplaint({
      client_submission_id: 'sub-fresh',
      payload: { description: 'Active sync test' },
    });
    await updateComplaintStatus('sub-fresh', {
      status: OFFLINE_STATUS.SYNCING,
      last_attempt_at: '2026-12-26T08:05:50.000Z',
    });

    const recovered = await recoverStaleSyncingComplaints({
      staleAfterMs: 60_000,
      nowMs: Date.parse('2026-12-26T08:06:00.000Z'),
    });

    expect(recovered.map((r) => r.client_submission_id)).toEqual(['sub-stale']);
    const staleAfter = await getPendingComplaint('sub-stale');
    expect(staleAfter.status).toBe(OFFLINE_STATUS.PENDING_SYNC);
    expect(staleAfter.photos).toHaveLength(1);

    const freshAfter = await getPendingComplaint('sub-fresh');
    expect(freshAfter.status).toBe(OFFLINE_STATUS.SYNCING);
  });

  it('deletes a complaint explicitly', async () => {
    await savePendingComplaint({
      client_submission_id: 'sub-del',
      payload: { description: 'Delete me' },
    });
    await deleteOfflineComplaint('sub-del');
    expect(await getPendingComplaint('sub-del')).toBeNull();
  });
});
