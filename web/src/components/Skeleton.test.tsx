import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  SkeletonBlock,
  SkeletonCard,
  SkeletonChart,
  SkeletonLine,
  SkeletonTable,
} from './Skeleton';

describe('Skeleton family', () => {
  it('SkeletonLine renders with specified width', () => {
    const { container } = render(<SkeletonLine width="60%" />);
    const line = container.querySelector('.skeleton-line') as HTMLElement;
    expect(line).not.toBeNull();
    expect(line.style.width).toBe('60%');
  });

  it('SkeletonLine accepts numeric width (coerced to px)', () => {
    const { container } = render(<SkeletonLine width={120} />);
    const line = container.querySelector('.skeleton-line') as HTMLElement;
    expect(line.style.width).toBe('120px');
  });

  it('SkeletonBlock renders with specified dimensions', () => {
    const { container } = render(<SkeletonBlock width={240} height={100} />);
    const block = container.querySelector('.skeleton-block') as HTMLElement;
    expect(block.style.width).toBe('240px');
    expect(block.style.height).toBe('100px');
  });

  it('SkeletonCard matches MetricCard chrome', () => {
    const { container } = render(<SkeletonCard />);
    expect(container.querySelector('.skeleton-card')).not.toBeNull();
    // A skeleton card has its own title placeholder + body placeholder.
    expect(container.querySelectorAll('.skeleton-line').length).toBeGreaterThan(0);
  });

  it('SkeletonChart renders at the supplied height', () => {
    const { container } = render(<SkeletonChart height={200} />);
    const chart = container.querySelector('.skeleton-chart') as HTMLElement;
    expect(chart.style.height).toBe('200px');
  });

  it('SkeletonTable renders rows × columns as lines', () => {
    const { container } = render(<SkeletonTable rows={4} columns={3} />);
    // Header plus rows; the exact count depends on implementation but the
    // total line count must reflect the grid.
    const lines = container.querySelectorAll('.skeleton-line');
    expect(lines.length).toBeGreaterThanOrEqual(4 * 3);
  });

  it('all skeletons render role="status" for screen readers', () => {
    const { container: c1 } = render(<SkeletonCard />);
    expect(c1.querySelector('[role="status"]')).not.toBeNull();
    const { container: c2 } = render(<SkeletonChart height={100} />);
    expect(c2.querySelector('[role="status"]')).not.toBeNull();
  });
});
