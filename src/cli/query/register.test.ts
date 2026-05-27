import { Command } from 'commander';
import { describe, expect, it } from 'vitest';
import { registerQueryCommands } from './register.js';

/**
 * The anti-pattern guardrail. Spec 004 AC #17 says the CLI MUST NEVER ship a
 * per-engineer leaderboard surface. This test walks the registered commander
 * tree and asserts no subcommand or option matches any known leaderboard
 * pattern.
 *
 * Any new CLI flag that looks like a ranking / per-engineer view fails here.
 * That's deliberate — the test is the enforcement, not a style guide.
 */
describe('query CLI: anti-pattern guardrail', () => {
  const FORBIDDEN_FLAGS = [
    '--engineer',
    '--by-user',
    '--by-author',
    '--rank',
    '--ranked',
    '--per-engineer',
    '--leaderboard',
  ];

  const FORBIDDEN_SUB_NAMES = ['leaderboard', 'rank', 'ranking'];

  it('ships none of the forbidden flags or subcommand names', () => {
    const program = new Command('dev-metrics');
    registerQueryCommands(program);

    const allOptions: string[] = [];
    const allSubNames: string[] = [];

    for (const sub of program.commands) {
      allSubNames.push(sub.name());
      for (const opt of sub.options) {
        allOptions.push(opt.long ?? '');
        allOptions.push(opt.short ?? '');
      }
    }

    for (const forbidden of FORBIDDEN_FLAGS) {
      expect(
        allOptions,
        `forbidden flag ${forbidden} appeared in commander registry`,
      ).not.toContain(forbidden);
    }
    for (const forbidden of FORBIDDEN_SUB_NAMES) {
      expect(allSubNames, `forbidden subcommand "${forbidden}" appeared`).not.toContain(forbidden);
    }
  });

  it('registers all nine expected subcommands (incl. `links` from spec 005)', () => {
    const program = new Command('dev-metrics');
    registerQueryCommands(program);
    const names = program.commands.map((c) => c.name());
    expect(names).toEqual(
      expect.arrayContaining([
        'list',
        'get',
        'trend',
        'pr',
        'issue',
        'links',
        'scope',
        'boards',
        'catalog',
      ]),
    );
  });

  it('links command has no per-engineer grouping option', () => {
    const program = new Command('dev-metrics');
    registerQueryCommands(program);
    const links = program.commands.find((c) => c.name() === 'links');
    expect(links).toBeDefined();
    const opts = (links?.options ?? []).map((o) => o.long ?? '');
    expect(opts).not.toContain('--by-author');
    expect(opts).not.toContain('--by-engineer');
    expect(opts).not.toContain('--by-user');
    expect(opts).not.toContain('--group-by');
  });
});
