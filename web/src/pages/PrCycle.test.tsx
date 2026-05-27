import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PrCycle from './PrCycle.js';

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

// Duration distribution — p50 ≈ 5 hours, p95 ≈ 1.33 hours
const ltDist = {
  n: 20,
  min: 9360, // 2.6h
  p50: 18000, // 5.0 hours
  p75: 864_000, // 10 days
  p85: 1_590_000, // 18.4 days
  p95: 2_220_000,
  max: 2_220_480,
};

const countDist = {
  n: 20,
  min: 0,
  p50: 3,
  p75: 4,
  p85: 5,
  p95: 6,
  max: 6,
};

describe('PR Cycle page — reframed hero', () => {
  function mockAll(overrides: Record<string, unknown> = {}) {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pr-cycle') {
        return {
          data: {
            coding: ltDist,
            pickup: ltDist,
            review: ltDist,
            merge: ltDist,
            n: 20,
            nullBreakdown: { noCommits: 0, noReview: 1, noApproval: 1 },
            ...overrides,
          },
          meta: {
            coding: { metric: 'pr_cycle_coding', sampleN: 20, space: ['E'], chaossId: 'change-request-review-duration' },
            pickup: { metric: 'pr_cycle_pickup', sampleN: 20, space: ['E', 'C'], chaossId: 'change-request-review-duration' },
            review: { metric: 'pr_cycle_review', sampleN: 20, space: ['E', 'C'] },
            merge: { metric: 'pr_cycle_merge', sampleN: 20, space: ['E'] },
          },
        };
      }
      if (path === '/api/metrics/force-push') {
        return {
          data: { dist: countDist, n: 20 },
          meta: { forcePush: { metric: 'pr_force_push_count', sampleN: 20, space: ['E'] } },
        };
      }
      return { data: { series: [] } };
    });
  }

  it('Coding hero shows p50 duration + "first commit → PR opened" framing', async () => {
    mockAll();
    wrap(<PrCycle />);
    await waitFor(() => expect(screen.getByText(/^Coding$/)).toBeInTheDocument());
    // p50 = 18000s = 5.0 hours
    expect(screen.getAllByText('5.0 hours').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/first commit → PR opened/i)).toBeInTheDocument();
  });

  it('Pickup / Review / Merge heroes render their phase framings', async () => {
    mockAll();
    wrap(<PrCycle />);
    await waitFor(() => expect(screen.getByText(/^Pickup$/)).toBeInTheDocument());
    expect(screen.getByText(/PR opened → first review/i)).toBeInTheDocument();
    expect(screen.getByText(/first review → approval/i)).toBeInTheDocument();
    expect(screen.getByText(/approval → merge/i)).toBeInTheDocument();
  });

  it('Force-Push hero shows p50 count + "force-pushes per PR" framing', async () => {
    mockAll();
    wrap(<PrCycle />);
    await waitFor(() => expect(screen.getByText('Force-Push Count')).toBeInTheDocument());
    // p50 = 3 → hero "3". Scope to the card's .hero-number since boxplot ticks also show "3".
    const fpCard = screen
      .getByText('Force-Push Count')
      .closest('.metric-card') as HTMLElement | null;
    expect(fpCard).not.toBeNull();
    const hero = fpCard?.querySelector('.hero-number');
    expect(hero?.textContent).toBe('3');
    expect(screen.getByText(/force-pushes per PR/i)).toBeInTheDocument();
  });

  it('Boxplots are always visible on each card (no collapsed expander)', async () => {
    mockAll();
    wrap(<PrCycle />);
    await waitFor(() => expect(screen.getByText(/^Coding$/)).toBeInTheDocument());
    expect(document.querySelectorAll('.metric-card .boxplot').length).toBeGreaterThanOrEqual(5);
    expect(document.querySelector('details')).toBeNull();
  });

  it('n-badge is no longer rendered per-card (sample size inlined)', async () => {
    mockAll();
    wrap(<PrCycle />);
    await waitFor(() => expect(screen.getByText(/^Coding$/)).toBeInTheDocument());
    // All DORA-style PrCycle cards inline the sample; no NBadge inside any metric-card header.
    expect(document.querySelectorAll('.metric-card [data-testid="n-badge"]').length).toBe(0);
  });

  it('SPACE badges and CHAOSS tags still render (not hidden by sampleInlined)', async () => {
    mockAll();
    wrap(<PrCycle />);
    await waitFor(() => {
      expect(document.querySelectorAll('[data-testid="space-badges"]').length).toBeGreaterThanOrEqual(4);
    });
    expect(screen.getAllByText(/CHAOSS: change-request-review-duration/).length).toBeGreaterThanOrEqual(1);
  });
});

describe('PR Cycle page — instant p50 framing', () => {
  it('review hero shows "Instant" and an explanatory hint when p50 is 0', async () => {
    const instantReview = { ...ltDist, p50: 0, min: 0 };
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pr-cycle') {
        return {
          data: {
            coding: ltDist,
            pickup: ltDist,
            review: instantReview,
            merge: ltDist,
            n: 19,
            nullBreakdown: { noCommits: 0, noReview: 0, noApproval: 0 },
          },
          meta: {
            coding: { metric: 'pr_cycle_coding', sampleN: 19 },
            pickup: { metric: 'pr_cycle_pickup', sampleN: 19 },
            review: { metric: 'pr_cycle_review', sampleN: 19 },
            merge: { metric: 'pr_cycle_merge', sampleN: 19 },
          },
        };
      }
      if (path === '/api/metrics/force-push') {
        return { data: { dist: countDist, n: 19 }, meta: {} };
      }
      return { data: { series: [] } };
    });
    wrap(<PrCycle />);
    await waitFor(() => expect(screen.getByText(/^Review$/)).toBeInTheDocument());
    const reviewCard = screen.getByText(/^Review$/).closest('.metric-card') as HTMLElement;
    expect(reviewCard.querySelector('.hero-number')?.textContent).toBe('Instant');
    // Explanatory hint specific to Review phase.
    expect(reviewCard.textContent).toMatch(/first review was the approval/i);
  });
});

describe('PR Cycle page — existing behaviour', () => {
  it('renders EmptyState with docs link when n=0', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/pr-cycle') {
        return {
          data: {
            coding: { ...ltDist, n: 0 },
            pickup: { ...ltDist, n: 0 },
            review: { ...ltDist, n: 0 },
            merge: { ...ltDist, n: 0 },
            n: 0,
            nullBreakdown: { noCommits: 0, noReview: 0, noApproval: 0 },
          },
          meta: {},
        };
      }
      return {};
    });
    wrap(<PrCycle />);
    await waitFor(() => {
      expect(screen.getByText(/No merged PRs in scope/i)).toBeInTheDocument();
    });
    expect(document.querySelector('.empty-state')).not.toBeNull();
  });
});
