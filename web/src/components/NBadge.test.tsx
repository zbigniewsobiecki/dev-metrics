import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import NBadge from './NBadge.js';

describe('NBadge', () => {
  it('renders red variant when n < 30', () => {
    render(<NBadge n={5} />);
    const el = screen.getByTestId('n-badge');
    expect(el.className).toContain('n-badge-red');
    expect(el.textContent).toMatch(/n\s*=\s*5/);
  });

  it('renders amber variant when 30 ≤ n < 100', () => {
    render(<NBadge n={47} />);
    const el = screen.getByTestId('n-badge');
    expect(el.className).toContain('n-badge-amber');
  });

  it('renders green variant when n ≥ 100', () => {
    render(<NBadge n={250} />);
    const el = screen.getByTestId('n-badge');
    expect(el.className).toContain('n-badge-green');
  });

  it('exposes hover-help text linking to anti-patterns docs section', () => {
    render(<NBadge n={5} />);
    const el = screen.getByTestId('n-badge');
    // <abbr title> exposes the hover-help text via the title attribute.
    expect(el.getAttribute('title') ?? '').toMatch(/small.*sample|anti-patterns|honest/i);
  });

  it('boundary cases land on the right side: 30 → amber, 100 → green', () => {
    const { rerender } = render(<NBadge n={29} />);
    expect(screen.getByTestId('n-badge').className).toContain('red');
    rerender(<NBadge n={30} />);
    expect(screen.getByTestId('n-badge').className).toContain('amber');
    rerender(<NBadge n={99} />);
    expect(screen.getByTestId('n-badge').className).toContain('amber');
    rerender(<NBadge n={100} />);
    expect(screen.getByTestId('n-badge').className).toContain('green');
  });

  it('exposes data-severity attribute consumed by MetricCard accent strip', () => {
    const { rerender } = render(<NBadge n={5} />);
    expect(screen.getByTestId('n-badge').getAttribute('data-severity')).toBe('bad');
    rerender(<NBadge n={47} />);
    expect(screen.getByTestId('n-badge').getAttribute('data-severity')).toBe('warn');
    rerender(<NBadge n={250} />);
    expect(screen.getByTestId('n-badge').getAttribute('data-severity')).toBe('good');
  });
});
