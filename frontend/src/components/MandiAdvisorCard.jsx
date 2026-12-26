import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { getMandiAdvisor } from '../services/api';

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

export default function MandiAdvisorCard({ commodity = 'Chilli', homeMarket = '', markets = [] }) {
  const { t, currentLang } = useLanguage();
  const [targetMarket, setTargetMarket] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [homeDistanceKm, setHomeDistanceKm] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const targetOptions = markets.filter((m) => m && m !== homeMarket);

  const requestAdvice = async () => {
    if (!homeMarket) return;
    setLoading(true);
    try {
      const distances = {};
      if (homeDistanceKm !== '' && !Number.isNaN(Number(homeDistanceKm))) {
        distances[homeMarket] = Number(homeDistanceKm);
      }
      if (targetMarket && distanceKm !== '' && !Number.isNaN(Number(distanceKm))) {
        distances[targetMarket] = Number(distanceKm);
      }
      const res = await getMandiAdvisor({
        commodity,
        home_market: homeMarket,
        target_markets: targetMarket ? [targetMarket] : [],
        distances_km: distances,
        quantity_quintal: Number(quantity) > 0 ? Number(quantity) : 1,
        language: currentLang,
      });
      setResult(res);
    } catch (err) {
      console.warn('[MandiAdvisorCard] advisor error:', err);
      setResult({ success: true, available: false, unavailable_reason: t.mandiUnavailable });
    } finally {
      setLoading(false);
    }
  };

  const disclaimer = result?.disclaimer || t.mandiAdvisorDisclaimer;

  return (
    <div
      className="mandi-advisor-card"
      data-testid="mandi-advisor-card"
      style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '18px', border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '20px' }}
    >
      <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
        {t.mandiAdvisorTitle}
      </h3>
      <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '12px' }}>
        {t.mandiAdvisorHome}: <strong>{homeMarket || '-'}</strong>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '12px' }}>
        <label style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>
          {t.mandiAdvisorTarget}
          <select
            data-testid="mandi-advisor-target"
            value={targetMarket}
            onChange={(e) => setTargetMarket(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          >
            <option value="">{t.mandiAll}</option>
            {targetOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>
          {t.mandiAdvisorDistance} ({targetMarket || '...'})
          <input
            data-testid="mandi-advisor-distance"
            type="number"
            min="0"
            value={distanceKm}
            onChange={(e) => setDistanceKm(e.target.value)}
            placeholder="e.g. 45"
            style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
        </label>

        <label style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>
          {t.mandiAdvisorDistance} ({homeMarket || '...'})
          <input
            data-testid="mandi-advisor-home-distance"
            type="number"
            min="0"
            value={homeDistanceKm}
            onChange={(e) => setHomeDistanceKm(e.target.value)}
            placeholder="e.g. 10"
            style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
        </label>

        <label style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>
          {t.mandiAdvisorQuantity}
          <input
            data-testid="mandi-advisor-quantity"
            type="number"
            min="0.1"
            step="0.1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
        </label>
      </div>

      <button
        type="button"
        data-testid="mandi-advisor-button"
        onClick={requestAdvice}
        disabled={loading || !homeMarket}
        style={{
          padding: '10px 18px',
          borderRadius: '12px',
          border: 'none',
          backgroundColor: loading || !homeMarket ? '#cbd5e1' : '#7c3aed',
          color: '#ffffff',
          fontWeight: '800',
          fontSize: '0.85rem',
          cursor: loading || !homeMarket ? 'not-allowed' : 'pointer',
          marginBottom: '12px',
        }}
      >
        {loading ? t.mandiLoading : t.mandiAdvisorGet}
      </button>

      {result && (
        <div>
          {!result.available && (
            <div data-testid="mandi-advisor-unavailable" style={{ backgroundColor: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '12px', padding: '10px 12px', fontSize: '0.82rem', color: '#92400e', fontWeight: '600', marginBottom: '10px' }}>
              {result.unavailable_reason || t.mandiUnavailable}
            </div>
          )}

          <div data-testid="mandi-advisor-trend" style={{ fontSize: '0.86rem', color: '#334155', fontWeight: '600', lineHeight: 1.5, marginBottom: '10px' }}>
            <strong>{t.mandiAdvisorTrend}:</strong> {result.trend_explanation || '-'}
          </div>

          {(result.transport_estimates || []).length > 0 && (
            <div data-testid="mandi-advisor-transport" style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: '800', color: '#0f172a', marginBottom: '6px' }}>
                {t.mandiAdvisorTransport}
                {result.transport_rate_per_km_per_quintal ? (
                  <span style={{ fontWeight: '600', color: '#64748b', fontSize: '0.72rem', marginLeft: '8px' }}>
                    ({t.mandiAdvisorTransportRate}: ₹{result.transport_rate_per_km_per_quintal}/km/quintal)
                  </span>
                ) : null}
              </div>
              {result.transport_estimates.map((est) => (
                <div
                  key={est.market}
                  data-testid={`mandi-advisor-estimate-${est.market}`}
                  style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '10px 12px', marginBottom: '8px', fontSize: '0.8rem', color: '#334155' }}
                >
                  <div style={{ fontWeight: '800', color: '#0f172a' }}>{est.market}</div>
                  <div>
                    {t.mandiColModal}: {formatPrice(est.modal_price)} · {t.mandiAdvisorGross}: {formatPrice(est.gross_value)}
                  </div>
                  <div>
                    {t.mandiAdvisorCost}: {est.transport_cost === null || est.transport_cost === undefined ? '-' : formatPrice(est.transport_cost)} ·{' '}
                    {t.mandiAdvisorNet}: {formatPrice(est.net_value)}
                    {est.delta_vs_home !== null && est.delta_vs_home !== undefined ? ` (${est.delta_vs_home > 0 ? '+' : ''}${formatPrice(est.delta_vs_home)})` : ''}
                  </div>
                  {est.note && <div style={{ color: '#92400e', fontSize: '0.72rem', fontWeight: '600' }}>{est.note}</div>}
                </div>
              ))}
            </div>
          )}

          {result.advisor_text && (
            <div data-testid="mandi-advisor-text" style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.55, backgroundColor: '#f8fafc', borderRadius: '12px', padding: '12px', border: '1px solid #e2e8f0' }}>
              {result.advisor_text}
            </div>
          )}

          {result.recommended_market && (
            <div data-testid="mandi-advisor-recommended" style={{ fontSize: '0.84rem', fontWeight: '800', color: '#166534', marginTop: '8px' }}>
              {t.mandiAdvisorRecommended}: {result.recommended_market}
            </div>
          )}
        </div>
      )}

      <div data-testid="mandi-advisor-disclaimer" style={{ marginTop: '12px', fontSize: '0.72rem', color: '#92400e', fontWeight: '700', backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '8px 10px' }}>
        {disclaimer}
      </div>
    </div>
  );
}
