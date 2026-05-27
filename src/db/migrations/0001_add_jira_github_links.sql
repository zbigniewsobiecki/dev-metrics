CREATE TABLE `jira_issue_commit_links` (
	`issue_key` text NOT NULL,
	`commit_sha` text NOT NULL,
	`source` text NOT NULL,
	`confidence` text NOT NULL,
	`context_snippet` text,
	`extracted_at` text NOT NULL,
	PRIMARY KEY(`issue_key`, `commit_sha`, `source`),
	FOREIGN KEY (`commit_sha`) REFERENCES `gh_commits`(`sha`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jira_issue_commit_links_issue_idx` ON `jira_issue_commit_links` (`issue_key`);--> statement-breakpoint
CREATE INDEX `jira_issue_commit_links_commit_idx` ON `jira_issue_commit_links` (`commit_sha`);--> statement-breakpoint
CREATE TABLE `jira_issue_pr_links` (
	`issue_key` text NOT NULL,
	`pr_id` integer NOT NULL,
	`source` text NOT NULL,
	`confidence` text NOT NULL,
	`is_primary` integer DEFAULT false NOT NULL,
	`context_snippet` text,
	`extracted_at` text NOT NULL,
	PRIMARY KEY(`issue_key`, `pr_id`, `source`),
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jira_issue_pr_links_issue_idx` ON `jira_issue_pr_links` (`issue_key`);--> statement-breakpoint
CREATE INDEX `jira_issue_pr_links_pr_idx` ON `jira_issue_pr_links` (`pr_id`);