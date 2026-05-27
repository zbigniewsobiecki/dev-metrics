import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChartLegend } from './ChartLegend';

describe('ChartLegend', () => {
  it('renders a swatch per series in the payload', () => {
    const { container } = render(
      <ChartLegend
        payload={[
          { value: 'Throughput', color: '#111', type: 'rect', dataKey: 'throughput' },
          { value: 'WIP', color: '#222', type: 'rect', dataKey: 'wip' },
        ]}
      />,
    );
    expect(container.querySelectorAll('.chart-legend__swatch')).toHaveLength(2);
  });

  it('renders the series name next to each swatch', () => {
    const { getByText } = render(
      <ChartLegend
        payload={[
          { value: 'Throughput', color: '#111', type: 'rect', dataKey: 'throughput' },
          { value: 'WIP', color: '#222', type: 'rect', dataKey: 'wip' },
        ]}
      />,
    );
    expect(getByText('Throughput')).toBeInTheDocument();
    expect(getByText('WIP')).toBeInTheDocument();
  });

  it('returns null on empty payload', () => {
    const { container } = render(<ChartLegend payload={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
