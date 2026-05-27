import { describe, expect, it } from 'vitest';
import { buildProgram } from './index.js';

describe('buildProgram', () => {
  it('exposes init, sync, and serve subcommands', async () => {
    const p = await buildProgram();
    const names = p.commands.map((c) => c.name());
    expect(names).toContain('init');
    expect(names).toContain('sync');
    expect(names).toContain('serve');
  });

  it('has a version', async () => {
    const p = await buildProgram();
    expect(p.version()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('has a description', async () => {
    const p = await buildProgram();
    expect(p.description()).toMatch(/metrics/i);
  });
});
