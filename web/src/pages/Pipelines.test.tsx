import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Pipelines from './Pipelines.js';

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
    counts: { success: 145, failure: 65, cancelled: 8, other: 0, total: 218 },
    passRate: 145 / 218,
    duration: { n: 218, min: 30, p50: 180, p75: 300, p85: 450, p95: 900, max: 1800 },
    flakyShas: [
      { sha: 'flaky1', repo: 'a/b', conclusions: ['success', 'failure'], runIds: [10, 11] },
    ],
    n: 218,
    prereq: { ok: true },
  },
  meta: {
    passRate: { metric: 'ci_pass_rate', sampleN: 218, space: ['P', 'E'] },
    duration: { metric: 'ci_duration', sampleN: 218, space: ['E'] },
    flakyShas: { metric: 'ci_flaky_shas', sampleN: 1, space: ['P', 'E'] },
  },
};

describe('Pipelines page', () => {
  it('renders pass / failure / cancelled counts', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pipelines') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Pipelines />);
    await waitFor(() => {
      // Counts are rendered inline in the "subtle" breakdown line.
      const body = document.body.textContent ?? '';
      expect(body).toContain('145 success');
      expect(body).toContain('65 failure');
      expect(body).toContain('8 cancelled');
    });
  });

  it('renders Boxplot for duration distribution', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pipelines') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Pipelines />);
    await waitFor(() => {
      expect(document.querySelector('.boxplot')).toBeInTheDocument();
    });
  });

  it('renders flaky-SHA list with drill-through links', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pipelines') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Pipelines />);
    await waitFor(() => {
      const flakyRow = screen.getByText(/flaky1/i);
      expect(flakyRow).toBeInTheDocument();
    });
    // SHA links to a GitHub commit URL (drill-through).
    const link = document.querySelector('a[href*="flaky1"]');
    expect(link).not.toBeNull();
  });

  it('renders EmptyState when total = 0', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pipelines') {
        return {
          data: {
            counts: { success: 0, failure: 0, cancelled: 0, other: 0, total: 0 },
            passRate: null,
            duration: { n: 0, min: null, p50: null, p75: null, p85: null, p95: null, max: null },
            flakyShas: [],
            n: 0,
            prereq: { ok: true },
          },
          meta: { passRate: {}, duration: {}, flakyShas: {} },
        };
      }
      return {};
    });
    wrap(<Pipelines />);
    await waitFor(() => {
      expect(screen.getByText(/No workflow runs in scope/i)).toBeInTheDocument();
    });
    expect(document.querySelector('.empty-state')).not.toBeNull();
  });

  it('renders TrendSparkline for ci_pass_rate', async () => {
    apiFetchMock.mockImplementation(async (path: string, query?: Record<string, unknown>) => {
      if (path === '/api/metrics/pipelines') return sampleResp;
      if (path === '/api/metrics/trend' && query?.metric === 'ci_pass_rate') {
        return {
          data: {
            series: [
              { weekStart: '2026-03-01T00:00:00.000Z', value: 0.8 },
              { weekStart: '2026-03-08T00:00:00.000Z', value: 0.75 },
            ],
          },
        };
      }
      return { data: { series: [] } };
    });
    wrap(<Pipelines />);
    await waitFor(() => {
      expect(document.querySelectorAll('[data-testid="sparkline-point"]').length).toBeGreaterThan(0);
    });
  });

  it('renders SPACE badges for pipeline metric cards', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pipelines') return sampleResp;
      return { data: { series: [] } };
    });
    wrap(<Pipelines />);
    await waitFor(() => {
      expect(document.querySelectorAll('[data-testid="space-badges"]').length).toBeGreaterThanOrEqual(1);
    });
  });
});
