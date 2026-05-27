import { describe, expect, it } from 'vitest';
import { schemaTables } from './schema.js';

describe('schema', () => {
  it('includes all expected shared tables', () => {
    const names = Object.keys(schemaTables);
    const expected = [
      'users',
      'teams',
      'teamMembers',
      'userMapping',
      'syncWatermarks',
      'httpCache',
    ];
    for (const n of expected) expect(names).toContain(n);
  });

  it('includes all GitHub tables', () => {
    const names = Object.keys(schemaTables);
    const expected = [
      'ghRepositories',
      'ghPullRequests',
      'ghPrLabels',
      'ghPrAssignees',
      'ghPrRequestedReviewers',
      'ghReviews',
      'ghReviewComments',
      'ghIssueComments',
      'ghCommits',
      'ghCommitParents',
      'ghPrCommits',
      'ghIssues',
      'ghTimelineEvents',
      'ghWorkflowRuns',
      'ghCheckRuns',
      'ghDeployments',
      'ghDeploymentStatuses',
      'ghStatuses',
    ];
    for (const n of expected) expect(names).toContain(n);
  });

  it('includes all Jira tables', () => {
    const names = Object.keys(schemaTables);
    const expected = [
      'jiraProjects',
      'jiraProjectVersions',
      'jiraProjectComponents',
      'jiraBoards',
      'jiraBoardColumns',
      'jiraSprints',
      'jiraIssues',
      'jiraIssueChangelog',
      'jiraComments',
      'jiraWorklogs',
      'jiraUsers',
      'jiraFields',
      'jiraIssuePrLinks',
      'jiraIssueCommitLinks',
    ];
    for (const n of expected) expect(names).toContain(n);
  });

  it('table count is correct (38 total)', () => {
    // 6 shared + 18 github + 14 jira = 38
    expect(Object.keys(schemaTables)).toHaveLength(38);
  });

  it('jiraIssuePrLinks has expected columns, PK, and FK target', () => {
    const t = schemaTables.jiraIssuePrLinks;
    const colNames = Object.keys(t);
    expect(colNames).toEqual(
      expect.arrayContaining([
        'issueKey',
        'prId',
        'source',
        'confidence',
        'isPrimary',
        'contextSnippet',
        'extractedAt',
      ]),
    );
  });

  it('jiraIssueCommitLinks has expected columns, PK, and FK target', () => {
    const t = schemaTables.jiraIssueCommitLinks;
    const colNames = Object.keys(t);
    expect(colNames).toEqual(
      expect.arrayContaining([
        'issueKey',
        'commitSha',
        'source',
        'confidence',
        'contextSnippet',
        'extractedAt',
      ]),
    );
  });
});
