import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChartTooltip } from './ChartTooltip';

describe('ChartTooltip', () => {
  it('returns null when not active', () => {
    const { container } = render(
      <ChartTooltip active={false} payload={[]} label="anything" unit="count" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('returns null when payload is empty or missing', () => {
    const { container } = render(<ChartTooltip active payload={[]} label="anything" unit="count" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the label + one row per payload entry', () => {
    const { getByText } = render(
      <ChartTooltip
        active
        label="week 14"
        unit="count"
        payload={[
          { name: 'Throughput', value: 12, color: '#111' },
          { name: 'WIP', value: 5, color: '#222' },
        ]}
      />,
    );
    expect(getByText('week 14')).toBeInTheDocument();
    expect(getByText('Throughput')).toBeInTheDocument();
    expect(getByText('WIP')).toBeInTheDocument();
  });

  it('formats values via the adaptive unit formatter', () => {
    const { getByText } = render(
      <ChartTooltip
        active
        label="week 14"
        unit="seconds"
        payload={[{ name: 'Lead Time', value: 3600, color: '#111' }]}
      />,
    );
    // 3600 seconds → "1.0h" under the formatDuration algorithm.
    expect(getByText(/1\.0h/)).toBeInTheDocument();
  });

  it('renders a sample-size line when showN is true and n is provided', () => {
    const { getByText } = render(
      <ChartTooltip
        active
        label="week 14"
        unit="count"
        showN
        n={42}
        payload={[{ name: 'Lead Time', value: 10, color: '#111' }]}
      />,
    );
    expect(getByText(/n = 42/)).toBeInTheDocument();
  });

  it('applies labelFormatter when provided (recharts does not for custom content)', () => {
    const { getByText, queryByText } = render(
      <ChartTooltip
        active
        label="2026-W06"
        unit="count"
        labelFormatter={(v) => `Week of Feb 2, 2026 (W${v.split('-W')[1]})`}
        payload={[{ name: 'count', value: 12, color: '#111' }]}
      />,
    );
    expect(getByText('Week of Feb 2, 2026 (W06)')).toBeInTheDocument();
    expect(queryByText('2026-W06')).toBeNull();
  });

  it('renders a percentile tag when payload item has percentile metadata', () => {
    const { container } = render(
      <ChartTooltip
        active
        label="week 14"
        unit="count"
        payload={[{ name: 'Lead Time', value: 10, color: '#111', payload: { percentile: 'p50' } }]}
      />,
    );
    const tag = container.querySelector('.chart-tooltip__percentile');
    expect(tag?.textContent).toBe('P50');
  });
});
