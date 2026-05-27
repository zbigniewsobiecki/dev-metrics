import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PrereqWarning from './PrereqWarning';

describe('PrereqWarning', () => {
  it('renders the "Not computable" headline and the reason text', () => {
    render(<PrereqWarning reason="no deploy events in window" />);
    expect(screen.getByText(/Not computable/i)).toBeInTheDocument();
    expect(screen.getByText(/no deploy events in window/i)).toBeInTheDocument();
  });

  it('renders a warning icon SVG', () => {
    const { container } = render(<PrereqWarning reason="x" />);
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('renders a docs link when docsHref is provided', () => {
    render(<PrereqWarning reason="x" docsHref="docs/metrics.md#dora" />);
    const link = screen.getByRole('link', { name: /docs/i });
    expect(link.getAttribute('href')).toBe('docs/metrics.md#dora');
  });

  it('does not render a docs link when docsHref is absent', () => {
    const { container } = render(<PrereqWarning reason="x" />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('renders an optional source chip when provided', () => {
    render(<PrereqWarning reason="x" source="github" />);
    expect(screen.getByText(/github/i)).toBeInTheDocument();
  });
});
