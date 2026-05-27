import chalk from 'chalk';

export interface NBadgeOpts {
  unicode: boolean;
  color: boolean;
}

type Band = 'red' | 'amber' | 'green';

function bandFor(n: number): Band {
  if (n < 30) return 'red';
  if (n < 100) return 'amber';
  return 'green';
}

export function formatNBadge(n: number, opts: NBadgeOpts): string {
  const band = bandFor(n);
  const core = `n=${n}`;

  if (opts.unicode) {
    const glyph = band === 'red' ? '🔴' : band === 'amber' ? '🟡' : '🟢';
    return opts.color ? `${core} ${colorize(glyph, band)}` : `${core} ${glyph}`;
  }

  const asciiSuffix = band === 'red' ? '!!' : band === 'amber' ? '!' : 'OK';
  return opts.color ? `${core} ${colorize(asciiSuffix, band)}` : `${core} ${asciiSuffix}`;
}

function colorize(s: string, band: Band): string {
  if (band === 'red') return chalk.red(s);
  if (band === 'amber') return chalk.yellow(s);
  return chalk.green(s);
}
