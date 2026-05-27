import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Chart } from './Chart';

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children, width, height }: {
    children: React.ReactNode;
    width?: number | string;
    height?: number | string;
  }) => (
    <div data-testid="responsive" data-width={width} data-height={height}>
      {children}
    </div>
  ),
}));

describe('Chart wrapper', () => {
  it('renders children inside ResponsiveContainer', () => {
    const { getByTestId, getByText } = render(
      <Chart>
        <span>chart-inner</span>
      </Chart>,
    );
    expect(getByTestId('responsive')).toBeInTheDocument();
    expect(getByText('chart-inner')).toBeInTheDocument();
  });

  it('defaults height to 240 when none supplied', () => {
    const { getByTestId } = render(
      <Chart>
        <span />
      </Chart>,
    );
    expect(getByTestId('responsive').getAttribute('data-height')).toBe('240');
  });

  it('forwards explicit height prop', () => {
    const { getByTestId } = render(
      <Chart height={120}>
        <span />
      </Chart>,
    );
    expect(getByTestId('responsive').getAttribute('data-height')).toBe('120');
  });

  it('wraps output in a div with chart-root class for targeting by CSS', () => {
    const { container } = render(
      <Chart>
        <span />
      </Chart>,
    );
    expect(container.querySelector('.chart-root')).not.toBeNull();
  });

  it('applies a reveal style (opacity transition) to the wrapper', () => {
    const { container } = render(
      <Chart>
        <span />
      </Chart>,
    );
    const wrapper = container.querySelector('.chart-root') as HTMLElement;
    const transition = wrapper?.style.transition ?? '';
    expect(transition).toContain('opacity');
  });
});
