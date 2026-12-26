import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { Routes, Route, NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import OfficerLoginPage from './pages/OfficerLoginPage';
import LanguageSelector from './components/LanguageSelector';
import AuthModal from './components/AuthModal';
import FarmerNotificationDrawer from './components/FarmerNotificationDrawer';
import MotionLayer from './components/MotionLayer';
import { getUnreadNotificationsCount } from './services/communityDataStore';
import { startOfflineSyncListeners, OFFLINE_SYNCED_EVENT } from './services/offlineSyncManager';
import { LanguageProvider, useLanguage } from './context/LanguageContext';

// Route-level code splitting: heavy pages load on demand so the initial
// bundle stays small. LandingPage / login stay eager for first paint.
const FarmerPage = lazy(() => import('./pages/FarmerPage'));
const AeoDashboard = lazy(() => import('./pages/AeoDashboard'));
const CommunityPage = lazy(() => import('./pages/CommunityPage'));
const MyIssuesPage = lazy(() => import('./pages/MyIssuesPage'));
const ComplaintJourneyPage = lazy(() => import('./pages/ComplaintJourneyPage'));
const PlanMyCropPage = lazy(() => import('./pages/PlanMyCropPage'));
const FarmerPillarHome = lazy(() => import('./pages/FarmerPillarHome'));
const MandiIntelligencePanel = lazy(() => import('./components/MandiIntelligencePanel'));

function MandiPage() {
  return (
    <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '16px 16px 80px' }}>
      <MandiIntelligencePanel />
    </div>
  );
}

function BrandWordmark({ name = 'DharVani' }) {
  if (name !== 'DharVani') return name;
  return (
    <>
      DharVan
      <span className="brand-i-sprout">
        i
        <svg
          className="brand-i-leaves"
          width="30"
          height="18"
          viewBox="0 0 30 18"
          fill="none"
          aria-hidden="true"
        >
          {/* Left leaf sprouting from the dot */}
          <path
            d="M14.2 15.2C8.4 15.2 2.4 11.4 1.2 4.2C7.8 3.2 13.2 7.2 14.2 15.2Z"
            fill="#22c55e"
            stroke="#15803d"
            strokeWidth="0.9"
          />
          <path d="M13.6 14.2C10.2 10.6 6.4 7.8 2.8 5.6" stroke="#dcfce7" strokeWidth="0.9" strokeLinecap="round" />
          {/* Right leaf sprouting from the dot */}
          <path
            d="M15.8 15.2C21.6 15.2 27.6 11.4 28.8 4.2C22.2 3.2 16.8 7.2 15.8 15.2Z"
            fill="#16a34a"
            stroke="#14532d"
            strokeWidth="0.9"
          />
          <path d="M16.4 14.2C19.8 10.6 23.6 7.8 27.2 5.6" stroke="#dcfce7" strokeWidth="0.9" strokeLinecap="round" />
        </svg>
      </span>
    </>
  );
}

