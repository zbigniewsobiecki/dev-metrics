export interface ProgressSink {
  start(id: string, total: number, label: string): void;
  tick(id: string, n?: number): void;
  note(id: string, msg: string): void;
  end(id: string): void;
}

interface TrackerState {
  total: number;
  current: number;
  label: string;
  startedAt: number;
  lastTickAt: number;
  lastPrintedAt: number;
  lastHeartbeatAt: number;
}

export interface RecordedEvent {
  kind: 'start' | 'tick' | 'note' | 'end' | 'heartbeat';
  id: string;
  total?: number;
  current?: number;
  label?: string;
  msg?: string;
}

export class RecordingProgressSink implements ProgressSink {
  readonly events: RecordedEvent[] = [];
  readonly trackers = new Map<string, TrackerState>();

  start(id: string, total: number, label: string): void {
    const now = Date.now();
    this.trackers.set(id, {
      total,
      current: 0,
      label,
      startedAt: now,
      lastTickAt: now,
      lastPrintedAt: now,
      lastHeartbeatAt: now,
    });
    this.events.push({ kind: 'start', id, total, label });
  }

  tick(id: string, n: number = 1): void {
    const t = this.trackers.get(id);
    if (!t) {
      this.events.push({ kind: 'tick', id, current: n });
      return;
    }
    t.current += n;
    t.lastTickAt = Date.now();
    this.events.push({ kind: 'tick', id, current: t.current, total: t.total });
  }

  note(id: string, msg: string): void {
    this.events.push({ kind: 'note', id, msg });
  }

  end(id: string): void {
    this.events.push({ kind: 'end', id });
    this.trackers.delete(id);
  }
}

const DEFAULT_HEARTBEAT_MS = 10_000;

export class ConsoleProgressSink implements ProgressSink {
  private readonly trackers = new Map<string, TrackerState>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly heartbeatMs: number;

  constructor(heartbeatMs = DEFAULT_HEARTBEAT_MS) {
    this.heartbeatMs = heartbeatMs;
  }

  private ensureHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => this.heartbeatTick(), this.heartbeatMs).unref();
  }

  private heartbeatTick(): void {
    const now = Date.now();
    for (const [_id, t] of this.trackers) {
      const idleMs = now - t.lastTickAt;
      const sinceLastHeartbeat = now - t.lastHeartbeatAt;
      if (idleMs >= this.heartbeatMs && sinceLastHeartbeat >= this.heartbeatMs) {
        const totalStr = t.total > 0 ? `${t.total}` : '?';
        const secs = Math.round(idleMs / 1000);
        process.stderr.write(
          `  ⏱ ${t.label} — still working (${t.current}/${totalStr}, ${secs}s since last tick)\n`,
        );
        t.lastHeartbeatAt = now;
      }
    }
    // Stop heartbeat if nothing is running
    if (this.trackers.size === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  start(id: string, total: number, label: string): void {
    const now = Date.now();
    this.trackers.set(id, {
      total,
      current: 0,
      label,
      startedAt: now,
      lastTickAt: now,
      lastPrintedAt: now,
      lastHeartbeatAt: now,
    });
    const totalStr = total > 0 ? `${total}` : '?';
    process.stderr.write(`▶ ${label} (0/${totalStr})\n`);
    this.ensureHeartbeat();
  }

  private shouldPrintTick(t: TrackerState): boolean {
    // When total is known, print at every 5% step (cap at 20 lines).
    if (t.total > 0) {
      const step = Math.max(1, Math.ceil(t.total / 20));
      return t.current % step === 0 || t.current === t.total;
    }
    // When total unknown, print every 10 ticks OR every 3 seconds (whichever first).
    const now = Date.now();
    return t.current % 10 === 0 || now - t.lastPrintedAt >= 3000;
  }

  tick(id: string, n: number = 1): void {
    const t = this.trackers.get(id);
    if (!t) return;
    t.current += n;
    const now = Date.now();
    t.lastTickAt = now;
    if (this.shouldPrintTick(t)) {
      const totalStr = t.total > 0 ? `${t.total}` : '?';
      const pct = t.total > 0 ? ` ${Math.round((t.current / t.total) * 100)}%` : '';
      process.stderr.write(`  … ${t.label} (${t.current}/${totalStr})${pct}\n`);
      t.lastPrintedAt = now;
    }
  }

  note(id: string, msg: string): void {
    const t = this.trackers.get(id);
    const label = t?.label ?? id;
    process.stderr.write(`  ↳ ${label}: ${msg}\n`);
    if (t) t.lastTickAt = Date.now();
  }

  end(id: string): void {
    const t = this.trackers.get(id);
    if (t) {
      const ms = Date.now() - t.startedAt;
      const totalStr = t.total > 0 ? `${t.total}` : `${t.current}`;
      process.stderr.write(`✓ ${t.label} (${t.current}/${totalStr}) in ${ms}ms\n`);
    }
    this.trackers.delete(id);
    if (this.trackers.size === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}

export interface RateLimitStatus {
  remaining: number;
  limit: number;
  resetAt?: Date | null;
}

export function formatRateLimit(r: RateLimitStatus): string {
  const pct = r.limit > 0 ? Math.round((r.remaining / r.limit) * 100) : 0;
  const reset = r.resetAt ? ` (reset ${r.resetAt.toISOString()})` : '';
  return `${r.remaining}/${r.limit} (${pct}%)${reset}`;
}

/**
 * Wrap a long-running task with start/end progress markers, guaranteeing
 * `end()` fires even when `fn` throws. Pass the inner tick/note callbacks
 * through to the body so it can report intra-task progress without re-typing
 * the id/label every line.
 */
export async function withProgress<T>(
  sink: ProgressSink | undefined,
  id: string,
  total: number,
  label: string,
  fn: (tick: (n?: number) => void, note: (msg: string) => void) => Promise<T>,
): Promise<T> {
  sink?.start(id, total, label);
  try {
    return await fn(
      (n) => sink?.tick(id, n),
      (msg) => sink?.note(id, msg),
    );
  } finally {
    sink?.end(id);
  }
}
