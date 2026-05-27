CREATE TABLE `gh_check_runs` (
	`id` integer PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`head_sha` text,
	`status` text,
	`conclusion` text,
	`name` text,
	`started_at` text,
	`completed_at` text,
	`check_suite_id` integer,
	`app_slug` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gh_check_runs_sha_idx` ON `gh_check_runs` (`head_sha`);--> statement-breakpoint
CREATE TABLE `gh_commit_parents` (
	`child_sha` text NOT NULL,
	`parent_sha` text NOT NULL,
	`ordinal` integer NOT NULL,
	PRIMARY KEY(`child_sha`, `parent_sha`),
	FOREIGN KEY (`child_sha`) REFERENCES `gh_commits`(`sha`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `gh_commits` (
	`sha` text PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`author_user_id` integer,
	`author_name` text,
	`author_email` text,
	`authored_at` text,
	`committer_user_id` integer,
	`committer_name` text,
	`committer_email` text,
	`committed_at` text,
	`message` text,
	`tree_sha` text,
	`additions` integer,
	`deletions` integer,
	`total` integer,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`committer_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_commits_repo_idx` ON `gh_commits` (`repo_id`);--> statement-breakpoint
CREATE INDEX `gh_commits_authored_at_idx` ON `gh_commits` (`authored_at`);--> statement-breakpoint
CREATE TABLE `gh_deployment_statuses` (
	`id` integer PRIMARY KEY NOT NULL,
	`deployment_id` integer NOT NULL,
	`state` text NOT NULL,
	`environment` text,
	`environment_url` text,
	`creator_id` integer,
	`created_at` text,
	`updated_at` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`deployment_id`) REFERENCES `gh_deployments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`creator_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_deployment_statuses_deployment_idx` ON `gh_deployment_statuses` (`deployment_id`);--> statement-breakpoint
CREATE TABLE `gh_deployments` (
	`id` integer PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`sha` text NOT NULL,
	`ref` text,
	`environment` text,
	`task` text,
	`creator_id` integer,
	`production_environment` integer DEFAULT false NOT NULL,
	`transient_environment` integer DEFAULT false NOT NULL,
	`created_at` text,
	`updated_at` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`creator_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_deployments_repo_idx` ON `gh_deployments` (`repo_id`);--> statement-breakpoint
CREATE TABLE `gh_issue_comments` (
	`id` integer PRIMARY KEY NOT NULL,
	`issue_or_pr_id` integer NOT NULL,
	`repo_id` integer NOT NULL,
	`user_id` integer,
	`body` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`author_association` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_issue_comments_repo_idx` ON `gh_issue_comments` (`repo_id`);--> statement-breakpoint
CREATE TABLE `gh_issues` (
	`id` integer PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`number` integer NOT NULL,
	`state` text NOT NULL,
	`state_reason` text,
	`title` text NOT NULL,
	`body` text,
	`user_id` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`closed_at` text,
	`closed_by_user_id` integer,
	`milestone_id` integer,
	`is_pr` integer DEFAULT false NOT NULL,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`closed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gh_issues_repo_number_idx` ON `gh_issues` (`repo_id`,`number`);--> statement-breakpoint
CREATE TABLE `gh_pr_assignees` (
	`pr_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	PRIMARY KEY(`pr_id`, `user_id`),
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `gh_pr_commits` (
	`pr_id` integer NOT NULL,
	`sha` text NOT NULL,
	`ordinal` integer NOT NULL,
	PRIMARY KEY(`pr_id`, `sha`),
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `gh_pr_labels` (
	`pr_id` integer NOT NULL,
	`label_name` text NOT NULL,
	PRIMARY KEY(`pr_id`, `label_name`),
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `gh_pr_requested_reviewers` (
	`pr_id` integer NOT NULL,
	`user_id` integer,
	`team_id` integer,
	`kind` text NOT NULL,
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gh_pr_req_rev_pr_idx` ON `gh_pr_requested_reviewers` (`pr_id`);--> statement-breakpoint
CREATE TABLE `gh_pull_requests` (
	`id` integer PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`number` integer NOT NULL,
	`state` text NOT NULL,
	`draft` integer DEFAULT false NOT NULL,
	`merged` integer DEFAULT false NOT NULL,
	`merged_at` text,
	`closed_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer,
	`title` text NOT NULL,
	`body` text,
	`base_ref` text,
	`head_ref` text,
	`base_sha` text,
	`head_sha` text,
	`merge_commit_sha` text,
	`additions` integer,
	`deletions` integer,
	`changed_files` integer,
	`commits_count` integer,
	`author_association` text,
	`mergeable_state` text,
	`review_decision` text,
	`auto_merge_enabled` integer DEFAULT false NOT NULL,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gh_pr_repo_number_idx` ON `gh_pull_requests` (`repo_id`,`number`);--> statement-breakpoint
CREATE INDEX `gh_pr_updated_at_idx` ON `gh_pull_requests` (`updated_at`);--> statement-breakpoint
CREATE INDEX `gh_pr_merged_at_idx` ON `gh_pull_requests` (`merged_at`);--> statement-breakpoint
CREATE TABLE `gh_repositories` (
	`id` integer PRIMARY KEY NOT NULL,
	`full_name` text NOT NULL,
	`owner_login` text NOT NULL,
	`default_branch` text DEFAULT 'main' NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`pushed_at` text,
	`raw_json` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gh_repositories_full_name_idx` ON `gh_repositories` (`full_name`);--> statement-breakpoint
CREATE TABLE `gh_review_comments` (
	`id` integer PRIMARY KEY NOT NULL,
	`pr_id` integer NOT NULL,
	`review_id` integer,
	`in_reply_to_id` integer,
	`user_id` integer,
	`path` text,
	`position` integer,
	`original_position` integer,
	`line` integer,
	`original_line` integer,
	`start_line` integer,
	`side` text,
	`commit_id` text,
	`original_commit_id` text,
	`body` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`review_id`) REFERENCES `gh_reviews`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_review_comments_pr_idx` ON `gh_review_comments` (`pr_id`);--> statement-breakpoint
CREATE TABLE `gh_reviews` (
	`id` integer PRIMARY KEY NOT NULL,
	`pr_id` integer NOT NULL,
	`user_id` integer,
	`state` text NOT NULL,
	`submitted_at` text,
	`commit_id` text,
	`body` text,
	`author_association` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`pr_id`) REFERENCES `gh_pull_requests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_reviews_pr_idx` ON `gh_reviews` (`pr_id`);--> statement-breakpoint
CREATE INDEX `gh_reviews_submitted_at_idx` ON `gh_reviews` (`submitted_at`);--> statement-breakpoint
CREATE TABLE `gh_statuses` (
	`id` integer PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`sha` text NOT NULL,
	`state` text NOT NULL,
	`context` text,
	`description` text,
	`target_url` text,
	`creator_id` integer,
	`created_at` text,
	`updated_at` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`creator_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_statuses_sha_idx` ON `gh_statuses` (`sha`);--> statement-breakpoint
CREATE TABLE `gh_timeline_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`issue_or_pr_id` integer NOT NULL,
	`repo_id` integer NOT NULL,
	`event` text NOT NULL,
	`actor_user_id` integer,
	`created_at` text,
	`commit_sha` text,
	`external_id` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_timeline_issue_idx` ON `gh_timeline_events` (`issue_or_pr_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `gh_timeline_dedupe_idx` ON `gh_timeline_events` (`issue_or_pr_id`,`event`,`external_id`);--> statement-breakpoint
CREATE TABLE `gh_workflow_runs` (
	`id` integer PRIMARY KEY NOT NULL,
	`repo_id` integer NOT NULL,
	`workflow_id` integer,
	`name` text,
	`head_branch` text,
	`head_sha` text,
	`event` text,
	`status` text,
	`conclusion` text,
	`run_number` integer,
	`run_attempt` integer,
	`run_started_at` text,
	`created_at` text,
	`updated_at` text,
	`triggering_actor_id` integer,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `gh_repositories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`triggering_actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gh_workflow_runs_repo_idx` ON `gh_workflow_runs` (`repo_id`);--> statement-breakpoint
CREATE INDEX `gh_workflow_runs_created_at_idx` ON `gh_workflow_runs` (`created_at`);--> statement-breakpoint
CREATE TABLE `http_cache` (
	`url` text PRIMARY KEY NOT NULL,
	`etag` text,
	`last_modified` text,
	`fetched_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`body_json` text
);
--> statement-breakpoint
CREATE TABLE `jira_board_columns` (
	`board_id` integer NOT NULL,
	`ordinal` integer NOT NULL,
	`name` text NOT NULL,
	`status_ids_json` text DEFAULT '[]' NOT NULL,
	`min_wip` integer,
	`max_wip` integer,
	PRIMARY KEY(`board_id`, `ordinal`),
	FOREIGN KEY (`board_id`) REFERENCES `jira_boards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `jira_boards` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text,
	`project_id` text,
	`filter_id` integer,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `jira_projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `jira_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`issue_id` text NOT NULL,
	`author_account_id` text,
	`created` text NOT NULL,
	`updated` text,
	`body_adf` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`issue_id`) REFERENCES `jira_issues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jira_comments_issue_idx` ON `jira_comments` (`issue_id`);--> statement-breakpoint
CREATE TABLE `jira_fields` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text,
	`name` text NOT NULL,
	`custom` integer DEFAULT false NOT NULL,
	`schema_type` text,
	`schema_custom` text,
	`raw_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jira_issue_changelog` (
	`id` text PRIMARY KEY NOT NULL,
	`issue_id` text NOT NULL,
	`author_account_id` text,
	`created` text NOT NULL,
	`items_json` text NOT NULL,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`issue_id`) REFERENCES `jira_issues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jira_changelog_issue_idx` ON `jira_issue_changelog` (`issue_id`);--> statement-breakpoint
CREATE INDEX `jira_changelog_created_idx` ON `jira_issue_changelog` (`created`);--> statement-breakpoint
CREATE TABLE `jira_issues` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`project_id` text NOT NULL,
	`issuetype` text,
	`status_id` text,
	`status_name` text,
	`status_category_key` text,
	`priority` text,
	`resolution` text,
	`reporter_account_id` text,
	`assignee_account_id` text,
	`creator_account_id` text,
	`created` text NOT NULL,
	`updated` text NOT NULL,
	`resolutiondate` text,
	`duedate` text,
	`parent_key` text,
	`story_points` real,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `jira_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jira_issues_key_idx` ON `jira_issues` (`key`);--> statement-breakpoint
CREATE INDEX `jira_issues_project_idx` ON `jira_issues` (`project_id`);--> statement-breakpoint
CREATE INDEX `jira_issues_updated_idx` ON `jira_issues` (`updated`);--> statement-breakpoint
CREATE TABLE `jira_project_components` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`lead_account_id` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `jira_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `jira_project_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`released` integer DEFAULT false NOT NULL,
	`release_date` text,
	`archived` integer DEFAULT false NOT NULL,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `jira_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `jira_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`project_type_key` text,
	`simplified` integer DEFAULT false NOT NULL,
	`style` text,
	`lead_account_id` text,
	`raw_json` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jira_projects_key_idx` ON `jira_projects` (`key`);--> statement-breakpoint
CREATE TABLE `jira_sprints` (
	`id` integer PRIMARY KEY NOT NULL,
	`origin_board_id` integer,
	`name` text NOT NULL,
	`state` text,
	`goal` text,
	`start_date` text,
	`end_date` text,
	`complete_date` text,
	`created_date` text,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`origin_board_id`) REFERENCES `jira_boards`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `jira_users` (
	`account_id` text PRIMARY KEY NOT NULL,
	`display_name` text,
	`email_address` text,
	`account_type` text,
	`active` integer DEFAULT true NOT NULL,
	`raw_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jira_worklogs` (
	`id` text PRIMARY KEY NOT NULL,
	`issue_id` text NOT NULL,
	`author_account_id` text,
	`created` text NOT NULL,
	`updated` text,
	`started` text,
	`time_spent_seconds` integer,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`issue_id`) REFERENCES `jira_issues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jira_worklogs_issue_idx` ON `jira_worklogs` (`issue_id`);--> statement-breakpoint
CREATE TABLE `sync_watermarks` (
	`resource_kind` text NOT NULL,
	`scope_key` text NOT NULL,
	`last_updated_at` text,
	`last_cursor` text,
	PRIMARY KEY(`resource_kind`, `scope_key`)
);
--> statement-breakpoint
CREATE TABLE `team_members` (
	`team_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	PRIMARY KEY(`team_id`, `user_id`),
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `teams` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`timezone` text DEFAULT 'Etc/UTC' NOT NULL,
	`working_days` text,
	`working_hours` text,
	`holidays_json` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teams_name_idx` ON `teams` (`name`);--> statement-breakpoint
CREATE TABLE `user_mapping` (
	`github_user_id` integer PRIMARY KEY NOT NULL,
	`jira_account_id` text,
	`confidence` text,
	`verified` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`github_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY NOT NULL,
	`login` text NOT NULL,
	`type` text,
	`name` text,
	`email` text,
	`raw_json` text DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_login_idx` ON `users` (`login`);