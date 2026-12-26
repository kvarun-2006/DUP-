import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { compareMandiPrices, getMandiCommodities, getMandiHistory, getMandiLocations } from '../services/api';
import MandiCompareLineChart from './MandiCompareLineChart';

const DEFAULT_COMMODITIES = ['Tomato', 'Potato', 'Onion', 'Paddy', 'Cotton', 'Chilli'];
const SERIES_COLORS = ['#16a34a', '#0d9488', '#0284c7', '#b45309'];
const MIN_MARKETS = 2;
const MAX_MARKETS = 4;

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

const labelStyle = { fontSize: '0.74rem', fontWeight: 700, color: '#475569' };
const selectStyle = {
  display: 'block',
  width: '100%',
  marginTop: '4px',
  padding: '8px',
  borderRadius: '10px',
  border: '1px solid #86efac',
  fontSize: '0.82rem',
  backgroundColor: '#ffffff',
};

export default function MandiComparePanel({ commodity, markets = [], state = null, district = null }) {
  const { t } = useLanguage();
  const [commoditySel, setCommoditySel] = useState(commodity || 'Chilli');
  const [stateSel, setStateSel] = useState(state || '');
  const [districtSel, setDistrictSel] = useState(district || '');
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [commodityOptions, setCommodityOptions] = useState(DEFAULT_COMMODITIES);
  const [locations, setLocations] = useState({ states: [], districts: [], markets: [], market_details: [] });
  const [result, setResult] = useState(null);
  const [series, setSeries] = useState([]);
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [range, setRange] = useState('30d');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getMandiCommodities();
        if (!cancelled && res?.available && Array.isArray(res.commodities) && res.commodities.length) {
          setCommodityOptions(res.commodities);
        }
      } catch {
        /* keep defaults */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load locations nationwide (no state scope) so any state / district mandi
  // can be picked; state & district selects only narrow the visible list.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getMandiLocations({ commodity: commoditySel || null });
        if (!cancelled && res?.available) {
          setLocations({
            states: res.states || [],
            districts: res.districts || [],
            markets: res.markets || [],
            market_details: res.market_details || [],
          });
        }
      } catch {
        /* keep previous options */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [commoditySel]);

  // Real region of each market (from reported records) used to resolve
  // each mandi in its own state / district during comparison.
  const marketRegions = useMemo(() => {
    const map = {};
    (locations.market_details || []).forEach((d) => {
      if (d?.market && !map[d.market]) {
        map[d.market] = { state: d.state || null, district: d.district || null };
      }
    });
    return map;
  }, [locations]);

  const regionLabel = useCallback(
    (market) => {
      const r = marketRegions[market];
      if (!r) return '';
      return [r.district, r.state].filter(Boolean).join(', ');
    },
    [marketRegions]
  );

  const districtOptions = useMemo(() => {
    const details = locations.market_details || [];
    if (details.length > 0 && stateSel) {
      return Array.from(
        new Set(
          details
            .filter((d) => (d.state || '') === stateSel)
            .map((d) => d.district)
            .filter(Boolean)
        )
      ).sort();
    }
    return (locations.districts || []).filter(Boolean);
  }, [locations, stateSel]);

  const stateOptions = useMemo(() => (locations.states || []).filter(Boolean), [locations.states]);

  const marketOptions = useMemo(() => {
    const details = locations.market_details || [];
    let opts;
    if (details.length > 0) {
      opts = details
        .filter((d) => !stateSel || (d.state || '') === stateSel)
        .filter((d) => !districtSel || (d.district || '') === districtSel)
        .map((d) => d.market);
    } else if ((locations.markets || []).length > 0) {
      opts = locations.markets;
    } else {
      opts = markets;
    }
    return Array.from(new Set((opts || []).filter(Boolean))).sort();
  }, [locations, stateSel, districtSel, markets]);

  const anyMarket =
    (locations.markets || []).length > 0 ||
    (locations.market_details || []).length > 0 ||
    (markets || []).length > 0;

  const visibleOptions = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return marketOptions
      .filter((m) => !selected.includes(m))
      .filter((m) => {
        if (!needle) return true;
        const region = regionLabel(m).toLowerCase();
        return m.toLowerCase().includes(needle) || region.includes(needle);
      });
  }, [marketOptions, selected, search, regionLabel]);

  const addMarket = (market) => {
    setSelected((prev) => {
      if (prev.includes(market)) return prev.filter((m) => m !== market);
      if (prev.length >= MAX_MARKETS) return prev;
      return [...prev, market];
    });
    setResult(null);
    clearSeries();
    setSearch('');
  };

  const removeMarket = (market) => {
    setSelected((prev) => prev.filter((m) => m !== market));
    setResult(null);
    clearSeries();
  };

  // State / district are search aids only - already chosen mandis stay
  // selected so markets from any state or district can be compared together.
  const onStateChange = (e) => {
    setStateSel(e.target.value);
    setDistrictSel('');
  };

  const onDistrictChange = (e) => {
    setDistrictSel(e.target.value);
  };

  const onCommodityChange = (e) => {
    setCommoditySel(e.target.value);
    setResult(null);
    clearSeries();
  };

  // Monotonic request id: a slower, older response must never overwrite a
  // newer one (rapid Compare / range clicks).
  const seriesReqRef = useRef(0);

  const clearSeries = () => {
    seriesReqRef.current += 1;
    setSeries([]);
    setSeriesLoading(false);
  };

  const loadSeries = useCallback(
    async (marketNames, activeRange) => {
      const reqId = (seriesReqRef.current += 1);
      if (!marketNames.length) {
        setSeries([]);
        setSeriesLoading(false);
        return;
      }
      setSeriesLoading(true);
      const loaded = await Promise.all(
        marketNames.map((m) =>
          getMandiHistory({
            commodity: commoditySel,
            market: m,
            state: marketRegions[m]?.state || null,
            district: marketRegions[m]?.district || null,
            range: activeRange,
          })
            .then((res) => ({ market: m, points: res?.points || [] }))
            .catch(() => ({ market: m, points: [] }))
        )
      );
      if (reqId !== seriesReqRef.current) return; // stale response - discard
      setSeries(loaded);
      setSeriesLoading(false);
    },
    [commoditySel, marketRegions]
  );

  const runCompare = async () => {
    if (selected.length < MIN_MARKETS || loading) return;
    setLoading(true);
    // Fire history lines in parallel with the compare request so the graph
    // appears as soon as the slower of the two lands - no waterfall.
    loadSeries(selected, range);
    try {
      const res = await compareMandiPrices({
        commodity: commoditySel,
        markets: selected,
        marketStates: selected.map((m) => marketRegions[m]?.state || ''),
        marketDistricts: selected.map((m) => marketRegions[m]?.district || ''),
      });
      setResult(res);
      if (!res?.available) clearSeries();
    } catch (err) {
      console.warn('[MandiComparePanel] compare error:', err);
      setResult({ success: true, available: false, markets: [], unavailable_reason: t.mandiUnavailable });
      clearSeries();
    } finally {
      setLoading(false);
    }
  };

  const onRangeChange = (r) => {
    setRange(r);
    if (result?.available) loadSeries(selected, r);
  };

  const rows = result?.markets || [];
  const pricedRows = rows.filter((r) => r.modal_price !== null && r.modal_price !== undefined);
  const missingRows = rows.filter((r) => r.modal_price === null || r.modal_price === undefined);
  const maxPrice = pricedRows.length ? Math.max(...pricedRows.map((r) => r.modal_price)) : 0;
  const highestRow = maxPrice ? pricedRows.find((r) => r.modal_price === maxPrice) : null;
  const orderedRows = [...pricedRows].sort((a, b) => b.modal_price - a.modal_price).concat(missingRows);
  const sameBasis =
    pricedRows.length > 0 &&
    pricedRows.every(
      (r) => (r.variety || null) === (pricedRows[0].variety || null) && r.arrival_date === pricedRows[0].arrival_date
    );

  const colorOf = {};
  (result?.markets || rows).forEach((row, i) => {
    colorOf[row.market] = SERIES_COLORS[i % SERIES_COLORS.length];
  });
  const seriesMap = Object.fromEntries((series || []).map((s) => [s.market, s.points]));
  const chartSeries = rows.map((row) => {
    const historyPoints = seriesMap[row.market] || [];
    // Fall back to the compare record's own reported price (same API data)
    // so the graph always reflects the dataset instead of rendering blank.
    const points =
      historyPoints.length > 0
        ? historyPoints
        : row.modal_price !== null && row.modal_price !== undefined
          ? [
              {
                arrival_date: row.arrival_date || null,
                avg_modal_price: row.modal_price,
                avg_min_price: row.min_price ?? null,
                avg_max_price: row.max_price ?? null,
                records: 1,
              },
            ]
          : [];
    return {
      market: row.market,
      color: colorOf[row.market] || '#16a34a',
      points,
    };
  });

  const changePctFor = (market) => {
    const pts = (seriesMap[market] || []).filter((p) => typeof p.avg_modal_price === 'number');
    if (pts.length < 2 || !pts[0].avg_modal_price) return null;
    return ((pts[pts.length - 1].avg_modal_price - pts[0].avg_modal_price) / pts[0].avg_modal_price) * 100;
  };

  return (
    <div
      className="mandi-compare-panel"
      data-testid="mandi-compare-panel"
      style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '20px' }}
    >
      <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
        {t.mandiCompareTitle}
      </h3>
      <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '12px' }}>{t.mandiCompareHint}</div>

      {/* FILTERS: commodity / state / district (search aids only) */}
      <div data-testid="mandi-compare-filters" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px 14px', marginBottom: '6px' }}>
        <label style={labelStyle}>
          {t.mandiColCommodity}
          <div
            data-testid="mandi-compare-commodity"
            style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}
          >
            {commodityOptions.map((c) => (
              <button
                key={c}
                type="button"
                data-testid={`mandi-compare-commodity-${c}`}
                onClick={() => onCommodityChange({ target: { value: c } })}
                style={{
                  padding: '6px 12px',
                  borderRadius: '999px',
                  border: `1px solid ${commoditySel === c ? '#16a34a' : '#cbd5e1'}`,
                  backgroundColor: commoditySel === c ? '#16a34a' : '#f8fafc',
                  color: commoditySel === c ? '#ffffff' : '#475569',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                }}
              >
                {c}
              </button>
            ))}
          </div>
        </label>
        <label style={labelStyle}>
          {t.mandiState}
          <select
            data-testid="mandi-compare-state"
            value={stateSel}
            onChange={onStateChange}
            style={selectStyle}
          >
            <option value="">{t.mandiAll}</option>
            {stateOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          {t.mandiDistrict}
          <select
            data-testid="mandi-compare-district"
            value={districtSel}
            onChange={onDistrictChange}
            style={selectStyle}
          >
            <option value="">{t.mandiAll}</option>
            {districtOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div data-testid="mandi-compare-filter-hint" style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600, marginBottom: '10px' }}>
        {t.mandiCompareFilterHint}
      </div>

      {/* SEARCHABLE MULTI-SELECT MANDI DROPDOWN (any state / district) */}
      {!anyMarket ? (
        <div data-testid="mandi-compare-no-markets" style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 600, marginBottom: '12px' }}>
          {t.mandiEmpty}
        </div>
      ) : (
        <div
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
          }}
          style={{ position: 'relative', marginBottom: '10px' }}
        >
          <input
            data-testid="mandi-compare-search"
            type="text"
            role="combobox"
            aria-expanded={open}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder={t.mandiCompareSearchPlaceholder}
            style={{ width: '100%', padding: '10px 12px', borderRadius: '12px', border: '1px solid #86efac', fontSize: '0.85rem', boxSizing: 'border-box' }}
          />
          {open && (
            <div
              data-testid="mandi-compare-options"
              style={{ position: 'absolute', zIndex: 20, top: 'calc(100% + 4px)', left: 0, right: 0, maxHeight: '190px', overflowY: 'auto', backgroundColor: '#ffffff', border: '1px solid #86efac', borderRadius: '12px', boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)' }}
            >
              {visibleOptions.length === 0 ? (
                <div data-testid="mandi-compare-no-matches" style={{ padding: '10px 12px', fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>
                  {t.mandiCompareNoMatches}
                </div>
              ) : (
                visibleOptions.map((m) => (
                  <button
                    key={m}
                    type="button"
                    data-testid={`mandi-compare-option-${m}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => addMarket(m)}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', width: '100%', textAlign: 'left', padding: '9px 12px', border: 'none', backgroundColor: 'transparent', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', cursor: 'pointer' }}
                  >
                    <span>{m}</span>
                    {regionLabel(m) && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748b', flexShrink: 0 }}>
                        {regionLabel(m)}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* SELECTED MARKETS AS REMOVABLE CHIPS (cross-state allowed) */}
      {selected.length > 0 && (
        <div data-testid="mandi-compare-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
          {selected.map((m) => (
            <span
              key={m}
              data-testid={`mandi-compare-chip-${m}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 8px 6px 12px', borderRadius: '999px', backgroundColor: '#f0fdf4', border: '1px solid #86efac', color: '#14532d', fontWeight: 700, fontSize: '0.78rem' }}
            >
              {m}
              {regionLabel(m) && (
                <span style={{ fontSize: '0.66rem', fontWeight: 600, color: '#15803d' }}>· {regionLabel(m)}</span>
              )}
              <button
                type="button"
                data-testid={`mandi-compare-chip-remove-${m}`}
                aria-label={`${t.mandiCompareRemove} ${m}`}
                onClick={() => removeMarket(m)}
                style={{ background: 'none', border: 'none', padding: '0 2px', fontSize: '0.75rem', fontWeight: 800, color: '#15803d', cursor: 'pointer', lineHeight: 1 }}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {/* ACTION ROW */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
        <button
          type="button"
          data-testid="mandi-compare-button"
          onClick={runCompare}
          disabled={selected.length < MIN_MARKETS || loading}
          style={{
            padding: '10px 18px',
            borderRadius: '12px',
            border: 'none',
            backgroundColor: selected.length < MIN_MARKETS || loading ? '#cbd5e1' : '#16a34a',
            color: '#ffffff',
            fontWeight: 800,
            fontSize: '0.85rem',
            cursor: selected.length < MIN_MARKETS || loading ? 'not-allowed' : 'pointer',
          }}
        >
          {loading ? t.mandiLoading : t.mandiCompareButton}
        </button>
        <span data-testid="mandi-compare-hint" style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
          {t.mandiCompareSelectHint} ({selected.length}/{MAX_MARKETS})
        </span>
        {selected.length >= MAX_MARKETS && (
          <span data-testid="mandi-compare-limit" style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 700 }}>
            {t.mandiCompareLimit}
          </span>
        )}
      </div>

      {/* COMPARISON RESULTS: multi-line graph + per-mandi stats */}
      {result && (
        <div style={{ marginTop: '16px' }}>
          {!result.available && (
            <div data-testid="mandi-compare-unavailable" style={{ backgroundColor: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '12px', padding: '10px 12px', fontSize: '0.82rem', color: '#92400e', fontWeight: 600 }}>
              {result.unavailable_reason || t.mandiEmpty}
              <button
                type="button"
                data-testid="mandi-compare-retry"
                onClick={runCompare}
                disabled={loading || selected.length < MIN_MARKETS}
                style={{
                  marginLeft: '10px',
                  padding: '5px 12px',
                  borderRadius: '8px',
                  border: '1px solid #f59e0b',
                  backgroundColor: '#ffffff',
                  color: '#92400e',
                  fontWeight: 700,
                  fontSize: '0.75rem',
                  cursor: loading || selected.length < MIN_MARKETS ? 'not-allowed' : 'pointer',
                }}
              >
                {loading ? t.mandiLoading : t.mandiRetry}
              </button>
            </div>
          )}
          {result.available && rows.length > 0 && (
            <div data-testid="mandi-compare-chart" style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '14px' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#0f172a', marginBottom: '2px' }}>
                {result.commodity || commoditySel} · {t.mandiCompareResultsTitle}
              </div>
              <div data-testid="mandi-compare-basis" style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, marginBottom: '10px' }}>
                {sameBasis
                  ? `${t.mandiCompareSameBasis}: ${[pricedRows[0].variety, pricedRows[0].arrival_date].filter(Boolean).join(' · ')}`
                  : t.mandiCompareMixedBasis}
              </div>

              <MandiCompareLineChart
                series={chartSeries}
                range={range}
                onRangeChange={onRangeChange}
                unitLabel={t.mandiUnitLabel}
                loading={seriesLoading}
              />

              {orderedRows.map((row) => {
                const isHighest = Boolean(highestRow) && row.market === highestRow.market;
                const changePct = changePctFor(row.market);
                return (
                  <div key={row.market} data-testid={`mandi-compare-row-${row.market}`} style={{ borderTop: '1px solid #e2e8f0', padding: '8px 0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span
                          aria-hidden="true"
                          style={{ width: '12px', height: '12px', borderRadius: '999px', backgroundColor: colorOf[row.market] || '#16a34a', flexShrink: 0 }}
                        />
                        <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.85rem' }}>{row.market}</span>
                        {row.district || row.state ? (
                          <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748b' }}>
                            {[row.district, row.state].filter(Boolean).join(', ')}
                          </span>
                        ) : null}
                        {isHighest && (
                          <span
                            data-testid="mandi-compare-highest"
                            style={{ fontSize: '0.66rem', fontWeight: 800, color: '#14532d', backgroundColor: '#dcfce7', border: '1px solid #86efac', borderRadius: '999px', padding: '2px 8px' }}
                          >
                            ★ {t.mandiCompareHighest}
                          </span>
                        )}
                      </div>
                      <span
                        data-testid={`mandi-compare-modal-${row.market}`}
                        style={{ fontWeight: 900, fontSize: '0.95rem', color: isHighest ? '#15803d' : row.modal_price !== null && row.modal_price !== undefined ? '#334155' : '#94a3b8' }}
                      >
                        {row.modal_price !== null && row.modal_price !== undefined ? formatPrice(row.modal_price) : t.mandiCompareNoPrice}
                      </span>
                    </div>
                    {row.modal_price !== null && row.modal_price !== undefined ? (
                      <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, marginTop: '2px', display: 'flex', flexWrap: 'wrap', gap: '4px 10px', paddingLeft: '18px' }}>
                        <span data-testid={`mandi-compare-date-${row.market}`}>
                          {[row.variety, row.arrival_date].filter(Boolean).join(' · ') || '-'}
                        </span>
                        <span
                          data-testid={`mandi-compare-change-${row.market}`}
                          style={{ color: changePct > 0 ? '#b45309' : changePct < 0 ? '#15803d' : '#64748b' }}
                        >
                          {changePct === null ? '-' : `${changePct > 0 ? '+' : ''}${changePct.toFixed(1)}% (${range})`}
                        </span>
                        <span
                          data-testid={`mandi-compare-delta-${row.market}`}
                          style={{ color: row.delta_vs_baseline > 0 ? '#b45309' : row.delta_vs_baseline < 0 ? '#15803d' : '#64748b' }}
                        >
                          {row.market === result.baseline_market
                            ? `(${t.mandiCompareBaseline})`
                            : row.delta_vs_baseline === null || row.delta_vs_baseline === undefined
                              ? '-'
                              : `${row.delta_vs_baseline > 0 ? '+' : ''}${formatPrice(row.delta_vs_baseline)}${row.delta_pct !== null && row.delta_pct !== undefined ? ` (${row.delta_pct > 0 ? '+' : ''}${row.delta_pct}%)` : ''}`}
                        </span>
                      </div>
                    ) : (
                      <div data-testid={`mandi-compare-missing-${row.market}-note`} style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 600, marginTop: '2px', paddingLeft: '18px' }}>
                        {t.mandiCompareMissingNote}
                      </div>
                    )}
                  </div>
                );
              })}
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
