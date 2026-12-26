import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { getUnifiedFarmContext, getFarmerProfile } from '../services/api';
import VoiceAssistantHero from '../components/VoiceAssistantHero';
import CropLifecycleCard from '../components/CropLifecycleCard';
import WeatherContextCard from '../components/WeatherContextCard';
import SoilProfileCard from '../components/SoilProfileCard';
import FarmMemoryTimeline from '../components/FarmMemoryTimeline';
import FarmMemoryView from '../components/FarmMemoryView';
import YieldHarvestPlannerCard from '../components/YieldHarvestPlannerCard';
import FarmAnalyticsCard from '../components/FarmAnalyticsCard';
import AlertNotificationBanner from '../components/AlertNotificationBanner';
import IrrigationDecisionCard from '../components/IrrigationDecisionCard';
import FertilizerAdvisoryCard from '../components/FertilizerAdvisoryCard';
import CropHealthCheckCard from '../components/CropHealthCheckCard';
import TodayPlanCard from '../components/TodayPlanCard';
import CommunityFeedSection from '../components/CommunityFeedSection';
import MandiIntelligencePanel from '../components/MandiIntelligencePanel';
import MyFarmPortfolioOverview from '../components/MyFarmPortfolioOverview';
import {
  getCachedFarmContext,
  setCachedFarmContext,
  clearCachedFarmContext,
} from '../services/farmContextCache';

