import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReviewHealth from './ReviewHealth.js';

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

const dist = (n: number) => ({
  n,
  min: 0,
  p50: 1,
  p75: 2,
  p85: 3,
  p95: 5,
  max: 8,
});

describe('Review Health page — review iterations panel', () => {
  it('renders Review Iterations Boxplot with NBadge + SpaceBadge + TrendSparkline', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/review-health') {
        return {
          data: {
            coverage: { value: 0.8, reviewed: 12, total: 15 },
            depthComments: dist(15),
            depthReviewers: dist(15),
            requestedChangesRate: { value: 0.4, prs_with_changes: 6, total: 15 },
          },
          meta: {
            coverage: { space: ['C', 'E'] },
            depthComments: { space: ['C', 'E'] },
            depthReviewers: { space: ['C'] },
            requestedChanges: { space: ['C'] },
          },
        };
      }
      if (path === '/api/metrics/review-iterations') {
        return {
          data: { dist: dist(12), n: 12 },
          meta: { iterations: { metric: 'pr_review_iterations', sampleN: 12, space: ['C', 'E'] } },
        };
      }
      return { data: { series: [{ weekStart: '2026-01-01T00:00:00.000Z', value: 1 }] } };
    });
    wrap(<ReviewHealth />);
    await waitFor(() => {
      expect(screen.getByText(/Review Iterations/)).toBeInTheDocument();
    });
    // The card shows an n-badge, a SPACE badge, and a sparkline.
    const card = screen.getByText(/Review Iterations/).closest('.metric-card');
    expect(card?.querySelector('[data-testid="n-badge"]')).not.toBeNull();
    expect(card?.querySelector('[data-testid="space-badges"]')).not.toBeNull();
    await waitFor(() => {
      expect(card?.querySelector('[data-testid="sparkline-point"]')).not.toBeNull();
    });
  });
});
