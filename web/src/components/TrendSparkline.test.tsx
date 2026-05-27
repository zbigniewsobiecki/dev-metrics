import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TrendSparkline from './TrendSparkline.js';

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

const sampleSeries = [
  { weekStart: '2026-01-01T00:00:00.000Z', value: 100 },
  { weekStart: '2026-01-08T00:00:00.000Z', value: 200 },
  { weekStart: '2026-01-15T00:00:00.000Z', value: 150 },
];

describe('TrendSparkline', () => {
  it('renders a sparkline with one circle per data point', async () => {
    apiFetchMock.mockResolvedValue({ data: { series: sampleSeries } });
    wrap(
      <TrendSparkline metricId="pr_cycle_pickup" weeks={3} percentile="p50" unit="seconds" />,
    );
    await waitFor(() => {
      const points = document.querySelectorAll('[data-testid="sparkline-point"]');
      expect(points.length).toBe(3);
    });
  });

  it('null values render as gaps (no circle for null point)', async () => {
    apiFetchMock.mockResolvedValue({
      data: {
        series: [
          { weekStart: '2026-01-01T00:00:00.000Z', value: 100 },
          { weekStart: '2026-01-08T00:00:00.000Z', value: null },
          { weekStart: '2026-01-15T00:00:00.000Z', value: 150 },
        ],
      },
    });
    wrap(<TrendSparkline metricId="pr_cycle_pickup" weeks={3} percentile="p50" unit="seconds" />);
    await waitFor(() => {
      const points = document.querySelectorAll('[data-testid="sparkline-point"]');
      expect(points.length).toBe(2);
    });
  });

  it('passes metric id, weeks, and percentile to the trend endpoint', async () => {
    apiFetchMock.mockResolvedValue({ data: { series: sampleSeries } });
    wrap(<TrendSparkline metricId="dora_lt" weeks={12} percentile="p85" unit="seconds" />);
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalled();
    });
    const [path, query] = apiFetchMock.mock.calls[0] ?? [];
    expect(path).toBe('/api/metrics/trend');
    expect(query).toMatchObject({ metric: 'dora_lt', weeks: 12, percentile: 'p85' });
  });

  it('renders an empty marker when series has no defined values', async () => {
    apiFetchMock.mockResolvedValue({
      data: {
        series: [
          { weekStart: '2026-01-01T00:00:00.000Z', value: null },
          { weekStart: '2026-01-08T00:00:00.000Z', value: null },
        ],
      },
    });
    wrap(<TrendSparkline metricId="pr_cycle_pickup" weeks={2} percentile="p50" unit="seconds" />);
    await waitFor(() => {
      expect(screen.getByTestId('sparkline-empty')).toBeInTheDocument();
    });
  });
});