export default function FarmerPillarHome() {
  const { currentLang, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  // Active Tab: 'CROP' | 'PLAN' | 'COMMUNITY' | 'MANDI'
  const [activePillar, setActivePillar] = useState('CROP');

  // Success Banner State from Plan My Crop
  const [showSuccessBanner, setShowSuccessBanner] = useState(Boolean(location.state?.cropAdded));
  const newCropInfo = location.state || {};

  // Farmer & Farm Context State
  const [farmer, setFarmer] = useState(() => {
    try {
      const saved = localStorage.getItem('kisaansathi_farmer_profile');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [farmContext, setFarmContext] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kisaansathi_farmer_profile') || 'null');
      return saved?.phone ? getCachedFarmContext(saved.phone) : null;
    } catch {
      return null;
    }
  });
  const [selectedFieldId, setSelectedFieldId] = useState(null);
  const [selectedCropCycleId, setSelectedCropCycleId] = useState(null);
  const [loading, setLoading] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kisaansathi_farmer_profile') || 'null');
      return saved?.phone ? !getCachedFarmContext(saved.phone) : false;
    } catch {
      return false;
    }
  });

  // Sync auth events from navbar or other pages
  useEffect(() => {
    const handleAuth = () => {
      try {
        const saved = localStorage.getItem('kisaansathi_farmer_profile');
        const parsed = saved ? JSON.parse(saved) : null;
        setFarmer(parsed);
        if (!parsed?.phone) {
          clearCachedFarmContext();
          setFarmContext(null);
        } else {
          setFarmContext(getCachedFarmContext(parsed.phone));
        }
      } catch {
        clearCachedFarmContext();
        setFarmer(null);
        setFarmContext(null);
      }
    };
    window.addEventListener('kisaansathi_auth_changed', handleAuth);
    return () => window.removeEventListener('kisaansathi_auth_changed', handleAuth);
  }, []);

  // Fetch Unified Farm Context (stale-while-revalidate: never blanks out existing plan while refreshing)
  const loadContext = async (phone, opts = {}) => {
    const p = phone || farmer?.phone;
    if (!p) {
      setFarmContext(null);
      setLoading(false);
      return;
    }
    const cached = getCachedFarmContext(p);
    if (!cached && !farmContext) {
      setLoading(true);
    }
    try {
      const ctx = await getUnifiedFarmContext({
        phone: p,
        fieldId: opts.fieldId !== undefined ? opts.fieldId : selectedFieldId,
        cropCycleId: opts.cropCycleId !== undefined ? opts.cropCycleId : selectedCropCycleId,
      });
      if (ctx.success) {
        setFarmContext(ctx);
        // Only cache the default farm view (not an explicit alternate cycle click)
        if (!opts.cropCycleId) {
          setCachedFarmContext(p, ctx);
        }
        if (ctx.farmer && (!farmer?.name || farmer?.name === 'Farmer')) {
          const updated = { ...farmer, ...ctx.farmer };
          setFarmer(updated);
          localStorage.setItem('kisaansathi_farmer_profile', JSON.stringify(updated));
        }
      }
    } catch (err) {
      console.warn('[FarmerPillarHome] Context load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContext(farmer?.phone);
  }, [farmer?.phone]);

  // Handle updates triggered by voice or 1-tap chips
  const handleContextUpdated = (updateResult) => {
    if (updateResult?.current_context || updateResult?.success) {
      loadContext(farmer?.phone);
    }
  };

  // Handle switching active plot / crop cycle from My Farm Overview
  const handleSelectCycle = ({ field_id, crop_cycle_id }) => {
    setSelectedFieldId(field_id || null);
    setSelectedCropCycleId(crop_cycle_id || null);
    loadContext(farmer?.phone, { fieldId: field_id || null, cropCycleId: crop_cycle_id || null });
  };

  // Use backend's authoritative active crop cycle only (never fall back to stale cancelled crops)
  const activeCropName = farmContext
    ? farmContext.crop?.crop_name || farmContext.active_crop_cycles?.[0]?.crop_name || ''
    : '';
  const cropAge = farmContext?.crop
    ? (farmContext?.cropStage?.crop_age_days ?? farmContext?.crop?.crop_age_days ?? null)
    : null;
  const fieldId = farmContext?.field?.id || null;
  const cropCycleId = farmContext?.crop?.id || null;
  const hasActiveCrop = Boolean(farmContext?.crop);

  return (
    <div className="farmer-pillar-container" style={{ maxWidth: activePillar === 'MANDI' ? '1180px' : '720px', margin: '0 auto', padding: '16px 16px 80px' }}>
      {/* SUCCESS TOAST / BANNER FROM PLAN MY CROP */}
      {showSuccessBanner && (
        <div
          data-testid="crop-added-banner"
          style={{
            backgroundColor: '#dcfce7',
            border: '2px solid #86efac',
            borderRadius: '16px',
            padding: '16px 20px',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 4px 12px rgba(22, 163, 74, 0.15)',
            animation: 'fadeIn 0.3s ease',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '1.75rem' }}></span>
            <div>
              <div style={{ fontWeight: '900', fontSize: '1.0625rem', color: '#14532d' }}>
                {currentLang === 'te' ? 'పంట విజయవంతంగా జోడించబడింది!' : 'Crop Plan Added to My Farm!'}
              </div>
              <div style={{ fontSize: '0.875rem', color: '#166534', marginTop: '2px' }}>
                {currentLang === 'te'
                  ? `${newCropInfo.cropName || activeCropName} పంట ప్రణాళిక ప్రారంభమైంది. ఈరోజు 1వ రోజు.`
                  : `Your ${newCropInfo.cropName || activeCropName} crop is now active. Day ${newCropInfo.dayNumber || 1} begins today.`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSuccessBanner(false)}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '1.25rem',
              color: '#15803d',
              cursor: 'pointer',
              fontWeight: '800',
              padding: '4px',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* MULTI-PLOT, ACTIVE CYCLES, ENTERPRISES & HISTORY OVERVIEW (Stage 3) */}
      <MyFarmPortfolioOverview
        farmContext={farmContext}
        selectedCropCycleId={selectedCropCycleId}
        onSelectCycle={handleSelectCycle}
        language={currentLang}
      />

      {/* MULTI-FIELD SWITCHER BAR IF MULTIPLE FIELDS EXIST */}
      {farmContext?.fields && farmContext.fields.length > 1 && (
        <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '10px 14px', marginBottom: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem', fontWeight: '700', color: '#334155' }}>
            <span></span>
            <span>{currentLang === 'te' ? 'పొలం ఎంపిక:' : 'Active Field:'}</span>
            <span style={{ color: '#15803d' }}>{farmContext.field?.name || 'Field 1'} ({farmContext.field?.area_acres || 2} acres)</span>
          </div>
          <Link
            to="/plan-my-crop"
            style={{ fontSize: '0.8125rem', fontWeight: '700', color: '#15803d', textDecoration: 'none' }}
          >
            + {currentLang === 'te' ? 'వేరే పంట ప్రణాళిక' : 'Plan Next Crop'}
          </Link>
        </div>
      )}

      {/* Voice-First Assistant Hero */}
      <VoiceAssistantHero
        farmer={farmContext?.farmer || farmer || { name: 'Farmer', phone: '', village: '' }}
        activeCrop={activeCropName}
        cropAge={cropAge}
        farmContext={farmContext}
        onContextUpdated={handleContextUpdated}
      />

      {/* Proactive Farmer Alert Notification Banner */}
      <AlertNotificationBanner
        farmerPhone={farmer?.phone || '9876543210'}
        fieldId={fieldId}
        cropCycleId={cropCycleId}
        onActionClick={(action) => {
          if (action === 'VIEW_PLAN') setActivePillar('PLAN');
          else if (action === 'CHECK_CROP' || action === 'VIEW_CROP' || action === 'VIEW_RECOMMENDATION' || action === 'VIEW_HARVEST') {
            setActivePillar('CROP');
            if (action === 'CHECK_CROP') {
              setTimeout(() => {
                const el = document.getElementById('crop-health-check-section');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }, 150);
            }
          } else if (action === 'ASK_AEO' || action === 'VIEW_COMMUNITY') {
            setActivePillar('COMMUNITY');
          }
        }}
      />

    </div>
  );
}
