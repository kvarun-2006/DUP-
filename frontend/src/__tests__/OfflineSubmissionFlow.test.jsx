import '@testing-library/jest-dom/vitest';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import FarmerAiAssistant from '../components/FarmerAiAssistant';
import MyIssuesPage from '../pages/MyIssuesPage';
import {
  OFFLINE_STATUS,
  savePendingComplaint,
  listPendingComplaints,
  listSyncedConfirmations,
  updateComplaintStatus,
} from '../services/offlineComplaintStore';
import { syncPendingComplaints } from '../services/offlineSyncManager';
import * as api from '../services/api';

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

function renderWithProviders(ui) {
  return render(
    <MemoryRouter>
      <LanguageProvider>{ui}</LanguageProvider>
    </MemoryRouter>
  );
}

async function advanceAssistantToPhotoStep() {
  vi.spyOn(api, 'performIndicAsr').mockResolvedValue({ transcript: 'Cotton leaves turning yellow' });
  vi.spyOn(api, 'analyzeConfirmedTranscript').mockResolvedValue({
    agriculture_related: true,
    intent_classification: 'AGRICULTURE_RELATED',
    is_complete: true,
    crop_detected: 'Cotton',
    complaint: { crop: 'Cotton' },
    complaint_summary_localized: {
      crop_label: 'Crop',
      crop_value: 'Cotton',
      problem_label: 'Problem',
      problem_value: 'Yellow leaves',
    },
    photo_guidance: ['Close-up of yellow leaf'],
  });
  vi.spyOn(api, 'validateCropPhoto').mockResolvedValue({
    can_proceed: true,
    is_valid: true,
    status: 'RELEVANT',
    farmer_message: 'Photo verified.',
  });

  // Mock MediaRecorder so voice flow completes online
  class MockMediaRecorder {
    constructor() {
      this.ondataavailable = null;
      this.onstop = null;
    }
    start() {
      if (this.ondataavailable) {
        this.ondataavailable({ data: new Blob(['audio-data'], { type: 'audio/webm' }) });
      }
    }
    stop() {
      if (this.onstop) this.onstop();
    }
    static isTypeSupported() {
      return true;
    }
  }
  globalThis.MediaRecorder = MockMediaRecorder;
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      }),
    },
  });
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-preview');
  globalThis.URL.revokeObjectURL = vi.fn();

  renderWithProviders(
    <FarmerAiAssistant farmer={{ name: 'Ramesh', phone: '9876543210', crop: 'Cotton' }} />
  );

  fireEvent.click(screen.getByTestId('start-complaint-btn'));
  fireEvent.click(await screen.findByTestId('record-voice-btn'));
  const stopBtn = await screen.findByTestId('stop-voice-btn');
  fireEvent.click(stopBtn);

  const confirmBtn = await screen.findByTestId('confirm-summary-btn');
  fireEvent.click(confirmBtn);

  const galleryInput = await screen.findByTestId('gallery-input');
  const photoFile = new File([new Uint8Array([1, 2, 3])], 'leaf.jpg', { type: 'image/jpeg' });
  fireEvent.change(galleryInput, { target: { files: [photoFile] } });

  await waitFor(() => {
    expect(screen.getByTestId('submit-complaint-btn')).not.toBeDisabled();
  });
}

