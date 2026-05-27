import { z } from 'zod';

export const GitHubConfigSchema = z.object({
  repos: z.array(z.string().regex(/^[^/]+\/[^/]+$/, 'must be owner/repo')).default([]),
});

export const JiraConfigSchema = z.object({
  baseUrl: z.string().url(),
  projects: z.array(z.string()).default([]),
  /**
   * Opt-in: after the standard Jira sync completes, query Atlassian's
   * dev-status API for each issue in the window and write corroborating
   * `source='dev_status_api'` link rows. Never a primary signal; never
   * overwrites local-extraction rows. Per-issue API cost; default false.
   */
  devStatusLinking: z.boolean().default(false),
});

export const TeamMemberSchema = z
  .object({
    githubLogin: z.string().optional(),
    jiraAccountId: z.string().optional(),
    email: z.string().optional(),
  })
  .refine(
    (m) => m.githubLogin || m.jiraAccountId || m.email,
    'team member needs at least one identifier',
  );

export const TeamConfigSchema = z.object({
  name: z.string().min(1),
  timezone: z.string().default('Etc/UTC'),
  workingDays: z.array(z.number().int().min(0).max(6)).optional(),
  workingHours: z.tuple([z.number(), z.number()]).optional(),
  holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  members: z.array(TeamMemberSchema).default([]),
  githubTeams: z.array(z.string()).optional(),
  jiraGroups: z.array(z.string()).optional(),
});

export const DeploySignalEntrySchema = z.object({
  repo: z.string().regex(/^[^/]+\/[^/]+$/),
  strategy: z.enum(['deployments-api', 'default-branch-merges', 'release-tags']),
  releaseTagPattern: z.string().optional(),
});

export const FilterConfigSchema = z.object({
  excludeBots: z.boolean().default(true),
  botPatterns: z.array(z.string()).optional(),
});

// Workflow role a column plays in the flow. Shapes how Stage-Time renders and
// highlights it. "unknown" is reserved for the runtime fallback when we truly
// can't tell — users don't write it in config.
export const ColumnRoleSchema = z.enum(['active-work', 'gate', 'backlog', 'terminal']);

// Gate-cause taxonomy. Only meaningful when role === 'gate'. Fixed vocabulary so
// every downstream renderer (CLI formatter, baseline report, web dashboard)
// can deterministically draw the breakdown. `other` is the escape hatch.
export const GateKindSchema = z.enum(['code-review', 'qa', 'deploy', 'external-blocker', 'other']);

export const ColumnRoleMatchSchema = z
  .object({
    board: z.string().optional(),
    name: z.string().optional(),
    namePattern: z.string().optional(),
  })
  .refine((m) => m.name || m.namePattern, 'match requires `name` or `namePattern`');

export const ColumnRoleEntrySchema = z
  .object({
    match: ColumnRoleMatchSchema,
    role: ColumnRoleSchema,
    gateKind: GateKindSchema.optional(),
    rationale: z.string().optional(),
  })
  .refine((e) => e.gateKind === undefined || e.role === 'gate', {
    message: 'gateKind may only be set when role is "gate"',
    path: ['gateKind'],
  });

export const FlowConfigSchema = z.object({
  // First-match-wins. Unmatched columns fall back to auto-detection from
  // Jira's statusCategory (done → terminal, new → backlog, indeterminate →
  // active-work, null → unknown).
  columnRoles: z.array(ColumnRoleEntrySchema).default([]),
});

export const ConfigSchema = z
  .object({
    github: GitHubConfigSchema.optional(),
    jira: JiraConfigSchema.optional(),
    teams: z.array(TeamConfigSchema).default([]),
    deploy: z.array(DeploySignalEntrySchema).default([]),
    filters: FilterConfigSchema.default({ excludeBots: true }),
    flow: FlowConfigSchema.default({ columnRoles: [] }),
  })
  .strict();

export type Config = z.infer<typeof ConfigSchema>;
export type GitHubConfig = z.infer<typeof GitHubConfigSchema>;
export type JiraConfig = z.infer<typeof JiraConfigSchema>;
export type TeamConfig = z.infer<typeof TeamConfigSchema>;
export type TeamMember = z.infer<typeof TeamMemberSchema>;
export type DeploySignalEntry = z.infer<typeof DeploySignalEntrySchema>;
export type FilterConfig = z.infer<typeof FilterConfigSchema>;
export type FlowConfig = z.infer<typeof FlowConfigSchema>;
export type ColumnRole = z.infer<typeof ColumnRoleSchema>;
export type GateKind = z.infer<typeof GateKindSchema>;
export type ColumnRoleEntry = z.infer<typeof ColumnRoleEntrySchema>;
