import { describe, expect, it } from 'vitest';
import { ExitCode } from './exit-codes.js';

describe('ExitCode enum', () => {
  it('Success is 0', () => expect(ExitCode.Success).toBe(0));
  it('UnexpectedError is 1', () => expect(ExitCode.UnexpectedError).toBe(1));
  it('Misuse is 2', () => expect(ExitCode.Misuse).toBe(2));
  it('PrereqMissing is 3', () => expect(ExitCode.PrereqMissing).toBe(3));
  it('NotInitialized is 4', () => expect(ExitCode.NotInitialized).toBe(4));
});
