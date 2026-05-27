export type OutputFormat = 'json' | 'table' | 'csv';

export function detectFormat(opts: { tty: boolean; explicit?: OutputFormat }): OutputFormat {
  if (opts.explicit) return opts.explicit;
  return opts.tty ? 'table' : 'json';
}

export function shouldUseColor(opts: { tty: boolean; noColor: boolean }): boolean {
  return opts.tty && !opts.noColor;
}

export function shouldUseUnicode(opts: { lang?: string; lcAll?: string }): boolean {
  const candidate = opts.lang ?? opts.lcAll;
  if (!candidate) return false;
  return /utf-?8/i.test(candidate);
}
