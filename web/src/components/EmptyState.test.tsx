import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import EmptyState from './EmptyState.js';

describe('EmptyState', () => {
  it('renders headline + reason', () => {
    render(<EmptyState headline="No deploys in scope" reason="Try expanding the time window." />);
    expect(screen.getByText('No deploys in scope')).toBeInTheDocument();
    expect(screen.getByText('Try expanding the time window.')).toBeInTheDocument();
  });

  it('renders docs link when docsHref is supplied', () => {
    render(
      <EmptyState
        headline="No workflow runs"
        reason="Sync may have failed."
        docsHref="docs/sync.md#workflow-runs"
      />,
    );
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('docs/sync.md#workflow-runs');
  });

  it('renders an optional CTA button that fires onClick', () => {
    const onClick = vi.fn();
    render(
      <EmptyState
        headline="X"
        reason="Y"
        cta={{ label: 'Sync now', onClick }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('renders a default icon when not omitted', () => {
    render(<EmptyState headline="X" reason="Y" />);
    expect(screen.getByTestId('empty-state-icon')).toBeInTheDocument();
  });

  it('renders an inline SVG inside the icon slot (not an emoji)', () => {
    const { container } = render(<EmptyState headline="X" reason="Y" />);
    expect(container.querySelector('[data-testid="empty-state-icon"] svg')).not.toBeNull();
  });

  it('docs link is external-safe (rel="noreferrer noopener")', () => {
    render(<EmptyState headline="X" reason="Y" docsHref="https://example.com/docs" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('rel') ?? '').toContain('noreferrer');
    expect(link.getAttribute('rel') ?? '').toContain('noopener');
  });

  it('applies the empty-state--card class so it shares MetricCard chrome', () => {
    const { container } = render(<EmptyState headline="X" reason="Y" />);
    expect(container.querySelector('.empty-state--card')).not.toBeNull();
  });
});
