import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Overview from './Overview.js';

const apiFetchMock = vi.fn();
vi.mock('../api/client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function wrap(ui: ReactNode, initialUrl = '/?from=2026-03-21&to=2026-04-18') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const dist = (n: number) => ({
  n,
  min: 60,
  p50: 600,
  p75: 1200,
  p85: 2100,
  p95: 4800,
  max: 7200,
});

// LT p50 = 1,373,820s ≈ 15.9 days
const ltDist = {
  n: 17,
  min: 61887,
  p50: 1373820,
  p75: 2634325,
  p85: 3008781,
  p95: 3411764,
  max: 3613255,
};

describe('Overview page — reframed DORA hero', () => {
  function mockDora(overrides: Record<string, unknown> = {}) {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/dora') {
        return {
          data: {
            perRepo: [],
            aggregate: {
              df: { totalDeploys: 17 },
              lt: ltDist,
              cfr: { value: 0, failures: 0, total: 17 },
              mttr: dist(0),
              ...overrides,
            },
          },
          meta: {
            df: { metric: 'dora_df', sampleN: 17, space: ['P', 'E'], proxy: 'default-branch-merges' },
            lt: { metric: 'dora_lt', sampleN: 17, space: ['E'], proxy: 'default-branch-merges' },
            cfr: { metric: 'dora_cfr', sampleN: 17, space: ['P'], proxy: 'default-branch-merges' },
            mttr: { metric: 'dora_mttr', sampleN: 0, space: ['E'], proxy: 'default-branch-merges' },
          },
        };
      }
      return { data: { series: [] } };
    });
  }

  it('Deployment Frequency surfaces rate (per day) + absolute subtext, not just count-in-window', async () => {
    mockDora();
    wrap(<Overview />);
    await waitFor(() => expect(screen.getByText(/deployment frequency/i)).toBeInTheDocument());
    // 17 deploys / 28 days = 0.607 → "0.6"
    expect(screen.getByText('0.6')).toBeInTheDocument();
    expect(screen.getByText('deploys / day')).toBeInTheDocument();
    expect(screen.getByText(/17 deploys in 28 days/i)).toBeInTheDocument();
    // Old "deploys in window" label is gone.
    expect(screen.queryByText(/deploys in window/i)).toBeNull();
  });

  it('Lead Time hero shows p50 duration with "first commit → production" framing', async () => {
    mockDora();
    wrap(<Overview />);
    await waitFor(() => expect(screen.getByText(/lead time for changes/i)).toBeInTheDocument());
    // p50 ≈ 15.9 days
    expect(screen.getByText('15.9 days')).toBeInTheDocument();
    expect(screen.getByText(/first commit .* production/i)).toBeInTheDocument();
  });

  it('Lead Time boxplot is always visible (no collapsed expander)', async () => {
    mockDora();
    wrap(<Overview />);
    await waitFor(() => expect(document.querySelector('.boxplot')).not.toBeNull());
    // No <details>/<summary> wrapping the distribution.
    expect(document.querySelector('details')).toBeNull();
  });

  it('Change Failure Rate surfaces percent + prose', async () => {
    mockDora();
    wrap(<Overview />);
    await waitFor(() => expect(screen.getByText(/change failure rate/i)).toBeInTheDocument());
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByText(/of deploys failed/i)).toBeInTheDocument();
    expect(screen.getByText(/0 failures in 17 deploys/i)).toBeInTheDocument();
  });

  it('MTTR renders "No incidents" when n = 0 instead of the raw boxplot-empty marker', async () => {
    mockDora();
    wrap(<Overview />);
    await waitFor(() => expect(screen.getByText(/mean time to restore/i)).toBeInTheDocument());
    expect(screen.getByText(/no incidents/i)).toBeInTheDocument();
    expect(screen.queryByText(/n = 0 \(no samples in scope\)/i)).toBeNull();
  });

  it('drops the sampleN NBadge on DORA cards (info is inlined in prose)', async () => {
    mockDora();
    wrap(<Overview />);
    await waitFor(() => expect(screen.getByText(/deployment frequency/i)).toBeInTheDocument());
    // NBadge renders as .n-badge (see web/src/components/NBadge.tsx).
    expect(document.querySelector('.metric-card .n-badge')).toBeNull();
  });
});

describe('Overview page — existing behaviour', () => {
  it('per-repo rows link to a filtered /pr-cycle drill-through', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/dora') {
        return {
          data: {
            perRepo: [
              {
                repo: 'a/b',
                source: 'deployments-api',
                df: { totalDeploys: 3 },
                lt: dist(3),
                cfr: { value: 0, failures: 0, total: 3 },
                mttr: dist(0),
                prereq: { ok: true },
              },
            ],
            aggregate: {
              df: { totalDeploys: 3 },
              lt: dist(3),
              cfr: { value: 0, failures: 0, total: 3 },
              mttr: dist(0),
            },
          },
          meta: { df: {}, lt: {}, cfr: {}, mttr: {} },
        };
      }
      return { data: { series: [] } };
    });
    wrap(<Overview />);
    await waitFor(() => {
      const link = document.querySelector('a[href*="/pr-cycle"][href*="repos=a%2Fb"]');
      expect(link).not.toBeNull();
    });
  });

  it('renders EmptyState when totalDeploys = 0', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/dora') {
        return {
          data: {
            perRepo: [],
            aggregate: {
              df: { totalDeploys: 0 },
              lt: dist(0),
              cfr: { value: null, failures: 0, total: 0 },
              mttr: dist(0),
            },
          },
          meta: { df: {}, lt: {}, cfr: {}, mttr: {} },
        };
      }
      return {};
    });
    wrap(<Overview />);
    await waitFor(() => {
      expect(screen.getByText(/No deploy events in scope/i)).toBeInTheDocument();
    });
  });
});
