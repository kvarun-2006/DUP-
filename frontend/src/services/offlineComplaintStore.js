/**
 * DharVani — Offline Complaint Store (IndexedDB)
 *
 * Persists verified farmer complaints and their original attachment Blobs
 * locally when the backend cannot be reached at final submission time.
 *
 * Safeguards:
 * - Zero offline AI: only verified complaints ready for final submission are saved.
 * - Survives page refreshes and browser restarts.
 * - Stale SYNCING records can be recovered to PENDING_SYNC on startup.
 * - After confirmed backend persistence, large attachment Blobs are stripped while
 *   lightweight confirmation metadata (server_incident_id, reference_id, synced_at)
 *   is retained locally.
 */

export const OFFLINE_DB_NAME = 'dharvani_offline_db';
export const OFFLINE_DB_VERSION = 1;
export const PENDING_STORE_NAME = 'pending_complaints';
export const OFFLINE_QUEUE_UPDATED_EVENT = 'dharvani_offline_queue_updated';
export const DEFAULT_STALE_SYNC_MS = 60 * 1000;

export const OFFLINE_STATUS = {
  PENDING_SYNC: 'PENDING_SYNC',
  SYNCING: 'SYNCING',
  SYNCED: 'SYNCED',
  FAILED: 'FAILED',
};

export function isIndexedDbAvailable() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

export function generateClientSubmissionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dv-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function notifyQueueUpdated() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_UPDATED_EVENT));
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }

    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PENDING_STORE_NAME)) {
        const store = db.createObjectStore(PENDING_STORE_NAME, {
          keyPath: 'client_submission_id',
        });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('created_at', 'created_at', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB.'));
  });
}

function runTransaction(mode, operation) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(PENDING_STORE_NAME, mode);
        const store = tx.objectStore(PENDING_STORE_NAME);
        let result;

        try {
          const req = operation(store);
          if (req && typeof req === 'object' && 'onsuccess' in req) {
            req.onsuccess = () => {
              result = req.result;
            };
            req.onerror = () => {
              reject(req.error || new Error('IndexedDB request failed.'));
            };
          } else {
            result = req;
          }
        } catch (err) {
          db.close();
          reject(err);
          return;
        }

        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('IndexedDB transaction failed.'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('IndexedDB transaction aborted.'));
        };
      })
  );
}

function normalizePhotoAttachment(fileOrEntry, index) {
  if (!fileOrEntry) return null;
  if (fileOrEntry.blob instanceof Blob) {
    return {
      name: fileOrEntry.name || `photo_${index + 1}.jpg`,
      type: fileOrEntry.type || fileOrEntry.blob.type || 'image/jpeg',
      blob: fileOrEntry.blob,
    };
  }
  if (fileOrEntry instanceof Blob) {
    return {
      name: fileOrEntry.name || `photo_${index + 1}.jpg`,
      type: fileOrEntry.type || 'image/jpeg',
      blob: fileOrEntry,
    };
  }
  return null;
}

function normalizeAudioAttachment(fileOrEntry) {
  if (!fileOrEntry) return null;
  if (fileOrEntry.blob instanceof Blob) {
    return {
      name: fileOrEntry.name || 'farmer_voice.webm',
      type: fileOrEntry.type || fileOrEntry.blob.type || 'audio/webm',
      blob: fileOrEntry.blob,
    };
  }
  if (fileOrEntry instanceof Blob) {
    return {
      name: fileOrEntry.name || 'farmer_voice.webm',
      type: fileOrEntry.type || 'audio/webm',
      blob: fileOrEntry,
    };
  }
  return null;
}

/**
 * Saves a verified complaint and its binary attachments to IndexedDB.
 */
export async function savePendingComplaint({
  client_submission_id,
  payload,
  photos = [],
  audio = null,
  created_at = null,
}) {
  const submissionId = client_submission_id || generateClientSubmissionId();
  const normalizedPhotos = (photos || [])
    .map((item, idx) => normalizePhotoAttachment(item, idx))
    .filter(Boolean);
  const normalizedAudio = normalizeAudioAttachment(audio);

  const record = {
    client_submission_id: submissionId,
    status: OFFLINE_STATUS.PENDING_SYNC,
    payload: {
      farmer_name: payload?.farmer_name || 'Farmer',
      farmer_phone: payload?.farmer_phone || '',
      description: payload?.description || '',
      crop: payload?.crop || '',
      language: payload?.language || 'Telugu',
      latitude: payload?.latitude ?? null,
      longitude: payload?.longitude ?? null,
    },
    photos: normalizedPhotos,
    audio: normalizedAudio,
    created_at: created_at || new Date().toISOString(),
    last_attempt_at: null,
    retry_count: 0,
    last_error: null,
    server_incident_id: null,
    reference_id: null,
    synced_at: null,
  };

  await runTransaction('readwrite', (store) => store.put(record));
  notifyQueueUpdated();
  return record;
}

