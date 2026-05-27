import type { Logger } from './logger.js';

/**
 * Run an async sync phase with structured start/done log markers.
 *
 * `summarize` lets the caller add result-derived fields to the "phase done"
 * log line — typically a count or duration the orchestrator wants visible.
 */
export async function phase<T>(
  log: Logger,
  ctx: Record<string, unknown>,
  name: string,
  fn: () => Promise<T>,
  summarize?: (r: T) => Record<string, unknown>,
): Promise<T> {
  log.info({ ...ctx, phase: name }, 'starting phase');
  const result = await fn();
  log.info({ ...ctx, phase: name, ...(summarize?.(result) ?? {}) }, 'phase done');
  return result;
}
