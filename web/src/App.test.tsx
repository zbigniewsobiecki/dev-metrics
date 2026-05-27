import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.js';

const apiFetchMock = vi.fn();
vi.mock('./api/client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
vi.mock('./api/client.js', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function renderApp(initial = '/') {
  apiFetchMock.mockImplementation(async (path: string) => {
    if (path === '/api/health') return { ok: true, ready: true };
    if (path === '/api/scope-summary') {
      return {
        data: {
          prs: 47,
          issues: 2446,
          workflowRuns: 218,
          repos: 2,
          jiraProjects: 1,
          from: '2026-04-01T00:00:00Z',
          to: '2026-04-18T23:59:59Z',
        },
      };
    }
    if (path === '/api/scope/options') {
      return { data: { repos: ['a/b'], jiraProjects: ['P1'] } };
    }
    return { data: {} };
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('App shell', () => {
  it('renders the Sidebar at the root', async () => {
    renderApp();
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument();
    });
  });

  it('renders FilterBar before ScopeChipRow in the DOM', async () => {
    renderApp();
    await waitFor(() => {
      expect(screen.getByTestId('scope-chip-row')).toBeInTheDocument();
    });
    const filterBar = document.querySelector('.filter-bar');
    const chipRow = screen.getByTestId('scope-chip-row');
    expect(filterBar).not.toBeNull();
    // chipRow appears after filterBar in the DOM order.
    expect(
      filterBar && filterBar.compareDocumentPosition(chipRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('no longer renders the legacy horizontal .nav list', async () => {
    renderApp();
    await waitFor(() =>
      expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument(),
    );
    expect(document.querySelector('nav.nav')).toBeNull();
  });

  it('no longer renders ScopeSummaryHeader', async () => {
    renderApp();
    await waitFor(() =>
      expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument(),
    );
    expect(document.querySelector('.scope-summary')).toBeNull();
  });

  it('header renders the ThemeToggle button', async () => {
    renderApp();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /theme/i })).toBeInTheDocument();
    });
  });

  it('BrandMark now lives in the sidebar, not the main header', async () => {
    renderApp();
    await waitFor(() =>
      expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument(),
    );
    // Brand is inside the sidebar.
    expect(document.querySelector('.sidebar .sidebar__brand svg[role="img"]')).not.toBeNull();
    // And is NOT in the main app-header (the .brand class is gone).
    expect(document.querySelector('header.app-header .brand')).toBeNull();
  });

  it('FilterBar renders inside the app-header', async () => {
    renderApp();
    await waitFor(() =>
      expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument(),
    );
    expect(document.querySelector('header.app-header .filter-bar')).not.toBeNull();
  });

  it('Sidebar links scale to all 11 existing routes', async () => {
    renderApp();
    await waitFor(() =>
      expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument(),
    );
    for (const name of [
      /overview/i,
      /pr cycle/i,
      /flow/i,
      /review health/i,
      /quality/i,
      /outliers/i,
      /bottlenecks/i,
      /hotspots/i,
      /pipelines/i,
      /sprints/i,
      /identity/i,
    ]) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
  });
});
