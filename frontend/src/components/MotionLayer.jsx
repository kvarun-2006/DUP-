import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * MotionLayer — production-grade, dependency-free motion system for DharVani.
 *
 * - Top route progress bar on every navigation
 * - Scroll-to-top on route change
 * - Scroll-reveal (fade + rise, staggered) for cards/sections/table rows,
 *   applied automatically to content rendered inside `.main-content`
 *   (including content that loads asynchronously later)
 * - Navbar elevation on scroll + reading progress line
 * - Floating "back to top" button
 *
 * Fully respects `prefers-reduced-motion` and degrades to a no-op when
 * IntersectionObserver / MutationObserver are unavailable (e.g. jsdom tests).
 */

const REVEAL_SELECTOR = [
  '.card',
  '.detection-item-card',
  '.community-post-card',
  '.problem-cluster-card',
  '.workflow-step-card',
  '.my-issue-card',
  '.step-card',
  '.feature-card',
  '.info-card',
  '.plan-card',
  '.mandi-advisor-card',
  '.mandi-compare-panel',
  '[data-testid="mandi-price-row"]',
].join(',');

const SKIP_ANCESTOR = '[role="dialog"], .modal-overlay, .auth-modal-overlay, .navbar, .leaflet-container, [data-no-reveal], main > section';
const MAX_STAGGER_STEPS = 6;
const STAGGER_MS = 50;

function prefersReducedMotion() {
  try {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export default function MotionLayer() {
  const location = useLocation();
  const [routeLoading, setRouteLoading] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const progressRef = useRef(null);
  const firstRender = useRef(true);

  // 1. Route progress bar + scroll-to-top on navigation
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return undefined;
    }
    try {
      window.scrollTo({ top: 0, behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' });
    } catch {
      window.scrollTo(0, 0);
    }
    setRouteLoading(true);
    const timer = setTimeout(() => setRouteLoading(false), 650);
    return () => clearTimeout(timer);
  }, [location.pathname]);

  // 2. Navbar elevation, reading progress, back-to-top visibility
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const navbar = document.querySelector('.navbar');
        if (navbar) navbar.classList.toggle('is-scrolled', y > 8);
        if (progressRef.current) {
          progressRef.current.style.transform = `scaleX(${Math.min(1, y / max)})`;
        }
        setShowBackToTop(y > 600);
        ticking = false;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [location.pathname]);

  // 3. Scroll-reveal for all content inside .main-content
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.IntersectionObserver === 'undefined' ||
      typeof window.MutationObserver === 'undefined' ||
      prefersReducedMotion()
    ) {
      return undefined;
    }

    const root = document.querySelector('.main-content');
    if (!root) return undefined;

    const revealElement = (el) => {
      el.classList.add('is-revealed');
      io.unobserve(el);
      const delay = parseInt(el.style.getPropertyValue('--reveal-delay'), 10) || 0;
      setTimeout(() => {
        el.classList.remove('reveal-on-scroll', 'is-revealed');
        el.style.removeProperty('--reveal-delay');
      }, 700 + delay);
    };

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting || entry.boundingClientRect.top < window.innerHeight) {
            revealElement(entry.target);
          }
        });
      },
      { threshold: 0, rootMargin: '0px 0px 80px 0px' }
    );

    const tag = (scope) => {
      const nodes = scope.querySelectorAll ? scope.querySelectorAll(REVEAL_SELECTOR) : [];
      const siblingCounters = new Map();
      const foldY = (window.innerHeight || 800) * 1.05;
      nodes.forEach((el) => {
        if (el.dataset.revealBound) return;
        if (el.closest(SKIP_ANCESTOR)) return;
        // Never hide tall containers (> 85% of viewport height)
        const rect = el.getBoundingClientRect();
        if (rect.height > (window.innerHeight || 800) * 0.85) return;
        // Avoid double animation of nested elements while the parent is still animating
        const parentReveal = el.parentElement && el.parentElement.closest('.reveal-on-scroll');
        if (parentReveal) return;

        el.dataset.revealBound = '1';
        // Never set opacity:0 on elements already in/above the initial viewport
        if (rect.top < foldY && rect.bottom > 0) return;

        const parent = el.parentElement;
        const idx = siblingCounters.get(parent) || 0;
        siblingCounters.set(parent, idx + 1);
        el.style.setProperty('--reveal-delay', `${Math.min(idx, MAX_STAGGER_STEPS) * STAGGER_MS}ms`);
        el.classList.add('reveal-on-scroll');
        io.observe(el);
      });
    };

    tag(root);

    // Safety sweep: ensure nothing already scrolled into view stays hidden
    const sweepVisible = () => {
      const hidden = root.querySelectorAll('.reveal-on-scroll:not(.is-revealed)');
      const viewH = window.innerHeight || 800;
      hidden.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < viewH + 100) {
          revealElement(el);
        }
      });
    };
    const safetyTimer = setTimeout(sweepVisible, 600);
    window.addEventListener('scroll', sweepVisible, { passive: true });

    let pending = false;
    const mo = new MutationObserver(() => {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(() => {
        pending = false;
        tag(root);
      });
    });
    mo.observe(root, { childList: true, subtree: true });

    return () => {
      clearTimeout(safetyTimer);
      window.removeEventListener('scroll', sweepVisible);
      mo.disconnect();
      io.disconnect();
      root.querySelectorAll('.reveal-on-scroll').forEach((el) => {
        el.classList.remove('reveal-on-scroll', 'is-revealed');
        el.style.removeProperty('--reveal-delay');
      });
    };
  }, [location.pathname]);

  return (
    <>
      <div className={`route-progress-bar ${routeLoading ? 'is-active' : ''}`} aria-hidden="true" />
      <div className="scroll-progress-line" aria-hidden="true">
        <span ref={progressRef} />
      </div>
      <button
        type="button"
        className={`back-to-top-btn ${showBackToTop ? 'is-visible' : ''}`}
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        aria-label="Back to top"
        title="Back to top"
        tabIndex={showBackToTop ? 0 : -1}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="18 15 12 9 6 15" />
        </svg>
      </button>
    </>
  );
}
