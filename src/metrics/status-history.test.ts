import { describe, expect, it } from 'vitest';
import {
  parseStatusTransitions,
  type StatusTransition,
  walkStatusHistory,
} from './status-history.js';

const cl = (created: string, items: Array<Record<string, unknown>>) => ({
  created,
  itemsJson: JSON.stringify(items),
});

// ── parseStatusTransitions ─────────────────────────────────────────────────

describe('parseStatusTransitions', () => {
  it('returns an empty list when there are no changelog rows', () => {
    expect(parseStatusTransitions([])).toEqual([]);
  });

  it('parses a single status transition', () => {
    const rows = [
      cl('2026-04-02T00:00:00.000Z', [
        { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
      ]),
    ];
    expect(parseStatusTransitions(rows)).toEqual<StatusTransition[]>([
      {
        ts: '2026-04-02T00:00:00.000Z',
        fromId: '1',
        fromName: 'To Do',
        toId: '2',
        toName: 'In Progress',
      },
    ]);
  });

  it('ignores non-status items', () => {
    const rows = [
      cl('2026-04-02T00:00:00.000Z', [
        { field: 'assignee', to: 'user-1' },
        { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
      ]),
    ];
    expect(parseStatusTransitions(rows)).toHaveLength(1);
    expect(parseStatusTransitions(rows)[0]?.toName).toBe('In Progress');
  });

  it('sorts defensively on out-of-order rows', () => {
    const rows = [
      cl('2026-04-05T00:00:00.000Z', [
        { field: 'status', from: '2', fromString: 'In Progress', to: '3', toString: 'Done' },
      ]),
      cl('2026-04-02T00:00:00.000Z', [
        { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
      ]),
    ];
    const t = parseStatusTransitions(rows);
    expect(t.map((x) => x.ts)).toEqual(['2026-04-02T00:00:00.000Z', '2026-04-05T00:00:00.000Z']);
  });

  it('skips rows with malformed itemsJson', () => {
    const rows = [
      { created: '2026-04-02T00:00:00.000Z', itemsJson: 'not-json' },
      cl('2026-04-03T00:00:00.000Z', [
        { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
      ]),
    ];
    expect(parseStatusTransitions(rows)).toHaveLength(1);
  });

  it('drops transitions with missing to', () => {
    const rows = [
      cl('2026-04-02T00:00:00.000Z', [
        { field: 'status', from: '1', fromString: 'To Do' /* no to */ },
      ]),
    ];
    expect(parseStatusTransitions(rows)).toEqual([]);
  });

  it('tolerates numeric transition ids (stringifies them)', () => {
    const rows = [
      cl('2026-04-02T00:00:00.000Z', [
        { field: 'status', from: 1, fromString: 'To Do', to: 2, toString: 'In Progress' },
      ]),
    ];
    const t = parseStatusTransitions(rows);
    expect(t[0]?.fromId).toBe('1');
    expect(t[0]?.toId).toBe('2');
  });
});

// ── walkStatusHistory ──────────────────────────────────────────────────────

describe('walkStatusHistory', () => {
  it('yields a single open segment when there are no transitions', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: 'X', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-05T00:00:00.000Z',
      changelogRows: [],
    });
    expect(segs).toEqual([
      {
        statusId: 'X',
        statusName: 'To Do',
        enteredAt: '2026-04-01T00:00:00.000Z',
        leftAt: '2026-04-05T00:00:00.000Z',
      },
    ]);
  });

  it('yields two segments for a single transition', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-05T00:00:00.000Z',
      changelogRows: [
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
      ],
    });
    expect(segs).toEqual([
      {
        statusId: '1',
        statusName: 'To Do',
        enteredAt: '2026-04-01T00:00:00.000Z',
        leftAt: '2026-04-02T00:00:00.000Z',
      },
      {
        statusId: '2',
        statusName: 'In Progress',
        enteredAt: '2026-04-02T00:00:00.000Z',
        leftAt: '2026-04-05T00:00:00.000Z',
      },
    ]);
  });

  it('yields segments for multi-hop transitions', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-10T00:00:00.000Z',
      changelogRows: [
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
        cl('2026-04-05T00:00:00.000Z', [
          { field: 'status', from: '2', fromString: 'In Progress', to: '3', toString: 'Done' },
        ]),
      ],
    });
    expect(segs.map((s) => s.statusName)).toEqual(['To Do', 'In Progress', 'Done']);
    expect(segs.map((s) => s.enteredAt)).toEqual([
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
      '2026-04-05T00:00:00.000Z',
    ]);
    expect(segs[segs.length - 1]?.leftAt).toBe('2026-04-10T00:00:00.000Z');
  });

  it('final segment leftAt is null when closeAt is null (in-flight issue)', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: null,
      changelogRows: [
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
      ],
    });
    expect(segs[segs.length - 1]?.leftAt).toBeNull();
  });

  it('collapses no-op same-status transitions', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-05T00:00:00.000Z',
      changelogRows: [
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '1', toString: 'To Do' },
        ]),
      ],
    });
    expect(segs).toHaveLength(1);
    expect(segs[0]?.statusName).toBe('To Do');
  });

  it('sorts out-of-order rows defensively before walking', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-10T00:00:00.000Z',
      changelogRows: [
        cl('2026-04-05T00:00:00.000Z', [
          { field: 'status', from: '2', fromString: 'In Progress', to: '3', toString: 'Done' },
        ]),
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
      ],
    });
    expect(segs.map((s) => s.statusName)).toEqual(['To Do', 'In Progress', 'Done']);
  });

  it('yields both statusId and statusName on every segment', () => {
    const segs = walkStatusHistory({
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-05T00:00:00.000Z',
      changelogRows: [
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
      ],
    });
    for (const s of segs) {
      expect(s).toHaveProperty('statusId');
      expect(s).toHaveProperty('statusName');
    }
  });

  it('is deterministic — two invocations yield deep-equal outputs', () => {
    const args = {
      initialStatus: { id: '1', name: 'To Do' },
      issueCreated: '2026-04-01T00:00:00.000Z',
      closeAt: '2026-04-05T00:00:00.000Z',
      changelogRows: [
        cl('2026-04-02T00:00:00.000Z', [
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
      ],
    };
    expect(walkStatusHistory(args)).toEqual(walkStatusHistory(args));
  });
});
