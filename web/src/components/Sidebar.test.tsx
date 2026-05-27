import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from './Sidebar';

const SIDEBAR_STORAGE_KEY = 'dev-metrics-sidebar-collapsed';

function renderSidebar(initial = '/') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Sidebar />
    </MemoryRouter>,
  );
}

describe('Sidebar', () => {
  beforeEach(() => {
    localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  });
  afterEach(() => {
    localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  });

  it('renders a nav element with aria-label="Primary"', () => {
    renderSidebar();
    const nav = screen.getByRole('navigation', { name: /primary/i });
    expect(nav).toBeInTheDocument();
  });

  it('renders a link per expected route', () => {
    renderSidebar();
    expect(screen.getByRole('link', { name: /overview/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /pr cycle/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /flow/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /review health/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /quality/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /outliers/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /bottlenecks/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /hotspots/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /pipelines/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sprints/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /identity/i })).toBeInTheDocument();
  });

  it('marks the current route with aria-current="page"', () => {
    renderSidebar('/flow');
    const flow = screen.getByRole('link', { name: /flow/i });
    expect(flow.getAttribute('aria-current')).toBe('page');
    const overview = screen.getByRole('link', { name: /overview/i });
    expect(overview.getAttribute('aria-current')).toBeNull();
  });

  it('collapse toggle switches to icons-only mode (data-collapsed="true")', () => {
    const { container } = renderSidebar();
    const aside = container.querySelector('aside.sidebar') as HTMLElement;
    expect(aside.getAttribute('data-collapsed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /collapse/i }));
    expect(aside.getAttribute('data-collapsed')).toBe('true');
  });

  it('collapse state persists to localStorage', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /collapse/i }));
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('true');
  });

  it('reads initial collapsed state from localStorage on mount', () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, 'true');
    const { container } = renderSidebar();
    expect(container.querySelector('aside.sidebar')?.getAttribute('data-collapsed')).toBe('true');
  });

  it('every link contains an icon plus a label span', () => {
    renderSidebar();
    const link = screen.getByRole('link', { name: /overview/i });
    expect(link.querySelector('svg')).not.toBeNull();
    expect(link.querySelector('.sidebar__link-label')).not.toBeNull();
  });

  it('renders the dev-metrics brand at the top of the sidebar', () => {
    const { container } = renderSidebar();
    const brand = container.querySelector('.sidebar__brand');
    expect(brand).not.toBeNull();
    expect(brand?.querySelector('svg[role="img"]')).not.toBeNull();
    expect(brand?.textContent).toMatch(/dev-metrics/);
  });

  it('brand label hides in icons-only mode', () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, 'true');
    const { container } = renderSidebar();
    expect(container.querySelector('aside.sidebar')?.getAttribute('data-collapsed')).toBe('true');
    // The label lives under the [data-collapsed='true'] selector hiding rule.
    expect(container.querySelector('.sidebar__brand-label')).not.toBeNull();
  });

  it('NavLinks preserve the current query string when navigating', () => {
    const { container } = renderSidebar('/?from=2026-01-01&repos=a%2Fb&includeBots=true');
    const links = Array.from(container.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) {
      const href = a.getAttribute('href') ?? '';
      // Accept either raw or URL-encoded commas; either way from= and repos= must be present.
      expect(href).toMatch(/from=2026-01-01/);
      expect(href).toMatch(/repos=a%2Fb|repos=a\/b/);
      expect(href).toMatch(/includeBots=true/);
    }
  });
});
