import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import PlanMyCropPage from '../pages/PlanMyCropPage';
import * as api from '../services/api';

function renderPage() {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <PlanMyCropPage />
      </LanguageProvider>
    </MemoryRouter>
  );
}

describe('Unified PlanMyCropPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has NO separate Single Crop / Smart Portfolio toggle', () => {
    renderPage();
    expect(screen.queryByTestId('mode-single-crop-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mode-portfolio-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('crop-count-1')).toBeInTheDocument();
    expect(screen.getByTestId('crop-count-2')).toBeInTheDocument();
    expect(screen.getByTestId('crop-count-3')).toBeInTheDocument();
    expect(screen.getByTestId('additional-mode-low_management')).toBeInTheDocument();
    expect(screen.getByTestId('additional-mode-all_suitable')).toBeInTheDocument();
    expect(screen.getByTestId('additional-mode-none')).toBeInTheDocument();
  });

  it('generates unified multi-crop plan and separate optional opportunities with Add/Ignore', async () => {
    vi.spyOn(api, 'recommendFarmPortfolios').mockResolvedValue({
      success: true,
      season_display: 'Kharif (Monsoon Season)',
      completeness: { confidence: 'moderate', missing_factors: [] },
      requested_crop_count: 2,
      requested_crop_count_note: null,
      main_crop_plan: [
        {
          crop_code: 'cotton',
          item_name: 'Cotton',
          plot_name: 'Main Plot',
          allocated_area_acres: 2,
          allocation_type: 'intercropping',
          estimated_cost: 56000,
          estimated_gross_revenue_min: 90000,
          estimated_gross_revenue_max: 124000,
          estimated_duration: '150 – 170 days',
          risk_note: 'Monitor sucking pests.',
        },
        {
          crop_code: 'red_gram',
          item_name: 'Red Gram (Pigeon Pea)',
          plot_name: 'Main Plot',
          allocated_area_acres: 2,
          allocation_type: 'intercropping',
          estimated_cost: 32000,
          estimated_gross_revenue_min: 70000,
          estimated_gross_revenue_max: 96000,
          estimated_duration: '160 – 180 days',
          risk_note: 'Watch pod borer.',
        },
      ],
      additional_opportunities: [
        {
          enterprise_type: 'beekeeping',
          name: 'Beekeeping (Apiculture)',
          management_effort: 'low',
          why_suitable: 'Supports pollination.',
          required_space: 'Small shaded corner.',
          estimated_investment: 12000,
          important_risks: 'Avoid pesticide drift.',
          optional: true,
        },
      ],
      disclaimer: 'Estimates only.',
    });

    renderPage();

    fireEvent.click(screen.getByTestId('crop-count-2'));
    fireEvent.click(screen.getByTestId('additional-mode-all_suitable'));
    fireEvent.click(screen.getByTestId('submit-crop-planning'));

    await screen.findByTestId('unified-plan-results');
    expect(screen.getByTestId('main-crop-item-0')).toHaveTextContent('Cotton');
    expect(screen.getByTestId('main-crop-item-1')).toHaveTextContent('Red Gram');
    expect(screen.getByTestId('additional-opportunities-section')).toBeInTheDocument();

    const addBtn = screen.getByTestId('add-opportunity-beekeeping');
    fireEvent.click(addBtn);
    expect(addBtn).toHaveTextContent(/Added to Plan/i);

    const ignoreBtn = screen.getByTestId('ignore-opportunity-beekeeping');
    fireEvent.click(ignoreBtn);
    expect(ignoreBtn).toHaveTextContent(/Ignored/i);
  });
});
