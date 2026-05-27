/*
 * Shared vocabulary for the Jira ↔ GitHub link extractor.
 *
 * `LinkSource` and `LinkConfidence` are persisted as text columns in
 * `jira_issue_pr_links` and `jira_issue_commit_links`. Do not change the
 * string values without a migration.
 */

export type LinkSource =
  | 'branch'
  | 'title'
  | 'body'
  | 'commit_msg'
  | 'commit_footer'
  | 'dev_status_api';

export type LinkConfidence = 'strong' | 'medium' | 'weak';

export interface ExtractedLink {
  issueKey: string;
  source: LinkSource;
  confidence: LinkConfidence;
  contextSnippet: string;
}

export type RejectionReason =
  | 'not_in_allowlist'
  | 'inside_code_block'
  | 'inside_url'
  | 'word_boundary';

export interface RejectedMatch {
  rawToken: string;
  reason: RejectionReason;
  source: LinkSource;
  contextSnippet: string;
}

export interface ExtractorInput {
  source: LinkSource;
  text: string;
  allowlist: ReadonlySet<string>;
  /**
   * When true, the text is treated as a commit body: Git-trailer lines
   * matching `Refs|Closes|Fixes|Jira|Issue: KEY-123` at the end are
   * re-tagged as `commit_footer` at strong confidence.
   */
  isCommitBody?: boolean;
}

export interface ExtractorResult {
  links: ExtractedLink[];
  rejected: RejectedMatch[];
}
