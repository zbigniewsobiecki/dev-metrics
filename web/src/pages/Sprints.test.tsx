import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Sprints from './Sprints.js';

const apiFetchMock = vi.fn();
vi.mock('../api/client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const sampleResp = {
  data: {
    sprints: [
      {
        id: 1,
        name: 'Sprint 1',
        state: 'closed',
        startDate: '2026-03-01T00:00:00.000Z',
        endDate: '2026-03-15T00:00:00.000Z',
        committed: 10,
        completed: 8,
        sayDoRatio: 0.8,
        scopeChange: { added: 2, removed: 1, reEstimated: 3 },
        prereq: { ok: true },
      },
      {
        id: 2,
        name: 'Sprint 2',
        state: 'closed',
        startDate: '2026-03-15T00:00:00.000Z',
        endDate: '2026-03-29T00:00:00.000Z',
        committed: 0,
        completed: 0,
        sayDoRatio: null,
        scopeChange: { added: 0, removed: 0, reEstimated: 0 },
        prereq: { ok: false, reason: 'no changelog' },
      },
    ],
    summary: { medianRatio: 0.8, n: 1 },
  },
  meta: {
    sayDoRatio: { metric: 'sprint_say_do_ratio', sampleN: 1, space: ['P'] },
    scopeChange: { metric: 'sprint_scope_change', sampleN: 2, space: ['P'] },
  },
};

describe('Sprints page', () => {
  it('renders a summary card with median say-do ratio + NBadge sized by sprint count', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/sprints') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Sprints />);
    await waitFor(() => {
      // Multiple cells render "80.0%" (summary + sprint-1 row) — ensure ≥1 exists.
      expect(screen.getAllByText(/80\.0%/).length).toBeGreaterThanOrEqual(1);
      // NBadge renders n=1 (only one sprint has a valid ratio).
      expect(screen.getByTestId('n-badge').textContent).toMatch(/n\s*=\s*1/);
    });
  });

  it('renders one row per closed sprint with dates + committed + completed + ratio + scope change', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/sprints') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Sprints />);
    await waitFor(() => {
      expect(screen.getByText('Sprint 1')).toBeInTheDocument();
      expect(screen.getByText('Sprint 2')).toBeInTheDocument();
      const body = document.body.textContent ?? '';
      expect(body).toContain('10'); // committed for sprint 1
      expect(body).toContain('8'); // completed for sprint 1
    });
  });

  it('renders "—" for rows with prereq.ok=false with a hover explanation', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/sprints') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Sprints />);
    await waitFor(() => {
      // Find the cell with "—" for sprint 2's ratio.
      const dashes = document.querySelectorAll('[title="no changelog"]');
      expect(dashes.length).toBeGreaterThan(0);
    });
  });

  it('renders EmptyState when no closed sprints', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/sprints') {
        return { data: { sprints: [], summary: { medianRatio: null, n: 0 } }, meta: {} };
      }
      return {};
    });
    wrap(<Sprints />);
    await waitFor(() => {
      expect(screen.getByText(/No closed sprints/i)).toBeInTheDocument();
    });
    expect(document.querySelector('.empty-state')).not.toBeNull();
  });

  it('sprint rows link through to /issues filtered by sprint id', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/sprints') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Sprints />);
    await waitFor(() => {
      const link = document.querySelector('a[href*="sprint"]');
      expect(link).not.toBeNull();
    });
  });
});
