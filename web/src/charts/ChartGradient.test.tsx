import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ChartGradient } from './ChartGradient';

describe('ChartGradient', () => {
  it('emits a <defs><linearGradient /></defs> with the supplied id', () => {
    const { container } = render(
      <svg>
        <ChartGradient id="grad-test" tokenName="chart-1" />
      </svg>,
    );
    const defs = container.querySelector('defs');
    const gradient = container.querySelector('linearGradient');
    expect(defs).not.toBeNull();
    expect(gradient?.getAttribute('id')).toBe('grad-test');
  });

  it('emits two stops referencing the token color with differing opacity', () => {
    const { container } = render(
      <svg>
        <ChartGradient id="grad-test" tokenName="chart-2" />
      </svg>,
    );
    const stops = Array.from(container.querySelectorAll('stop'));
    expect(stops).toHaveLength(2);
    const [first, second] = stops as [SVGStopElement, SVGStopElement];
    expect(first.getAttribute('stop-color')).toContain('chart-2');
    expect(second.getAttribute('stop-color')).toContain('chart-2');
    expect(first.getAttribute('stop-opacity')).not.toBe(second.getAttribute('stop-opacity'));
  });

  it('vertical direction by default (y1..y2 span 0..1)', () => {
    const { container } = render(
      <svg>
        <ChartGradient id="grad-test" tokenName="chart-3" />
      </svg>,
    );
    const grad = container.querySelector('linearGradient');
    expect(grad?.getAttribute('y1')).toBe('0');
    expect(grad?.getAttribute('y2')).toBe('1');
  });

  it('horizontal direction uses x1..x2 span', () => {
    const { container } = render(
      <svg>
        <ChartGradient id="grad-test" tokenName="chart-3" direction="x" />
      </svg>,
    );
    const grad = container.querySelector('linearGradient');
    expect(grad?.getAttribute('x1')).toBe('0');
    expect(grad?.getAttribute('x2')).toBe('1');
  });
});
