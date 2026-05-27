CREATE TABLE `jira_sprint_reports` (
	`sprint_id` integer PRIMARY KEY NOT NULL,
	`board_id` integer NOT NULL,
	`completed_count` integer DEFAULT 0 NOT NULL,
	`not_completed_count` integer DEFAULT 0 NOT NULL,
	`punted_count` integer DEFAULT 0 NOT NULL,
	`completed_in_another_sprint_count` integer DEFAULT 0 NOT NULL,
	`added_during_sprint_count` integer DEFAULT 0 NOT NULL,
	`fetched_at` text NOT NULL,
	`raw_json` text NOT NULL,
	FOREIGN KEY (`sprint_id`) REFERENCES `jira_sprints`(`id`) ON UPDATE no action ON DELETE cascade
);
