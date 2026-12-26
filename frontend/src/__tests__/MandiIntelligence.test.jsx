import React from 'react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { LanguageProvider, translations } from '../context/LanguageContext';
import MandiIntelligencePanel from '../components/MandiIntelligencePanel';
import MandiPriceChart from '../components/MandiPriceChart';
import MandiCompareLineChart from '../components/MandiCompareLineChart';
import MandiComparePanel from '../components/MandiComparePanel';
import MandiAdvisorCard from '../components/MandiAdvisorCard';
import FarmerPillarHome from '../pages/FarmerPillarHome';
import * as api from '../services/api';

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getMandiCommodities: vi.fn(),
    getMandiLocations: vi.fn(),
    getMandiPrices: vi.fn(),
    getMandiHistory: vi.fn(),
    compareMandiPrices: vi.fn(),
    getMandiAdvisor: vi.fn(),
    getMandiDistances: vi.fn(),
    getUnifiedFarmContext: vi.fn().mockResolvedValue({
      success: true,
      farmer: { name: 'Ramesh Kumar', phone: '9876543210', village: 'Warangal' },
      farm: { total_area: 4.0 },
      crop: { crop_name: 'Chilli', area: 2.0 },
      cropStage: { crop_age_days: 48, current_stage: 'Flowering' },
      recentActivities: [],
    }),
    getFarmerAlerts: vi.fn().mockResolvedValue({ success: true, alerts: [] }),
  };
});

const PRICE_ROWS = [
  {
    commodity: 'Chilli',
    variety: 'Teja',
    grade: 'FAQ',
    market: 'ENUMAMULA',
    district: 'WARANGAL',
    state: 'TELANGANA',
    arrival_date: '2024-03-16',
    min_price: 14500.0,
    max_price: 18200.0,
    modal_price: 16800.0,
    unit: '₹/quintal',
    source: 'data.gov.in (AGMARKNET)',
  },
  {
    commodity: 'Tomato',
    variety: 'Hybrid',
    grade: 'FAQ',
    market: 'BOWENPALLY',
    district: 'HYDERABAD',
    state: 'TELANGANA',
    arrival_date: '2024-03-15',
    min_price: 1400.0,
    max_price: 2200.0,
    modal_price: 1800.0,
    unit: '₹/quintal',
    source: 'data.gov.in (AGMARKNET)',
  },
];

const HISTORY_POINTS = [
  { arrival_date: '2024-03-10', avg_modal_price: 15000, avg_min_price: 14000, avg_max_price: 16000, records: 1 },
  { arrival_date: '2024-03-12', avg_modal_price: 15500, avg_min_price: 14500, avg_max_price: 16500, records: 1 },
  { arrival_date: '2024-03-14', avg_modal_price: 16000, avg_min_price: 15000, avg_max_price: 17000, records: 1 },
  { arrival_date: '2024-03-16', avg_modal_price: 16800, avg_min_price: 14500, avg_max_price: 18200, records: 1 },
];

const okPrices = {
  success: true,
  available: true,
  unavailable_reason: null,
  source: 'data.gov.in (AGMARKNET)',
  unit: '₹/quintal',
  prices: PRICE_ROWS,
  count: PRICE_ROWS.length,
  last_updated: '2024-03-16T10:00:00+00:00',
  from_cache: false,
  quota_capped: false,
  quota_notice: null,
};

const okHistory = {
  success: true,
  available: true,
  commodity: 'Chilli',
  market: 'ENUMAMULA',
  range: '7d',
  points: HISTORY_POINTS,
  trend: 'increase',
  trend_pct: 12.0,
  unit: '₹/quintal',
  source: 'data.gov.in (AGMARKNET)',
  disclaimer: translations.en.mandiAdvisorDisclaimer,
};

const okLocations = {
  success: true,
  available: true,
  states: ['TELANGANA'],
  districts: ['WARANGAL', 'HYDERABAD'],
  markets: ['ENUMAMULA', 'BOWENPALLY', 'KHAMMAM'],
};

const renderWithProviders = (ui) =>
  render(
    <LanguageProvider>
      <BrowserRouter>{ui}</BrowserRouter>
    </LanguageProvider>
  );

