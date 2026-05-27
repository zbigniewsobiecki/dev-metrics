import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useScopeOptions } from './scopeOptions';

const apiFetchMock = vi.fn();
vi.mock('./client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useScopeOptions', () => {
  it('calls /api/scope/options and returns repos + jiraProjects on success', async () => {
    apiFetchMock.mockResolvedValue({
      data: { repos: ['a/b', 'c/d'], jiraProjects: ['P1', 'P2'] },
    });
    const { result } = renderHook(() => useScopeOptions(), { wrapper: wrap() });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.repos).toEqual(['a/b', 'c/d']);
    expect(result.current.jiraProjects).toEqual(['P1', 'P2']);
    expect(apiFetchMock).toHaveBeenCalledWith('/api/scope/options');
  });

  it('returns empty arrays while loading', () => {
    apiFetchMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useScopeOptions(), { wrapper: wrap() });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.repos).toEqual([]);
    expect(result.current.jiraProjects).toEqual([]);
  });

  it('returns empty arrays on error (does not throw)', async () => {
    apiFetchMock.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useScopeOptions(), { wrapper: wrap() });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.repos).toEqual([]);
    expect(result.current.jiraProjects).toEqual([]);
  });
});
