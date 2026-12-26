import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { compareMandiPrices } from '../services/api';

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

export default function MandiComparePanel({ commodity = 'Chilli', markets = [] }) {
  const { t } = useLanguage();
  const [selected, setSelected] = useState([]);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  const toggleMarket = (market) => {
    setSelected((prev) =>
      prev.includes(market) ? prev.filter((m) => m !== market) : [...prev, market]
    );
  };

  const runCompare = async () => {
    if (selected.length < 1) return;
    setLoading(true);
    try {
      const res = await compareMandiPrices({ commodity, markets: selected });
      setResult(res);
    } catch (err) {
      console.warn('[MandiComparePanel] compare error:', err);
      setResult({ success: true, available: false, markets: [], unavailable_reason: t.mandiUnavailable });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="mandi-compare-panel"
      data-testid="mandi-compare-panel"
      style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '18px', border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '20px' }}
    >
      <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
        {t.mandiCompareTitle}
      </h3>
      <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '12px' }}>{t.mandiCompareHint}</div>

      {markets.length === 0 ? (
        <div data-testid="mandi-compare-no-markets" style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: '600' }}>
          {t.mandiEmpty}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            {markets.map((market) => {
              const active = selected.includes(market);
              return (
                <button
                  key={market}
                  type="button"
                  data-testid={`mandi-compare-option-${market}`}
                  onClick={() => toggleMarket(market)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '999px',
                    border: `1.5px solid ${active ? '#0284c7' : '#cbd5e1'}`,
                    backgroundColor: active ? '#e0f2fe' : '#f8fafc',
                    color: active ? '#075985' : '#475569',
                    fontWeight: '700',
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  {market}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="mandi-compare-button"
            onClick={runCompare}
            disabled={selected.length === 0 || loading}
            style={{
              padding: '10px 18px',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: selected.length === 0 || loading ? '#cbd5e1' : '#0284c7',
              color: '#ffffff',
              fontWeight: '800',
              fontSize: '0.85rem',
              cursor: selected.length === 0 || loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading ? t.mandiLoading : t.mandiCompareButton}
          </button>
        </>
      )}

      {result && (
        <div style={{ marginTop: '14px' }}>
          {!result.available && (
            <div data-testid="mandi-compare-unavailable" style={{ backgroundColor: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '12px', padding: '10px 12px', fontSize: '0.82rem', color: '#92400e', fontWeight: '600' }}>
              {result.unavailable_reason || t.mandiEmpty}
            </div>
          )}
          {result.available && (result.markets || []).length > 0 && (
            <div style={{ overflowX: 'auto' }} data-testid="mandi-compare-table">
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f1f5f9', color: '#334155', textAlign: 'left' }}>
                    <th style={{ padding: '8px' }}>{t.mandiColMarket}</th>
                    <th style={{ padding: '8px' }}>{t.mandiColModal}</th>
                    <th style={{ padding: '8px' }}>{t.mandiCompareDelta}</th>
                    <th style={{ padding: '8px' }}>{t.mandiCompareDates}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.markets.map((row) => (
                    <tr key={row.market} data-testid={`mandi-compare-row-${row.market}`} style={{ borderTop: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '8px', fontWeight: '700', color: '#0f172a' }}>
                        {row.market}
                        {row.market === result.baseline_market && (
                          <span style={{ marginLeft: '6px', fontSize: '0.68rem', color: '#0284c7', fontWeight: '700' }}>
                            ({t.mandiCompareBaseline})
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '8px', fontWeight: '700', color: '#16a34a' }} data-testid={`mandi-compare-modal-${row.market}`}>
                        {formatPrice(row.modal_price)}
                      </td>
                      <td
                        style={{
                          padding: '8px',
                          fontWeight: '700',
                          color: row.delta_vs_baseline > 0 ? '#b45309' : row.delta_vs_baseline < 0 ? '#15803d' : '#64748b',
                        }}
                        data-testid={`mandi-compare-delta-${row.market}`}
                      >
                        {row.delta_vs_baseline === null || row.delta_vs_baseline === undefined
                          ? '-'
                          : `${row.delta_vs_baseline > 0 ? '+' : ''}${formatPrice(row.delta_vs_baseline)}${row.delta_pct !== null && row.delta_pct !== undefined ? ` (${row.delta_pct > 0 ? '+' : ''}${row.delta_pct}%)` : ''}`}
                      </td>
                      <td style={{ padding: '8px', color: '#64748b' }}>{row.arrival_date || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '8px' }}>
            {t.mandiSourceLabel} · {t.mandiUnitLabel}
          </div>
        </div>
      )}
    </div>
  );
}