function mockDefaults() {
  api.getMandiCommodities.mockResolvedValue({
    success: true,
    available: true,
    commodities: ['Tomato', 'Potato', 'Onion', 'Paddy', 'Cotton', 'Chilli'],
  });
  api.getUnifiedFarmContext?.mockResolvedValue?.({
    success: true,
    farmer: { name: 'Ramesh Kumar', phone: '9876543210', village: 'Warangal' },
    farm: { total_area: 4.0 },
    crop: { crop_name: 'Chilli', area: 2.0 },
    cropStage: { crop_age_days: 48, current_stage: 'Flowering' },
    recentActivities: [],
  });
  api.getFarmerAlerts?.mockResolvedValue?.({ success: true, alerts: [] });
  api.getMandiLocations.mockResolvedValue(okLocations);
  api.getMandiPrices.mockResolvedValue(okPrices);
  api.getMandiHistory.mockResolvedValue(okHistory);
  api.compareMandiPrices.mockResolvedValue({
    success: true,
    available: true,
    commodity: 'Chilli',
    baseline_market: 'ENUMAMULA',
    markets: [
      {
        market: 'ENUMAMULA',
        variety: 'Teja',
        district: 'WARANGAL',
        state: 'TELANGANA',
        arrival_date: '2024-03-16',
        modal_price: 16800.0,
        min_price: 14500.0,
        max_price: 18200.0,
        delta_vs_baseline: 0,
        delta_pct: 0,
      },
      {
        market: 'KHAMMAM',
        variety: 'Teja',
        district: 'KHAMMAM',
        state: 'TELANGANA',
        arrival_date: '2024-03-15',
        modal_price: 16200.0,
        min_price: 13800.0,
        max_price: 17500.0,
        delta_vs_baseline: -600.0,
        delta_pct: -3.57,
      },
    ],
  });
  api.getMandiAdvisor.mockResolvedValue({
    success: true,
    available: true,
    commodity: 'Chilli',
    home_market: 'ENUMAMULA',
    trend: 'increase',
    trend_pct: 12.0,
    trend_explanation:
      'Over the last 30 days, Chilli modal prices in ENUMAMULA show an upward trend (+12.0%), moving from ₹15000 to ₹16800 per quintal across 4 reporting days (data.gov.in / AGMARKNET).',
    transport_rate_per_km_per_quintal: 1.5,
    transport_estimates: [
      {
        market: 'ENUMAMULA',
        distance_km: 10,
        modal_price: 16800,
        arrival_date: '2024-03-16',
        gross_value: 16800,
        transport_cost: 15,
        net_value: 16785,
        delta_vs_home: 0,
        note: null,
      },
      {
        market: 'KHAMMAM',
        distance_km: 50,
        modal_price: 16200,
        arrival_date: '2024-03-15',
        gross_value: 16200,
        transport_cost: 75,
        net_value: 16125,
        delta_vs_home: -660,
        note: null,
      },
    ],
    recommended_market: 'ENUMAMULA',
    advisor_text:
      'Over the last 30 days, Chilli modal prices in ENUMAMULA show an upward trend. Historical trend ≠ future prediction.',
    used_llm: false,
    disclaimer: translations.en.mandiAdvisorDisclaimer,
  });
}

