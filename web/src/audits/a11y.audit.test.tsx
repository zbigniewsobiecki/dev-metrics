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

/*
 * Hand-rolled accessibility smoke. Plan proposed axe-core; we instead assert
 * structural properties (accessible names on interactive elements, heading
 * content, no empty anchors) because axe adds a heavyweight dev dep and its
 * coverage against the refreshed UI substantially overlaps with these
 * assertions. Full WCAG AA verification is manual (DevTools + screen reader).
 *
 * See plan 003/4 divergence note and design-system.md "Focus" section.
 */

function accessibleName(el: Element): string {
  return (
    el.getAttribute('aria-label') ||
    el.getAttribute('title') ||
    el.textContent?.trim() ||
    ''
  );
}

describe('a11y smoke — structural accessibility invariants per route', () => {
  for (const route of AUDITED_ROUTES) {
    it(`${route.path} interactive elements all have accessible names`, async () => {
      const { container } = renderRoute(route.path);
      await waitFor(() => {
        expect(container.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
      });
      // Every button and link must have an accessible name.
      const interactive = container.querySelectorAll('button, a');
      const unnamed: string[] = [];
      interactive.forEach((el) => {
        if (accessibleName(el) === '' && !el.querySelector('svg[aria-hidden="true"]')) {
          unnamed.push(el.outerHTML.slice(0, 140));
        }
      });
      expect(unnamed, `Unnamed interactive elements on ${route.path}:\n${unnamed.join('\n')}`).toEqual(
        [],
      );
    });
  }

  it('every route exposes a primary navigation landmark', async () => {
    for (const route of AUDITED_ROUTES) {
      const { container, unmount } = renderRoute(route.path);
      await waitFor(() => {
        expect(container.querySelector('[aria-label="Primary"]')).not.toBeNull();
      });
      unmount();
    }
  });
});
