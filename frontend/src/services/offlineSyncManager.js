/**
 * DharVani — Offline Complaint Sync Manager
 *
 * Processes verified complaints queued in IndexedDB (FIFO by created_at):
 * - Single mutex prevents concurrent sync runs.
 * - Recovers stale SYNCING records left behind by a crash/refresh.
 * - Rebuilds multipart File objects from stored Blobs.
 * - Reuses the exact same client_submission_id for every retry.
 * - Network failures, timeouts, and HTTP 502/503/504 are treated as uncertain
 *   outcomes (kept as PENDING_SYNC with original ID; batch pauses until online).
 * - Normal 4xx business/validation errors are marked FAILED (non-retryable, never dropped).
 * - Only after confirmed backend persistence (incident_id returned) are large
 *   attachment Blobs removed while confirmation metadata is retained.
 */

import { submitIncident } from './api';
import { checkBackendReachability } from './connectivity';
import {
  OFFLINE_STATUS,
  DEFAULT_STALE_SYNC_MS,
  listPendingComplaints,
  updateComplaintStatus,
  markComplaintSynced,
  recoverStaleSyncingComplaints,
  isIndexedDbAvailable,
} from './offlineComplaintStore';

export const OFFLINE_SYNCED_EVENT = 'dharvani_offline_synced';
const UNCERTAIN_HTTP_STATUSES = new Set([502, 503, 504]);

let isSyncing = false;
let listenersAttached = false;

export function isSyncInProgress() {
  return isSyncing;
}

export function isUncertainSubmissionError(err) {
  if (!err) return false;
  if (err.isOfflineError || err.isUncertainOutcome) return true;
  if (err.name === 'AbortError' || err instanceof TypeError) return true;
  if (typeof err.status === 'number' && UNCERTAIN_HTTP_STATUSES.has(err.status)) return true;
  return false;
}

function blobEntryToFile(entry, fallbackName, fallbackType) {
  if (!entry || !(entry.blob instanceof Blob)) {
    return null;
  }
  const name = entry.name || fallbackName;
  const type = entry.type || entry.blob.type || fallbackType;
  if (typeof File === 'function') {
    return new File([entry.blob], name, { type });
  }
  return entry.blob;
}

function buildSubmitParams(record) {
  const payload = record.payload || {};
  const photoFiles = [];

  for (let i = 0; i < (record.photos || []).length; i++) {
    const file = blobEntryToFile(record.photos[i], `photo_${i + 1}.jpg`, 'image/jpeg');
    if (!file) {
      throw new Error(`Attachment photo #${i + 1} is missing or unreadable.`);
    }
    photoFiles.push(file);
  }

  let audioFile = null;
  if (record.audio) {
    audioFile = blobEntryToFile(record.audio, 'farmer_voice.webm', 'audio/webm');
    if (!audioFile) {
      throw new Error('Attached voice recording is missing or unreadable.');
    }
  }

  return {
    farmer_name: payload.farmer_name || 'Farmer',
    farmer_phone: payload.farmer_phone || '',
    description: payload.description || '',
    crop: payload.crop || '',
    language: payload.language || 'Telugu',
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
    photo_file: photoFiles[0] || null,
    photo_files: photoFiles,
    audio_file: audioFile,
    client_submission_id: record.client_submission_id,
  };
}

function dispatchSyncedEvent(syncedRecord) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(OFFLINE_SYNCED_EVENT, {
        detail: {
          client_submission_id: syncedRecord.client_submission_id,
          server_incident_id: syncedRecord.server_incident_id,
          reference_id: syncedRecord.reference_id,
          synced_at: syncedRecord.synced_at,
        },
      })
    );
  }
}

/**
 * Synchronizes all PENDING_SYNC complaints in FIFO order.
 * Returns a structured summary: { skipped, reason, synced, failed, deferred, recovered }.
 */
