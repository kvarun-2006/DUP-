import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { getCropCycleDailyPlan, getEnterpriseDailyPlan } from '../services/api';

const PRIORITY_STYLES = {
  HIGH: { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' },
  MEDIUM: { bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
  LOW: { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' },
};

/**
 * My Farm — Multi-Plot, Multi-Crop-Cycle & Enterprise Overview.
 * Clicking any active crop cycle switches the context AND loads that exact
 * crop cycle's 24-hour locked dynamic Daily Plan (weather + season + crop age).
 */
export default function MyFarmPortfolioOverview({
  farmContext,
  selectedCropCycleId,
  onSelectCycle,
  language = 'en',
}) {
  const [plansByCycle, setPlansByCycle] = useState({});
  const [selectedEnterpriseId, setSelectedEnterpriseId] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState('');
  const inFlightRef = useRef({});

  const fields = Array.isArray(farmContext?.fields) ? farmContext.fields : [];
  const rawActiveCycles = Array.isArray(farmContext?.active_crop_cycles)
    ? farmContext.active_crop_cycles
    : [];

  // Enterprises from Supabase authoritative farm context
  const enterprises = Array.isArray(farmContext?.enterprises)
    ? farmContext.enterprises.filter((e) => e.lifecycle_status === 'active' || !e.lifecycle_status)
    : [];

  // Always use Supabase's authoritative active crop cycles (newest first)
  const activeCycles = [...rawActiveCycles].sort((a, b) =>
    String(b.created_at || b.sowing_date || '').localeCompare(String(a.created_at || a.sowing_date || ''))
  );
  const totalArea =
    farmContext?.total_farm_area_acres ?? farmContext?.farm?.total_area ?? null;

  // Determine currently active/selected crop cycle
  const effectiveCycleId =
    selectedCropCycleId ||
    farmContext?.crop?.id ||
    activeCycles[0]?.id ||
    null;

  const selectedCycle = !selectedEnterpriseId
    ? (activeCycles.find((c) => String(c.id) === String(effectiveCycleId)) || activeCycles[0] || null)
    : null;
  const selectedEnterprise = selectedEnterpriseId
    ? (enterprises.find((e) => String(e.id) === String(selectedEnterpriseId)) || null)
    : null;

  const activeItemName = selectedEnterprise?.name || selectedCycle?.crop_name || '';

  // Fetch the 24-hour locked dynamic daily plan strictly for the selected crop cycle OR enterprise + language
  const planCacheKey = selectedEnterprise
    ? `ent:${selectedEnterprise.id}:${language || 'en'}`
    : effectiveCycleId
    ? `${effectiveCycleId}:${language || 'en'}`
    : null;

  useEffect(() => {
    if (!planCacheKey) return;

    if (plansByCycle[planCacheKey]) {
      setPlanError('');
      setPlanLoading(false);
      return;
    }

    if (inFlightRef.current[planCacheKey]) return;
    inFlightRef.current[planCacheKey] = true;

    let cancelled = false;
    setPlanLoading(true);
    setPlanError('');

    const fetcher = selectedEnterprise
      ? getEnterpriseDailyPlan({ enterpriseId: String(selectedEnterprise.id), language: language || 'en' })
      : getCropCycleDailyPlan({ cropCycleId: String(effectiveCycleId), language: language || 'en' });

    fetcher
      .then((data) => {
        if (cancelled) return;
        if (data && Array.isArray(data.tasks)) {
          setPlansByCycle((prev) => ({ ...prev, [planCacheKey]: data }));
        } else {
          setPlanError('Daily plan is currently unavailable.');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPlanError(err?.message || 'Could not load daily plan.');
      })
      .finally(() => {
        delete inFlightRef.current[planCacheKey];
        if (!cancelled) setPlanLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveCycleId, selectedEnterprise?.id, planCacheKey, language, plansByCycle]);

  if (
    fields.length === 0 &&
    activeCycles.length === 0 &&
    enterprises.length === 0
  ) {
    return null;
  }

  const activeDailyPlan = planCacheKey ? plansByCycle[planCacheKey] : null;
  const isTe = String(language || 'en').startsWith('te');
  const isHi = String(language || 'en').startsWith('hi');

  return (
    <section
      data-testid="my-farm-portfolio-overview"
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '16px',
        padding: '16px',
        marginBottom: '18px',
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
          marginBottom: '12px',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>
             {farmContext?.farm?.name || 'My Farm Overview'}
          </h2>
          <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
            {totalArea !== null && <span>{totalArea} acres • </span>}
            <span>{fields.length} plot{fields.length === 1 ? '' : 's'}</span> •{' '}
            <span>{activeCycles.length} active crop{activeCycles.length === 1 ? '' : 's'}</span>
            {enterprises.length > 0 && (
              <span> • {enterprises.length} enterprise{enterprises.length === 1 ? '' : 's'}</span>
            )}
          </div>
        </div>

        <Link
          to="/plan-my-crop"
          style={{
            fontSize: '0.8rem',
            fontWeight: '700',
            color: '#15803d',
            textDecoration: 'none',
            padding: '6px 10px',
            borderRadius: '8px',
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
          }}
        >
          + Plan Portfolio
        </Link>
      </div>

      {/* Active Crop Cycles (Switchable) */}
      {activeCycles.length > 0 && (
        <div style={{ marginBottom: '14px' }}>
          <div style={{ fontSize: '0.74rem', fontWeight: '800', textTransform: 'uppercase', color: '#475569', marginBottom: '6px' }}>
            Active Crop Cycles
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '8px',
            }}
          >
            {activeCycles.map((cyc) => {
              const isSelected = !selectedEnterpriseId && String(effectiveCycleId) === String(cyc.id);
              const cachedPlan = plansByCycle[`${cyc.id}:${language || 'en'}`];
              const displayStage = cachedPlan?.stage || cyc.current_stage || 'Active';
              return (
                <button
                  key={cyc.id}
                  type="button"
                  data-testid={`active-cycle-card-${cyc.id}`}
                  onClick={() => {
                    setSelectedEnterpriseId(null);
                    if (typeof onSelectCycle === 'function') {
                      onSelectCycle({ field_id: cyc.field_id, crop_cycle_id: cyc.id });
                    }
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: `1.5px solid ${isSelected ? '#16a34a' : '#e2e8f0'}`,
                    backgroundColor: isSelected ? '#f0fdf4' : '#f8fafc',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: '800', fontSize: '0.88rem', color: '#0f172a' }}>
                     {cyc.crop_name}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '2px' }}>
                    {cyc.field_name || 'Plot'} {cyc.area ? `• ${cyc.area} ac` : ''}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#15803d', fontWeight: '700', marginTop: '4px' }}>
                    {displayStage} {cyc.sowing_date ? `• Sown ${cyc.sowing_date}` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Crop Cycle or Enterprise — Dynamic 24-Hour Locked Daily Plan */}
      {(selectedCycle || selectedEnterprise) && (
        <div
          data-testid="daily-plan-section"
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: '12px',
            padding: '12px 14px',
            marginBottom: enterprises.length > 0 ? '12px' : 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '6px',
              marginBottom: '8px',
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: '800', textTransform: 'uppercase', color: '#0f172a' }}>
               {isTe ? `ఈరోజు ప్రణాళిక — ${activeItemName}` : isHi ? `आज की योजना — ${activeItemName}` : `Today's Daily Plan — ${activeItemName}`}
            </div>
            {activeDailyPlan && (
              <span
                data-testid="daily-plan-lock-badge"
                style={{
                  fontSize: '0.7rem',
                  fontWeight: '700',
                  color: '#0369a1',
                  background: '#e0f2fe',
                  border: '1px solid #bae6fd',
                  borderRadius: '999px',
                  padding: '2px 8px',
                }}
              >
                {isTe
                  ? `24 గం. లాక్ • ~${activeDailyPlan.next_refresh_in_hours ?? 24} గం.లో అప్‌డేట్`
                  : isHi
                  ? `24 घंटे लॉक • ~${activeDailyPlan.next_refresh_in_hours ?? 24} घंटे में अपडेट`
                  : `Locked for 24h • Refreshes in ~${activeDailyPlan.next_refresh_in_hours ?? 24}h`}
              </span>
            )}
          </div>

          {activeDailyPlan && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px', fontSize: '0.74rem' }}>
              <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: '6px', fontWeight: '700' }}>
                {activeDailyPlan.crop_age_days != null
                  ? (isTe
                    ? `రోజు ${activeDailyPlan.crop_age_days} • ${activeDailyPlan.stage}`
                    : isHi
                    ? `दिन ${activeDailyPlan.crop_age_days} • ${activeDailyPlan.stage}`
                    : `Day ${activeDailyPlan.crop_age_days} • ${activeDailyPlan.stage}`)
                  : activeDailyPlan.stage}
              </span>
              <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '6px', fontWeight: '700' }}>
                {activeDailyPlan.season}
              </span>
              {activeDailyPlan.weather_snapshot?.temperature_c != null && (
                <span style={{ background: '#e0f2fe', color: '#075985', padding: '2px 8px', borderRadius: '6px', fontWeight: '700' }}>
                   {activeDailyPlan.weather_snapshot.temperature_c}°C • {activeDailyPlan.weather_snapshot.condition}
                  {activeDailyPlan.weather_snapshot.rain_prob_pct != null
                    ? isTe
                      ? ` (${activeDailyPlan.weather_snapshot.rain_prob_pct}% వర్షం)`
                      : isHi
                      ? ` (${activeDailyPlan.weather_snapshot.rain_prob_pct}% बारिश)`
                      : ` (${activeDailyPlan.weather_snapshot.rain_prob_pct}% rain)`
                    : ''}
                </span>
              )}
            </div>
          )}

          {planLoading && !activeDailyPlan && (
            <div data-testid="daily-plan-loading" style={{ fontSize: '0.82rem', color: '#475569', padding: '8px 0' }}>
              {isTe
                ? `${activeItemName} కోసం వాతావరణం ఆధారంగా ఈరోజు ప్రణాళిక రూపొందిస్తున్నాం…`
                : isHi
                ? `${activeItemName} के लिए मौसम के अनुसार आज की योजना तैयार हो रही है…`
                : `Generating today's plan for ${activeItemName} using live weather…`}
            </div>
          )}

          {planError && !activeDailyPlan && (
            <div style={{ fontSize: '0.82rem', color: '#b91c1c', padding: '6px 0' }}>
              {planError}
            </div>
          )}

          {activeDailyPlan && (
            <>
              {activeDailyPlan.summary && (
                <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: '#334155', lineHeight: 1.45 }}>
                  {activeDailyPlan.summary}
                </p>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {activeDailyPlan.tasks.map((task, idx) => {
                  const pStyle = PRIORITY_STYLES[task.priority] || PRIORITY_STYLES.MEDIUM;
                  return (
                    <div
                      key={`${effectiveCycleId}-${idx}`}
                      data-testid={`daily-plan-task-${idx}`}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.83rem', fontWeight: '800', color: '#0f172a' }}>
                          {task.title}
                        </span>
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: '800',
                            padding: '2px 7px',
                            borderRadius: '999px',
                            background: pStyle.bg,
                            color: pStyle.color,
                            border: `1px solid ${pStyle.border}`,
                          }}
                        >
                          {task.time_slot || task.priority || 'TODAY'}
                        </span>
                      </div>
                      {task.detail && (
                        <div style={{ fontSize: '0.79rem', color: '#475569', marginTop: '4px', lineHeight: 1.4 }}>
                          {task.detail}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Active Farming Enterprises */}
      {enterprises.length > 0 && (
        <div>
          <div style={{ fontSize: '0.74rem', fontWeight: '800', textTransform: 'uppercase', color: '#475569', marginBottom: '6px' }}>
            Farming Enterprises
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {enterprises.map((ent) => {
              const isEntSelected = String(selectedEnterpriseId) === String(ent.id);
              return (
                <button
                  key={ent.id}
                  type="button"
                  data-testid={`enterprise-card-${ent.id}`}
                  onClick={() => setSelectedEnterpriseId(ent.id)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    background: isEntSelected ? '#dbeafe' : '#eff6ff',
                    border: `1.5px solid ${isEntSelected ? '#2563eb' : '#bfdbfe'}`,
                    borderRadius: '10px',
                    padding: '10px 12px',
                    fontSize: '0.82rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ color: '#1e3a8a', fontWeight: '700' }}>
                    {ent.enterprise_type === 'aquaculture' ? '' : ent.enterprise_type === 'beekeeping' ? '' : ''} {ent.name}{' '}
                    <span style={{ fontWeight: '500', color: '#2563eb' }}>({ent.lifecycle_status})</span>
                  </span>
                  <span style={{ color: '#1d4ed8', fontWeight: '700' }}>
                    {Number(ent.water_body_area_acres) > 0
                      ? `${ent.water_body_area_acres} ac pond`
                      : Number(ent.land_area_acres) > 0
                      ? `${ent.land_area_acres} ac`
                      : ent.capacity_label || 'Active'}{' '}
                    • {isTe ? 'రోజు ప్రణాళిక చూడండి' : 'View Daily Plan'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
