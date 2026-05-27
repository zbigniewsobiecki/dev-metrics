import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { apiFixture } from './fixtures';
import { AUDITED_ROUTES } from './routes';

const apiFetchMock = vi.fn();
vi.mock('../api/client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  apiPatch: (...args: unknown[]) => apiFetchMock(...args),
}));
vi.mock('../api/client.js', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  apiPatch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

/*
 * Perf smoke — render-timing tripwire, NOT a Lighthouse substitute.
 *
 * jsdom's `performance.now()` is sensitive to machine load and CI noise;
 * committing a strict per-route ceiling produces a flaky test. What we CAN
 * catch here is a catastrophic regression (infinite loop, unbounded re-render,
 * accidental massive query fan-out) that would push render times past a
 * generous ceiling (2000ms for a cold mount in jsdom).
 *
 * The real FCP ≤ 1s budget (spec AC #17) is verified manually against a Vite
 * preview build with DevTools Lighthouse — see plan 003/4 acceptance tests.
 */

const CEILING_MS = 2000;

function renderRoute(path: string) {
  apiFetchMock.mockImplementation(async (reqPath: string) => apiFixture(reqPath));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('perf smoke — render completes within a generous ceiling (tripwire only)', () => {
  for (const route of AUDITED_ROUTES) {
    it(`${route.path} mounts within ${CEILING_MS}ms`, async () => {
      const t0 = performance.now();
      const { container, unmount } = renderRoute(route.path);
      await waitFor(() => {
        expect(container.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
      });
      const elapsed = performance.now() - t0;
      expect(elapsed, `Render took ${elapsed.toFixed(0)}ms on ${route.path}`).toBeLessThan(
        CEILING_MS,
      );
      unmount();
    });
  }
});
