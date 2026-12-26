import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import {
  getMandiCommodities,
  getMandiLocations,
  getMandiPrices,
  getMandiHistory,
} from '../services/api';
import MandiPriceChart from './MandiPriceChart';
import MandiComparePanel from './MandiComparePanel';
import MandiAdvisorCard from './MandiAdvisorCard';

const DEFAULT_COMMODITIES = ['Tomato', 'Potato', 'Onion', 'Paddy', 'Cotton', 'Chilli'];

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

export default function MandiIntelligencePanel() {
  const { t } = useLanguage();

  const [commodities, setCommodities] = useState(DEFAULT_COMMODITIES);
  const [commodity, setCommodity] = useState('');
  const [search, setSearch] = useState('');
  const [stateName, setStateName] = useState('');
  const [district, setDistrict] = useState('');
  const [market, setMarket] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [locations, setLocations] = useState({ states: [], districts: [], markets: [] });
  const [pricesRes, setPricesRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [historyRange, setHistoryRange] = useState('7d');
  const historyRangeRef = useRef('7d');
  const [historyRes, setHistoryRes] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadHistory = useCallback(async (filters, range) => {
    if (!filters.commodity || !filters.market) {
      setHistoryRes(null);
      return;
    }
    setHistoryLoading(true);
    try {
      const res = await getMandiHistory({
        commodity: filters.commodity,
        market: filters.market,
        range,
        state: filters.state || null,
        district: filters.district || null,
      });
      setHistoryRes(res);
    } catch (err) {
      console.warn('[MandiIntelligencePanel] history load error:', err);
      setHistoryRes({ success: true, available: false, points: [], trend: 'insufficient_data' });
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const loadPrices = useCallback(async (filters) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getMandiPrices(filters);
      if (res?.success === false) {
        setError(res?.unavailable_reason || true);
        setPricesRes(null);
      } else {
        setPricesRes(res);
        const rows = res?.prices || [];
        if (rows.length > 0) {
          const first = rows[0];
          loadHistory(
            {
              commodity: filters.commodity || first.commodity,
              market: filters.market || first.market,
              state: filters.state || first.state || null,
              district: filters.district || first.district || null,
            },
            historyRangeRef.current
          );
        }
      }
    } catch (err) {
      console.warn('[MandiIntelligencePanel] price load error:', err);
      setError(true);
      setPricesRes(null);
    } finally {
      setLoading(false);
    }
  }, [loadHistory]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getMandiCommodities();
        if (!cancelled && res?.available && Array.isArray(res.commodities) && res.commodities.length) {
          setCommodities(res.commodities);
        }
      } catch {
        /* keep defaults */
      }
    })();
    loadPrices({});
    return () => {
      cancelled = true;
    };
  }, [loadPrices]);

  const applyFilters = () => {
    const filters = {
      commodity: commodity || null,
      state: stateName || null,
      district: district || null,
      market: market || null,
      date_from: dateFrom || null,
      date_to: dateTo || null,
      q: search || null,
    };
    loadPrices(filters);
    loadHistory(filters, historyRange);
  };

  const resetFilters = () => {
    setCommodity('');
    setSearch('');
    setStateName('');
    setDistrict('');
    setMarket('');
    setDateFrom('');
    setDateTo('');
    loadPrices({});
    setHistoryRes(null);
  };

  const onRangeChange = (range) => {
    setHistoryRange(range);
    historyRangeRef.current = range;
    loadHistory(
      {
        commodity: commodity || (historyRes?.commodity ?? null),
        market: market || (historyRes?.market ?? null),
        state: stateName || null,
        district: district || null,
      },
      range
    );
  };

  const prices = pricesRes?.prices || [];
  const unavailable = Boolean(pricesRes && pricesRes.available === false);
  const lastUpdated = pricesRes?.last_updated || null;

  const marketOptions = useMemo(
    () => (locations.markets || []).filter(Boolean),
    [locations.markets]
  );
  const districtOptions = useMemo(
    () => (locations.districts || []).filter(Boolean),
    [locations.districts]
  );
  const stateOptions = useMemo(() => (locations.states || []).filter(Boolean), [locations.states]);

  useEffect(() => {
    // Refresh location dropdowns from real records (never hardcoded locations)
    let cancelled = false;
    (async () => {
      try {
        const res = await getMandiLocations({ commodity: commodity || null, state: stateName || null });
        if (!cancelled && res?.available && Array.isArray(res.states)) {
          setLocations({
            states: res.states || [],
            districts: res.districts || [],
            markets: res.markets || [],
          });
        }
      } catch {
        /* keep previous options */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [commodity, stateName]);

  return (
    <div className="mandi-intelligence-panel" data-testid="mandi-intelligence-panel">
      {/* HEADER */}
      <div style={{ backgroundColor: '#0f172a', borderRadius: '20px', padding: '20px', marginBottom: '16px', color: '#ffffff' }}>
        <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: '900' }}>{t.mandiTitle}</h2>
        <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>{t.mandiSubtitle}</div>
        <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '6px' }}>{t.mandiSourceLabel}</div>
      </div>

      {/* LAST UPDATED BANNER */}
      {lastUpdated && !loading && (
        <div data-testid="mandi-last-updated" style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '8px 12px', marginBottom: '14px', fontSize: '0.78rem', fontWeight: '700', color: '#1e40af' }}>
          {t.mandiLastUpdated}: {new Date(lastUpdated).toLocaleString()}
        </div>
      )}

      {/* QUOTA NOTICE */}
      {pricesRes?.quota_capped && (
        <div data-testid="mandi-quota-notice" style={{ backgroundColor: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '12px', padding: '10px 12px', marginBottom: '14px', fontSize: '0.78rem', fontWeight: '600', color: '#92400e' }}>
          {pricesRes.quota_notice}
        </div>
      )}

      {/* FILTER BAR */}
      <div data-testid="mandi-filter-bar" style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '16px' }}>
        <div style={{ fontSize: '0.85rem', fontWeight: '800', color: '#0f172a', marginBottom: '10px' }}>{t.mandiFilterTitle}</div>

        {/* Commodity chips */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }} data-testid="mandi-commodity-chips">
          <button
            type="button"
            data-testid="mandi-chip-all"
            onClick={() => setCommodity('')}
            style={{
              padding: '8px 14px',
              borderRadius: '999px',
              border: `1.5px solid ${commodity === '' ? '#16a34a' : '#cbd5e1'}`,
              backgroundColor: commodity === '' ? '#dcfce7' : '#f8fafc',
              color: commodity === '' ? '#166534' : '#475569',
              fontWeight: '700',
              fontSize: '0.8rem',
              cursor: 'pointer',
            }}
          >
            {t.mandiCommodityAll}
          </button>
          {commodities.map((c) => {
            const active = commodity === c;
            return (
              <button
                key={c}
                type="button"
                data-testid={`mandi-chip-${c.toLowerCase()}`}
                onClick={() => setCommodity(c)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '999px',
                  border: `1.5px solid ${active ? '#16a34a' : '#cbd5e1'}`,
                  backgroundColor: active ? '#dcfce7' : '#f8fafc',
                  color: active ? '#166534' : '#475569',
                  fontWeight: '700',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                {c}
              </button>
            );
          })}
        </div>

        {/* Free search + selects + dates */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
          <label style={{ fontSize: '0.74rem', fontWeight: '700', color: '#475569' }}>
            {t.mandiSearch}
            <input
              data-testid="mandi-search-input"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.mandiSearchPlaceholder}
              style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            />
          </label>

          <label style={{ fontSize: '0.74rem', fontWeight: '700', color: '#475569' }}>
            {t.mandiState}
            <select
              data-testid="mandi-state-select"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            >
              <option value="">{t.mandiAll}</option>
              {stateOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: '0.74rem', fontWeight: '700', color: '#475569' }}>
            {t.mandiDistrict}
            <select
              data-testid="mandi-district-select"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            >
              <option value="">{t.mandiAll}</option>
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: '0.74rem', fontWeight: '700', color: '#475569' }}>
            {t.mandiMarket}
            <select
              data-testid="mandi-market-select"
              value={market}
              onChange={(e) => setMarket(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            >
              <option value="">{t.mandiAll}</option>
              {marketOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: '0.74rem', fontWeight: '700', color: '#475569' }}>
            {t.mandiDateFrom}
            <input
              data-testid="mandi-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            />
          </label>

          <label style={{ fontSize: '0.74rem', fontWeight: '700', color: '#475569' }}>
            {t.mandiDateTo}
            <input
              data-testid="mandi-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
          <button
            type="button"
            data-testid="mandi-apply-filters"
            onClick={applyFilters}
            style={{ padding: '10px 18px', borderRadius: '12px', border: 'none', backgroundColor: '#16a34a', color: '#ffffff', fontWeight: '800', fontSize: '0.85rem', cursor: 'pointer' }}
          >
            {t.mandiApply}
          </button>
          <button
            type="button"
            data-testid="mandi-reset-filters"
            onClick={resetFilters}
            style={{ padding: '10px 18px', borderRadius: '12px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', color: '#475569', fontWeight: '800', fontSize: '0.85rem', cursor: 'pointer' }}
          >
            {t.mandiAll}
          </button>
        </div>
      </div>

      {/* LOADING SKELETON */}
      {loading && (
        <div data-testid="mandi-loading-skeleton" style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '18px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ height: '46px', borderRadius: '10px', backgroundColor: '#f1f5f9', marginBottom: '10px', animation: 'pulse 1.2s ease-in-out infinite' }} />
          ))}
          <div style={{ fontSize: '0.82rem', color: '#64748b', fontWeight: '600' }}>{t.mandiLoading}</div>
        </div>
      )}

      {/* ERROR STATE */}
      {!loading && error && (
        <div data-testid="mandi-error-state" style={{ backgroundColor: '#fee2e2', border: '1px solid #fecaca', borderRadius: '16px', padding: '16px', marginBottom: '16px' }}>
          <div style={{ fontWeight: '800', color: '#991b1b', marginBottom: '6px' }}>{t.mandiError}</div>
          <div style={{ fontSize: '0.82rem', color: '#b91c1c' }}>{error === true ? t.mandiError : error}</div>
          <button
            type="button"
            data-testid="mandi-retry-button"
            onClick={applyFilters}
            style={{ marginTop: '10px', padding: '8px 14px', borderRadius: '10px', border: 'none', backgroundColor: '#dc2626', color: '#ffffff', fontWeight: '700', cursor: 'pointer' }}
          >
            {t.mandiRetry}
          </button>
        </div>
      )}

      {/* UNAVAILABLE STATE (government data unavailable or delayed) */}
      {!loading && !error && unavailable && (
        <div data-testid="mandi-unavailable-state" style={{ backgroundColor: '#fffbeb', border: '2px dashed #f59e0b', borderRadius: '16px', padding: '18px', marginBottom: '16px', textAlign: 'center' }}>
          <div style={{ fontSize: '1.2rem', marginBottom: '6px' }}>⚠</div>
          <div style={{ fontWeight: '800', color: '#92400e', marginBottom: '6px' }}>{t.mandiUnavailable}</div>
          <div style={{ fontSize: '0.82rem', color: '#b45309' }}>{pricesRes?.unavailable_reason || ''}</div>
        </div>
      )}

      {/* EMPTY STATE */}
      {!loading && !error && !unavailable && prices.length === 0 && (
        <div data-testid="mandi-empty-state" style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '22px', marginBottom: '16px', textAlign: 'center', color: '#64748b', fontWeight: '600' }}>
          {t.mandiEmpty}
        </div>
      )}

      {/* PRICE TABLE */}
      {!loading && !error && prices.length > 0 && (
        <div data-testid="mandi-price-table" style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '16px', overflowX: 'auto' }}>
          <h3 style={{ margin: '0 0 10px', fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>{t.mandiPriceTableTitle}</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
            <thead>
              <tr style={{ backgroundColor: '#f1f5f9', color: '#334155', textAlign: 'left' }}>
                <th style={{ padding: '8px' }}>{t.mandiColCommodity}</th>
                <th style={{ padding: '8px' }}>{t.mandiColVariety}</th>
                <th style={{ padding: '8px' }}>{t.mandiColMarket}</th>
                <th style={{ padding: '8px' }}>{t.mandiColDistrict}</th>
                <th style={{ padding: '8px' }}>{t.mandiColState}</th>
                <th style={{ padding: '8px' }}>{t.mandiColDate}</th>
                <th style={{ padding: '8px' }}>{t.mandiColMin}</th>
                <th style={{ padding: '8px' }}>{t.mandiColMax}</th>
                <th style={{ padding: '8px' }}>{t.mandiColModal}</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((row, idx) => (
                <tr key={`${row.market}-${row.arrival_date}-${idx}`} data-testid="mandi-price-row" style={{ borderTop: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '8px', fontWeight: '700', color: '#0f172a' }}>{row.commodity}</td>
                  <td style={{ padding: '8px', color: '#475569' }}>{row.variety || '-'}</td>
                  <td style={{ padding: '8px', color: '#475569' }}>{row.market}</td>
                  <td style={{ padding: '8px', color: '#64748b' }}>{row.district || '-'}</td>
                  <td style={{ padding: '8px', color: '#64748b' }}>{row.state || '-'}</td>
                  <td style={{ padding: '8px', color: '#475569' }}>{row.arrival_date || '-'}</td>
                  <td style={{ padding: '8px' }}>{formatPrice(row.min_price)}</td>
                  <td style={{ padding: '8px' }}>{formatPrice(row.max_price)}</td>
                  <td style={{ padding: '8px', fontWeight: '800', color: '#16a34a' }} data-testid="mandi-modal-price">
                    {formatPrice(row.modal_price)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '8px' }}>
            {t.mandiUnitLabel} · {t.mandiSourceLabel}
          </div>
        </div>
      )}

      {/* HISTORY CHART */}
      <MandiPriceChart
        points={historyRes?.points || []}
        range={historyRange}
        onRangeChange={onRangeChange}
        loading={historyLoading}
        trend={historyRes?.trend || null}
        trendPct={historyRes?.trend_pct ?? null}
        unitLabel={t.mandiUnitLabel}
      />

      {/* MULTI-MANDI COMPARISON */}
      <MandiComparePanel commodity={commodity || 'Chilli'} markets={marketOptions} />

      {/* ADVISOR */}
      <MandiAdvisorCard
        commodity={commodity || 'Chilli'}
        homeMarket={market || marketOptions[0] || ''}
        markets={marketOptions}
      />
    </div>
  );
}