describe('Stage 4 — Offline Submission & UI Integration', () => {
  beforeEach(() => {
    globalThis.indexedDB = createMockIndexedDB();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves complaint locally on network error and shows pending message (never fake success)', async () => {
    const netErr = Object.assign(new TypeError('Failed to fetch'), {
      isOfflineError: true,
      isUncertainOutcome: true,
    });
    vi.spyOn(api, 'submitIncident').mockRejectedValue(netErr);

    await advanceAssistantToPhotoStep();
    fireEvent.click(screen.getByTestId('submit-complaint-btn'));

    const offlineScreen = await screen.findByTestId('farmer-assistant-offline-saved');
    expect(offlineScreen).toBeInTheDocument();
    expect(
      screen.getByText(/Your complaint has been saved on this device and is waiting for an internet connection\./i)
    ).toBeInTheDocument();
    expect(screen.getByTestId('offline-pending-badge')).toBeInTheDocument();
    expect(screen.queryByTestId('farmer-assistant-screen-3')).not.toBeInTheDocument();

    const pending = await listPendingComplaints();
    expect(pending).toHaveLength(1);
    expect(pending[0].payload.crop).toBe('Cotton');
    expect(pending[0].photos).toHaveLength(1);
    expect(pending[0].audio).not.toBeNull();
  });

  it('does NOT queue complaint locally on HTTP 400 business error', async () => {
    const err400 = Object.assign(new Error('Validation rejected'), {
      status: 400,
      isOfflineError: false,
      isUncertainOutcome: false,
    });
    vi.spyOn(api, 'submitIncident').mockRejectedValue(err400);

    await advanceAssistantToPhotoStep();
    fireEvent.click(screen.getByTestId('submit-complaint-btn'));

    await screen.findByText(/Validation rejected/i);
    expect(screen.queryByTestId('farmer-assistant-offline-saved')).not.toBeInTheDocument();
    expect(await listPendingComplaints()).toHaveLength(0);
  });

  it('reuses the exact same client_submission_id on retry without creating duplicates', async () => {
    const seenIds = [];
    vi.spyOn(api, 'submitIncident').mockImplementation(async (params) => {
      seenIds.push(params.client_submission_id);
      if (seenIds.length === 1) {
        throw Object.assign(new Error('Validation hiccup'), {
          status: 422,
          isOfflineError: false,
          isUncertainOutcome: false,
        });
      }
      return {
        success: true,
        incident_id: 'inc-same-id',
        reference_id: 'RB-SAMEID01',
      };
    });

    await advanceAssistantToPhotoStep();
    fireEvent.click(screen.getByTestId('submit-complaint-btn'));
    await screen.findByText(/Validation hiccup/i);

    fireEvent.click(screen.getByTestId('submit-complaint-btn'));
    await screen.findByTestId('farmer-assistant-screen-3');

    expect(seenIds).toHaveLength(2);
    expect(seenIds[0]).toBeTruthy();
    expect(seenIds[0]).toBe(seenIds[1]);
  });

  it('distinguishes pending, failed, and synced offline records from server issues in MyIssuesPage', async () => {
    localStorage.setItem(
      'kisaansathi_farmer_profile',
      JSON.stringify({ farmer_id: 'f-1', name: 'Ramesh', phone: '+919876543210' })
    );
    vi.spyOn(api, 'getMyIssues').mockResolvedValue({
      incidents: [
        { id: 'srv-1', crop: 'Paddy', description: 'Server confirmed issue', status: 'NEW' },
      ],
    });

    await savePendingComplaint({
      client_submission_id: 'pend-1',
      payload: { crop: 'Cotton', description: 'Pending offline report' },
      created_at: '2026-12-26T08:00:00.000Z',
    });
    await savePendingComplaint({
      client_submission_id: 'fail-1',
      payload: { crop: 'Chilli', description: 'Failed offline report' },
      created_at: '2026-12-26T08:01:00.000Z',
    });
    await updateComplaintStatus('fail-1', {
      status: OFFLINE_STATUS.FAILED,
      last_error: 'Photo rejected by server',
    });
    await savePendingComplaint({
      client_submission_id: 'sync-1',
      payload: { crop: 'Tomato', description: 'Already synced report' },
      created_at: '2026-12-26T08:02:00.000Z',
    });
    await updateComplaintStatus('sync-1', {
      status: OFFLINE_STATUS.SYNCED,
      server_incident_id: 'inc-sync-1',
      reference_id: 'RB-SYNC0001',
      synced_at: '2026-12-26T08:10:00.000Z',
    });

    renderWithProviders(<MyIssuesPage />);

    await screen.findByTestId('offline-queue-section');
    expect(screen.getByTestId('offline-pending-card-pend-1')).toHaveTextContent(/Pending Sync/i);
    expect(screen.getByTestId('offline-pending-card-fail-1')).toHaveTextContent(/Needs Attention/i);
    expect(screen.getByTestId('retry-failed-btn-fail-1')).toBeInTheDocument();
    expect(screen.getByTestId('offline-synced-card-sync-1')).toHaveTextContent(/RB-SYNC0001/);

    // Server-confirmed issue stays in its own section
    expect(await screen.findByTestId('my-issue-card-srv-1')).toBeInTheDocument();
  });

  it('recovers stale SYNCING item after simulated restart and syncs it to confirmation', async () => {
    await savePendingComplaint({
      client_submission_id: 'restart-1',
      payload: { farmer_name: 'Ramesh', farmer_phone: '9876543210', crop: 'Maize', description: 'Borer' },
      photos: [{ name: 'leaf.jpg', type: 'image/jpeg', blob: new Blob(['img'], { type: 'image/jpeg' }) }],
      created_at: '2026-12-26T07:00:00.000Z',
    });
    await updateComplaintStatus('restart-1', {
      status: OFFLINE_STATUS.SYNCING,
      last_attempt_at: '2026-12-26T07:00:05.000Z',
    });

    const submitFn = vi.fn().mockResolvedValue({
      success: true,
      incident_id: 'inc-restart-1',
      reference_id: 'RB-RESTART',
    });

    const res = await syncPendingComplaints({
      submitFn,
      checkReachabilityFn: async () => ({ online: true }),
      staleAfterMs: 60_000,
      nowMs: Date.parse('2026-12-26T07:10:00.000Z'),
    });

    expect(res.recovered).toHaveLength(1);
    expect(res.synced).toHaveLength(1);
    expect(await listPendingComplaints()).toHaveLength(0);
    const confirmations = await listSyncedConfirmations();
    expect(confirmations[0].reference_id).toBe('RB-RESTART');
  });
});