describe('Mandi Intelligence: government data dashboard (data.gov.in / AGMARKNET)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('kisaansathi_lang', 'en');
    vi.clearAllMocks();
    mockDefaults();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('renders loading skeleton then the price table with real reported prices', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    expect(screen.getByTestId('mandi-loading-skeleton')).toBeInTheDocument();

    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());
    const rows = screen.getAllByTestId('mandi-price-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('ENUMAMULA')).toBeInTheDocument();
    expect(screen.getAllByTestId('mandi-modal-price')[0]).toHaveTextContent('16,800');
    expect(screen.getByTestId('mandi-last-updated')).toBeInTheDocument();
    expect(screen.getByText(translations.en.mandiSourceLabel)).toBeInTheDocument();
  });

  it('shows empty state when the government feed returns no matching reports', async () => {
    api.getMandiPrices.mockResolvedValue({
      success: true,
      available: true,
      prices: [],
      count: 0,
      last_updated: null,
      unavailable_reason: null,
    });
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-empty-state')).toBeInTheDocument());
    expect(screen.queryByTestId('mandi-price-table')).not.toBeInTheDocument();
    expect(screen.getByText(translations.en.mandiEmpty)).toBeInTheDocument();
  });

  it('shows the government-data-unavailable state without fabricating prices', async () => {
    api.getMandiPrices.mockResolvedValue({
      success: true,
      available: false,
      unavailable_reason: 'DATA_GOV_API_KEY is not configured.',
      prices: [],
      count: 0,
    });
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-unavailable-state')).toBeInTheDocument());
    expect(screen.queryByTestId('mandi-price-table')).not.toBeInTheDocument();
    expect(screen.getByText(translations.en.mandiUnavailable)).toBeInTheDocument();
    expect(screen.getByText(/DATA_GOV_API_KEY/)).toBeInTheDocument();
  });

  it('shows error state with retry when the API call rejects', async () => {
    api.getMandiPrices.mockRejectedValue(new Error('network down'));
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-error-state')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-retry-button')).toBeInTheDocument();
  });

  it('applies commodity chip + free-text filters when Apply is pressed', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.change(screen.getByTestId('mandi-search-input'), { target: { value: 'BOWENPALLY' } });
    fireEvent.click(screen.getByTestId('mandi-apply-filters'));

    await waitFor(() =>
      expect(api.getMandiPrices).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'BOWENPALLY' })
      )
    );
  });

  it('no longer renders the inline Price History chart (feature removed)', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    // The Price History card was removed: no inline chart, no range toggles,
    // and no extra history request from the panel itself.
    expect(screen.queryByTestId('mandi-price-chart')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mandi-range-7d')).not.toBeInTheDocument();
    // price table, comparison and advisor remain untouched
    expect(screen.getByTestId('mandi-compare-panel')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-advisor-card')).toBeInTheDocument();
  });

  it('compares selected mandis as a line graph highlighting the highest modal price', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.focus(screen.getByTestId('mandi-compare-search'));
    fireEvent.click(await screen.findByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-KHAMMAM'));

    expect(screen.getByTestId('mandi-compare-chip-ENUMAMULA')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-chip-KHAMMAM')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mandi-compare-button'));
    await waitFor(() => expect(screen.getByTestId('mandi-compare-chart')).toBeInTheDocument());

    expect(api.compareMandiPrices).toHaveBeenLastCalledWith(
      expect.objectContaining({ commodity: 'Chilli', markets: ['ENUMAMULA', 'KHAMMAM'] })
    );
    await waitFor(() => expect(screen.getByTestId('mandi-compare-line-ENUMAMULA')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-line-KHAMMAM')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-point-ENUMAMULA-2024-03-16')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-chart-svg')).toBeInTheDocument();

    expect(screen.getByTestId('mandi-compare-modal-ENUMAMULA')).toHaveTextContent('16,800');
    expect(screen.getByTestId('mandi-compare-modal-KHAMMAM')).toHaveTextContent('16,200');
    expect(screen.getByTestId('mandi-compare-row-ENUMAMULA')).toHaveTextContent(translations.en.mandiCompareHighest);
    expect(screen.getByTestId('mandi-compare-delta-KHAMMAM')).toHaveTextContent('600');
    expect(screen.getByTestId('mandi-compare-date-ENUMAMULA')).toHaveTextContent('2024-03-16');
    expect(screen.getByTestId('mandi-compare-change-ENUMAMULA')).toHaveTextContent('+12.0%');
    expect(screen.getByTestId('mandi-compare-basis')).toHaveTextContent(translations.en.mandiCompareMixedBasis);

    fireEvent.mouseEnter(screen.getByTestId('mandi-compare-point-ENUMAMULA-2024-03-14'));
    expect(screen.getByTestId('mandi-compare-tooltip')).toHaveTextContent('2024-03-14');

    fireEvent.click(screen.getByTestId('mandi-compare-range-7d'));
    await waitFor(() =>
      expect(api.getMandiHistory).toHaveBeenCalledWith(expect.objectContaining({ market: 'ENUMAMULA', range: '7d' }))
    );
  });

  it('fetches history in parallel with compare and shows a loading badge until lines arrive', async () => {
    // Compare and history both resolve slowly so the parallel flow is observable
    let resolveCompare;
    api.compareMandiPrices.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCompare = resolve;
        })
    );
    const historyResolvers = [];
    api.getMandiHistory.mockImplementation(
      () =>
        new Promise((resolve) => {
          historyResolvers.push(resolve);
        })
    );
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.focus(screen.getByTestId('mandi-compare-search'));
    fireEvent.click(await screen.findByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-KHAMMAM'));
    const historyBefore = historyResolvers.length;
    fireEvent.click(screen.getByTestId('mandi-compare-button'));

    // History fetch starts immediately (2 new requests), before the compare
    // response lands - no sequential waterfall
    await waitFor(() => expect(historyResolvers.length).toBe(historyBefore + 2));
    expect(api.compareMandiPrices).toHaveBeenCalled();
    expect(resolveCompare).toBeDefined();

    resolveCompare({
      success: true,
      available: true,
      commodity: 'Chilli',
      baseline_market: 'ENUMAMULA',
      markets: [
        { market: 'ENUMAMULA', variety: 'Teja', arrival_date: '2024-03-16', modal_price: 16800, delta_vs_baseline: 0, delta_pct: 0 },
        { market: 'KHAMMAM', variety: 'Teja', arrival_date: '2024-03-15', modal_price: 16200, delta_vs_baseline: -600, delta_pct: -3.57 },
      ],
    });

    // Chart appears as soon as compare lands, with the loading badge visible
    await waitFor(() => expect(screen.getByTestId('mandi-compare-chart')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-chart-loading')).toBeInTheDocument();

    // Lines appear once history finishes; loading badge clears
    const pts = { success: true, available: true, points: HISTORY_POINTS, trend: 'increase', trend_pct: 12 };
    historyResolvers.forEach((resolve) => resolve(pts));
    await waitFor(() => expect(screen.getByTestId('mandi-compare-line-ENUMAMULA')).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.queryByTestId('mandi-compare-chart-loading')).not.toBeInTheDocument()
    );
  });

  it('discards stale history responses when a newer comparison is started', async () => {
    const calls = [];
    api.getMandiHistory.mockImplementation(
      () =>
        new Promise((resolve) => {
          calls.push(resolve);
        })
    );
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={['ENUMAMULA', 'KHAMMAM']} />);
    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-KHAMMAM'));

    // First comparison: 2 history requests in flight (not resolved yet)
    fireEvent.click(screen.getByTestId('mandi-compare-button'));
    await waitFor(() => expect(calls.length).toBe(2));

    // Second comparison starts before the first finishes: 2 more requests
    await waitFor(() => expect(screen.getByTestId('mandi-compare-button')).toBeEnabled());
    fireEvent.click(screen.getByTestId('mandi-compare-button'));
    await waitFor(() => expect(calls.length).toBe(4));

    // The NEWER requests resolve first
    const fresh = { success: true, available: true, points: [{ arrival_date: '2026-01-05', avg_modal_price: 9000 }], trend: 'increase', trend_pct: 5 };
    calls[2](fresh);
    calls[3](fresh);
    await waitFor(() => expect(screen.getByTestId('mandi-compare-point-ENUMAMULA-2026-01-05')).toBeInTheDocument());

    // The OLDER requests resolve late - their data must NOT replace the newer graph
    const stale = { success: true, available: true, points: [{ arrival_date: '2020-01-01', avg_modal_price: 100 }], trend: 'decrease', trend_pct: -99 };
    calls[0](stale);
    calls[1](stale);

    // Give the stale promises a chance to settle, then verify freshness won
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('mandi-compare-point-ENUMAMULA-2026-01-05')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-point-ENUMAMULA-2020-01-01')).not.toBeInTheDocument();
  });

  it('renders advisor trend, transport-cost comparison and the mandatory disclaimer', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-advisor-card')).toBeInTheDocument());

    await waitFor(() => expect(screen.getByTestId('mandi-advisor-button')).toBeEnabled());
    fireEvent.click(screen.getByTestId('mandi-advisor-button'));
    await waitFor(() => expect(screen.getByTestId('mandi-advisor-trend')).toBeInTheDocument());

    expect(screen.getByTestId('mandi-advisor-trend')).toHaveTextContent('data.gov.in');
    expect(screen.getByTestId('mandi-advisor-transport')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-advisor-estimate-KHAMMAM')).toHaveTextContent('Transport cost');
    expect(screen.getByTestId('mandi-advisor-disclaimer')).toHaveTextContent('Historical trend');
    expect(screen.getByTestId('mandi-advisor-disclaimer')).toHaveTextContent('future prediction');
    expect(screen.getByTestId('mandi-advisor-recommended')).toHaveTextContent('ENUMAMULA');
  });

  it('switches mandi UI language between English and Telugu', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());
    expect(screen.getByText(translations.en.mandiTitle)).toBeInTheDocument();

    localStorage.setItem('kisaansathi_lang', 'te');
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByText(translations.te.mandiTitle)).toBeInTheDocument());
  });

  it('surfaces quota notices from capped public demo API keys', async () => {
    api.getMandiPrices.mockResolvedValue({
      ...okPrices,
      quota_capped: true,
      quota_notice:
        'The configured data.gov.in API key appears to be a public demo key (capped at 10 records per request).',
    });
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-quota-notice')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-quota-notice')).toHaveTextContent('demo key');
  });

  it('shows the MANDI tab in the farmer dashboard and renders the panel', async () => {
    renderWithProviders(<FarmerPillarHome />);
    const tab = screen.getByTestId('pillar-tab-mandi');
    expect(tab).toBeInTheDocument();

    fireEvent.click(tab);
    expect(screen.getByTestId('pillar-content-mandi')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('mandi-intelligence-panel')).toBeInTheDocument());
  });

  it('commodity names in the price table open the historical price modal for that row', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.click(screen.getAllByTestId('mandi-commodity-link')[0]);

    const modal = await screen.findByTestId('mandi-history-modal');
    expect(within(modal).getByText(/Chilli/)).toBeInTheDocument();
    expect(within(modal).getByText(/Teja/)).toBeInTheDocument();
    expect(within(modal).getByText(/ENUMAMULA/)).toBeInTheDocument();
    await waitFor(() =>
      expect(api.getMandiHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({ commodity: 'Chilli', market: 'ENUMAMULA', variety: 'Teja' })
      )
    );
  });

  it('modal shows min/max/modal history graph with 7d/30d/90d filters, latest price and price change %', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.click(screen.getAllByTestId('mandi-commodity-link')[0]);
    const modal = await screen.findByTestId('mandi-history-modal');
    await waitFor(() => expect(within(modal).getByTestId('mandi-chart-svg')).toBeInTheDocument());

    expect(within(modal).getByTestId('mandi-series-min')).toHaveAttribute('points');
    expect(within(modal).getByTestId('mandi-series-max')).toHaveAttribute('points');
    expect(within(modal).getByTestId('mandi-series-modal')).toHaveAttribute('points');

    expect(within(modal).getByTestId('mandi-range-7d')).toBeInTheDocument();
    expect(within(modal).getByTestId('mandi-range-30d')).toBeInTheDocument();
    expect(within(modal).getByTestId('mandi-range-90d')).toBeInTheDocument();
    expect(within(modal).queryByTestId('mandi-range-1y')).not.toBeInTheDocument();

    expect(within(modal).getByTestId('mandi-history-latest')).toHaveTextContent('16,800');
    expect(within(modal).getAllByText(/2024-03-16/).length).toBeGreaterThan(0);
    expect(within(modal).getByTestId('mandi-history-change')).toHaveTextContent('+12.0%');

    fireEvent.click(within(modal).getByTestId('mandi-range-30d'));
    await waitFor(() =>
      expect(api.getMandiHistory).toHaveBeenLastCalledWith(expect.objectContaining({ range: '30d' }))
    );
  });

  it('modal shows a clear empty message instead of dummy data when no historical records exist', async () => {
    api.getMandiHistory.mockResolvedValue({
      success: true,
      available: true,
      commodity: 'Tomato',
      market: 'BOWENPALLY',
      range: '7d',
      points: [],
      trend: 'insufficient_data',
      trend_pct: null,
      unit: '₹/quintal',
      source: 'data.gov.in (AGMARKNET)',
      disclaimer: translations.en.mandiAdvisorDisclaimer,
    });
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.click(screen.getAllByTestId('mandi-commodity-link')[1]);
    const modal = await screen.findByTestId('mandi-history-modal');

    await waitFor(() => expect(within(modal).getByTestId('mandi-history-empty')).toBeInTheDocument());
    expect(within(modal).getByTestId('mandi-history-empty')).toHaveTextContent(
      translations.en.mandiHistoryEmpty
    );
    expect(within(modal).queryByTestId('mandi-chart-svg')).not.toBeInTheDocument();
    expect(within(modal).getByTestId('mandi-history-latest')).toHaveTextContent('-');
    expect(within(modal).getByTestId('mandi-history-change')).toHaveTextContent('-');
  });

  it('historical modal closes via the close button without affecting the price table', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument());

    fireEvent.click(screen.getAllByTestId('mandi-commodity-link')[0]);
    const modal = await screen.findByTestId('mandi-history-modal');
    fireEvent.click(within(modal).getByTestId('mandi-history-close'));

    await waitFor(() => expect(screen.queryByTestId('mandi-history-modal')).not.toBeInTheDocument());
    expect(screen.getByTestId('mandi-price-table')).toBeInTheDocument();
    expect(screen.getAllByTestId('mandi-price-row')).toHaveLength(2);
  });
});

