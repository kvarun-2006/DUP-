import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PortfolioPlannerSection from '../components/PortfolioPlannerSection';
import * as api from '../services/api';

describe('PortfolioPlannerSection (Stage 2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds a second plot, enables optional pond, and displays transparent portfolio cards', async () => {
    vi.spyOn(api, 'recommendFarmPortfolios').mockResolvedValue({
      success: true,
      season_display: 'Kharif (Monsoon Season)',
      completeness: { confidence: 'moderate', missing_factors: ['soil_lab_test'] },
      disclaimer: 'All numbers are estimates.',
      alternatives: [
        {
          option_id: 'option_a_lower_investment',
          title: 'Option A — Lower Investment',
          strategy: 'lower_investment',
          why_selected: 'Lowest cost suitable crops.',
          risk_level: 'low',
          allocations: [
            { plot_name: 'Plot 1', item_name: 'Soybean', allocation_type: 'sole', allocated_area_acres: 2, water_body_area_acres: 0 },
          ],
          financials: {
            estimated_total_investment: 30000,
            estimated_gross_revenue_min: 60000,
            estimated_gross_revenue_max: 84000,
            estimated_net_return_min: 30000,
            estimated_net_return_max: 54000,
            financial_disclaimer: 'Estimates only, NOT guaranteed profit.',
          },
        },
      ],
    });

    const onApproved = vi.fn();
    render(<PortfolioPlannerSection onPortfolioApproved={onApproved} />);

    fireEvent.click(screen.getByTestId('add-plot-btn'));
    expect(screen.getByTestId('plot-row-1')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('has-pond-checkbox'));
    fireEvent.click(screen.getByTestId('generate-portfolios-btn'));

    await screen.findByTestId('portfolio-results');
    expect(screen.getByTestId('portfolio-card-option_a_lower_investment')).toBeInTheDocument();
    expect(screen.getByText(/Est\. Gross Revenue/i)).toBeInTheDocument();
    expect(screen.getByText(/Est\. Net Return/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('approve-portfolio-btn-option_a_lower_investment'));
    expect(onApproved).toHaveBeenCalledTimes(1);
    expect(api.recommendFarmPortfolios).toHaveBeenCalledWith(
      expect.objectContaining({ has_pond: true })
    );
  });
});
