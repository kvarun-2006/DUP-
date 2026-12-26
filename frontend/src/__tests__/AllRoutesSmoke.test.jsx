import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';

describe('All Routes Smoke Test (no blank pages)', () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        incidents: [],
        posts: [],
        clusters: [],
        alerts: [],
        summary: '',
      }),
    });
  });

  const routes = [
    '/',
    '/farm',
    '/my-issues',
    '/community',
    '/plan-my-crop',
    '/report',
    '/officer-login',
    '/aeo',
  ];

  it.each(routes)('renders non-empty visible content on route %s', async (route) => {
    const { container } = render(
      <MemoryRouter initialEntries={[route]}>
        <App />
      </MemoryRouter>
    );

    await waitFor(() => {
      const mainEl = container.querySelector('.main-content');
      expect(mainEl).not.toBeNull();
      expect(mainEl.textContent.trim().length).toBeGreaterThan(20);
    });
  });
});
