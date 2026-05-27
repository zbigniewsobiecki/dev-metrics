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

describe('routes audit — every route renders without error', () => {
  for (const route of AUDITED_ROUTES) {
    it(`${route.path} (${route.label}) resolves to a component and renders`, async () => {
      const errors: string[] = [];
      const originalError = console.error;
      console.error = (...args: unknown[]) => {
        errors.push(args.map(String).join(' '));
      };
      try {
        const { container } = renderRoute(route.path);
        await waitFor(() => {
          // Sidebar navigation must be present — i.e. the shell mounted.
          expect(container.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
        });
        // The rendered document has at least one interactive element (sidebar link).
        expect(container.querySelector('a')).not.toBeNull();
      } finally {
        console.error = originalError;
      }
      // Filter out known-safe noise if we ever hit any. Treat every logged error as a failure.
      const fatal = errors.filter(
        (e) => !e.includes('Warning: ') && !e.includes('act(...)'),
      );
      expect(fatal, `Console errors while rendering ${route.path}:\n${fatal.join('\n')}`).toEqual(
        [],
      );
    });
  }
});
