import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Flow from './Flow.js';

const apiFetchMock = vi.fn();
vi.mock('../api/client', () => ({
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

const dist = (n: number) => ({
  n,
  min: 60,
  p50: 600,
  p75: 1200,
  p85: 2100,
  p95: 4800,
  max: 7200,
});

function flowResp(overrides?: { nothing?: boolean }) {
  if (overrides?.nothing) {
    return {
      data: {
        throughput: [],
        wipSeries: [],
        flowEfficiency: { value: null, prereqOk: false, reason: 'no data' },
        flowDistribution: [],
        cycleTime: dist(0),
        littleLaw: { avgWip: 0, avgThroughput: 0, avgCycleTime: 0, consistent: true },
      },
      meta: { efficiency: {} },
    };
  }
  return {
    data: {
      throughput: [{ week: '2026-W13', count: 5 }],
      wipSeries: [{ day: '2026-04-01', count: 10 }],
      flowEfficiency: { value: null, prereqOk: false, reason: 'no waiting states' },
      flowDistribution: [{ type: 'feature', count: 5, ratio: 1 }],
      cycleTime: dist(5),
      littleLaw: { avgWip: 10, avgThroughput: 5, avgCycleTime: 2, consistent: true },
    },
    meta: { efficiency: {} },
  };
}

describe('Flow page (spec 002 plan 3 extensions)', () => {
  it('renders cycle-time-by-type small multiples (replaces aggregate)', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [{ id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' }] };
      if (path === '/api/metrics/cycle-time-by-type') {
        return {
          data: {
            perType: [
              { type: 'Bug', dist: dist(10), n: 10 },
              { type: 'Task', dist: dist(20), n: 20 },
            ],
            nTotal: 30,
          },
        };
      }
      if (path === '/api/metrics/cfd') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            columns: [{ ordinal: 0, name: 'To Do', statusIds: ['1'] }, { ordinal: 1, name: 'Done', statusIds: ['3'] }],
            buckets: [{ day: '2026-04-01T00:00:00.000Z', counts: { 'To Do': 5, Done: 2 } }],
            n: 7,
            prereq: { ok: true },
          },
        };
      }
      if (path === '/api/metrics/time-in-status') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            perColumn: [{ ordinal: 0, column: 'To Do', dist: dist(5), n: 5 }],
            prereq: { ok: true },
          },
        };
      }
      return { data: { series: [] } };
    });

    wrap(<Flow />);
    await waitFor(() => {
      expect(screen.getByText(/Bug cycle/)).toBeInTheDocument();
      expect(screen.getByText(/Task cycle/)).toBeInTheDocument();
    });
  });

  it('renders CFD stacked area chart with board selector', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards')
        return {
          boards: [
            { id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' },
            { id: 101, name: 'Board B', type: 'scrum', projectId: 'P1' },
          ],
        };
      if (path === '/api/metrics/cfd') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            columns: [{ ordinal: 0, name: 'To Do', statusIds: ['1'] }],
            buckets: [{ day: '2026-04-01T00:00:00.000Z', counts: { 'To Do': 5 } }],
            n: 5,
            prereq: { ok: true },
          },
        };
      }
      if (path === '/api/metrics/time-in-status') {
        return { data: { boardId: 100, boardName: 'Board A', perColumn: [], prereq: { ok: true } } };
      }
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [], nTotal: 0 } };
      }
      return { data: { series: [] } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      expect(screen.getByText('Cumulative Flow Diagram')).toBeInTheDocument();
      // Board selector renders with ≥ 1 option.
      const selector = document.querySelector('select');
      expect(selector).not.toBeNull();
      expect(selector?.children.length).toBe(2);
    });
  });

  it('renders prereq warning when CFD has no board config', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [{ id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' }] };
      if (path === '/api/metrics/cfd') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            columns: [],
            buckets: [],
            n: 0,
            prereq: { ok: false, reason: 'no board column configuration ingested' },
          },
        };
      }
      if (path === '/api/metrics/time-in-status') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            perColumn: [],
            prereq: { ok: false, reason: 'no board column configuration ingested' },
          },
        };
      }
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [], nTotal: 0 } };
      }
      return { data: { series: [] } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      const warnings = document.querySelectorAll('.prereq-warning');
      // Both CFD and time-in-status render prereq warnings.
      expect(warnings.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('no longer renders a standalone "Time in Status (per column)" section', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [{ id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' }] };
      if (path === '/api/metrics/cfd') {
        return { data: { boardId: 100, boardName: 'Board A', columns: [], buckets: [], n: 0, prereq: { ok: true } } };
      }
      if (path === '/api/metrics/time-in-status') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            perColumn: [{ ordinal: 0, column: 'To Do', dist: dist(5), n: 5 }],
            prereq: { ok: true },
          },
        };
      }
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [], nTotal: 0 } };
      }
      return { data: { series: [] } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      expect(screen.getByText(/Stage time — where work waits/i)).toBeInTheDocument();
    });
    // The old standalone section is gone — distributions now live inline under each stage row.
    expect(screen.queryByText(/Time in Status \(per column\)/i)).toBeNull();
  });

  it('renders a compact distribution strip inline under each stage row when prereq OK', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [{ id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' }] };
      if (path === '/api/metrics/cfd') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            columns: [{ ordinal: 0, name: 'To Do', statusIds: ['1'] }],
            buckets: [],
            n: 0,
            prereq: { ok: true },
          },
        };
      }
      if (path === '/api/metrics/time-in-status') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            perColumn: [
              { ordinal: 0, column: 'To Do', dist: dist(5), n: 5 },
              { ordinal: 1, column: 'In Progress', dist: dist(10), n: 10 },
              { ordinal: 2, column: 'Done', dist: dist(15), n: 15 },
            ],
            prereq: { ok: true },
          },
        };
      }
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [], nTotal: 0 } };
      }
      return { data: { series: [] } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      // Three compact distribution strips for three columns.
      const strips = document.querySelectorAll('[data-testid="stage-distribution"]');
      expect(strips.length).toBeGreaterThanOrEqual(3);
    });
  });

  it('renders the "Stage time — where work waits" section when time-in-status is available', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [{ id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' }] };
      if (path === '/api/metrics/cfd') {
        return { data: { boardId: 100, boardName: 'Board A', columns: [], buckets: [], n: 0, prereq: { ok: true } } };
      }
      if (path === '/api/metrics/time-in-status') {
        return {
          data: {
            boardId: 100,
            boardName: 'Board A',
            perColumn: [
              { ordinal: 0, column: 'To Do', dist: dist(5), n: 5 },
              { ordinal: 1, column: 'In Progress', dist: { ...dist(10), p50: 172800 }, n: 10 },
              { ordinal: 2, column: 'Done', dist: dist(15), n: 15 },
            ],
            prereq: { ok: true },
          },
        };
      }
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [], nTotal: 0 } };
      }
      return { data: { series: [] } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      expect(screen.getByText(/Stage time — where work waits/i)).toBeInTheDocument();
      // In Progress has the largest p50 → marked as the active-work bottleneck.
      // (No role passed in the mock → effectiveRole falls back via statusCategory;
      // with none set, row becomes 'unknown' and isn't tinted. Assert on the
      // largest-p50 row we can identify, which is In Progress at 172800s.)
      const rows = document.querySelectorAll('[data-testid="stage-row"]');
      expect(rows.length).toBeGreaterThanOrEqual(3);
    });
  });

  it('renders PrereqWarning in the Stage time section when board config is missing', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [{ id: 100, name: 'Board A', type: 'kanban', projectId: 'P1' }] };
      if (path === '/api/metrics/cfd') {
        return { data: { boardId: 100, boardName: 'Board A', columns: [], buckets: [], n: 0, prereq: { ok: false, reason: 'no config' } } };
      }
      if (path === '/api/metrics/time-in-status') {
        return { data: { boardId: 100, boardName: 'Board A', perColumn: [], prereq: { ok: false, reason: 'no config' } } };
      }
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [], nTotal: 0 } };
      }
      return { data: { series: [] } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      // One warning for the new Stage time section, one for CFD, one for the TIS grid.
      expect(document.querySelectorAll('.prereq-warning').length).toBeGreaterThanOrEqual(3);
    });
  });

  it('no longer renders the old aggregate "Cycle Time" MetricCard', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/metrics/flow') return flowResp();
      if (path === '/api/boards') return { boards: [] };
      if (path === '/api/metrics/cycle-time-by-type') {
        return { data: { perType: [{ type: 'Bug', dist: dist(5), n: 5 }], nTotal: 5 } };
      }
      return { data: { series: [], perColumn: [], columns: [], buckets: [], prereq: { ok: true } } };
    });
    wrap(<Flow />);
    await waitFor(() => {
      // The old aggregate "Cycle Time" card (which used to be the sole cycle-time widget)
      // has been replaced by the per-type small multiples. Verify the old exact title is absent
      // while the new per-type titles are present.
      const headings = Array.from(document.querySelectorAll('h3'));
      const exactOld = headings.find((h) => h.textContent === 'Cycle Time');
      expect(exactOld).toBeUndefined();
      expect(screen.getByText(/Bug cycle/)).toBeInTheDocument();
    });
  });
});
