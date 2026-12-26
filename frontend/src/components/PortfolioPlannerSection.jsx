import React, { useState } from 'react';
import { recommendFarmPortfolios } from '../services/api';

const DEFAULT_PLOT = (idx) => ({
  id: `plot-${idx}`,
  name: `Plot ${idx}`,
  area: 2,
  soil_type: idx % 2 === 1 ? 'BLACK' : 'RED',
  water_availability: 'moderate',
});

export default function PortfolioPlannerSection({ language = 'en', onPortfolioApproved }) {
  const [plots, setPlots] = useState([DEFAULT_PLOT(1)]);
  const [targetSeason, setTargetSeason] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [availableLabour, setAvailableLabour] = useState('family');
  const [hasPond, setHasPond] = useState(false);
  const [pondArea, setPondArea] = useState('0.5');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [recommendation, setRecommendation] = useState(null);
  const [approvedOptionId, setApprovedOptionId] = useState(null);

  const handleAddPlot = () => {
    setPlots((prev) => [...prev, DEFAULT_PLOT(prev.length + 1)]);
  };

  const handleRemovePlot = (idx) => {
    setPlots((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleUpdatePlot = (idx, field, value) => {
    setPlots((prev) =>
      prev.map((plot, i) => (i === idx ? { ...plot, [field]: value } : plot))
    );
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setError('');
    setApprovedOptionId(null);
    setLoading(true);
    try {
      const payload = {
        plots: plots.map((p) => ({
          id: p.id,
          name: p.name.trim() || 'Plot',
          area: Math.max(0.1, Number(p.area) || 1),
          soil_type: p.soil_type,
          water_availability: p.water_availability,
        })),
        target_season: targetSeason || null,
        max_budget: maxBudget.trim() ? Number(maxBudget) : null,
        available_labour: availableLabour || null,
        has_pond: hasPond,
        pond_area_acres: hasPond ? Math.max(0, Number(pondArea) || 0) : 0,
        language,
      };
      const res = await recommendFarmPortfolios(payload);
      setRecommendation(res);
    } catch (err) {
      setError(err.message || 'Could not generate portfolio alternatives.');
    } finally {
      setLoading(false);
    }
  };

  const handleApproveAlternative = (alt) => {
    setApprovedOptionId(alt.option_id);
    if (typeof onPortfolioApproved === 'function') {
      onPortfolioApproved(alt);
    }
  };

  return (
    <section
      data-testid="portfolio-planner-section"
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '16px',
        padding: '20px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
      }}
    >
      <div style={{ marginBottom: '16px' }}>
        <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: '800', color: '#0f172a' }}>
           Smart Farm Portfolio Planner (Multi-Plot)
        </h2>
        <p style={{ margin: 0, fontSize: '0.875rem', color: '#475569' }}>
          Add separate plots and optional farm resources to compare diversified crop and integrated farming alternatives.
        </p>
      </div>

      <form onSubmit={handleGenerate}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <strong style={{ color: '#1e293b', fontSize: '0.95rem' }}>Your Plots ({plots.length})</strong>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleAddPlot}
            data-testid="add-plot-btn"
          >
            + Add Another Plot
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
          {plots.map((plot, idx) => (
            <div
              key={plot.id}
              data-testid={`plot-row-${idx}`}
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '12px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: '10px',
                alignItems: 'end',
              }}
            >
              <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
                Plot Name
                <input
                  type="text"
                  value={plot.name}
                  onChange={(e) => handleUpdatePlot(idx, 'name', e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
                Area (Acres)
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={plot.area}
                  onChange={(e) => handleUpdatePlot(idx, 'area', e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
                Soil Type
                <select
                  value={plot.soil_type}
                  onChange={(e) => handleUpdatePlot(idx, 'soil_type', e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                >
                  <option value="BLACK">Black Soil</option>
                  <option value="RED">Red Soil</option>
                  <option value="ALLUVIAL">Alluvial</option>
                  <option value="CLAY LOAM">Clay Loam</option>
                </select>
              </label>

              <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
                Water Availability
                <select
                  value={plot.water_availability}
                  onChange={(e) => handleUpdatePlot(idx, 'water_availability', e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                >
                  <option value="rainfed">Rainfed</option>
                  <option value="limited">Limited</option>
                  <option value="moderate">Moderate</option>
                  <option value="assured">Assured</option>
                </select>
              </label>

              {plots.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemovePlot(idx)}
                  className="btn btn-secondary btn-sm"
                  style={{ color: '#b91c1c', borderColor: '#fecaca' }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Optional Preferences */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: '10px',
            marginBottom: '14px',
          }}
        >
          <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
            Target Season (Optional)
            <select
              value={targetSeason}
              onChange={(e) => setTargetSeason(e.target.value)}
              style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
            >
              <option value="">Auto (Current Season)</option>
              <option value="KHARIF">Kharif</option>
              <option value="RABI">Rabi</option>
              <option value="ZAID">Zaid</option>
            </select>
          </label>

          <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
            Max Budget ₹ (Optional)
            <input
              type="number"
              min="0"
              placeholder="e.g. 60000"
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
            />
          </label>

          <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569' }}>
            Available Labour
            <select
              value={availableLabour}
              onChange={(e) => setAvailableLabour(e.target.value)}
              style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
            >
              <option value="family">Family labour</option>
              <option value="hired">Hired labour available</option>
              <option value="limited">Limited labour</option>
            </select>
          </label>
        </div>

        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '10px 12px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', fontWeight: '700', color: '#166534', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={hasPond}
              onChange={(e) => setHasPond(e.target.checked)}
              data-testid="has-pond-checkbox"
            />
            Existing farm pond / water body available (optional for aquaculture)
          </label>
          {hasPond && (
            <label style={{ fontSize: '0.8rem', fontWeight: '700', color: '#166534', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              Pond Area (acres):
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={pondArea}
                onChange={(e) => setPondArea(e.target.value)}
                style={{ width: '80px', padding: '4px 8px', borderRadius: '6px', border: '1px solid #86efac' }}
              />
            </label>
          )}
        </div>

        {error && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '10px 12px', borderRadius: '8px', marginBottom: '12px', fontSize: '0.85rem' }}>
             {error}
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading}
          data-testid="generate-portfolios-btn"
          style={{ width: '100%', padding: '12px', fontWeight: '800' }}
        >
          {loading ? 'Analyzing Plots & Constraints...' : 'Generate Portfolio Alternatives'}
        </button>
      </form>

      {/* RESULTS */}
      {recommendation && (
        <div style={{ marginTop: '22px' }} data-testid="portfolio-results">
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px 14px', marginBottom: '14px', fontSize: '0.82rem', color: '#334155' }}>
            <strong>Season:</strong> {recommendation.season_display} •{' '}
            <strong>Confidence:</strong>{' '}
            <span style={{ textTransform: 'uppercase', fontWeight: '800', color: recommendation.completeness?.confidence === 'provisional' ? '#b45309' : '#15803d' }}>
              {recommendation.completeness?.confidence}
            </span>
            {recommendation.completeness?.missing_factors?.length > 0 && (
              <div style={{ marginTop: '4px', color: '#64748b' }}>
                Missing / unverified factors: {recommendation.completeness.missing_factors.join(', ')}
              </div>
            )}
          </div>

          {recommendation.alternatives?.length === 0 && (
            <div style={{ padding: '16px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '10px', color: '#92400e', fontSize: '0.9rem' }}>
              {recommendation.message || 'No portfolio matched your strict constraints. Try adjusting your budget or plot details.'}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {(recommendation.alternatives || []).map((alt) => {
              const isSelected = approvedOptionId === alt.option_id;
              return (
                <article
                  key={alt.option_id}
                  data-testid={`portfolio-card-${alt.option_id}`}
                  style={{
                    border: `2px solid ${isSelected ? '#16a34a' : '#e2e8f0'}`,
                    background: isSelected ? '#f0fdf4' : '#ffffff',
                    borderRadius: '14px',
                    padding: '16px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
                      {alt.title}
                    </h3>
                    <span style={{ fontSize: '0.72rem', fontWeight: '700', padding: '2px 8px', borderRadius: '999px', background: '#f1f5f9', color: '#334155', textTransform: 'uppercase' }}>
                      Risk: {alt.risk_level}
                    </span>
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#475569' }}>{alt.why_selected}</p>

                  {/* Allocations */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
                    {alt.allocations.map((alloc, i) => (
                      <div key={i} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px', fontSize: '0.82rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                        <span>
                          <strong>{alloc.plot_name}:</strong> {alloc.item_name}{' '}
                          <span style={{ color: '#64748b' }}>
                            ({alloc.allocation_type})
                          </span>
                        </span>
                        <span style={{ fontWeight: '700', color: '#15803d' }}>
                          {alloc.water_body_area_acres > 0
                            ? `${alloc.water_body_area_acres} ac pond`
                            : alloc.allocated_area_acres > 0
                            ? `${alloc.allocated_area_acres} ac`
                            : 'Facility'}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Transparent Financials */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', marginBottom: '10px' }}>
                    <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '8px', padding: '8px 10px', fontSize: '0.8rem' }}>
                      <div style={{ color: '#9a3412', fontWeight: '700' }}>Est. Investment</div>
                      <div style={{ color: '#c2410c', fontWeight: '900' }}>₹{Number(alt.financials?.estimated_total_investment || 0).toLocaleString()}</div>
                    </div>
                    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '8px 10px', fontSize: '0.8rem' }}>
                      <div style={{ color: '#1e40af', fontWeight: '700' }}>Est. Gross Revenue</div>
                      <div style={{ color: '#1d4ed8', fontWeight: '900' }}>
                        ₹{Number(alt.financials?.estimated_gross_revenue_min || 0).toLocaleString()} – ₹{Number(alt.financials?.estimated_gross_revenue_max || 0).toLocaleString()}
                      </div>
                    </div>
                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '8px 10px', fontSize: '0.8rem' }}>
                      <div style={{ color: '#166534', fontWeight: '700' }}>Est. Net Return</div>
                      <div style={{ color: '#15803d', fontWeight: '900' }}>
                        ₹{Number(alt.financials?.estimated_net_return_min || 0).toLocaleString()} – ₹{Number(alt.financials?.estimated_net_return_max || 0).toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <p style={{ fontSize: '0.74rem', color: '#64748b', margin: '0 0 10px' }}>
                    {alt.financials?.financial_disclaimer}
                  </p>

                  <button
                    type="button"
                    className={`btn ${isSelected ? 'btn-secondary' : 'btn-primary'} btn-sm`}
                    onClick={() => handleApproveAlternative(alt)}
                    data-testid={`approve-portfolio-btn-${alt.option_id}`}
                  >
                    {isSelected ? '✓ Selected for Approval' : 'Select & Approve Portfolio'}
                  </button>
                </article>
              );
            })}
          </div>

          <p style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '12px' }}>
            {recommendation.disclaimer}
          </p>
        </div>
      )}
    </section>
  );
}
