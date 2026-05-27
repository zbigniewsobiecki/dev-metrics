import pino, { type Logger } from 'pino';

export type { Logger } from 'pino';

function parseLevel(level: string | undefined): pino.Level {
  const allowed = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;
  if (level && (allowed as readonly string[]).includes(level)) {
    return level as pino.Level;
  }
  return 'info';
}

export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  const level = parseLevel(process.env.DEV_METRICS_LOG_LEVEL);
  const isTty = Boolean(process.stdout.isTTY);

  return pino({
    level,
    base: bindings,
    ...(isTty
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  });
}

export const logger = createLogger();

export function createChildLogger(bindings: Record<string, unknown>): Logger {
  return logger.child(bindings);
}
