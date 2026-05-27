import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const STORAGE_KEY = 'dev-metrics-theme';

describe('cross-theme audit — every route renders under both light and dark', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
  });
  afterEach(() => {
    apiFetchMock.mockReset();
    localStorage.removeItem(STORAGE_KEY);
    document.documentElement.removeAttribute('data-theme');
  });

  for (const theme of ['light', 'dark'] as const) {
    describe(theme, () => {
      beforeEach(() => {
        localStorage.setItem(STORAGE_KEY, theme);
      });
      for (const route of AUDITED_ROUTES) {
        it(`${route.path} (${route.label}) renders without error under ${theme}`, async () => {
          const { container } = renderRoute(route.path);
          await waitFor(() => {
            expect(container.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
          });
          // ThemeProvider must have applied the theme attribute.
          expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
          // Output has non-zero content.
          expect(container.textContent?.length ?? 0).toBeGreaterThan(0);
        });
      }
    });
  }
});
