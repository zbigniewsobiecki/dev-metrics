import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MetricCard from './MetricCard.js';

const apiFetchMock = vi.fn();
vi.mock('../api/client.js', () => ({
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

describe('MetricCard', () => {
  it('renders the title and the children', () => {
    wrap(
      <MetricCard title="Pickup Time">
        <div>body content</div>
      </MetricCard>,
    );
    expect(screen.getByText('Pickup Time')).toBeInTheDocument();
    expect(screen.getByText('body content')).toBeInTheDocument();
  });

  it('renders NBadge when meta.sampleN is provided', () => {
    wrap(
      <MetricCard title="X" meta={{ sampleN: 47 }}>
        <div>body</div>
      </MetricCard>,
    );
    expect(screen.getByTestId('n-badge').textContent).toMatch(/n\s*=\s*47/);
  });

  it('renders SpaceBadge when meta.space is provided', () => {
    wrap(
      <MetricCard title="X" meta={{ space: ['E', 'C'] }}>
        <div>body</div>
      </MetricCard>,
    );
    expect(screen.getByTestId('space-badges').textContent).toContain('E');
    expect(screen.getByTestId('space-badges').textContent).toContain('C');
  });

  it('renders TrendSparkline when trendMetricId is supplied', async () => {
    apiFetchMock.mockResolvedValue({
      data: {
        series: [
          { weekStart: '2026-01-01T00:00:00.000Z', value: 100 },
          { weekStart: '2026-01-08T00:00:00.000Z', value: 200 },
        ],
      },
    });
    wrap(
      <MetricCard title="X" meta={{ space: ['E'] }} trendMetricId="pr_cycle_pickup" trendUnit="seconds">
        <div>body</div>
      </MetricCard>,
    );
    await waitFor(() => {
      expect(document.querySelectorAll('[data-testid="sparkline-point"]').length).toBeGreaterThan(0);
    });
  });

  it('renders prereq warning instead of body when prereq.ok=false', () => {
    wrap(
      <MetricCard title="X" meta={{ prereq: { ok: false, reason: 'no deploy events' } }}>
        <div>body</div>
      </MetricCard>,
    );
    expect(screen.getByText(/Not computable/i)).toBeInTheDocument();
    expect(screen.getByText(/no deploy events/i)).toBeInTheDocument();
    expect(screen.queryByText('body')).toBeNull();
  });

  it('adds a data-severity="bad" accent attribute when n < 30', () => {
    const { container } = wrap(
      <MetricCard title="X" meta={{ sampleN: 5 }}>
        <div>body</div>
      </MetricCard>,
    );
    const card = container.querySelector('.metric-card');
    expect(card?.getAttribute('data-severity')).toBe('bad');
  });

  it('adds a data-severity="warn" accent when 30 ≤ n < 100', () => {
    const { container } = wrap(
      <MetricCard title="X" meta={{ sampleN: 47 }}>
        <div>body</div>
      </MetricCard>,
    );
    expect(container.querySelector('.metric-card')?.getAttribute('data-severity')).toBe('warn');
  });

  it('adds a data-severity="good" accent when n ≥ 100', () => {
    const { container } = wrap(
      <MetricCard title="X" meta={{ sampleN: 250 }}>
        <div>body</div>
      </MetricCard>,
    );
    expect(container.querySelector('.metric-card')?.getAttribute('data-severity')).toBe('good');
  });

  it('omits the data-severity attribute when no sampleN is provided', () => {
    const { container } = wrap(
      <MetricCard title="X">
        <div>body</div>
      </MetricCard>,
    );
    expect(container.querySelector('.metric-card')?.getAttribute('data-severity')).toBeNull();
  });

  describe('formula', () => {
    it('does not render the formula as an inline block taking layout space', () => {
      wrap(
        <MetricCard title="X" meta={{ formula: 'count(deploy_events) / interval' }}>
          <div>body</div>
        </MetricCard>,
      );
      // The old <pre class="formula"> must be gone — formula lives in a tooltip now.
      expect(document.querySelector('pre.formula')).toBeNull();
    });

    it('exposes the formula via a tooltip affordance (title attribute)', () => {
      wrap(
        <MetricCard title="X" meta={{ formula: 'count(deploy_events) / interval' }}>
          <div>body</div>
        </MetricCard>,
      );
      const affordance = document.querySelector('[data-testid="formula-tooltip"]');
      expect(affordance).not.toBeNull();
      expect(affordance?.getAttribute('title')).toBe('count(deploy_events) / interval');
      // Must be focusable for keyboard users who can't hover.
      expect(affordance?.getAttribute('tabindex')).toBe('0');
    });

    it('does not render the formula affordance when meta.formula is absent', () => {
      wrap(
        <MetricCard title="X" meta={{ definition: 'just a definition' }}>
          <div>body</div>
        </MetricCard>,
      );
      expect(document.querySelector('[data-testid="formula-tooltip"]')).toBeNull();
    });
  });
});
