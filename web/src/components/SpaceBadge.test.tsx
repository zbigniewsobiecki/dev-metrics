import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SpaceBadge, { type SpaceDimension } from './SpaceBadge.js';

describe('SpaceBadge', () => {
  it('renders one letter per dimension provided', () => {
    render(<SpaceBadge dimensions={['E', 'C']} />);
    expect(screen.getByText('E')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
  });

  it('exposes hover-help with full name + definition', () => {
    render(<SpaceBadge dimensions={['E']} />);
    const badge = screen.getByText('E');
    expect(badge.getAttribute('title') ?? '').toMatch(/efficiency/i);
  });

  it('renders nothing for unknown letter (defensive)', () => {
    render(<SpaceBadge dimensions={['X' as SpaceDimension]} />);
    expect(screen.queryByText('X')).toBeNull();
  });

  it('renders nothing when dimensions is empty', () => {
    const { container } = render(<SpaceBadge dimensions={[]} />);
    expect(container.querySelector('.space-badges')).toBeNull();
  });

  it('preserves order of dimensions', () => {
    render(<SpaceBadge dimensions={['C', 'E', 'A']} />);
    const letters = Array.from(document.querySelectorAll('.space-badge')).map((el) => el.textContent);
    expect(letters).toEqual(['C', 'E', 'A']);
  });

  it('exposes data-dimension attribute per letter for token-driven styling', () => {
    render(<SpaceBadge dimensions={['S', 'P']} />);
    const badges = Array.from(document.querySelectorAll('.space-badge'));
    expect(badges.map((b) => b.getAttribute('data-dimension'))).toEqual(['S', 'P']);
  });

  it('hover-help includes both the dimension name and the one-sentence definition', () => {
    render(<SpaceBadge dimensions={['S']} />);
    const badge = screen.getByText('S');
    const title = badge.getAttribute('title') ?? '';
    expect(title).toMatch(/satisfaction/i);
    expect(title).toMatch(/well-being/i);
  });

  it('groups dimensions inside a single container span (not separate containers)', () => {
    const { container } = render(<SpaceBadge dimensions={['S', 'P', 'A', 'C', 'E']} />);
    expect(container.querySelectorAll('.space-badges')).toHaveLength(1);
    expect(container.querySelectorAll('.space-badge')).toHaveLength(5);
  });
});
