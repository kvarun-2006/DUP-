import React, { useState, useEffect, useRef } from 'react';
import { useLiquidGlassPill } from '../components/useLiquidGlassPill';
import { IconLeaf, IconMessage, IconUsers, IconAlert, IconPen } from '../components/DharVaniIcons';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { getAllPosts, fetchLiveCommunityPosts } from '../services/communityDataStore';
import CommunityPostCard from '../components/CommunityPostCard';
import CreatePostModal from '../components/CreatePostModal';
import FarmerGroupsSection from '../components/FarmerGroupsSection';
import LocalProblemsSection from '../components/LocalProblemsSection';

export default function CommunityPage() {
  const { currentLang, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  // Core 3 Tabs per specification: 'FEED' | 'GROUPS' | 'PROBLEMS'
  const [activeTab, setActiveTab] = useState(() => {
    if (location.state?.targetTab) return location.state.targetTab;
    if (location.pathname.includes('/problems')) return 'PROBLEMS';
    return 'FEED';
  });
  const commTabsRef = useRef(null);
  const commPill = useLiquidGlassPill(commTabsRef, '.comm-tab-link.active', [activeTab]);

  const [posts, setPosts] = useState([]);
  const [cropFilter, setCropFilter] = useState('ALL');
  const [feedScope, setFeedScope] = useState('nearby'); // 'nearby' (5 km) | 'all'
  const [gpsCoords, setGpsCoords] = useState(null);
  const [locationRequired, setLocationRequired] = useState(false);
  const [locationSource, setLocationSource] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [feedError, setFeedError] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Sync state if navigation changes
  useEffect(() => {
    if (location.state?.targetTab) {
      setActiveTab(location.state.targetTab);
    }
  }, [location.state]);

  const loadFeed = (opts = {}) => {
    const scope = opts.scope || feedScope;
    const coords = opts.coords !== undefined ? opts.coords : gpsCoords;
    setIsSyncing(true);
    setFeedError('');
    fetchLiveCommunityPosts({
      latitude: coords?.latitude ?? null,
      longitude: coords?.longitude ?? null,
      radiusKm: 5.0,
      scope,
    })
      .then((result) => {
        if (result && Array.isArray(result.posts)) {
          setPosts(result.posts);
          setLocationRequired(Boolean(result.location_required));
          setLocationSource(result.location_source || null);
        } else {
          setPosts(getAllPosts());
        }
        setIsSyncing(false);
      })
      .catch((err) => {
        setFeedError(err?.message || 'Could not load community posts.');
        setIsSyncing(false);
      });
  };

  const refreshPosts = () => {
    setPosts(getAllPosts());
  };

  const handleUseGpsLocation = () => {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError(
        currentLang === 'te'
          ? 'ఈ బ్రౌజర్‌లో GPS అందుబాటులో లేదు.'
          : currentLang === 'hi'
          ? 'इस ब्राउज़र में GPS उपलब्ध नहीं है।'
          : 'GPS is not supported in this browser.'
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setGpsCoords(coords);
        setFeedScope('nearby');
        loadFeed({ scope: 'nearby', coords });
      },
      () => {
        setLocationError(
          currentLang === 'te'
            ? 'GPS అనుమతి నిరాకరించబడింది. మీ సేవ్ చేసిన లేదా రిపోర్ట్ చేసిన లొకేషన్ ఉపయోగించబడుతుంది.'
            : currentLang === 'hi'
            ? 'GPS अनुमति अस्वीकार कर दी गई। आपकी सेव की गई लोकेशन का उपयोग होगा।'
            : 'GPS permission denied. Falling back to your saved / reported farm location.'
        );
        loadFeed({ scope: 'nearby', coords: null });
      },
      { timeout: 8000 }
    );
  };

  // Sync real database posts on mount and when scope changes
  useEffect(() => {
    loadFeed({ scope: feedScope, coords: gpsCoords });
  }, [feedScope]);

  useEffect(() => {
    const handleStorageUpdate = () => {
      refreshPosts();
    };
    window.addEventListener('krishi_community_storage_updated', handleStorageUpdate);
    return () => window.removeEventListener('krishi_community_storage_updated', handleStorageUpdate);
  }, []);

  const filteredPosts = posts.filter((p) => {
    // 1. Exclude the current farmer's own complaints (seen in My Issues, not in Community)
    let myProfile = null;
    try {
      myProfile = JSON.parse(localStorage.getItem('kisaansathi_farmer_profile') || 'null');
    } catch {}
    if (myProfile && p.isSubmittedProblem) {
      if (myProfile.farmer_id && (p.farmer_id === myProfile.farmer_id || p.author?.id === myProfile.farmer_id)) {
        return false;
      }
      if (myProfile.phone) {
        const cleanPhone = String(myProfile.phone).replace(/[^0-9]/g, '');
        const pPhone = String(p.author?.phone || p.farmer_phone || '').replace(/[^0-9]/g, '');
        if (cleanPhone && pPhone && (cleanPhone === pPhone || pPhone.endsWith(cleanPhone.slice(-10)))) {
          return false;
        }
      }
    }
    // 2. Filter by crop
    if (cropFilter === 'ALL') return true;
    return p.crop?.toLowerCase() === cropFilter.toLowerCase();
  });

  return (
    <div className="community-page-wrapper" data-testid="community-page">
      {/* 1. COMMUNITY MAIN HEADER */}
      <header className="community-main-header">
        <div className="header-brand-block">
          <div className="brand-pill">
            <span className="brand-emoji" style={{ display: 'inline-flex', color: '#16a34a' }}><IconLeaf size={14} /></span>
            <span>Krishi Sahayak Field Network</span>
          </div>
          <h1 className="community-page-title">Farmer Community</h1>
          <p className="community-page-subtitle">
            Farmer Experiences &bull; Local Field Problems &bull; Verified AEO Guidance
          </p>
        </div>

        <div
          className="header-right-actions"
          style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}
        >
          <button
            type="button"
            className="locality-pill"
            onClick={handleUseGpsLocation}
            title="Use your GPS location to find farmers within 5 km"
            data-testid="use-gps-location-btn"
            style={{
              height: '42px',
              padding: '0 16px',
              borderRadius: '999px',
              cursor: 'pointer',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              color: '#1e293b',
              fontSize: '0.86rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              margin: 0,
              lineHeight: 1,
            }}
          >
            <span>
              {locationSource === 'gps'
                ? 'GPS Active (5 km)'
                : locationSource === 'reported_incident'
                ? 'Reported Location (5 km)'
                : locationSource === 'saved_profile'
                ? 'Saved Farm Location (5 km)'
                : 'Use My Location (5 km)'}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-primary btn-create-community-post"
            onClick={() => setIsCreateModalOpen(true)}
            data-testid="open-create-post-modal-btn"
            style={{
              height: '42px',
              padding: '0 20px',
              borderRadius: '999px',
              fontSize: '0.88rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              margin: 0,
              lineHeight: 1,
              boxShadow: '0 3px 10px rgba(21, 128, 61, 0.22)',
            }}
          >
            <span>＋ Share Problem / Create Post</span>
          </button>
        </div>
      </header>

      {/* 2. STRICTLY THREE CORE TABS NAVIGATION */}
      <nav ref={commTabsRef} className="community-navigation-tabs liquid-glass-tabs" aria-label="Community Core Tabs">
        <span
          className={`liquid-glass-tab-indicator ${commPill.visible ? 'is-visible' : ''}`}
          style={{
            transform: `translateX(${commPill.left}px)`,
            width: `${commPill.width}px`,
          }}
          aria-hidden="true"
        />
        <button
          type="button"
          className={`comm-tab-link ${activeTab === 'FEED' ? 'active' : ''}`}
          onClick={() => setActiveTab('FEED')}
          data-testid="tab-feed"
        >
          <span className="tab-icon" style={{ display: 'inline-flex' }}><IconMessage size={16} /></span>
          <span className="tab-text">Community Feed</span>
        </button>

        <button
          type="button"
          className={`comm-tab-link ${activeTab === 'GROUPS' ? 'active' : ''}`}
          onClick={() => setActiveTab('GROUPS')}
          data-testid="tab-groups"
        >
          <span className="tab-icon" style={{ display: 'inline-flex' }}><IconUsers size={16} /></span>
          <span className="tab-text">Farmer Groups</span>
        </button>

        <button
          type="button"
          className={`comm-tab-link ${activeTab === 'PROBLEMS' ? 'active' : ''}`}
          onClick={() => setActiveTab('PROBLEMS')}
          data-testid="tab-problems"
        >
          <span className="tab-icon" style={{ display: 'inline-flex' }}><IconAlert size={16} /></span>
          <span className="tab-text">Local Problems</span>
        </button>
      </nav>

      {/* 3. MAIN TAB CONTENT */}
      <main className="community-tab-content">
        {/* TAB 1: COMMUNITY FEED */}
        {activeTab === 'FEED' && (
          <section className="feed-view-section" data-testid="feed-view-section">
            {/* Quick summary banner */}
            <div className="feed-banner-card card">
              <div className="feed-banner-left">
                <span className="banner-emoji" style={{ display: 'inline-flex', color: '#16a34a' }}><IconUsers size={22} /></span>
                <div>
                  <h3>What are farmers experiencing and discussing?</h3>
                  <p>
                    Read proven treatments shared by fellow farmers in your area. Listen in your language or toggle original speech.
                  </p>
                </div>
              </div>

              {/* Scope switcher: Nearby (5 km) vs All Community */}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <button
                  type="button"
                  data-testid="scope-nearby-btn"
                  className={`btn-crop-chip ${feedScope === 'nearby' ? 'active' : ''}`}
                  onClick={() => setFeedScope('nearby')}
                >
                  {currentLang === 'te' ? 'సమీపంలో (5 కి.మీ)' : currentLang === 'hi' ? 'पास में (5 किमी)' : 'Nearby (5 km)'}
                </button>
                <button
                  type="button"
                  data-testid="scope-all-btn"
                  className={`btn-crop-chip ${feedScope === 'all' ? 'active' : ''}`}
                  onClick={() => setFeedScope('all')}
                >
                  {currentLang === 'te' ? 'అన్ని పోస్ట్‌లు' : currentLang === 'hi' ? 'सभी पोस्ट' : 'All Community'}
                </button>
              </div>

              {/* Quick Crop filter pills */}
              <div className="crop-filter-chips">
                {[
                  { label: 'All Crops', val: 'ALL' },
                  { label: 'Cotton', val: 'Cotton' },
                  { label: 'Rice / Paddy', val: 'Rice' },
                  { label: 'Chilli', val: 'Chilli' },
                  { label: 'Tomato', val: 'Tomato' },
                  { label: 'Mango', val: 'Mango' },
                ].map((c) => (
                  <button
                    key={c.val}
                    type="button"
                    className={`btn-crop-chip ${cropFilter === c.val ? 'active' : ''}`}
                    onClick={() => setCropFilter(c.val)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick in-feed Post Creator Box */}
            <div
              className="quick-composer-card card"
              onClick={() => setIsCreateModalOpen(true)}
              data-testid="feed-quick-composer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                padding: '14px 20px',
                background: '#ffffff',
                borderRadius: '14px',
                border: '1.5px solid #86efac',
                marginBottom: '16px',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(22, 163, 74, 0.08)',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#16a34a';
                e.currentTarget.style.boxShadow = '0 4px 14px rgba(22, 163, 74, 0.15)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '#86efac';
                e.currentTarget.style.boxShadow = '0 2px 8px rgba(22, 163, 74, 0.08)';
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: '#f0fdf4',
                  border: '1px solid #86efac',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#16a34a',
                  flexShrink: 0,
                }}
              >
                <IconPen size={18} />
              </div>
              <div
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  background: '#f8fafc',
                  borderRadius: '24px',
                  border: '1px solid #e2e8f0',
                  color: '#64748b',
                  fontSize: '0.925rem',
                  fontWeight: '500',
                  textAlign: 'left',
                }}
              >
                {currentLang === 'te'
                  ? 'మీ పంట సమస్యను లేదా అనుభవాన్ని ఇక్కడ పంచుకోండి... మాట్లాడండి లేదా టైప్ చేయండి'
                  : currentLang === 'hi'
                  ? 'अपने खेत की समस्या या अनुभव साझा करें... बोलें या लिखें'
                  : 'Share field problem or experience with nearby farmers... Tap to speak or type'}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: '20px', padding: '8px 18px', fontWeight: '700', whiteSpace: 'nowrap' }}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCreateModalOpen(true);
                }}
              >
                ＋ Create Post
              </button>
            </div>

            {/* Posts Stream */}
            <div className="posts-stream">
              {locationError && (
                <div className="card" style={{ padding: '10px 14px', marginBottom: '10px', background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: '0.85rem' }}>
                  {locationError}
                </div>
              )}
              {feedError && (
                <div className="card" style={{ padding: '12px 14px', marginBottom: '10px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>{feedError}</span>
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => loadFeed()}>Retry</button>
                </div>
              )}
              {isSyncing && posts.length === 0 ? (
                <div className="empty-community-state card">
                  <span>{currentLang === 'te' ? 'సమీప రైతుల పోస్ట్‌లు లోడ్ అవుతున్నాయి…' : 'Loading nearby farmer posts…'}</span>
                </div>
              ) : feedScope === 'nearby' && locationRequired ? (
                <div className="empty-community-state card" data-testid="community-location-required">
                  <span>
                    {currentLang === 'te'
                      ? '5 కి.మీ పరిధిలో ఉన్న రైతుల పోస్ట్‌లు చూడటానికి మీ లొకేషన్ అవసరం.'
                      : currentLang === 'hi'
                      ? '5 किमी के भीतर किसानों की पोस्ट देखने के लिए आपकी लोकेशन आवश्यक है।'
                      : 'Location is required to show farmer posts within a 5 km radius.'}
                  </span>
                  <div style={{ display: 'flex', gap: '10px', marginTop: '14px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary" onClick={handleUseGpsLocation}>
                       Use My GPS Location
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => setFeedScope('all')}>
                       Explore All Community
                    </button>
                  </div>
                </div>
              ) : filteredPosts.length === 0 ? (
                <div className="empty-community-state card">
                  <span>
                    {feedScope === 'nearby'
                      ? currentLang === 'te'
                        ? 'మీ 5 కి.మీ పరిధిలో ప్రస్తుతం పోస్ట్‌లు లేవు.'
                        : 'No farmer posts found within 5 km of your location yet.'
                      : `No posts found for ${cropFilter}. Be the first to share an experience!`}
                  </span>
                  <div style={{ display: 'flex', gap: '10px', marginTop: '14px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    {feedScope === 'nearby' && (
                      <button type="button" className="btn btn-outline" onClick={() => setFeedScope('all')}>
                         Explore All Community
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setIsCreateModalOpen(true)}
                    >
                      ＋ Share Problem / Create Post
                    </button>
                  </div>
                </div>
              ) : (
                filteredPosts.map((post) => (
                  <CommunityPostCard
                    key={post.id}
                    post={post}
                    onUpdate={refreshPosts}
                  />
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 2: FARMER GROUPS */}
        {activeTab === 'GROUPS' && <FarmerGroupsSection />}

        {/* TAB 3: LOCAL PROBLEMS */}
        {activeTab === 'PROBLEMS' && <LocalProblemsSection />}
      </main>

      {/* Create Post Modal */}
      {isCreateModalOpen && (
        <CreatePostModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onCreated={(newPost) => {
            if (newPost) {
              setPosts((prev) => [newPost, ...prev.filter((p) => p.id !== newPost.id)]);
            } else {
              refreshPosts();
            }
            setActiveTab('FEED');
          }}
        />
      )}
    </div>
  );
}
