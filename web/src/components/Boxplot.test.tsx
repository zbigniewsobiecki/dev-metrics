import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Boxplot, { type Distribution } from './Boxplot.js';

const sample: Distribution = {
  n: 47,
  min: 60,
  p50: 600,
  p75: 1200,
  p85: 2100,
  p95: 4800,
  max: 7200,
};

describe('Boxplot', () => {
  it('renders min/median/P75/P85/P95/max ticks', () => {
    render(<Boxplot dist={sample} unit="seconds" />);
    // Each tick exposes its percentile name as data-tick for testing.
    expect(screen.getByTestId('boxplot-tick-min')).toBeInTheDocument();
    expect(screen.getByTestId('boxplot-tick-p50')).toBeInTheDocument();
    expect(screen.getByTestId('boxplot-tick-p75')).toBeInTheDocument();
    expect(screen.getByTestId('boxplot-tick-p85')).toBeInTheDocument();
    expect(screen.getByTestId('boxplot-tick-p95')).toBeInTheDocument();
    expect(screen.getByTestId('boxplot-tick-max')).toBeInTheDocument();
  });

  it('emphasises median and P85 with a distinct class', () => {
    render(<Boxplot dist={sample} unit="seconds" />);
    expect(screen.getByTestId('boxplot-tick-p50').getAttribute('class')).toContain('emphasis');
    expect(screen.getByTestId('boxplot-tick-p85').getAttribute('class')).toContain('emphasis');
    expect(screen.getByTestId('boxplot-tick-p75').getAttribute('class')).not.toContain('emphasis');
  });

  it('renders an explicit n=0 marker when n=0', () => {
    const empty: Distribution = { n: 0, min: null, p50: null, p75: null, p85: null, p95: null, max: null };
    render(<Boxplot dist={empty} unit="seconds" />);
    expect(screen.getByText(/n\s*=\s*0/i)).toBeInTheDocument();
  });

  it('renders adaptive labels — values spanning seconds → days produce mixed units', () => {
    const wide: Distribution = {
      n: 10,
      min: 30, // 30s
      p50: 300, // 5m
      p75: 7200, // 2.0h
      p85: 86400, // 1.0d
      p95: 86400 * 6, // 6.0d
      max: 86400 * 7, // 7.0d
    };
    render(<Boxplot dist={wide} unit="seconds" />);
    expect(screen.getByText('30s')).toBeInTheDocument();
    expect(screen.getByText('5m')).toBeInTheDocument();
    expect(screen.getByText('2.0h')).toBeInTheDocument();
    expect(screen.getByText('1.0d')).toBeInTheDocument();
    expect(screen.getByText('6.0d')).toBeInTheDocument();
    expect(screen.getByText('7.0d')).toBeInTheDocument();
  });

  it('renders count unit for non-time distributions', () => {
    const counts: Distribution = { n: 12, min: 1, p50: 3, p75: 4, p85: 5, p95: 7, max: 9 };
    render(<Boxplot dist={counts} unit="count" />);
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
  });

  it('uses explicit --color-text-muted token for whisker stroke (no currentColor blending)', () => {
    const { container } = render(<Boxplot dist={sample} unit="seconds" />);
    const whisker = container.querySelector('.boxplot-whisker') as SVGElement;
    expect(whisker?.getAttribute('stroke')).toBe('var(--color-text-muted)');
  });

  it('uses --color-brand for the box fill', () => {
    const { container } = render(<Boxplot dist={sample} unit="seconds" />);
    const box = container.querySelector('.boxplot-box') as SVGElement;
    expect(box?.getAttribute('fill')).toBe('var(--color-brand)');
  });
});
