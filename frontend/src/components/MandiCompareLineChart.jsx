import React, { useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';

const RANGES = ['7d', '30d', '90d'];

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

export default function MandiCompareLineChart({ series = [], range = '30d', onRangeChange, unitLabel = '₹/quintal', loading = false }) {
  const { t } = useLanguage();
  const [hover, setHover] = useState(null);

  const chart = useMemo(() => {
    const items = [];
    (series || []).forEach((s) => {
      (s.points || []).forEach((p) => {
        if (p && typeof p.avg_modal_price === 'number') {
          const parsed = p.arrival_date ? Date.parse(p.arrival_date) : NaN;
          items.push({
            market: s.market,
            color: s.color,
            date: p.arrival_date || null,
            t: Number.isFinite(parsed) ? parsed : null,
            value: p.avg_modal_price,
            min: typeof p.avg_min_price === 'number' ? p.avg_min_price : null,
            max: typeof p.avg_max_price === 'number' ? p.avg_max_price : null,
          });
        }
      });
    });

    const width = 600;
    const height = 280;
    const padLeft = 56;
    const padRight = 16;
    const padTop = 16;
    const padBottom = 38;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    if (!items.length) {
      return { empty: true, width, height, padLeft, padTop, innerW, innerH };
    }

    // Position-only fallbacks: reported values are never altered. Points
    // without a usable date stay visible on a shared slot just after the last
    // real date; if nothing is dated, a plain index axis keeps the plot drawn.
    const timed = items.filter((i) => i.t !== null);
    const dateless = items.filter((i) => i.t === null);
    let tMin;
    let tMax;
    if (timed.length) {
      tMin = Math.min(...timed.map((i) => i.t));
      tMax = Math.max(...timed.map((i) => i.t));
      const slot = tMax + 86400000;
      dateless.forEach((it) => {
        it.t = slot;
      });
    } else {
      tMin = 0;
      tMax = Math.max(1, items.length - 1);
      items.forEach((it, idx) => {
        it.t = idx;
      });
    }

    const values = items.map((i) => i.value);
    const vMin = Math.min(...values);
    const vMax = Math.max(...values);
    const span = vMax - vMin || Math.max(1, Math.abs(vMax) * 0.1 || 1);

    const xAt = (t) => (tMax === tMin ? padLeft + innerW / 2 : padLeft + ((t - tMin) / (tMax - tMin)) * innerW);
    const yAt = (v) => padTop + innerH - ((v - (vMin - span * 0.15)) / (span * 1.3)) * innerH;

    const byMarket = {};
    items.forEach((it) => {
      (byMarket[it.market] = byMarket[it.market] || []).push(it);
    });
    Object.values(byMarket).forEach((arr) => arr.sort((a, b) => a.t - b.t));

    const lines = (series || []).map((s) => {
      const arr = byMarket[s.market] || [];
      const pts = arr.map((it) => ({ x: xAt(it.t), y: yAt(it.value), ...it }));
      const isSingle = pts.length === 1;
      // A single reported price still draws a visible flat marker line so the
      // graph never appears blank - it is that one real observation, not a trend.
      const path = isSingle
        ? `M ${(pts[0].x - 30).toFixed(1)},${pts[0].y.toFixed(1)} L ${(pts[0].x + 30).toFixed(1)},${pts[0].y.toFixed(1)}`
        : smoothPath(pts);
      return {
        market: s.market,
        color: s.color,
        pts,
        path,
        hasLine: pts.length > 0,
        isSingle,
      };
    });

    const dates = Array.from(new Set(items.map((i) => i.date).filter(Boolean))).sort();
    return {
      empty: false,
      width,
      height,
      padLeft,
      padTop,
      innerW,
      innerH,
      xAt,
      yAt,
      vMin,
      vMax,
      lines,
      dates,
    };
  }, [series]);

  const labelDates = useMemo(() => {
    if (!chart.dates || chart.dates.length === 0) return [];
    const n = chart.dates.length;
    const picks = n <= 3 ? chart.dates.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
    return Array.from(new Set(picks)).map((i) => chart.dates[i]);
  }, [chart]);

  return (
    <div data-testid="mandi-compare-line-chart" style={{ marginBottom: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
          {unitLabel}
          {loading && (
            <span
              data-testid="mandi-compare-chart-loading"
              style={{ color: '#15803d', backgroundColor: '#dcfce7', border: '1px solid #86efac', borderRadius: '999px', padding: '2px 10px', fontSize: '0.7rem', fontWeight: 700 }}
            >
              {t.mandiLoading}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} data-testid="mandi-compare-range-toggle">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              data-testid={`mandi-compare-range-${r}`}
              onClick={() => onRangeChange && onRangeChange(r)}
              style={{
                padding: '6px 12px',
                borderRadius: '999px',
                border: '1px solid #cbd5e1',
                backgroundColor: range === r ? '#16a34a' : '#f8fafc',
                color: range === r ? '#ffffff' : '#475569',
                fontWeight: 700,
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              {r === '7d' ? t.mandiRange7d : r === '30d' ? t.mandiRange30d : t.mandiRange90d}
            </button>
          ))}
        </div>
      </div>

      {chart.empty ? (
        <div data-testid="mandi-compare-chart-empty" style={{ height: '200px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontWeight: 600, backgroundColor: '#f8fafc', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          {t.mandiChartEmpty}
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <svg
            viewBox={`0 0 ${chart.width} ${chart.height}`}
            width="100%"
            role="img"
            aria-label={t.mandiCompareResultsTitle}
            data-testid="mandi-compare-chart-svg"
            style={{ display: 'block' }}
          >
            {[0, 0.5, 1].map((frac) => {
              const value = chart.vMin + (chart.vMax - chart.vMin) * frac;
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

            {chart.lines.map((line) =>
              line.hasLine ? (
                <path
                  key={`line-${line.market}`}
                  data-testid={`mandi-compare-line-${line.market}`}
                  d={line.path}
                  fill="none"
                  stroke={line.color}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null
            )}

            {chart.lines.map((line) =>
              line.pts.map((pt) => (
                <circle
                  key={`${line.market}-${pt.date || 'nodate'}-${pt.x}`}
                  data-testid={`mandi-compare-point-${line.market}-${pt.date || 'nodate'}`}
                  cx={pt.x}
                  cy={pt.y}
                  r="5"
                  fill={line.color}
                  stroke="#ffffff"
                  strokeWidth="2"
                  onMouseEnter={() => setHover(pt)}
                  onMouseLeave={() => setHover(null)}
                />
              ))
            )}

            {labelDates.map((d) => (
              <text
                key={`x-${d}`}
                x={chart.xAt(Date.parse(d))}
                y={chart.height - 12}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
              >
                {d}
              </text>
            ))}
          </svg>

          {hover && (
            <div
              data-testid="mandi-compare-tooltip"
              style={{
                position: 'absolute',
                top: '8px',
                right: '8px',
                backgroundColor: '#0f172a',
                color: '#ffffff',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '0.75rem',
                fontWeight: 600,
                pointerEvents: 'none',
                maxWidth: '240px',
              }}
            >
              <div style={{ color: '#86efac' }}>{hover.market}</div>
              <div>{hover.date || '-'}</div>
              <div>
                {t.mandiSeriesModal}: {formatPrice(hover.value)}
              </div>
              {hover.min !== null && (
                <div style={{ color: '#cbd5e1' }}>
                  {t.mandiSeriesMin}: {formatPrice(hover.min)}
                </div>
              )}
              {hover.max !== null && (
                <div style={{ color: '#fcd34d' }}>
                  {t.mandiSeriesMax}: {formatPrice(hover.max)}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
