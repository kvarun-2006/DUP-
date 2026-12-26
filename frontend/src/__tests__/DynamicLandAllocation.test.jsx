import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import PlanMyCropPage from '../pages/PlanMyCropPage';
import * as api from '../services/api';

vi.mock('../services/api', async () => {
  const actual = await vi.importActual('../services/api');
  return {
    ...actual,
    getUnifiedFarmContext: vi.fn(),
    recommendFarmPortfolios: vi.fn(),
    approveUnifiedPlan: vi.fn(),
  };
});

function renderPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter>
        <PlanMyCropPage />
      </MemoryRouter>
    </LanguageProvider>
  );
}

describe('Plan My Crop — Recommendation-First Dynamic Land Allocation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem(
      'kisaansathi_farmer_profile',
      JSON.stringify({ phone: '+919000000000', name: 'Test Farmer' })
    );
    api.getUnifiedFarmContext.mockResolvedValue({
      success: true,
      farm: { total_area: 5, default_soil_type: 'BLACK' },
      fields: [{ id: 'fld-1', name: 'Main Plot', area: 5, soil_type: 'BLACK' }],
    });
    api.recommendFarmPortfolios.mockResolvedValue({
      success: true,
      season: 'RABI',
      season_display: 'Rabi (Winter)',
      completeness: { confidence: 'moderate' },
      suitable_main_crop_options: [
        { crop_code: 'cotton', item_name: 'Cotton', plot_name: 'Main Plot', estimated_cost: 20000, estimated_gross_revenue_min: 35000, estimated_gross_revenue_max: 50000, estimated_duration: '150 days', risk_note: 'Monitor whitefly.' },
        { crop_code: 'red_gram', item_name: 'Red Gram', plot_name: 'Main Plot', estimated_cost: 12000, estimated_gross_revenue_min: 22000, estimated_gross_revenue_max: 32000, estimated_duration: '160 days', risk_note: 'Watch pod borer.' },
        { crop_code: 'maize', item_name: 'Maize', plot_name: 'Main Plot', estimated_cost: 15000, estimated_gross_revenue_min: 28000, estimated_gross_revenue_max: 40000, estimated_duration: '110 days', risk_note: 'Scout for FAW.' },
      ],
      additional_opportunities: [],
      disclaimer: 'Estimates only.',
    });
  });

  it('removes crop-count selector and dynamically allocates, releases, validates decimals, and clears land', async () => {
    renderPage();

    // Crop-count question & buttons must NOT exist
    expect(screen.queryByText(/How many main crops/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('crop-count-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('crop-count-2')).not.toBeInTheDocument();
    expect(screen.queryByTestId('crop-count-3')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('acres-count')).toHaveTextContent('5');
    });

    // Get all suitable recommendations
    fireEvent.click(screen.getByTestId('submit-crop-planning'));

    await waitFor(() => {
      expect(screen.getByTestId('allocation-summary-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('summary-total-land')).toHaveTextContent('5 ac');
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('0 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 5 ac');

    // Select Cotton -> defaults to 1 ac (does NOT auto-allocate full 5 ac)
    fireEvent.click(screen.getByTestId('toggle-crop-cotton'));
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('1 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 4 ac');

    // Edit Cotton to 3 ac
    fireEvent.change(screen.getByTestId('alloc-input-cotton'), { target: { value: '3' } });
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('3 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 2 ac');

    // Select Red Gram -> set 2 ac -> Remaining = 0 ac -> Maize select button is DISABLED (hard cap)
    fireEvent.click(screen.getByTestId('toggle-crop-red_gram'));
    fireEvent.change(screen.getByTestId('alloc-input-red_gram'), { target: { value: '2' } });
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('5 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 0 ac');
    expect(screen.getByTestId('toggle-crop-maize')).toBeDisabled();
    expect(screen.getByTestId('toggle-crop-maize')).toHaveTextContent('No land left');

    // Unselect Cotton -> immediately releases 3 ac and re-enables Maize selection!
    fireEvent.click(screen.getByTestId('toggle-crop-cotton'));
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('2 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 3 ac');
    expect(screen.getByTestId('toggle-crop-maize')).not.toBeDisabled();

    // Decimal allocation: select Maize with 1.25 ac -> check precision
    fireEvent.click(screen.getByTestId('toggle-crop-maize'));
    fireEvent.change(screen.getByTestId('alloc-input-maize'), { target: { value: '1.25' } });
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('3.25 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 1.75 ac');
    // Leaving land unallocated keeps Approve enabled
    expect(screen.getByTestId('approve-unified-plan-btn')).not.toBeDisabled();

    // Attempting to enter 4 ac when only 3 ac available is hard-clamped to 3 ac (never exceeds 5 ac)
    fireEvent.change(screen.getByTestId('alloc-input-maize'), { target: { value: '4' } });
    expect(screen.getByTestId('alloc-input-maize')).toHaveValue(3);
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('5 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 0 ac');
    expect(screen.getByTestId('toggle-crop-cotton')).toBeDisabled();

    // Clear All resets cleanly
    fireEvent.click(screen.getByTestId('clear-allocations-btn'));
    expect(screen.getByTestId('summary-allocated-land')).toHaveTextContent('0 ac');
    expect(screen.getByTestId('summary-remaining-land')).toHaveTextContent('Remaining: 5 ac');
    expect(screen.getByTestId('toggle-crop-cotton')).not.toBeDisabled();
  });
});
