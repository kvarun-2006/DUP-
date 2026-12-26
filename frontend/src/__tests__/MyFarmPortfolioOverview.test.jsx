import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MyFarmPortfolioOverview from '../components/MyFarmPortfolioOverview';
import * as api from '../services/api';

vi.mock('../services/api', async () => {
  const actual = await vi.importActual('../services/api');
  return {
    ...actual,
    getCropCycleDailyPlan: vi.fn(),
  };
});

describe('MyFarmPortfolioOverview (Stage 3 + 24h Daily Plan)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getCropCycleDailyPlan.mockImplementation(({ cropCycleId }) => {
      if (cropCycleId === 'c1') {
        return Promise.resolve({
          success: true,
          crop_cycle_id: 'c1',
          crop_name: 'Maize',
          crop_age_days: 1,
          stage: 'Emergence & Early Vegetative',
          season: 'RABI',
          weather_snapshot: { temperature_c: 29, condition: 'Clear sky', rain_prob_pct: 5 },
          summary: 'Maize Day 1 focus: check whorl moisture.',
          tasks: [{ time_slot: 'Morning', title: 'Inspect Maize emergence', detail: 'Scout for FAW.', priority: 'HIGH' }],
          next_refresh_in_hours: 23.8,
        });
      }
      return Promise.resolve({
        success: true,
        crop_cycle_id: 'c2',
        crop_name: 'Bengal Gram (Chickpea)',
        crop_age_days: 1,
        stage: 'Germination & Establishment',
        season: 'RABI',
        weather_snapshot: { temperature_c: 29, condition: 'Clear sky', rain_prob_pct: 5 },
        summary: 'Bengal Gram Day 1 focus: preserve residual moisture.',
        tasks: [{ time_slot: 'Morning', title: 'Inspect Bengal Gram rows', detail: 'Check uniform germination.', priority: 'HIGH' }],
        next_refresh_in_hours: 24.0,
      });
    });
  });

  it('displays multiple active crops, switches 24h locked daily plans, and shows enterprises/history', async () => {
    const onSelectCycle = vi.fn();
    const farmContext = {
      farm: { name: 'Lakshmi Farm', total_area: 5 },
      total_farm_area_acres: 5,
      fields: [
        { id: 'f1', name: 'Plot A', area: 3 },
        { id: 'f2', name: 'Plot B', area: 2 },
      ],
      crop: { id: 'c1', crop_name: 'Maize' },
      active_crop_cycles: [
        { id: 'c1', field_id: 'f1', field_name: 'Plot A', crop_name: 'Maize', area: 3, current_stage: 'Emergence' },
        { id: 'c2', field_id: 'f2', field_name: 'Plot B', crop_name: 'Bengal Gram (Chickpea)', area: 2, current_stage: 'Germination' },
      ],
      historical_crop_cycles: [
        { id: 'h1', field_id: 'f1', field_name: 'Plot A', crop_name: 'Cotton', status: 'harvested' },
      ],
      enterprises: [
        { id: 'e1', enterprise_type: 'aquaculture', name: 'Backyard Pond', water_body_area_acres: 0.5, lifecycle_status: 'active' },
      ],
    };

    const { rerender } = render(
      <MemoryRouter>
        <MyFarmPortfolioOverview
          farmContext={farmContext}
          selectedCropCycleId="c1"
          onSelectCycle={onSelectCycle}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('daily-plan-section')).toHaveTextContent('Inspect Maize emergence');
    });
    expect(screen.getByTestId('daily-plan-lock-badge')).toHaveTextContent('Locked for 24h');
    expect(screen.getByTestId('enterprise-card-e1')).toHaveTextContent('0.5 ac pond');

    fireEvent.click(screen.getByTestId('active-cycle-card-c2'));
    expect(onSelectCycle).toHaveBeenCalledWith({ field_id: 'f2', crop_cycle_id: 'c2' });

    rerender(
      <MemoryRouter>
        <MyFarmPortfolioOverview
          farmContext={farmContext}
          selectedCropCycleId="c2"
          onSelectCycle={onSelectCycle}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('daily-plan-section')).toHaveTextContent('Inspect Bengal Gram rows');
    });
    expect(screen.getByTestId('daily-plan-section')).not.toHaveTextContent('Inspect Maize emergence');

    expect(screen.queryByTestId('toggle-history-btn')).not.toBeInTheDocument();
  });
});
