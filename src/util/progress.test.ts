import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConsoleProgressSink,
  formatRateLimit,
  RecordingProgressSink,
  withProgress,
} from './progress.js';

describe('RecordingProgressSink', () => {
  it('reports start, tick, end events', () => {
    const sink = new RecordingProgressSink();
    sink.start('job1', 10, 'doing things');
    sink.tick('job1');
    sink.tick('job1', 4);
    sink.end('job1');

    const kinds = sink.events.map((e) => e.kind);
    expect(kinds).toEqual(['start', 'tick', 'tick', 'end']);
    expect(sink.events[2]?.current).toBe(5);
  });

  it('supports multiple concurrent trackers', () => {
    const sink = new RecordingProgressSink();
    sink.start('a', 3, 'a');
    sink.start('b', 5, 'b');
    sink.tick('a');
    sink.tick('b', 2);
    expect(sink.trackers.get('a')?.current).toBe(1);
    expect(sink.trackers.get('b')?.current).toBe(2);
  });

  it('ticking beyond total is allowed (over-tick records)', () => {
    const sink = new RecordingProgressSink();
    sink.start('x', 2, 'x');
    sink.tick('x');
    sink.tick('x');
    sink.tick('x');
    const last = sink.events.at(-1);
    expect(last?.kind).toBe('tick');
    expect(last?.current).toBe(3);
  });

  it('note is recorded', () => {
    const sink = new RecordingProgressSink();
    sink.start('x', 1, 'x');
    sink.note('x', 'hello');
    expect(sink.events.some((e) => e.kind === 'note' && e.msg === 'hello')).toBe(true);
  });
});

describe('formatRateLimit', () => {
  it('produces a readable string', () => {
    const s = formatRateLimit({
      remaining: 3000,
      limit: 5000,
      resetAt: new Date('2026-04-17T12:00:00Z'),
    });
    expect(s).toContain('3000/5000');
    expect(s).toContain('60%');
    expect(s).toContain('2026-04-17T12:00:00.000Z');
  });

  it('handles zero limit gracefully', () => {
    const s = formatRateLimit({ remaining: 0, limit: 0 });
    expect(s).toContain('0/0');
  });
});

describe('ConsoleProgressSink', () => {
  // biome-ignore lint/suspicious/noExplicitAny: spying on process.stderr.write has hard-to-type overloads
  let writeSpy: any;

  beforeEach(() => {
    writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    writeSpy.mockRestore();
    // Defensively restore real timers in case a test threw between useFakeTimers/useRealTimers.
    vi.useRealTimers();
  });

  it('prints every 5% step when total is known', () => {
    const sink = new ConsoleProgressSink(60_000);
    sink.start('x', 100, 'x');
    for (let i = 0; i < 100; i++) sink.tick('x');
    sink.end('x');
    const outputs = writeSpy.mock.calls.map((c: unknown[]) => String(c[0]));
    const ticks = outputs.filter((s: string) => s.includes('… x'));
    // Should print at roughly every 5% → ~20 prints (step = ceil(100/20) = 5)
    expect(ticks.length).toBeGreaterThanOrEqual(18);
    expect(ticks.length).toBeLessThanOrEqual(21);
  });

  it('prints every ~10 ticks when total is unknown', () => {
    const sink = new ConsoleProgressSink(60_000);
    sink.start('y', 0, 'y');
    for (let i = 0; i < 30; i++) sink.tick('y');
    sink.end('y');
    const outputs = writeSpy.mock.calls.map((c: unknown[]) => String(c[0]));
    const ticks = outputs.filter((s: string) => s.includes('… y'));
    expect(ticks.length).toBeGreaterThanOrEqual(3);
  });

  it('emits a heartbeat when idle', async () => {
    vi.useFakeTimers();
    const sink = new ConsoleProgressSink(100);
    sink.start('hb', 0, 'hb');
    await vi.advanceTimersByTimeAsync(250);
    const outputs = writeSpy.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(outputs.some((s: string) => s.includes('still working'))).toBe(true);
    sink.end('hb');
    vi.useRealTimers();
  });
});

describe('withProgress', () => {
  it('emits start and end around fn body and returns its value', async () => {
    const sink = new RecordingProgressSink();
    const result = await withProgress(sink, 'job', 3, 'doing it', async (tick, note) => {
      tick();
      note('halfway');
      tick(2);
      return 'ok';
    });
    expect(result).toBe('ok');
    const kinds = sink.events.map((e) => e.kind);
    expect(kinds).toEqual(['start', 'tick', 'note', 'tick', 'end']);
  });

  it('calls end() even when fn throws', async () => {
    const sink = new RecordingProgressSink();
    await expect(
      withProgress(sink, 'job', 1, 'x', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const kinds = sink.events.map((e) => e.kind);
    expect(kinds).toEqual(['start', 'end']);
  });

  it('is a no-op when sink is undefined', async () => {
    const out = await withProgress(undefined, 'x', 0, 'x', async (tick, note) => {
      tick();
      note('still works');
      return 42;
    });
    expect(out).toBe(42);
  });
});
