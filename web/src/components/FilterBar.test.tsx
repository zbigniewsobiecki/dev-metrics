import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FilterBar from './FilterBar';

const apiFetchMock = vi.fn();
vi.mock('../api/client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
vi.mock('../api/client.js', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function Wrap({ children, initial = '/' }: { children: ReactNode; initial?: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <MemoryRouter initialEntries={[initial]}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

function QueryInspector() {
  const [params] = useSearchParams();
  return <span data-testid="params">{params.toString()}</span>;
}

describe('FilterBar', () => {
  it('renders DateRangePicker, two multi-select triggers, and two segmented toggles', async () => {
    apiFetchMock.mockResolvedValue({
      data: { repos: ['a/b'], jiraProjects: ['P1'] },
    });
    render(
      <Wrap>
        <FilterBar />
      </Wrap>,
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /date range/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Repos/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Projects/ })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: /bots/i })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: /business hours/i })).toBeInTheDocument();
  });

  it('selecting a date preset writes from/to to the URL', async () => {
    apiFetchMock.mockResolvedValue({ data: { repos: [], jiraProjects: [] } });
    render(
      <Wrap>
        <FilterBar />
        <QueryInspector />
      </Wrap>,
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /date range/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /7 days/i }));
    await waitFor(() => {
      const params = screen.getByTestId('params').textContent ?? '';
      expect(params).toMatch(/from=/);
      expect(params).toMatch(/to=/);
    });
  });

  it('selecting a repo in the multi-select updates the URL repos param', async () => {
    apiFetchMock.mockResolvedValue({ data: { repos: ['a/b'], jiraProjects: [] } });
    render(
      <Wrap>
        <FilterBar />
        <QueryInspector />
      </Wrap>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /Repos/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    // Wait for scope-options query to resolve and options to render in the popover.
    await waitFor(() => expect(screen.getByText('a/b')).toBeInTheDocument());
    fireEvent.click(screen.getByText('a/b'));
    await waitFor(() => {
      expect(screen.getByTestId('params').textContent ?? '').toMatch(/repos=a%2Fb|repos=a\/b/);
    });
  });

  it('toggling the bots segmented control updates includeBots in the URL', async () => {
    apiFetchMock.mockResolvedValue({ data: { repos: [], jiraProjects: [] } });
    render(
      <Wrap>
        <FilterBar />
        <QueryInspector />
      </Wrap>,
    );
    await waitFor(() =>
      expect(screen.getByRole('radiogroup', { name: /bots/i })).toBeInTheDocument(),
    );
    const botsOn = screen
      .getByRole('radiogroup', { name: /bots/i })
      .querySelector('[role="radio"]:not([aria-checked="true"])') as HTMLElement;
    fireEvent.click(botsOn);
    await waitFor(() => {
      expect(screen.getByTestId('params').textContent ?? '').toMatch(/includeBots=true/);
    });
  });

  it('repo popover options populate from useScopeOptions', async () => {
    apiFetchMock.mockResolvedValue({
      data: { repos: ['org/alpha', 'org/beta'], jiraProjects: ['ALPHA', 'BETA'] },
    });
    render(
      <Wrap>
        <FilterBar />
      </Wrap>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /Repos/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    await waitFor(() => expect(screen.getByText('org/alpha')).toBeInTheDocument());
    expect(screen.getByText('org/beta')).toBeInTheDocument();
  });

  it('project popover options populate from useScopeOptions', async () => {
    apiFetchMock.mockResolvedValue({
      data: { repos: [], jiraProjects: ['ALPHA', 'BETA'] },
    });
    render(
      <Wrap>
        <FilterBar />
      </Wrap>,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Projects/ })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Projects/ }));
    await waitFor(() => expect(screen.getByText('ALPHA')).toBeInTheDocument());
    expect(screen.getByText('BETA')).toBeInTheDocument();
  });

  it('container is wrapped in a .filter-bar element', () => {
    apiFetchMock.mockResolvedValue({ data: { repos: [], jiraProjects: [] } });
    const { container } = render(
      <Wrap>
        <FilterBar />
      </Wrap>,
    );
    expect(container.querySelector('.filter-bar')).not.toBeNull();
  });
});