export async function syncPendingComplaints({
  submitFn = submitIncident,
  checkReachabilityFn = checkBackendReachability,
  staleAfterMs = DEFAULT_STALE_SYNC_MS,
  nowMs = Date.now(),
} = {}) {
  if (!isIndexedDbAvailable()) {
    return { skipped: true, reason: 'INDEXEDDB_UNAVAILABLE', synced: [], failed: [], deferred: [], recovered: [] };
  }

  if (isSyncing) {
    return { skipped: true, reason: 'SYNC_IN_PROGRESS', synced: [], failed: [], deferred: [], recovered: [] };
  }

  isSyncing = true;
  const synced = [];
  const failed = [];
  const deferred = [];
  let recovered = [];

  try {
    // Recover any stale SYNCING entries left after a tab close/crash
    recovered = await recoverStaleSyncingComplaints({ staleAfterMs, nowMs });

    const allPending = await listPendingComplaints();
    const queue = allPending.filter((item) => item.status === OFFLINE_STATUS.PENDING_SYNC);

    if (queue.length === 0) {
      return { skipped: false, reason: 'QUEUE_EMPTY', synced, failed, deferred, recovered };
    }

    const reachability = await checkReachabilityFn();
    if (!reachability?.online) {
      return {
        skipped: true,
        reason: reachability?.reason || 'BACKEND_UNREACHABLE',
        synced,
        failed,
        deferred: queue.map((q) => q.client_submission_id),
        recovered,
      };
    }

    for (let idx = 0; idx < queue.length; idx++) {
      const record = queue[idx];
      const submissionId = record.client_submission_id;

      // Mark SYNCING with fresh timestamp before attempting network call
      await updateComplaintStatus(submissionId, {
        status: OFFLINE_STATUS.SYNCING,
        last_attempt_at: new Date().toISOString(),
      });

      let params;
      try {
        params = buildSubmitParams(record);
      } catch (attachmentErr) {
        // Missing/corrupted attachment: mark FAILED (non-retryable), keep record visible
        await updateComplaintStatus(submissionId, {
          status: OFFLINE_STATUS.FAILED,
          last_error: attachmentErr.message || 'Attachment missing or corrupted.',
        });
        failed.push({ client_submission_id: submissionId, error: attachmentErr.message });
        continue;
      }

      try {
        const response = await submitFn(params);
        const serverIncidentId = response?.incident_id || response?.id;

        if (!serverIncidentId) {
          throw Object.assign(
            new Error('Server did not return a confirmed incident ID.'),
            { isUncertainOutcome: true }
          );
        }

        const syncedRecord = await markComplaintSynced(submissionId, {
          server_incident_id: serverIncidentId,
          reference_id:
            response.reference_id || `RB-${String(serverIncidentId).slice(0, 8).toUpperCase()}`,
          synced_at: new Date().toISOString(),
        });

        synced.push(syncedRecord);
        dispatchSyncedEvent(syncedRecord);
      } catch (err) {
        if (isUncertainSubmissionError(err)) {
          // Uncertain outcome (network drop, timeout, 502/503/504):
          // preserve exact client_submission_id and Blobs, revert to PENDING_SYNC, pause loop.
          await updateComplaintStatus(submissionId, {
            status: OFFLINE_STATUS.PENDING_SYNC,
            retry_count: (record.retry_count || 0) + 1,
            last_error: err.message || 'Connection interrupted; will retry automatically.',
          });
          deferred.push(submissionId);
          for (let rest = idx + 1; rest < queue.length; rest++) {
            deferred.push(queue[rest].client_submission_id);
          }
          break;
        }

        // Non-retryable 4xx / business error: mark FAILED, never discard, continue batch
        await updateComplaintStatus(submissionId, {
          status: OFFLINE_STATUS.FAILED,
          retry_count: (record.retry_count || 0) + 1,
          last_error: err.message || 'Submission rejected by server.',
        });
        failed.push({ client_submission_id: submissionId, error: err.message });
      }
    }

    return { skipped: false, reason: 'DONE', synced, failed, deferred, recovered };
  } finally {
    isSyncing = false;
  }
}

/**
 * Re-queues a FAILED complaint back to PENDING_SYNC preserving its original
 * client_submission_id and attempts synchronization.
 */
export async function retryFailedComplaint(clientSubmissionId, options = {}) {
  await updateComplaintStatus(clientSubmissionId, {
    status: OFFLINE_STATUS.PENDING_SYNC,
    last_error: null,
  });
  return syncPendingComplaints(options);
}

/**
 * Attaches startup, online, and visibilitychange listeners (idempotent).
 * Returns a cleanup function.
 */
export function startOfflineSyncListeners() {
  if (typeof window === 'undefined' || listenersAttached) {
    return () => {};
  }
  listenersAttached = true;

  const triggerSync = () => {
    syncPendingComplaints().catch((err) => {
      console.warn('[offlineSyncManager] Background sync attempt failed:', err);
    });
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      triggerSync();
    }
  };

  window.addEventListener('online', triggerSync);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  // Trigger recovery + sync attempt immediately on startup
  triggerSync();

  return () => {
    window.removeEventListener('online', triggerSync);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    listenersAttached = false;
  };
}