function MainLayout() {
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  const isAeoRoute = location.pathname.startsWith('/aeo') || location.pathname.startsWith('/dashboard');

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isNotifDrawerOpen, setIsNotifDrawerOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const navRef = useRef(null);
  const [glassPill, setGlassPill] = useState({ left: 0, width: 0, visible: false });

  useEffect(() => {
    const updateGlassPill = () => {
      const nav = navRef.current;
      if (!nav || window.innerWidth <= 900) {
        setGlassPill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const activeEl = nav.querySelector('.nav-link.active');
      if (!activeEl) {
        setGlassPill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      setGlassPill({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        visible: true,
      });
    };

    updateGlassPill();
    const raf = requestAnimationFrame(updateGlassPill);
    window.addEventListener('resize', updateGlassPill);
    const nav = navRef.current;
    let ro = null;
    if (nav && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateGlassPill);
      ro.observe(nav);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateGlassPill);
      if (ro) ro.disconnect();
    };
  }, [location.pathname, t.navMyFarm, t.navMyIssues, t.navCommunity, t.navPlanMyCrop, t.mandiNavLabel, t.navReportProblem]);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    try {
      localStorage.removeItem('dharvani_theme');
    } catch {}
  }, []);
  const [unreadCount, setUnreadCount] = useState(() => getUnreadNotificationsCount());
  const [syncNotification, setSyncNotification] = useState(null);
  const [authSession, setAuthSession] = useState(() => {
    try {
      const farmer = JSON.parse(localStorage.getItem('kisaansathi_farmer_profile') || 'null');
      const officer = JSON.parse(localStorage.getItem('aeo_officer_session') || 'null');
      return { farmer, officer };
    } catch {
      return { farmer: null, officer: null };
    }
  });

  const syncAuth = () => {
    try {
      const farmer = JSON.parse(localStorage.getItem('kisaansathi_farmer_profile') || 'null');
      const officer = JSON.parse(localStorage.getItem('aeo_officer_session') || 'null');
      setAuthSession({ farmer, officer });
    } catch {
      setAuthSession({ farmer: null, officer: null });
    }
  };

  useEffect(() => {
    window.addEventListener('storage', syncAuth);
    window.addEventListener('kisaansathi_auth_changed', syncAuth);
    const handleOpenAuth = () => setIsAuthModalOpen(true);
    window.addEventListener('kisaansathi_open_auth_modal', handleOpenAuth);
    const syncNotifs = () => setUnreadCount(getUnreadNotificationsCount());
    window.addEventListener('krishi_community_storage_updated', syncNotifs);
    const handleOfflineSynced = (event) => {
      const refId = event?.detail?.reference_id;
      setSyncNotification({
        message: refId
          ? `Your saved complaint was synchronized with the server (Reference ID: ${refId}).`
          : 'Your saved complaint was synchronized with the server.',
        refId,
      });
    };
    window.addEventListener(OFFLINE_SYNCED_EVENT, handleOfflineSynced);
    const stopOfflineListeners = startOfflineSyncListeners();
    return () => {
      window.removeEventListener('storage', syncAuth);
      window.removeEventListener('kisaansathi_auth_changed', syncAuth);
      window.removeEventListener('kisaansathi_open_auth_modal', handleOpenAuth);
      window.removeEventListener('krishi_community_storage_updated', syncNotifs);
      window.removeEventListener(OFFLINE_SYNCED_EVENT, handleOfflineSynced);
      stopOfflineListeners();
    };
  }, []);

  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsProfileMenuOpen(false);
  }, [location.pathname]);

  const handleFarmerLogout = () => {
    localStorage.removeItem('kisaansathi_farmer_profile');
    try {
      localStorage.removeItem('kisaansathi_my_issues_cache');
      // Clear any phone-scoped issue caches
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('kisaansathi_my_issues_cache')) {
          localStorage.removeItem(key);
        }
      });
    } catch {}
    window.dispatchEvent(new Event('kisaansathi_auth_changed'));
    syncAuth();
  };

  const handleOfficerLogout = () => {
    localStorage.removeItem('aeo_officer_session');
    window.dispatchEvent(new Event('kisaansathi_auth_changed'));
    syncAuth();
    navigate('/officer-login');
  };

  return (
    <div className="app-container">
      {/* Universal Login Modal */}
      <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />

      {/* Global Farmer Notifications Drawer */}
      <FarmerNotificationDrawer
        isOpen={isNotifDrawerOpen}
        onClose={() => {
          setIsNotifDrawerOpen(false);
          setUnreadCount(getUnreadNotificationsCount());
        }}
      />

      {/* Navigation Bar: If on AEO Workspace, show ONLY dedicated AEO header with Logout */}
      {isAeoRoute ? (
        <header
          className="navbar aeo-navbar"
          style={{
            backgroundColor: '#0f172a',
            color: '#ffffff',
            padding: '14px 28px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid #1e293b',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ fontSize: '1.5rem' }}>🌱</span>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontWeight: '800', fontSize: '1.05rem', color: '#ffffff', letterSpacing: '-0.01em' }}>
                  <BrandWordmark name="DharVani" />
                </span>
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: '700',
                    color: '#86efac',
                    backgroundColor: 'rgba(22, 163, 74, 0.2)',
                    border: '1px solid rgba(134, 239, 172, 0.3)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                  }}
                >
                  AEO Workspace
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '2px' }}>
                Officer: {authSession.officer?.name || 'Srinivas Rao'} ({authSession.officer?.officer_id || 'AEO001'}) &bull; Department of Agriculture
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              className="btn btn-sm btn-navbar-logout"
              onClick={handleOfficerLogout}
              data-testid="navbar-logout-btn"
              style={{
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                padding: '8px 20px',
                fontWeight: '700',
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(220, 38, 38, 0.35)',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#b91c1c')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#dc2626')}
            >
              Logout
            </button>
          </div>
        </header>
      ) : (
        /* Regular Farmer Navigation Bar */
        <header className="navbar">
          <div className="navbar-left">
            <Link to="/" className="navbar-brand">
              <span className="brand-logo">🌱</span>
              <span className="brand-name">
                <BrandWordmark name={t.appName || 'DharVani'} />
              </span>
            </Link>

            <nav
              ref={navRef}
              className={`nav-links liquid-glass-nav ${isMobileMenuOpen ? 'is-mobile-open' : ''}`}
              id="primary-nav-links"
            >
              <span
                className={`liquid-glass-indicator ${glassPill.visible ? 'is-visible' : ''}`}
                style={{
                  transform: `translateX(${glassPill.left}px)`,
                  width: `${glassPill.width}px`,
                }}
                aria-hidden="true"
              />
              <NavLink
                to="/farm"
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                style={{ fontWeight: '800', color: '#16a34a' }}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {t.navMyFarm || 'My Farm'}
              </NavLink>
              <NavLink
                to="/my-issues"
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {t.navMyIssues || 'My Issues'}
              </NavLink>
              <NavLink
                to="/community"
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {t.navCommunity || 'Community'}
              </NavLink>
              <NavLink
                to="/plan-my-crop"
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {t.navPlanMyCrop || 'Plan My Crop'}
              </NavLink>
              <NavLink
                to="/mandi"
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                data-testid="nav-link-mandi"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {t.mandiNavLabel || 'Mandi'}
              </NavLink>
              <Link
                to="/report"
                className={`nav-link nav-link-highlight ${location.pathname.startsWith('/report') || location.pathname.startsWith('/farmer') ? 'active' : ''}`}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {t.navReportProblem || t.navReport || 'Raise an Issue'}
              </Link>
            </nav>
          </div>

          <div className="navbar-right" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* 1. Notifications: Symbol only with badge, uncluttered */}
            <button
              type="button"
              className="btn-navbar-bell-circle"
              onClick={() => setIsNotifDrawerOpen(true)}
              title="Notifications & Advisories"
              data-testid="navbar-notifications-btn"
              style={{
                position: 'relative',
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                backgroundColor: '#f8fafc',
                border: '1px solid #cbd5e1',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.15rem',
                cursor: 'pointer',
                padding: 0,
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#e2e8f0')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
            >
              <span>🔔</span>
              {unreadCount > 0 && (
                <span
                  className="notif-unread-badge"
                  data-testid="navbar-notif-badge"
                  style={{
                    position: 'absolute',
                    top: '-3px',
                    right: '-3px',
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    fontSize: '0.675rem',
                    fontWeight: '800',
                    minWidth: '17px',
                    height: '17px',
                    borderRadius: '9px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 4px',
                    boxShadow: '0 2px 5px rgba(220, 38, 38, 0.4)',
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </button>

            {/* 2. Multi-language Selector */}
            <LanguageSelector />

            {/* 3. User Avatar Profile (Single letter only, click reveals dropdown with logout) */}
            {authSession.farmer?.name ? (
              <div className="navbar-user-dropdown-wrap" style={{ position: 'relative' }} data-testid="navbar-farmer-group">
                <button
                  type="button"
                  className="navbar-avatar-only-btn"
                  onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
                  title={`Signed in as ${authSession.farmer.name} (Click for options)`}
                  data-testid="navbar-avatar-btn"
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '50%',
                    backgroundColor: '#15803d',
                    color: '#ffffff',
                    border: '2px solid #86efac',
                    fontWeight: '800',
                    fontSize: '1rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(21, 128, 61, 0.25)',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.06)')}
                  onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
                >
                  {(authSession.farmer.name || 'F').charAt(0).toUpperCase()}
                </button>

                {isProfileMenuOpen && (
                  <>
                    <div
                      className="dropdown-transparent-overlay"
                      onClick={() => setIsProfileMenuOpen(false)}
                      style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                    />
                    <div
                      className="navbar-profile-popover"
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: 'calc(100% + 8px)',
                        width: '210px',
                        backgroundColor: '#ffffff',
                        borderRadius: '12px',
                        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06)',
                        border: '1px solid #e2e8f0',
                        zIndex: 100,
                        padding: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ paddingBottom: '8px', borderBottom: '1px solid #f1f5f9' }}>
                        <div
                          style={{
                            fontSize: '0.9rem',
                            fontWeight: '800',
                            color: '#0f172a',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {authSession.farmer.name}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>
                           Registered Farmer
                        </div>
                      </div>

                      <Link
                        to="/my-issues"
                        onClick={() => setIsProfileMenuOpen(false)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '0.85rem',
                          fontWeight: '600',
                          color: '#334155',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          textDecoration: 'none',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        My Issues
                      </Link>

                      <button
                        type="button"
                        className="btn btn-sm btn-navbar-logout"
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          handleFarmerLogout();
                        }}
                        title="Logout from farmer account"
                        data-testid="navbar-logout-btn"
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 12px',
                          backgroundColor: '#fef2f2',
                          color: '#dc2626',
                          border: '1px solid #fecaca',
                          borderRadius: '8px',
                          fontWeight: '700',
                          fontSize: '0.825rem',
                          cursor: 'pointer',
                          transition: 'all 0.15s',
                          marginTop: '4px',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fee2e2')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#fef2f2')}
                      >
                        Logout
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : authSession.officer?.officer_id ? (
              <div className="navbar-user-dropdown-wrap" style={{ position: 'relative' }} data-testid="navbar-officer-group">
                <button
                  type="button"
                  className="navbar-avatar-only-btn"
                  onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
                  title={`Officer ${authSession.officer.officer_id}`}
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '50%',
                    backgroundColor: '#1e293b',
                    color: '#ffffff',
                    border: '2px solid #94a3b8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.1rem',
                    cursor: 'pointer',
                  }}
                >
                  
                </button>

                {isProfileMenuOpen && (
                  <>
                    <div
                      className="dropdown-transparent-overlay"
                      onClick={() => setIsProfileMenuOpen(false)}
                      style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                    />
                    <div
                      className="navbar-profile-popover"
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: 'calc(100% + 8px)',
                        width: '210px',
                        backgroundColor: '#ffffff',
                        borderRadius: '12px',
                        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14)',
                        border: '1px solid #e2e8f0',
                        zIndex: 100,
                        padding: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ paddingBottom: '8px', borderBottom: '1px solid #f1f5f9' }}>
                        <div style={{ fontSize: '0.9rem', fontWeight: '800', color: '#0f172a' }}>
                          Officer: {authSession.officer.officer_id}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          Department of Agriculture
                        </div>
                      </div>

                      <Link
                        to="/aeo"
                        onClick={() => setIsProfileMenuOpen(false)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '0.85rem',
                          fontWeight: '600',
                          color: '#334155',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          textDecoration: 'none',
                        }}
                      >
                        AEO Workspace
                      </Link>

                      <button
                        type="button"
                        className="btn btn-sm btn-navbar-logout"
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          handleOfficerLogout();
                        }}
                        title="Logout from officer session"
                        data-testid="navbar-logout-btn"
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 12px',
                          backgroundColor: '#fef2f2',
                          color: '#dc2626',
                          border: '1px solid #fecaca',
                          borderRadius: '8px',
                          fontWeight: '700',
                          fontSize: '0.825rem',
                          cursor: 'pointer',
                        }}
                      >
                        Logout
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-navbar-login"
                onClick={() => setIsAuthModalOpen(true)}
                data-testid="navbar-login-btn"
              >
                Login
              </button>
            )}

            {/* 4. Mobile Hamburger Menu Toggle (hidden on desktop via CSS) */}
            <button
              type="button"
              className="btn-mobile-menu"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              aria-controls="primary-nav-links"
              data-testid="mobile-menu-toggle-btn"
            >
              {isMobileMenuOpen ? '✕' : ''}
            </button>
          </div>
        </header>
      )}

      {/* Offline Sync Confirmation Toast */}
      {syncNotification && (
        <div
          role="status"
          data-testid="offline-sync-toast"
          style={{
            backgroundColor: '#f0fdf4',
            borderBottom: '1px solid #86efac',
            color: '#166534',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '0.875rem',
            fontWeight: '600',
          }}
        >
          <span>✅ {syncNotification.message}</span>
          <button
            type="button"
            onClick={() => setSyncNotification(null)}
            aria-label="Dismiss sync notification"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#166534',
              cursor: 'pointer',
              fontWeight: '800',
              fontSize: '0.9rem',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Global motion system: route progress, scroll reveal, back-to-top */}
      <MotionLayer />

      {/* Main Content */}
      <main className="main-content">
        <div key={location.pathname} className="page-transition">
          <Suspense
            fallback={
              <div style={{ padding: '40px 16px', textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
                Loading…
              </div>
            }
          >
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/farm" element={<FarmerPillarHome />} />
          <Route path="/pillars" element={<FarmerPillarHome />} />
          <Route path="/report" element={<FarmerPage />} />
          <Route path="/farmer" element={<FarmerPage />} />
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/my-issues" element={<MyIssuesPage />} />
          <Route path="/community/problems/:problemId" element={<ComplaintJourneyPage />} />
          <Route path="/issues/:problemId" element={<ComplaintJourneyPage />} />
          <Route path="/plan-my-crop" element={<PlanMyCropPage />} />
  <Route path="/mandi" element={<MandiPage />} />
          <Route path="/officer-login" element={<OfficerLoginPage />} />
          <Route path="/aeo" element={<AeoDashboard />} />
          <Route path="/dashboard" element={<AeoDashboard />} />
        </Routes>
          </Suspense>
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <MainLayout />
    </LanguageProvider>
  );
}
