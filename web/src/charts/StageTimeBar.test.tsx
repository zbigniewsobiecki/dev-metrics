import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StageTimeBar } from './StageTimeBar';

const makeDist = (p50: number | null, p95: number | null = 86400) => ({
  n: 10,
  min: 0,
  p50,
  p75: p50,
  p85: p50,
  p95,
  max: p95,
});

describe('StageTimeBar', () => {
  it('renders one row per column in ordinal order (not input order)', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          // Out-of-order input → must be rendered ordinal-sorted.
          { ordinal: 2, column: 'Done', dist: makeDist(60), n: 10 },
          { ordinal: 0, column: 'To Do', dist: makeDist(3600), n: 10 },
          { ordinal: 1, column: 'In Progress', dist: makeDist(172800), n: 10 },
        ]}
      />,
    );
    const rows = container.querySelectorAll('[data-testid="stage-row"]');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.getAttribute('data-column')).toBe('To Do');
    expect(rows[1]?.getAttribute('data-column')).toBe('In Progress');
    expect(rows[2]?.getAttribute('data-column')).toBe('Done');
  });

  it('marks the row with the largest p50 as the active bottleneck', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'To Do', dist: makeDist(3600), n: 10, role: 'active-work' },
          // winner
          { ordinal: 1, column: 'In Progress', dist: makeDist(172800), n: 10, role: 'active-work' },
          { ordinal: 2, column: 'Done', dist: makeDist(60), n: 10, role: 'terminal' },
        ]}
      />,
    );
    const rows = container.querySelectorAll('[data-testid="stage-row"]');
    const bottleneck = Array.from(rows).filter(
      (r) => r.getAttribute('data-bottleneck-active') === 'true',
    );
    expect(bottleneck).toHaveLength(1);
    expect(bottleneck[0]?.getAttribute('data-column')).toBe('In Progress');
  });

  it('renders formatDurationLong output per row', () => {
    const { getByText } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'To Do', dist: makeDist(3600), n: 10 }, // 1.0 hour
          { ordinal: 1, column: 'In Progress', dist: makeDist(172800), n: 10 }, // 2.0 days
        ]}
      />,
    );
    expect(getByText('1.0 hour')).toBeInTheDocument();
    expect(getByText('2.0 days')).toBeInTheDocument();
  });

  it('renders a "no samples" indicator for columns with n=0 and omits a bar', () => {
    const { container, getByText } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'To Do', dist: makeDist(3600), n: 10 },
          { ordinal: 1, column: 'Empty Stage', dist: makeDist(null, null), n: 0 },
        ]}
      />,
    );
    expect(getByText(/no samples/i)).toBeInTheDocument();
    const emptyRow = container.querySelector('[data-column="Empty Stage"]');
    // Empty row has no bar rect.
    expect(emptyRow?.querySelector('.stage-time-bar__bar')).toBeNull();
    // Populated row has a bar rect.
    const populated = container.querySelector('[data-column="To Do"]');
    expect(populated?.querySelector('.stage-time-bar__bar')).not.toBeNull();
  });

  it('handles all-zero p50 values without dividing by zero', () => {
    expect(() =>
      render(
        <StageTimeBar
          perColumn={[
            { ordinal: 0, column: 'A', dist: makeDist(0), n: 5 },
            { ordinal: 1, column: 'B', dist: makeDist(0), n: 5 },
          ]}
        />,
      ),
    ).not.toThrow();
  });

  it('surfaces p95 + n in a subtle line for context', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[{ ordinal: 0, column: 'To Do', dist: makeDist(3600, 86400), n: 47 }]}
      />,
    );
    const row = container.querySelector('[data-column="To Do"]');
    // Single row — hint mentions p95 formatted + sample size.
    expect(row?.textContent).toMatch(/p95/i);
    expect(row?.textContent).toMatch(/1\.0 day/);
    expect(row?.textContent).toMatch(/n=47/);
  });

  it('renders an inline distribution strip under each populated row', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'To Do', dist: makeDist(3600), n: 10 },
          { ordinal: 1, column: 'In Progress', dist: makeDist(172800), n: 10 },
        ]}
      />,
    );
    const rows = container.querySelectorAll('[data-testid="stage-row"]');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector('[data-testid="stage-distribution"]')).not.toBeNull();
    }
  });

  it('does not render a distribution for zero-sample rows', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'Populated', dist: makeDist(3600), n: 10 },
          { ordinal: 1, column: 'Empty', dist: makeDist(null, null), n: 0 },
        ]}
      />,
    );
    const populated = container.querySelector('[data-column="Populated"]');
    const empty = container.querySelector('[data-column="Empty"]');
    expect(populated?.querySelector('[data-testid="stage-distribution"]')).not.toBeNull();
    expect(empty?.querySelector('[data-testid="stage-distribution"]')).toBeNull();
  });

  it('terminal (done-category) rows are demoted and excluded from bottleneck selection', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          {
            ordinal: 0,
            column: 'Code review',
            dist: makeDist(5 * 86400),
            n: 90,
            role: 'active-work',
          },
          // Terminal — largest p50 overall but should NOT be tinted
          {
            ordinal: 1,
            column: 'Prod passed',
            dist: makeDist(10 * 86400),
            n: 53,
            statusCategory: 'done',
            role: 'terminal',
          },
        ]}
      />,
    );
    const prodPassed = container.querySelector('[data-column="Prod passed"]');
    const codeReview = container.querySelector('[data-column="Code review"]');
    expect(prodPassed?.getAttribute('data-terminal')).toBe('true');
    expect(prodPassed?.getAttribute('data-bottleneck-active')).toBe('false');
    expect(codeReview?.getAttribute('data-bottleneck-active')).toBe('true');
  });

  it('renders the "still in column" hint when openIntervals > 0', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          {
            ordinal: 0,
            column: 'In Progress',
            dist: makeDist(3600),
            n: 10,
            openIntervals: 3,
          },
        ]}
      />,
    );
    const row = container.querySelector('[data-column="In Progress"]');
    expect(row?.textContent).toMatch(/3 still in column/i);
  });

  it('low-n rows carry data-low-n="true" (n < 30)', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'Small', dist: makeDist(3600), n: 10 },
          { ordinal: 1, column: 'Big', dist: makeDist(3600), n: 100 },
        ]}
      />,
    );
    expect(container.querySelector('[data-column="Small"]')?.getAttribute('data-low-n')).toBe(
      'true',
    );
    expect(container.querySelector('[data-column="Big"]')?.getAttribute('data-low-n')).toBe(
      'false',
    );
  });

  it('renders a scale ruler with at least three duration tick labels', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          { ordinal: 0, column: 'A', dist: makeDist(3600, 86400), n: 10 },
          { ordinal: 1, column: 'B', dist: makeDist(86400, 86400 * 7), n: 10 },
        ]}
      />,
    );
    const ruler = container.querySelector('[data-testid="stage-time-ruler"]');
    expect(ruler).not.toBeNull();
    const ticks = ruler?.querySelectorAll('[data-testid="stage-time-ruler-tick"]') ?? [];
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    // The final tick should carry the formatted domain max (7 days here).
    const lastTick = ticks[ticks.length - 1];
    expect(lastTick?.textContent).toMatch(/7\.0 days/);
    // First tick anchors at "0 seconds" (Instant) or similar — either "Instant" or "0".
    expect(ticks[0]?.textContent).toMatch(/^(Instant|0)/);
  });

  it('role=gate rows are distinct from active-work and compete for a separate "gate bottleneck" marker', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          // Active work — largest p50 among active
          {
            ordinal: 0,
            column: 'Code review',
            dist: makeDist(5 * 86400),
            n: 90,
            role: 'active-work',
            roleSource: 'config',
          },
          // Slower gate — tagged, eligible for gate-bottleneck
          {
            ordinal: 1,
            column: 'CR passed',
            dist: makeDist(10 * 86400),
            n: 25,
            role: 'gate',
            roleSource: 'config',
          },
          // Faster gate — shouldn't get the gate-bottleneck marker
          {
            ordinal: 2,
            column: 'QA passed',
            dist: makeDist(2 * 86400),
            n: 40,
            role: 'gate',
            roleSource: 'config',
          },
        ]}
      />,
    );
    const cr = container.querySelector('[data-column="Code review"]');
    const crPassed = container.querySelector('[data-column="CR passed"]');
    const qaPassed = container.querySelector('[data-column="QA passed"]');
    // Active bottleneck lives among active-work rows, NOT the overall largest p50.
    expect(cr?.getAttribute('data-bottleneck-active')).toBe('true');
    expect(crPassed?.getAttribute('data-bottleneck-active')).toBe('false');
    // Gate bottleneck is a separate highlight — largest p50 among gates.
    expect(crPassed?.getAttribute('data-bottleneck-gate')).toBe('true');
    expect(qaPassed?.getAttribute('data-bottleneck-gate')).toBe('false');
    // Role attributes carry through to the DOM.
    expect(crPassed?.getAttribute('data-role')).toBe('gate');
    expect(cr?.getAttribute('data-role')).toBe('active-work');
  });

  it('terminal and backlog rows are ignored in both bottleneck selections', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          {
            ordinal: 0,
            column: 'Active',
            dist: makeDist(3600),
            n: 90,
            role: 'active-work',
            roleSource: 'config',
          },
          {
            ordinal: 1,
            column: 'Gate',
            dist: makeDist(3600),
            n: 30,
            role: 'gate',
            roleSource: 'config',
          },
          {
            ordinal: 2,
            column: 'Prod passed',
            dist: makeDist(100 * 86400),
            n: 50,
            role: 'terminal',
            roleSource: 'auto',
          },
          {
            ordinal: 3,
            column: 'Icebox',
            dist: makeDist(200 * 86400),
            n: 10,
            role: 'backlog',
            roleSource: 'auto',
          },
        ]}
      />,
    );
    const prod = container.querySelector('[data-column="Prod passed"]');
    const icebox = container.querySelector('[data-column="Icebox"]');
    expect(prod?.getAttribute('data-bottleneck-active')).toBe('false');
    expect(prod?.getAttribute('data-bottleneck-gate')).toBe('false');
    expect(icebox?.getAttribute('data-bottleneck-active')).toBe('false');
    expect(icebox?.getAttribute('data-bottleneck-gate')).toBe('false');
    // Both are visually demoted.
    expect(prod?.getAttribute('data-role')).toBe('terminal');
    expect(icebox?.getAttribute('data-role')).toBe('backlog');
  });

  it('shows a "configure roles" banner when any row has roleSource=fallback', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          {
            ordinal: 0,
            column: 'Unknown',
            dist: makeDist(3600),
            n: 10,
            role: 'active-work',
            roleSource: 'fallback',
          },
        ]}
      />,
    );
    expect(container.querySelector('[data-testid="stage-time-configure-nudge"]')).not.toBeNull();
  });

  it('does not show the nudge when every row has a config or auto role', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          {
            ordinal: 0,
            column: 'A',
            dist: makeDist(3600),
            n: 10,
            role: 'active-work',
            roleSource: 'config',
          },
          {
            ordinal: 1,
            column: 'B',
            dist: makeDist(3600),
            n: 10,
            role: 'terminal',
            roleSource: 'auto',
          },
        ]}
      />,
    );
    expect(container.querySelector('[data-testid="stage-time-configure-nudge"]')).toBeNull();
  });

  it('all rows share the same x-domain so distributions are comparable', () => {
    const { container } = render(
      <StageTimeBar
        perColumn={[
          // p95 across stages is 1_500_000 (second row). We use p95 (not max)
          // so an extreme outlier doesn't crush every other row against the axis.
          { ordinal: 0, column: 'Short', dist: { ...makeDist(3600, 7200), max: 10_000 }, n: 10 },
          { ordinal: 1, column: 'Long', dist: { ...makeDist(172_800, 1_500_000), max: 2_000_000 }, n: 10 },
        ]}
      />,
    );
    const strips = container.querySelectorAll('[data-testid="stage-distribution"]');
    expect(strips.length).toBe(2);
    // Every strip must declare the same shared domain via data-domain-max.
    const domains = Array.from(strips).map((s) => s.getAttribute('data-domain-max'));
    expect(new Set(domains).size).toBe(1);
    expect(domains[0]).toBe('1500000');
  });
});
