import React, { useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';

const RANGES = ['7d', '30d', '90d', '1y'];

const SERIES_COLORS = {
  modal: '#16a34a',
  min: '#64748b',
  max: '#f59e0b',
};

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

export default function MandiPriceChart({
  points = [],
  range = '7d',
  ranges = null,
  onRangeChange,
  loading = false,
  unitLabel = '₹/quintal',
  trend = null,
  trendPct = null,
}) {
  const { t } = useLanguage();
  const [hoverIndex, setHoverIndex] = useState(null);
  const rangeOptions = Array.isArray(ranges) && ranges.length ? ranges : RANGES;

  const chart = useMemo(() => {
    const valid = (points || []).filter((p) => p && p.arrival_date);
    const values = [];
    valid.forEach((p) => {
      [p.avg_min_price, p.avg_modal_price, p.avg_max_price].forEach((v) => {
        if (typeof v === 'number') values.push(v);
      });
    });
    const width = 600;
    const height = 260;
    const padLeft = 56;
    const padRight = 16;
    const padTop = 16;
    const padBottom = 36;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;
    const yMin = values.length ? Math.min(...values) : 0;
    const yMax = values.length ? Math.max(...values) : 1;
    const span = yMax - yMin || 1;
    const xAt = (i) =>
      valid.length <= 1
        ? padLeft + innerW / 2
        : padLeft + (i / (valid.length - 1)) * innerW;
    const yAt = (v) =>
      padTop + innerH - ((Number(v) - (yMin - span * 0.1)) / (span * 1.2)) * innerH;

    const lineFor = (key) =>
      valid
        .map((p, i) =>
          typeof p[key] === 'number' ? `${xAt(i).toFixed(1)},${yAt(p[key]).toFixed(1)}` : null
        )
        .filter(Boolean)
        .join(' ');

    return {
      valid,
      width,
      height,
      padLeft,
      padTop,
      innerW,
      innerH,
      yMin,
      yMax,
      xAt,
      yAt,
      modalPath: lineFor('avg_modal_price'),
      minPath: lineFor('avg_min_price'),
      maxPath: lineFor('avg_max_price'),
    };
  }, [points]);

  const trendLabel =
    trend === 'increase'
      ? t.mandiTrendIncrease
      : trend === 'decrease'
        ? t.mandiTrendDecrease
        : trend === 'stable'
          ? t.mandiTrendStable
          : t.mandiTrendInsufficient;

  return (
    <div className="mandi-price-chart" data-testid="mandi-price-chart" style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>{t.mandiHistoryTitle}</h3>
          <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>{unitLabel}</div>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} data-testid="mandi-range-toggle">
          {rangeOptions.map((r) => (
            <button
              key={r}
              type="button"
              data-testid={`mandi-range-${r}`}
              onClick={() => onRangeChange && onRangeChange(r)}
              style={{
                padding: '6px 12px',
                borderRadius: '999px',
                border: '1px solid #cbd5e1',
                backgroundColor: range === r ? '#16a34a' : '#f8fafc',
                color: range === r ? '#ffffff' : '#475569',
                fontWeight: '700',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              {r === '7d'
                ? t.mandiRange7d
                : r === '30d'
                  ? t.mandiRange30d
                  : r === '90d'
                    ? t.mandiRange90d
                    : t.mandiRange1y}
            </button>
          ))}
        </div>
      </div>

      {trend && (
        <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '8px' }} data-testid="mandi-trend-badge">
          {t.mandiTrendLabel}: {trendLabel}
          {trendPct !== null && trendPct !== undefined ? ` (${trendPct > 0 ? '+' : ''}${trendPct}%)` : ''}
        </div>
      )}

      {loading ? (
        <div data-testid="mandi-chart-loading" style={{ height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontWeight: '600' }}>
          {t.mandiLoading}
        </div>
      ) : chart.valid.length === 0 ? (
        <div data-testid="mandi-chart-empty" style={{ height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontWeight: '600' }}>
          {t.mandiChartEmpty}
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <svg
            viewBox={`0 0 ${chart.width} ${chart.height}`}
            width="100%"
            role="img"
            aria-label={t.mandiHistoryTitle}
            data-testid="mandi-chart-svg"
            style={{ display: 'block' }}
          >
            {/* Y axis grid + labels */}
            {[0, 0.5, 1].map((frac) => {
              const value = chart.yMin + (chart.yMax - chart.yMin) * frac;
              const y = chart.yAt(value);
              return (
                <g key={frac}>
                  <line x1={chart.padLeft} y1={y} x2={chart.width - 16} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                  <text x={chart.padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                    {Math.round(value).toLocaleString('en-IN')}
                  </text>
                </g>
              );
            })}

            {chart.minPath && (
              <polyline
                data-testid="mandi-series-min"
                points={chart.minPath}
                fill="none"
                stroke={SERIES_COLORS.min}
                strokeWidth="2"
                strokeDasharray="4 4"
              />
            )}
            {chart.maxPath && (
              <polyline
                data-testid="mandi-series-max"
                points={chart.maxPath}
                fill="none"
                stroke={SERIES_COLORS.max}
                strokeWidth="2"
                strokeDasharray="4 4"
              />
            )}
            {chart.modalPath && (
              <polyline
                data-testid="mandi-series-modal"
                points={chart.modalPath}
                fill="none"
                stroke={SERIES_COLORS.modal}
                strokeWidth="3"
              />
            )}

            {chart.valid.map((p, i) =>
              typeof p.avg_modal_price === 'number' ? (
                <circle
                  key={p.arrival_date}
                  data-testid={`mandi-chart-point-${p.arrival_date}`}
                  cx={chart.xAt(i)}
                  cy={chart.yAt(p.avg_modal_price)}
                  r="5"
                  fill={SERIES_COLORS.modal}
                  stroke="#ffffff"
                  strokeWidth="2"
                  onMouseEnter={() => setHoverIndex(i)}
                  onMouseLeave={() => setHoverIndex(null)}
                />
              ) : null
            )}

            {/* X axis date labels (first / middle / last) */}
            {[0, Math.floor((chart.valid.length - 1) / 2), chart.valid.length - 1].map((i, idx) => (
              <text
                key={`x-${idx}`}
                x={chart.xAt(i)}
                y={chart.height - 10}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
              >
                {chart.valid[i].arrival_date}
              </text>
            ))}
          </svg>

          {hoverIndex !== null && chart.valid[hoverIndex] && (
            <div
              data-testid="mandi-chart-tooltip"
              style={{
                position: 'absolute',
                top: '8px',
                right: '8px',
                backgroundColor: '#0f172a',
                color: '#ffffff',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '0.75rem',
                fontWeight: '600',
                pointerEvents: 'none',
                maxWidth: '220px',
              }}
            >
              <div>{chart.valid[hoverIndex].arrival_date}</div>
              <div style={{ color: '#86efac' }}>
                {t.mandiSeriesModal}: {formatPrice(chart.valid[hoverIndex].avg_modal_price)}
              </div>
              <div style={{ color: '#cbd5e1' }}>
                {t.mandiSeriesMin}: {formatPrice(chart.valid[hoverIndex].avg_min_price)}
              </div>
              <div style={{ color: '#fcd34d' }}>
                {t.mandiSeriesMax}: {formatPrice(chart.valid[hoverIndex].avg_max_price)}
              </div>
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '10px', fontSize: '0.72rem', fontWeight: '700', color: '#64748b' }}>
        <span><span style={{ display: 'inline-block', width: '14px', height: '3px', backgroundColor: SERIES_COLORS.modal, marginRight: '5px' }} />{t.mandiSeriesModal}</span>
        <span><span style={{ display: 'inline-block', width: '14px', height: '3px', backgroundColor: SERIES_COLORS.min, marginRight: '5px' }} />{t.mandiSeriesMin}</span>
        <span><span style={{ display: 'inline-block', width: '14px', height: '3px', backgroundColor: SERIES_COLORS.max, marginRight: '5px' }} />{t.mandiSeriesMax}</span>
      </div>
    </div>
  );
}
