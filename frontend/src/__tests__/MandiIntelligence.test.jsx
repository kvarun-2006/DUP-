import React from 'react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { LanguageProvider, translations } from '../context/LanguageContext';
import MandiIntelligencePanel from '../components/MandiIntelligencePanel';
import MandiPriceChart from '../components/MandiPriceChart';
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

    fireEvent.click(screen.getByTestId('mandi-chip-tomato'));
    fireEvent.change(screen.getByTestId('mandi-search-input'), { target: { value: 'BOWENPALLY' } });
    fireEvent.click(screen.getByTestId('mandi-apply-filters'));

    await waitFor(() =>
      expect(api.getMandiPrices).toHaveBeenLastCalledWith(
        expect.objectContaining({ commodity: 'Tomato', q: 'BOWENPALLY' })
      )
    );
  });

  it('renders the SVG history chart series and supports range toggling', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-price-chart')).toBeInTheDocument());

    await waitFor(() => expect(api.getMandiHistory).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('mandi-chart-svg')).toBeInTheDocument());

    expect(screen.getByTestId('mandi-series-modal')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-series-min')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-series-max')).toBeInTheDocument();
    expect(screen.getByTestId('mandi-trend-badge')).toHaveTextContent(translations.en.mandiTrendIncrease);
    expect(screen.getByTestId('mandi-chart-point-2024-03-16')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mandi-range-30d'));
    await waitFor(() =>
      expect(api.getMandiHistory).toHaveBeenLastCalledWith(expect.objectContaining({ range: '30d' }))
    );
  });

  it('compares multiple mandis with modal deltas and reporting dates', async () => {
    renderWithProviders(<MandiIntelligencePanel />);
    await waitFor(() => expect(screen.getByTestId('mandi-compare-panel')).toBeInTheDocument());

    await waitFor(() => expect(screen.getByTestId('mandi-compare-option-ENUMAMULA')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-option-KHAMMAM'));
    fireEvent.click(screen.getByTestId('mandi-compare-button'));

    await waitFor(() => expect(screen.getByTestId('mandi-compare-table')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-modal-ENUMAMULA')).toHaveTextContent('16,800');
    expect(screen.getByTestId('mandi-compare-delta-KHAMMAM')).toHaveTextContent('-600');
    expect(screen.getByTestId('mandi-compare-row-KHAMMAM')).toHaveTextContent('2024-03-15');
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

  it('MandiComparePanel shows unavailable state instead of invented prices', async () => {
    api.compareMandiPrices.mockResolvedValue({
      success: true,
      available: false,
      unavailable_reason: 'No reported modal prices found for the requested markets from data.gov.in.',
      markets: [
        { market: 'ENUMAMULA', modal_price: null, min_price: null, max_price: null, arrival_date: null, delta_vs_baseline: null },
      ],
    });
    renderWithProviders(<MandiComparePanel commodity="Chilli" markets={['ENUMAMULA']} />);
    fireEvent.click(screen.getByTestId('mandi-compare-option-ENUMAMULA'));
    fireEvent.click(screen.getByTestId('mandi-compare-button'));
    await waitFor(() => expect(screen.getByTestId('mandi-compare-unavailable')).toBeInTheDocument());
    expect(screen.getByTestId('mandi-compare-unavailable')).toHaveTextContent('data.gov.in');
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
});
