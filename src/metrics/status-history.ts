/**
 * Shared per-issue Jira status-history primitives.
 *
 * Two pure functions used by CFD (point-in-time status lookup) and flow
 * efficiency (dwell-time accumulation):
 *
 *   parseStatusTransitions  — raw transition list from a changelog row slice
 *   walkStatusHistory       — duration-aware segment stream (entered/left pairs)
 *
 * Neither function touches the DB or logs. Same inputs → same outputs.
 */

export interface StatusTransition {
  /** ISO8601 timestamp of the transition. */
  ts: string;
  fromId: string | null;
  fromName: string | null;
  toId: string;
  toName: string | null;
}

export interface StatusSegment {
  statusId: string | null;
  statusName: string | null;
  /** ISO8601 timestamp when this segment began. */
  enteredAt: string;
  /** ISO8601 timestamp when this segment ended, or null for an in-flight final segment. */
  leftAt: string | null;
}

export interface ChangelogRow {
  created: string;
  itemsJson: string;
}

interface RawChangelogItem {
  field?: string;
  from?: string | number;
  to?: string | number;
  fromString?: string | null;
  toString?: string | null;
}

/**
 * Parse a slice of `jira_issue_changelog` rows into chronologically-sorted
 * status transitions. Non-status items, malformed JSON, and rows missing the
 * `to` status are silently skipped — the walker cannot act on partial data.
 */
export function parseStatusTransitions(rows: readonly ChangelogRow[]): StatusTransition[] {
  const transitions: StatusTransition[] = [];
  for (const row of rows) {
    let items: RawChangelogItem[];
    try {
      const parsed = JSON.parse(row.itemsJson);
      if (!Array.isArray(parsed)) continue;
      items = parsed as RawChangelogItem[];
    } catch {
      continue;
    }
    for (const item of items) {
      if (item.field !== 'status') continue;
      if (item.to === undefined || item.to === null) continue;
      transitions.push({
        ts: row.created,
        fromId: item.from !== undefined && item.from !== null ? String(item.from) : null,
        fromName:
          item.fromString !== undefined && item.fromString !== null ? item.fromString : null,
        toId: String(item.to),
        toName: item.toString !== undefined && item.toString !== null ? item.toString : null,
      });
    }
  }
  transitions.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return transitions;
}

/**
 * Walk one issue's status history as duration-aware segments.
 *
 * The first segment starts at `issueCreated` with `initialStatus`. Each
 * transition closes the previous segment and opens a new one at the
 * transition's timestamp. The final segment closes at `closeAt` (the issue's
 * resolutiondate, or `null` if it's still in-flight).
 *
 * Same-status no-op transitions are skipped.
 */
export function walkStatusHistory(args: {
  initialStatus: { id: string | null; name: string | null };
  issueCreated: string;
  closeAt: string | null;
  changelogRows: readonly ChangelogRow[];
}): StatusSegment[] {
  const { initialStatus, issueCreated, closeAt, changelogRows } = args;
  const transitions = parseStatusTransitions(changelogRows);

  const segments: StatusSegment[] = [];
  let currentId: string | null = initialStatus.id;
  let currentName: string | null = initialStatus.name;
  let currentEnteredAt: string = issueCreated;

  for (const t of transitions) {
    // No-op same-status transitions add no segment.
    if (t.toId === currentId) continue;

    segments.push({
      statusId: currentId,
      statusName: currentName,
      enteredAt: currentEnteredAt,
      leftAt: t.ts,
    });
    currentId = t.toId;
    currentName = t.toName;
    currentEnteredAt = t.ts;
  }

  segments.push({
    statusId: currentId,
    statusName: currentName,
    enteredAt: currentEnteredAt,
    leftAt: closeAt,
  });

  return segments;
}
