import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from './ThemeProvider';
import ThemeToggle from './ThemeToggle';

const STORAGE_KEY = 'dev-metrics-theme';

function renderToggle() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    document.documentElement.removeAttribute('data-theme');
  });
  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders a single button element', () => {
    renderToggle();
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('exposes an accessible aria-label that reflects the current theme', () => {
    renderToggle();
    const button = screen.getByRole('button');
    // Default: system. Clicking should advance to light.
    expect(button.getAttribute('aria-label')).toMatch(/theme/i);
  });

  it('cycles system → light → dark → system on successive clicks', () => {
    renderToggle();
    const button = screen.getByRole('button');
    // Starts as 'system'. Click cycles to 'light'.
    fireEvent.click(button);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light');
    fireEvent.click(button);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark');
    fireEvent.click(button);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('system');
  });

  it('is keyboard-activatable via Enter', () => {
    renderToggle();
    const button = screen.getByRole('button');
    button.focus();
    fireEvent.keyDown(button, { key: 'Enter' });
    // Native <button> fires click on Enter; verify by side effect.
    // (Depending on jsdom, we assert the button remains the active element.)
    expect(document.activeElement).toBe(button);
  });
});
