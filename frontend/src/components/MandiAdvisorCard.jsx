import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { getMandiAdvisor, getMandiDistances } from '../services/api';

function formatPrice(value) {
  if (value === null || value === undefined) return '-';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

function readStoredCoords() {
  try {
    const raw = localStorage.getItem('kisaansathi_farmer_profile');
    if (!raw) return null;
    const profile = JSON.parse(raw);
    const lat = Number(profile?.latitude);
    const lng = Number(profile?.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { latitude: lat, longitude: lng };
    }
  } catch {
    /* ignore malformed profile */
  }
  return null;
}

function requestBrowserCoords() {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos?.coords?.latitude ?? null,
          longitude: pos?.coords?.longitude ?? null,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}

export default function MandiAdvisorCard({ commodity = 'Chilli', homeMarket = '', markets = [] }) {
  const { t, currentLang } = useLanguage();
  const [homeSel, setHomeSel] = useState(homeMarket);
  const [targetMarket, setTargetMarket] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [homeDistanceKm, setHomeDistanceKm] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const userPickedHome = useRef(false);
  const homeManual = useRef(false);
  const targetManual = useRef(false);
  const [homeDistanceSource, setHomeDistanceSource] = useState(null);
  const [targetDistanceSource, setTargetDistanceSource] = useState(null);
  const [detecting, setDetecting] = useState(false);
  const [detectNote, setDetectNote] = useState(null);
  const [farmCoords, setFarmCoords] = useState(() => readStoredCoords());

  // Follow the panel's mandi filter until the user picks a home mandi here.
  useEffect(() => {
    if (!userPickedHome.current) setHomeSel(homeMarket);
  }, [homeMarket]);

  const homeOptions = markets.filter(Boolean);
  const targetOptions = markets.filter((m) => m && m !== homeSel);

  const detectDistances = useCallback(async () => {
    setDetecting(true);
    setDetectNote(null);
    try {
      const coords = farmCoords || readStoredCoords() || (await requestBrowserCoords());
      if (!coords || !Number.isFinite(Number(coords.latitude)) || !Number.isFinite(Number(coords.longitude))) {
        setFarmCoords(null);
        setDetectNote(t.mandiAdvisorDetectNoGps);
        return;
      }
      setFarmCoords(coords);
      const targets = [];
      if (homeSel) targets.push({ market: homeSel });
      if (targetMarket) targets.push({ market: targetMarket });
      if (!targets.length) {
        setDetectNote(t.mandiAdvisorDetectUnavailable);
        return;
      }
      const res = await getMandiDistances({
        originLatitude: coords.latitude,
        originLongitude: coords.longitude,
        markets: targets,
      });
      const estimates = res?.estimates || [];
      if (res?.available === false || !estimates.length) {
        setDetectNote(res?.unavailable_reason || t.mandiAdvisorDetectUnavailable);
        return;
      }
      let filled = 0;
      estimates.forEach((est) => {
        const missing = est?.distance_km === null || est?.distance_km === undefined;
        const val = missing ? '-' : String(Math.round(Number(est.distance_km) * 10) / 10);
        const source = est.distance_source === 'road' ? 'road' : 'approximate';
        if (est.market === homeSel && !homeManual.current) {
          setHomeDistanceKm(val);
          setHomeDistanceSource(missing ? null : source);
          if (!missing) filled += 1;
        }
        if (est.market === targetMarket && !targetManual.current) {
          setDistanceKm(val);
          setTargetDistanceSource(missing ? null : source);
          if (!missing) filled += 1;
        }
      });
      if (!filled) {
        const unresolvable = estimates.every((est) => est?.distance_km === null || est?.distance_km === undefined);
        setDetectNote(unresolvable ? t.mandiAdvisorDetectUnavailable : t.mandiAdvisorDetectManualNote);
      }
    } catch (err) {
      console.warn('[MandiAdvisorCard] distance detection error:', err);
      setDetectNote(t.mandiAdvisorDetectUnavailable);
    } finally {
      setDetecting(false);
    }
  }, [farmCoords, homeSel, targetMarket, t]);

  // Auto-fill whenever the selected mandis change (manual edits are preserved).
  useEffect(() => {
    if (!homeSel && !targetMarket) return;
    detectDistances();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeSel, targetMarket]);

  const onHomeChange = (value) => {
    userPickedHome.current = true;
    homeManual.current = false;
    setHomeSel(value);
    setHomeDistanceKm('');
    setHomeDistanceSource(null);
    if (targetMarket === value) setTargetMarket('');
    setResult(null);
  };

  const onTargetChange = (value) => {
    targetManual.current = false;
    setTargetMarket(value);
    setDistanceKm('');
    setTargetDistanceSource(null);
    setResult(null);
  };

  const onHomeDistanceChange = (value) => {
    homeManual.current = true;
    setHomeDistanceKm(value);
    setHomeDistanceSource(null);
  };

  const onTargetDistanceChange = (value) => {
    targetManual.current = true;
    setDistanceKm(value);
    setTargetDistanceSource(null);
  };

  const requestAdvice = async () => {
    if (!homeSel) return;
    setLoading(true);
    try {
      const distances = {};
      if (homeDistanceKm !== '' && !Number.isNaN(Number(homeDistanceKm))) {
        distances[homeSel] = Number(homeDistanceKm);
      }
      if (targetMarket && distanceKm !== '' && !Number.isNaN(Number(distanceKm))) {
        distances[targetMarket] = Number(distanceKm);
      }
      const res = await getMandiAdvisor({
        commodity,
        home_market: homeSel,
        target_markets: targetMarket ? [targetMarket] : [],
        distances_km: distances,
        quantity_quintal: Number(quantity) > 0 ? Number(quantity) : 1,
        language: currentLang,
        farm_latitude: farmCoords?.latitude ?? null,
        farm_longitude: farmCoords?.longitude ?? null,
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
      style={{ backgroundColor: '#ffffff', borderRadius: '20px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)', marginBottom: '20px' }}
    >
      <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
        {t.mandiAdvisorTitle}
      </h3>
      <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '12px' }}>
        {t.mandiAdvisorHome}:{' '}
        <select
          data-testid="mandi-advisor-home"
          value={homeSel}
          onChange={(e) => onHomeChange(e.target.value)}
          style={{ padding: '6px 10px', borderRadius: '10px', border: '1px solid #86efac', fontSize: '0.82rem', fontWeight: 700, color: '#14532d', backgroundColor: '#f0fdf4' }}
        >
          <option value="">-</option>
          {homeOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '12px' }}>
        <label style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>
          {t.mandiAdvisorTarget}
          <select
            data-testid="mandi-advisor-target"
            value={targetMarket}
            onChange={(e) => onTargetChange(e.target.value)}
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
            onChange={(e) => onTargetDistanceChange(e.target.value)}
            placeholder="e.g. 45"
            style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
          {targetDistanceSource && (
            <span data-testid="mandi-advisor-distance-source" style={{ fontSize: '0.68rem', fontWeight: 700, color: '#15803d' }}>
              {t.mandiAdvisorDetected} · {targetDistanceSource === 'road' ? t.mandiAdvisorSourceRoad : t.mandiAdvisorSourceApprox}
            </span>
          )}
        </label>

        <label style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>
          {t.mandiAdvisorDistance} ({homeSel || '...'})
          <input
            data-testid="mandi-advisor-home-distance"
            type="number"
            min="0"
            value={homeDistanceKm}
            onChange={(e) => onHomeDistanceChange(e.target.value)}
            placeholder="e.g. 10"
            style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
          {homeDistanceSource && (
            <span data-testid="mandi-advisor-home-distance-source" style={{ fontSize: '0.68rem', fontWeight: 700, color: '#15803d' }}>
              {t.mandiAdvisorDetected} · {homeDistanceSource === 'road' ? t.mandiAdvisorSourceRoad : t.mandiAdvisorSourceApprox}
            </span>
          )}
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

      {/* AUTOMATIC DISTANCE DETECTION (manual entry always stays available) */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
        <button
          type="button"
          data-testid="mandi-advisor-autodetect"
          onClick={detectDistances}
          disabled={detecting || (!homeSel && !targetMarket)}
          style={{
            padding: '8px 14px',
            borderRadius: '10px',
            border: '1px solid #86efac',
            backgroundColor: detecting ? '#dcfce7' : '#f0fdf4',
            color: '#14532d',
            fontWeight: 700,
            fontSize: '0.78rem',
            cursor: detecting || (!homeSel && !targetMarket) ? 'not-allowed' : 'pointer',
          }}
        >
          {detecting ? t.mandiAdvisorDetecting : t.mandiAdvisorAutoDetect}
        </button>
        <span data-testid="mandi-advisor-detect-status" style={{ fontSize: '0.72rem', fontWeight: 600, color: detectNote ? '#b45309' : '#64748b' }}>
          {detectNote || t.mandiAdvisorDetectManualNote}
        </span>
      </div>

      <button
        type="button"
        data-testid="mandi-advisor-button"
        onClick={requestAdvice}
        disabled={loading || !homeSel}
        style={{
          padding: '10px 18px',
          borderRadius: '12px',
          border: 'none',
          backgroundColor: loading || !homeSel ? '#cbd5e1' : '#7c3aed',
          color: '#ffffff',
          fontWeight: '800',
          fontSize: '0.85rem',
          cursor: loading || !homeSel ? 'not-allowed' : 'pointer',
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
                  style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '12px', padding: '10px 12px', marginBottom: '8px', fontSize: '0.8rem', color: '#334155' }}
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
            <div data-testid="mandi-advisor-text" style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.55, backgroundColor: '#f8fafc', borderRadius: '12px', padding: '12px', border: '1px solid #cbd5e1' }}>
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