describe('Mandi sub-components', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('kisaansathi_lang', 'en');
    vi.clearAllMocks();
    mockDefaults();
  });

  it('MandiPriceChart draws min/max/modal SVG series and hover tooltip', async () => {
    renderWithProviders(
      <MandiPriceChart points={HISTORY_POINTS} range="7d" onRangeChange={() => {}} trend="increase" trendPct={12} />
    );
    const svg = screen.getByTestId('mandi-chart-svg');
    expect(svg).toBeInTheDocument();
    expect(screen.getByTestId('mandi-series-modal')).toHaveAttribute('points');
    expect(screen.getByTestId('mandi-series-min')).toHaveAttribute('points');
    expect(screen.getByTestId('mandi-series-max')).toHaveAttribute('points');

    fireEvent.mouseEnter(screen.getByTestId('mandi-chart-point-2024-03-14'));
    expect(screen.getByTestId('mandi-chart-tooltip')).toHaveTextContent('2024-03-14');
  });

  it('MandiPriceChart shows empty message without history points', () => {
    renderWithProviders(<MandiPriceChart points={[]} range="7d" onRangeChange={() => {}} />);
    expect(screen.getByTestId('mandi-chart-empty')).toBeInTheDocument();
  });

  it('MandiCompareLineChart draws smooth per-mandi lines with date axis and hover tooltip', () => {
    const onRangeChange = vi.fn();
    renderWithProviders(
      <MandiCompareLineChart
        series={[
          { market: 'ENUMAMULA', color: '#16a34a', points: HISTORY_POINTS },
          { market: 'KHAMMAM', color: '#0d9488', points: HISTORY_POINTS.slice(1) },
        ]}
        range="30d"
        onRangeChange={onRangeChange}
      />
    );
    expect(screen.getByTestId('mandi-compare-chart-svg')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-line-ENUMAMULA')).toHaveAttribute('d');
    expect(screen.getByTestId('mandi-compare-line-ENUMAMULA').getAttribute('d')).toContain('C ');
    expect(screen.getByTestId('mandi-compare-line-KHAMMAM')).toHaveAttribute('d');
    expect(screen.getByTestId('mandi-compare-point-ENUMAMULA-2024-03-10')).toBeInTheDocument();
    expect(screen.getByText('2024-03-16')).toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByTestId('mandi-compare-point-KHAMMAM-2024-03-14'));
    expect(screen.getByTestId('mandi-compare-tooltip')).toHaveTextContent('KHAMMAM');
    expect(screen.getByTestId('mandi-compare-tooltip')).toHaveTextContent('16,000');

    fireEvent.click(screen.getByTestId('mandi-compare-range-90d'));
    expect(onRangeChange).toHaveBeenCalledWith('90d');
  });

  it('MandiCompareLineChart shows empty message without any reported points', () => {
    renderWithProviders(
      <MandiCompareLineChart series={[{ market: 'ENUMAMULA', color: '#16a34a', points: [] }]} range="7d" onRangeChange={() => {}} />
    );
    expect(screen.getByTestId('mandi-compare-chart-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-chart-svg')).not.toBeInTheDocument();
  });

  it('MandiCompareLineChart keeps a single reported price visible and plots dateless records', () => {
    renderWithProviders(
      <MandiCompareLineChart
        series={[
          { market: 'ENUMAMULA', color: '#16a34a', points: [{ arrival_date: '2024-03-16', avg_modal_price: 5710 }] },
          { market: 'KHAMMAM', color: '#0d9488', points: [{ arrival_date: null, avg_modal_price: 2050 }] },
        ]}
        range="7d"
        onRangeChange={() => {}}
      />
    );
    expect(screen.getByTestId('mandi-compare-chart-svg')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-line-ENUMAMULA')).toHaveAttribute('d');
    expect(screen.getByTestId('mandi-compare-line-KHAMMAM')).toHaveAttribute('d');
    expect(screen.getByTestId('mandi-compare-point-ENUMAMULA-2024-03-16')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-point-KHAMMAM-nodate')).toBeInTheDocument();
  });

  it('MandiComparePanel shows unavailable state instead of invented prices', async () => {
    api.compareMandiPrices.mockResolvedValue({
      success: true,
      available: false,
      unavailable_reason: 'No reported modal prices found for the requested markets from data.gov.in.',
      markets: [
        { market: 'ENUMAMULA', modal_price: null, min_price: null, max_price: null, arrival_date: null, delta_vs_baseline: null },
        { market: 'KHAMMAM', modal_price: null, min_price: null, max_price: null, arrival_date: null, delta_vs_baseline: null },
      ],
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={['ENUMAMULA', 'KHAMMAM']} />);
    fireEvent.focus(screen.getByTestId('mandi-compare-search'));
    fireEvent.click(await screen.findByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-KHAMMAM'));
    fireEvent.click(screen.getByTestId('mandi-compare-button'));

    await waitFor(() => expect(screen.getByTestId('mandi-compare-unavailable')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-unavailable')).toHaveTextContent('data.gov.in');
    expect(screen.getByTestId('mandi-compare-retry')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-chart')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-modal-ENUMAMULA')).not.toBeInTheDocument();

    // One-tap retry recovers once the feed responds again
    api.compareMandiPrices.mockResolvedValue({
      success: true,
      available: true,
      commodity: 'Chilli',
      baseline_market: 'ENUMAMULA',
      markets: [
        { market: 'ENUMAMULA', variety: 'Teja', arrival_date: '2024-03-16', modal_price: 16800, delta_vs_baseline: 0, delta_pct: 0 },
        { market: 'KHAMMAM', variety: 'Teja', arrival_date: '2024-03-15', modal_price: 16200, delta_vs_baseline: -600, delta_pct: -3.57 },
      ],
    });
    fireEvent.click(screen.getByTestId('mandi-compare-retry'));
    await waitFor(() => expect(screen.getByTestId('mandi-compare-chart')).toBeInTheDocument());
    expect(screen.queryByTestId('mandi-compare-unavailable')).not.toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-modal-ENUMAMULA')).toHaveTextContent('16,800');
  });

  it('MandiComparePanel searchable dropdown filters options and enforces the 2-4 mandi limit', async () => {
    api.getMandiLocations.mockResolvedValue({
      ...okLocations,
      markets: ['ENUMAMULA', 'BOWENPALLY', 'KHAMMAM', 'KOTHAGUDEM', 'SURYAPET'],
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={[]} />);

    expect(screen.getByTestId('mandi-compare-button')).toBeDisabled();

    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    fireEvent.change(screen.getByTestId('mandi-compare-search'), { target: { value: 'bow' } });
    expect(screen.getByTestId('mandi-compare-option-BOWENPALLY')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-option-ENUMAMULA')).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('mandi-compare-search'), { target: { value: 'zzz' } });
    expect(screen.getByTestId('mandi-compare-no-matches')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('mandi-compare-search'), { target: { value: '' } });
    ['ENUMAMULA', 'BOWENPALLY', 'KHAMMAM', 'KOTHAGUDEM', 'SURYAPET'].forEach((m) => {
      fireEvent.click(screen.getByTestId(`mandi-compare-option-${m}`));
    });

    expect(screen.getByTestId('mandi-compare-chip-ENUMAMULA')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-chip-KOTHAGUDEM')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-chip-SURYAPET')).not.toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-limit')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-button')).toBeEnabled();

    fireEvent.click(screen.getByTestId('mandi-compare-chip-remove-ENUMAMULA'));
    expect(screen.queryByTestId('mandi-compare-chip-ENUMAMULA')).not.toBeInTheDocument();
  });

  it('MandiComparePanel handles missing records and shows the same-basis caption', async () => {
    api.compareMandiPrices.mockResolvedValue({
      success: true,
      available: true,
      commodity: 'Chilli',
      baseline_market: 'ENUMAMULA',
      markets: [
        { market: 'ENUMAMULA', variety: 'Teja', arrival_date: '2024-03-16', modal_price: 16800, min_price: 14500, max_price: 18200, delta_vs_baseline: 0, delta_pct: 0 },
        { market: 'KHAMMAM', variety: 'Teja', arrival_date: '2024-03-16', modal_price: 16200, min_price: 13800, max_price: 17500, delta_vs_baseline: -600, delta_pct: -3.57 },
        { market: 'BOWENPALLY', variety: null, arrival_date: null, modal_price: null, min_price: null, max_price: null, delta_vs_baseline: null, delta_pct: null },
      ],
    });
    api.getMandiHistory.mockImplementation(({ market }) =>
      Promise.resolve(
        market === 'BOWENPALLY'
          ? { success: true, available: true, commodity: 'Chilli', market, range: '30d', points: [], trend: 'insufficient_data', trend_pct: null }
          : { ...okHistory, commodity: 'Chilli', market }
      )
    );
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={[]} />);
    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    fireEvent.click(await screen.findByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-BOWENPALLY'));
    fireEvent.click(screen.getByTestId('mandi-compare-button'));

    await waitFor(() => expect(screen.getByTestId('mandi-compare-chart')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-basis')).toHaveTextContent(translations.en.mandiCompareSameBasis);
    expect(screen.getByTestId('mandi-compare-basis')).toHaveTextContent('Teja · 2024-03-16');
    expect(screen.getByTestId('mandi-compare-modal-ENUMAMULA')).toHaveTextContent('16,800');
    expect(screen.getByTestId('mandi-compare-modal-BOWENPALLY')).toHaveTextContent(translations.en.mandiCompareNoPrice);
    expect(screen.getByTestId('mandi-compare-missing-BOWENPALLY-note')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-line-BOWENPALLY')).not.toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-row-ENUMAMULA')).toHaveTextContent(translations.en.mandiCompareHighest);
  });

  it('MandiComparePanel loads nationwide mandis and treats state/district as search aids', async () => {
    api.getMandiLocations.mockResolvedValue({
      success: true,
      available: true,
      states: ['TELANGANA', 'ANDHRA PRADESH'],
      districts: ['WARANGAL', 'KHAMMAM'],
      markets: ['ENUMAMULA', 'KHAMMAM'],
      market_details: [
        { market: 'ENUMAMULA', district: 'WARANGAL', state: 'TELANGANA' },
        { market: 'KHAMMAM', district: 'KHAMMAM', state: 'TELANGANA' },
      ],
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={[]} />);

    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    expect(screen.getByTestId('mandi-compare-option-ENUMAMULA')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-option-KHAMMAM')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-filter-hint')).toHaveTextContent(translations.en.mandiCompareFilterHint);

    // state/district only narrow the visible list
    fireEvent.change(screen.getByTestId('mandi-compare-district'), { target: { value: 'WARANGAL' } });
    fireEvent.focus(screen.getByTestId('mandi-compare-search'));
    expect(screen.getByTestId('mandi-compare-option-ENUMAMULA')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-option-KHAMMAM')).not.toBeInTheDocument();

    // locations are loaded nationwide, never scoped to a single state
    expect(api.getMandiLocations).toHaveBeenCalledWith({ commodity: 'Chilli' });
    expect(api.getMandiLocations).toHaveBeenCalledTimes(1);
  });

  it('MandiComparePanel compares mandis across different states and districts', async () => {
    api.getMandiLocations.mockResolvedValue({
      success: true,
      available: true,
      states: ['TELANGANA', 'KARNATAKA'],
      districts: ['WARANGAL', 'MYSURU'],
      markets: ['ENUMAMULA', 'MYSURU APMC'],
      market_details: [
        { market: 'ENUMAMULA', district: 'WARANGAL', state: 'TELANGANA' },
        { market: 'MYSURU APMC', district: 'MYSURU', state: 'KARNATAKA' },
      ],
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={[]} />);

    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-MYSURU APMC'));
    expect(screen.getByTestId('mandi-compare-chip-ENUMAMULA')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-chip-MYSURU APMC')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mandi-compare-button'));
    await waitFor(() => expect(screen.getByTestId('mandi-compare-chart')).toBeInTheDocument());

    expect(api.compareMandiPrices).toHaveBeenCalledWith(
      expect.objectContaining({
        commodity: 'Chilli',
        markets: ['ENUMAMULA', 'MYSURU APMC'],
        marketStates: ['TELANGANA', 'KARNATAKA'],
        marketDistricts: ['WARANGAL', 'MYSURU'],
      })
    );
    await waitFor(() =>
      expect(api.getMandiHistory).toHaveBeenCalledWith(
        expect.objectContaining({ market: 'MYSURU APMC', state: 'KARNATAKA', district: 'MYSURU' })
      )
    );
  });

  it('MandiComparePanel falls back to the compare record price when history is empty', async () => {
    api.compareMandiPrices.mockResolvedValue({
      success: true,
      available: true,
      commodity: 'Chilli',
      baseline_market: 'ENUMAMULA',
      markets: [
        { market: 'ENUMAMULA', variety: 'Teja', arrival_date: '2024-03-16', modal_price: 16800, min_price: 14500, max_price: 18200, delta_vs_baseline: 0, delta_pct: 0 },
        { market: 'KHAMMAM', variety: 'Teja', arrival_date: '2024-03-15', modal_price: 16200, min_price: 13800, max_price: 17500, delta_vs_baseline: -600, delta_pct: -3.57 },
      ],
    });
    api.getMandiHistory.mockResolvedValue({
      success: true,
      available: true,
      commodity: 'Chilli',
      range: '30d',
      points: [],
      trend: 'insufficient_data',
      trend_pct: null,
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={[]} />);
    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-KHAMMAM'));
    fireEvent.click(screen.getByTestId('mandi-compare-button'));

    await waitFor(() => expect(screen.getByTestId('mandi-compare-chart')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-chart-svg')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-point-ENUMAMULA-2024-03-16')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-point-KHAMMAM-2024-03-15')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-line-ENUMAMULA')).toHaveAttribute('d');
  });

  it('MandiComparePanel keeps cross-state chips when the state search aid changes', async () => {
    api.getMandiLocations.mockResolvedValue({
      success: true,
      available: true,
      states: ['TELANGANA', 'KARNATAKA'],
      districts: ['WARANGAL', 'MYSURU'],
      markets: ['ENUMAMULA', 'MYSURU APMC'],
      market_details: [
        { market: 'ENUMAMULA', district: 'WARANGAL', state: 'TELANGANA' },
        { market: 'MYSURU APMC', district: 'MYSURU', state: 'KARNATAKA' },
      ],
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={[]} />);

    fireEvent.focus(await screen.findByTestId('mandi-compare-search'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.change(screen.getByTestId('mandi-compare-state'), { target: { value: 'KARNATAKA' } });

    expect(screen.getByTestId('mandi-compare-chip-ENUMAMULA')).toBeInTheDocument();
    fireEvent.focus(screen.getByTestId('mandi-compare-search'));
    expect(screen.getByTestId('mandi-compare-option-MYSURU APMC')).toBeInTheDocument();
    expect(screen.queryByTestId('mandi-compare-option-ENUMAMULA')).not.toBeInTheDocument();
    expect(screen.getByTestId('mandi-compare-search')).toBeInTheDocument();
  });

  it('MandiAdvisorCard shows disclaimer even when the feed is unavailable', async () => {
    api.getMandiAdvisor.mockResolvedValue({
      success: true,
      available: false,
      unavailable_reason: 'data.gov.in request timed out',
      trend: 'insufficient_data',
      trend_explanation: '',
      transport_estimates: [],
      advisor_text: '',
      disclaimer: translations.en.mandiAdvisorDisclaimer,
    });
    renderWithProviders(<MandiAdvisorCard commodity="Chilli" homeMarket="ENUMAMULA" markets={['ENUMAMULA', 'KHAMMAM']} />);
    fireEvent.click(screen.getByTestId('mandi-advisor-button'));
    await waitFor(() => expect(screen.getByTestId('mandi-advisor-unavailable')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-advisor-disclaimer')).toHaveTextContent('future prediction');
    expect(screen.getByTestId('mandi-advisor-disclaimer')).toHaveTextContent('Historical trend');
  });

  it('MandiAdvisorCard lets the user pick the home mandi from the dropdown', async () => {
    renderWithProviders(<MandiAdvisorCard commodity="Chilli" homeMarket="ENUMAMULA" markets={['ENUMAMULA', 'KHAMMAM']} />);

    // starts as the panel default, target excludes the home mandi
    expect(screen.getByTestId('mandi-advisor-home')).toHaveValue('ENUMAMULA');
    expect(screen.getByTestId('mandi-advisor-target')).not.toHaveTextContent('ENUMAMULA');

    fireEvent.change(screen.getByTestId('mandi-advisor-home'), { target: { value: 'KHAMMAM' } });
    expect(screen.getByTestId('mandi-advisor-home')).toHaveValue('KHAMMAM');
    expect(screen.getByTestId('mandi-advisor-target')).not.toHaveTextContent('KHAMMAM');

    fireEvent.click(screen.getByTestId('mandi-advisor-button'));
    await waitFor(() =>
      expect(api.getMandiAdvisor).toHaveBeenCalledWith(
        expect.objectContaining({ home_market: 'KHAMMAM' })
      )
    );
  });

  it('MandiAdvisorCard auto-fills both distances from detected GPS distances', async () => {
    localStorage.setItem(
      'kisaansathi_farmer_profile',
      JSON.stringify({ name: 'Ramesh', latitude: 17.45, longitude: 78.66 })
    );
    api.getMandiDistances.mockResolvedValue({
      success: true,
      available: true,
      estimates: [
        { market: 'ENUMAMULA', distance_km: 12.4, distance_source: 'road', latitude: 17.5, longitude: 78.7 },
        { market: 'KHAMMAM', distance_km: 48.9, distance_source: 'approximate', latitude: 17.2, longitude: 80.1 },
      ],
    });
    renderWithProviders(<MandiAdvisorCard commodity="Chilli" homeMarket="ENUMAMULA" markets={['ENUMAMULA', 'KHAMMAM']} />);
    fireEvent.change(screen.getByTestId('mandi-advisor-target'), { target: { value: 'KHAMMAM' } });

    await waitFor(() => expect(screen.getByTestId('mandi-advisor-home-distance')).toHaveValue(12.4));
    await waitFor(() => expect(screen.getByTestId('mandi-advisor-distance')).toHaveValue(48.9));
    expect(screen.getByTestId('mandi-advisor-home-distance-source')).toHaveTextContent('road');
    expect(screen.getByTestId('mandi-advisor-distance-source')).toHaveTextContent('approximate');
    expect(api.getMandiDistances).toHaveBeenCalledWith(
      expect.objectContaining({
        originLatitude: 17.45,
        originLongitude: 78.66,
      })
    );

    fireEvent.click(screen.getByTestId('mandi-advisor-button'));
    await waitFor(() =>
      expect(api.getMandiAdvisor).toHaveBeenCalledWith(
        expect.objectContaining({ distances_km: { ENUMAMULA: 12.4, KHAMMAM: 48.9 } })
      )
    );
  });

  it('MandiAdvisorCard keeps manual distance overrides and handles detection failures gracefully', async () => {
    localStorage.setItem(
      'kisaansathi_farmer_profile',
      JSON.stringify({ name: 'Ramesh', latitude: 17.45, longitude: 78.66 })
    );
    api.getMandiDistances.mockResolvedValue({
      success: true,
      available: true,
      estimates: [{ market: 'ENUMAMULA', distance_km: 12.4, distance_source: 'road' }],
    });
    renderWithProviders(<MandiAdvisorCard commodity="Chilli" homeMarket="ENUMAMULA" markets={['ENUMAMULA', 'KHAMMAM']} />);
    await waitFor(() => expect(screen.getByTestId('mandi-advisor-home-distance')).toHaveValue(12.4));

    // manual override sticks even after re-detection
    fireEvent.change(screen.getByTestId('mandi-advisor-home-distance'), { target: { value: '20' } });
    fireEvent.click(screen.getByTestId('mandi-advisor-autodetect'));
    await waitFor(() => expect(screen.getByTestId('mandi-advisor-autodetect')).toBeEnabled());
    expect(screen.getByTestId('mandi-advisor-home-distance')).toHaveValue(20);
    expect(screen.queryByTestId('mandi-advisor-home-distance-source')).not.toBeInTheDocument();

    // API failure -> clear message, no crash
    api.getMandiDistances.mockRejectedValue(new Error('geo down'));
    fireEvent.change(screen.getByTestId('mandi-advisor-home-distance'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('mandi-advisor-autodetect'));
    await waitFor(() =>
      expect(screen.getByTestId('mandi-advisor-detect-status')).toHaveTextContent(
        translations.en.mandiAdvisorDetectUnavailable
      )
    );
  });

  it('MandiAdvisorCard shows a clear message when farm GPS is missing', async () => {
    api.getMandiDistances.mockResolvedValue({ success: true, available: false, estimates: [] });
    renderWithProviders(<MandiAdvisorCard commodity="Chilli" homeMarket="ENUMAMULA" markets={['ENUMAMULA', 'KHAMMAM']} />);
    fireEvent.click(screen.getByTestId('mandi-advisor-autodetect'));
    await waitFor(() =>
      expect(screen.getByTestId('mandi-advisor-detect-status')).toHaveTextContent(
        translations.en.mandiAdvisorDetectNoGps
      )
    );
    expect(screen.getByTestId('mandi-advisor-home-distance')).toHaveValue(null);
  });
});
