import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Footer from './Footer';

describe('Footer', () => {
  it('renders the anti-leaderboard design voice line', () => {
    render(<Footer />);
    expect(
      screen.getByText(/no engineer leaderboards/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/no lone means/i)).toBeInTheDocument();
  });

  it('links to docs/anti-patterns.md via title attribute or href', () => {
    render(<Footer />);
    const el =
      screen.queryByRole('link', { name: /no engineer leaderboards/i }) ??
      document.querySelector('.app-footer [title]');
    const ref =
      el?.getAttribute('href') ?? el?.getAttribute('title') ?? '';
    expect(ref.toLowerCase()).toMatch(/anti-patterns/);
  });

  it('renders a semantic <footer> landmark', () => {
    render(<Footer />);
    expect(document.querySelector('footer')).not.toBeNull();
  });
});
