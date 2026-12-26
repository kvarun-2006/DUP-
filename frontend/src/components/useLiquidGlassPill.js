import { useEffect, useState } from 'react';

/**
 * Tracks the position and width of the active tab button inside a container ref
 * so a Liquid Glass sliding pill indicator can glide smoothly between tabs.
 */
export function useLiquidGlassPill(containerRef, activeSelector, deps = []) {
  const [pill, setPill] = useState({ left: 0, width: 0, visible: false });

  useEffect(() => {
    const update = () => {
      const container = containerRef.current;
      if (!container) {
        setPill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const activeEl = container.querySelector(activeSelector);
      if (!activeEl) {
        setPill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      setPill({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        visible: true,
      });
    };

    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener('resize', update);

    const container = containerRef.current;
    let ro = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(container);
    }

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      if (ro) ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, activeSelector, ...deps]);

  return pill;
}
