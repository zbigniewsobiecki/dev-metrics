import type { ColumnRoleEntry, GateKind } from '../config/schema.js';

export type ClassifiedRoleName = 'active-work' | 'gate' | 'backlog' | 'terminal' | 'unknown';

export interface ClassifiedRole {
  role: ClassifiedRoleName;
  gateKind?: GateKind;
  /** Zero-based index of the rule that matched, or null if fallback was used. */
  ruleIndex: number | null;
}

export interface ClassifyArgs {
  statusName: string | null;
  statusCategoryKey: 'new' | 'indeterminate' | 'done' | null | undefined;
  boardName?: string | null;
  rules: readonly ColumnRoleEntry[];
}

/**
 * Pure status classifier. Walks `rules` first-match-wins over the status name
 * (and optionally the board name, when the rule scopes to one). On miss, falls
 * back to Jira's coarse `statusCategoryKey` per the rule documented in the
 * config schema: `done→terminal`, `new→backlog`, `indeterminate→active-work`,
 * everything else → `unknown`.
 *
 * Knows no specific status names. The caller ships the rules.
 */
export function classifyStatus(args: ClassifyArgs): ClassifiedRole {
  const { statusName, statusCategoryKey, boardName, rules } = args;

  if (statusName !== null && statusName !== undefined) {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (!rule) continue;
      // Board scope: if rule specifies board, must match caller's boardName.
      if (rule.match.board && rule.match.board !== boardName) continue;
      // Name / pattern: at least one must match.
      let nameOk = false;
      if (rule.match.name && rule.match.name === statusName) nameOk = true;
      if (!nameOk && rule.match.namePattern) {
        try {
          const re = compilePattern(rule.match.namePattern);
          if (re.test(statusName)) nameOk = true;
        } catch {
          // Malformed regex in config — ignore the rule rather than crash.
          continue;
        }
      }
      if (!nameOk) continue;

      const result: ClassifiedRole = { role: rule.role, ruleIndex: i };
      if (rule.role === 'gate' && rule.gateKind !== undefined) {
        result.gateKind = rule.gateKind;
      }
      return result;
    }
  }

  // Fallback to statusCategoryKey.
  switch (statusCategoryKey) {
    case 'done':
      return { role: 'terminal', ruleIndex: null };
    case 'new':
      return { role: 'backlog', ruleIndex: null };
    case 'indeterminate':
      return { role: 'active-work', ruleIndex: null };
    default:
      return { role: 'unknown', ruleIndex: null };
  }
}

/**
 * Compile a user-provided pattern string into a RegExp, recognising an inline
 * `(?flags)` prefix in the first position — JavaScript's RegExp does not natively
 * accept that syntax. Supports any subset of `i`, `m`, `s`, `u`, `y`.
 */
function compilePattern(pattern: string): RegExp {
  const m = pattern.match(/^\(\?([imsuy]+)\)(.*)$/s);
  if (m) {
    return new RegExp(m[2] ?? '', m[1] ?? '');
  }
  return new RegExp(pattern);
}
