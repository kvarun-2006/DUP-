import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { getMandiHistory } from '../services/api';
import MandiPriceChart from './MandiPriceChart';

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

export default function MandiHistoryModal({ record, onClose }) {
  const { t } = useLanguage();
  const [range, setRange] = useState('7d');
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (activeRange) => {
      if (!record) return;
      setLoading(true);
      setError(null);
      try {
        const out = await getMandiHistory({
          commodity: record.commodity,
          market: record.market,
          state: record.state || null,
          district: record.district || null,
          variety: record.variety || null,
          range: activeRange,
        });
        if (out?.success === false) {
          setError(out?.unavailable_reason || t.mandiError);
          setRes(null);
        } else {
          setRes(out);
        }
      } catch (err) {
        console.warn('[MandiHistoryModal] history load error:', err);
        setError(t.mandiError);
        setRes(null);
      } finally {
        setLoading(false);
      }
    },
    [record, t]
  );

  useEffect(() => {
    load(range);
  }, [range, load]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const points = res?.points || [];
  const priced = points.filter((p) => p.avg_modal_price !== null && p.avg_modal_price !== undefined);
  const latest = priced.length ? priced[priced.length - 1] : null;
  const first = priced.length ? priced[0] : null;
  const changePct =
    latest && first && first.avg_modal_price
      ? ((latest.avg_modal_price - first.avg_modal_price) / first.avg_modal_price) * 100
      : null;

  return (
    <div
      data-testid="mandi-history-modal"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '20px',
          border: '1px solid #cbd5e1',
          boxShadow: '0 12px 40px rgba(0, 0, 0, 0.2)',
          width: '100%',
          maxWidth: '860px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '20px',
        }}
      >
        {/* HEADER */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '14px' }}>
          <div>
            <h3 style={{ margin: '0 0 4px', fontSize: '1.15rem', fontWeight: '900', color: '#14532d' }}>
              {record?.commodity}
              {record?.variety ? ` · ${record.variety}` : ''}
            </h3>
            <div style={{ fontSize: '0.82rem', color: '#166534', fontWeight: '600' }}>
              {record?.market}
              {record?.district ? ` · ${record.district}` : ''}
              {record?.state ? ` · ${record.state}` : ''}
            </div>
          </div>
          <button
            type="button"
            data-testid="mandi-history-close"
            onClick={onClose}
            title="Close"
            style={{
              background: 'none',
              border: '1px solid #cbd5e1',
              borderRadius: '10px',
              width: '34px',
              height: '34px',
              fontSize: '1rem',
              fontWeight: '800',
              color: '#475569',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>

        {/* STATS */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
          <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #86efac', borderRadius: '14px', padding: '12px 16px' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#15803d' }}>{t.mandiLatestPrice}</div>
            <div style={{ fontSize: '1.35rem', fontWeight: '900', color: '#14532d' }} data-testid="mandi-history-latest">
              {latest ? formatPrice(latest.avg_modal_price) : '-'}
            </div>
            <div style={{ fontSize: '0.72rem', color: '#166534', fontWeight: '600' }}>
              {latest ? `${latest.arrival_date} · ${t.mandiUnitLabel}` : t.mandiChartEmpty}
            </div>
          </div>
          <div style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '14px', padding: '12px 16px' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#475569' }}>
              {t.mandiPriceChange} ({range})
            </div>
            <div
              data-testid="mandi-history-change"
              style={{
                fontSize: '1.35rem',
                fontWeight: '900',
                color: changePct === null ? '#64748b' : changePct > 0 ? '#b45309' : changePct < 0 ? '#15803d' : '#475569',
              }}
            >
              {changePct === null ? '-' : `${changePct > 0 ? '+' : ''}${changePct.toFixed(1)}%`}
            </div>
            <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: '600' }}>
              {first && latest ? `${formatPrice(first.avg_modal_price)} → ${formatPrice(latest.avg_modal_price)}` : ''}
            </div>
          </div>
        </div>

        {/* ERROR STATE */}
        {error && (
          <div data-testid="mandi-history-error" style={{ backgroundColor: '#fee2e2', border: '1px solid #fecaca', borderRadius: '14px', padding: '14px 16px', color: '#991b1b', fontWeight: '600', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        {/* EMPTY STATE: real records only, never dummy data */}
        {!loading && !error && points.length === 0 && (
          <div data-testid="mandi-history-empty" style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '14px', padding: '22px', textAlign: 'center', color: '#475569', fontWeight: '600', fontSize: '0.88rem' }}>
            {t.mandiHistoryEmpty}
          </div>
        )}

        {/* CHART (real history only) */}
        {(loading || points.length > 0) && (
          <MandiPriceChart
            points={points}
            range={range}
            ranges={['7d', '30d', '90d']}
            onRangeChange={setRange}
            loading={loading}
            trend={res?.trend || null}
            trendPct={res?.trend_pct ?? null}
            unitLabel={t.mandiUnitLabel}
          />
        )}

        <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: '600' }}>
          {t.mandiSourceLabel} · {res?.disclaimer || t.mandiAdvisorDisclaimer}
        </div>
      </div>
    </div>
  );
}
