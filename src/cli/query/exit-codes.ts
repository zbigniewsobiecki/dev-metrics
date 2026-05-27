export const ExitCode = {
  Success: 0,
  UnexpectedError: 1,
  Misuse: 2,
  PrereqMissing: 3,
  NotInitialized: 4,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];
