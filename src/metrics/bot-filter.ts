import type { FilterConfig } from '../config/schema.js';
import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ component: 'bot-filter' });

export interface BotCandidate {
  login?: string | null;
  type?: string | null;
}

// Compile patterns once per FilterConfig identity. Avoids re-parsing the regex
// on every isBot() call (hot path: every PR × every metric).
const compiledCache = new WeakMap<FilterConfig, RegExp[]>();

function compilePatterns(cfg: FilterConfig): RegExp[] {
  const cached = compiledCache.get(cfg);
  if (cached) return cached;
  const compiled: RegExp[] = [];
  for (const p of cfg.botPatterns ?? []) {
    try {
      compiled.push(new RegExp(p));
    } catch (err) {
      log.warn({ err, pattern: p }, 'malformed bot pattern in config');
    }
  }
  compiledCache.set(cfg, compiled);
  return compiled;
}

export function isBot(u: BotCandidate, cfg?: FilterConfig): boolean {
  if (u.type === 'Bot') return true;
  if (!u.login) return false;
  if (u.login.endsWith('[bot]')) return true;
  if (!cfg) return false;
  for (const re of compilePatterns(cfg)) {
    if (re.test(u.login)) return true;
  }
  return false;
}