/**
 * Reads a single complaint record by client_submission_id.
 */
export async function getPendingComplaint(clientSubmissionId) {
  if (!clientSubmissionId) return null;
  const result = await runTransaction('readonly', (store) => store.get(clientSubmissionId));
  return result || null;
}

/**
 * Returns all offline records sorted oldest-first (FIFO by created_at).
 */
export async function listAllOfflineComplaints() {
  const all = (await runTransaction('readonly', (store) => store.getAll())) || [];
  return [...all].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || ''))
  );
}

/**
 * Returns all records not yet confirmed as SYNCED (PENDING_SYNC, SYNCING, FAILED), FIFO.
 */
export async function listPendingComplaints() {
  const all = await listAllOfflineComplaints();
  return all.filter((item) => item.status !== OFFLINE_STATUS.SYNCED);
}

/**
 * Returns lightweight confirmation metadata records for already-synced complaints.
 */
export async function listSyncedConfirmations() {
  const all = await listAllOfflineComplaints();
  return all.filter((item) => item.status === OFFLINE_STATUS.SYNCED);
}

/**
 * Merges a partial update onto an existing complaint record.
 */
export async function updateComplaintStatus(clientSubmissionId, patch = {}) {
  const existing = await getPendingComplaint(clientSubmissionId);
  if (!existing) return null;

  const updated = {
    ...existing,
    ...patch,
    client_submission_id: existing.client_submission_id,
  };

  await runTransaction('readwrite', (store) => store.put(updated));
  notifyQueueUpdated();
  return updated;
}

/**
 * Marks a complaint as SYNCED ONLY after confirmed backend persistence.
 * Strips large attachment Blobs while retaining lightweight confirmation metadata.
 */
export async function markComplaintSynced(
  clientSubmissionId,
  { server_incident_id, reference_id, synced_at = null } = {}
) {
  if (!server_incident_id) {
    throw new Error('server_incident_id is required before marking a complaint as SYNCED.');
  }

  const existing = await getPendingComplaint(clientSubmissionId);
  if (!existing) return null;

  const syncedRecord = {
    client_submission_id: existing.client_submission_id,
    status: OFFLINE_STATUS.SYNCED,
    payload: {
      farmer_name: existing.payload?.farmer_name || '',
      farmer_phone: existing.payload?.farmer_phone || '',
      description: existing.payload?.description || '',
      crop: existing.payload?.crop || '',
      language: existing.payload?.language || 'Telugu',
      latitude: existing.payload?.latitude ?? null,
      longitude: existing.payload?.longitude ?? null,
    },
    // Remove large binary Blobs after confirmed backend persistence
    photos: [],
    audio: null,
    attachment_count: (existing.photos || []).length + (existing.audio ? 1 : 0),
    created_at: existing.created_at,
    last_attempt_at: existing.last_attempt_at,
    retry_count: existing.retry_count || 0,
    last_error: null,
    server_incident_id: String(server_incident_id),
    reference_id: reference_id || `RB-${String(server_incident_id).slice(0, 8).toUpperCase()}`,
    synced_at: synced_at || new Date().toISOString(),
  };

  await runTransaction('readwrite', (store) => store.put(syncedRecord));
  notifyQueueUpdated();
  return syncedRecord;
}

/**
 * Recovers stale SYNCING records left behind after a crash, refresh, or closed tab.
 * Resets them back to PENDING_SYNC while preserving client_submission_id and Blobs.
 */
export async function recoverStaleSyncingComplaints({
  staleAfterMs = DEFAULT_STALE_SYNC_MS,
  nowMs = Date.now(),
} = {}) {
  const all = await listAllOfflineComplaints();
  const recovered = [];

  for (const item of all) {
    if (item.status !== OFFLINE_STATUS.SYNCING) continue;
    const attemptTime = item.last_attempt_at ? Date.parse(item.last_attempt_at) : NaN;
    const isStale = Number.isNaN(attemptTime) || nowMs - attemptTime >= staleAfterMs;

    if (isStale) {
      const updated = {
        ...item,
        status: OFFLINE_STATUS.PENDING_SYNC,
        last_error: item.last_error || 'Previous sync was interrupted; queued to retry.',
      };
      await runTransaction('readwrite', (store) => store.put(updated));
      recovered.push(updated);
    }
  }

  if (recovered.length > 0) {
    notifyQueueUpdated();
  }
  return recovered;
}

/**
 * Explicitly removes a record by client_submission_id.
 */
export async function deleteOfflineComplaint(clientSubmissionId) {
  if (!clientSubmissionId) return;
  await runTransaction('readwrite', (store) => store.delete(clientSubmissionId));
  notifyQueueUpdated();
}
