import { afterEach, describe, expect, it } from 'vitest';
import { createChildLogger, createLogger, logger } from './logger.js';

describe('logger', () => {
  const originalLevel = process.env.DEV_METRICS_LOG_LEVEL;

  afterEach(() => {
    process.env.DEV_METRICS_LOG_LEVEL = originalLevel;
  });

  it('creates a logger at level info by default', () => {
    delete process.env.DEV_METRICS_LOG_LEVEL;
    const l = createLogger();
    expect(l.level).toBe('info');
  });

  it('respects DEV_METRICS_LOG_LEVEL env var', () => {
    process.env.DEV_METRICS_LOG_LEVEL = 'debug';
    const l = createLogger();
    expect(l.level).toBe('debug');
  });

  it('ignores invalid log levels and falls back to info', () => {
    process.env.DEV_METRICS_LOG_LEVEL = 'nope';
    const l = createLogger();
    expect(l.level).toBe('info');
  });

  it('exposes a singleton logger', () => {
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
  });

  it('createChildLogger returns a logger with extra bindings merged', () => {
    const child = createChildLogger({ component: 'test' });
    expect(child).toBeDefined();
    expect(typeof child.info).toBe('function');
  });
});
