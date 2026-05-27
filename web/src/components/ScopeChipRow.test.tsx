import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScopeChipRow from './ScopeChipRow';

const apiFetchMock = vi.fn();
vi.mock('../api/client.js', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const SUMMARY = {
  data: {
    prs: 47,
    issues: 2446,
    workflowRuns: 218,
    repos: 2,
    jiraProjects: 1,
    from: '2026-04-01T00:00:00Z',
    to: '2026-04-18T23:59:59Z',
  },
};

describe('ScopeChipRow', () => {
  it('renders chips for window, repos, projects, PRs, issues, workflow runs', async () => {
    apiFetchMock.mockResolvedValue(SUMMARY);
    wrap(<ScopeChipRow />);
    await waitFor(() => {
      expect(screen.getByText(/2026-04-01/)).toBeInTheDocument();
    });
    expect(screen.getByText(/47.*PR/i)).toBeInTheDocument();
    expect(screen.getByText(/2,446.*issue/i)).toBeInTheDocument();
    expect(screen.getByText(/218.*workflow/i)).toBeInTheDocument();
    expect(screen.getByText(/2.*repo/i)).toBeInTheDocument();
    expect(screen.getByText(/1.*project/i)).toBeInTheDocument();
  });

  it('does not render a team chip when summary has no team', async () => {
    apiFetchMock.mockResolvedValue(SUMMARY);
    wrap(<ScopeChipRow />);
    await waitFor(() => expect(screen.getByText(/2026-04-01/)).toBeInTheDocument());
    expect(screen.queryByText(/team:/i)).toBeNull();
  });

  it('renders a team chip when summary includes team', async () => {
    apiFetchMock.mockResolvedValue({ data: { ...SUMMARY.data, team: 'core' } });
    wrap(<ScopeChipRow />);
    await waitFor(() => expect(screen.getByText(/team/i)).toBeInTheDocument());
    expect(screen.getByText(/core/i)).toBeInTheDocument();
  });

  it('renders skeleton chips (not plain "Loading…") while query is pending', () => {
    apiFetchMock.mockImplementation(() => new Promise(() => {}));
    const { container } = wrap(<ScopeChipRow />);
    expect(container.querySelector('.scope-chip-row--loading')).not.toBeNull();
    expect(container.textContent).not.toMatch(/^Loading\u2026$/);
  });

  it('renders ErrorCard when the summary fetch errors', async () => {
    apiFetchMock.mockRejectedValue(new Error('boom'));
    wrap(<ScopeChipRow />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByText(/boom/i)).toBeInTheDocument();
  });

  it('each chip carries a data-chip attribute for DOM introspection', async () => {
    apiFetchMock.mockResolvedValue(SUMMARY);
    const { container } = wrap(<ScopeChipRow />);
    await waitFor(() => expect(screen.getByText(/2026-04-01/)).toBeInTheDocument());
    expect(container.querySelector('[data-chip="window"]')).not.toBeNull();
    expect(container.querySelector('[data-chip="prs"]')).not.toBeNull();
    expect(container.querySelector('[data-chip="issues"]')).not.toBeNull();
  });
});
