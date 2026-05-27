import { describe, expect, it, vi } from 'vitest';
import { createChildLogger } from './logger.js';
import { phase } from './phase.js';

describe('phase', () => {
  it('returns the inner value', async () => {
    const log = createChildLogger({ test: 'phase' });
    const result = await phase(log, { repo: 'a/b' }, 'thing', async () => 42);
    expect(result).toBe(42);
  });

  it('logs start and done with context', async () => {
    const log = createChildLogger({ test: 'phase' });
    const infoSpy = vi.spyOn(log, 'info');
    await phase(
      log,
      { repo: 'a/b' },
      'fetch',
      async () => ({ count: 7 }),
      (r) => ({ count: r.count }),
    );

    expect(infoSpy).toHaveBeenCalledTimes(2);
    expect(infoSpy.mock.calls[0]?.[0]).toEqual({ repo: 'a/b', phase: 'fetch' });
    expect(infoSpy.mock.calls[0]?.[1]).toBe('starting phase');
    expect(infoSpy.mock.calls[1]?.[0]).toEqual({ repo: 'a/b', phase: 'fetch', count: 7 });
    expect(infoSpy.mock.calls[1]?.[1]).toBe('phase done');
  });

  it('propagates throws and does not log "phase done"', async () => {
    const log = createChildLogger({ test: 'phase' });
    const infoSpy = vi.spyOn(log, 'info');
    await expect(
      phase(log, {}, 'boom', async () => {
        throw new Error('nope');
      }),
    ).rejects.toThrow('nope');
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(infoSpy.mock.calls[0]?.[1]).toBe('starting phase');
  });
});
