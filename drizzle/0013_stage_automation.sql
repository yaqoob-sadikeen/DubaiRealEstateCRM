CREATE TABLE `workspace_settings` (
	`key` varchar(60) NOT NULL,
	`value` json NOT NULL,
	`updated_by_id` varchar(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `workspace_settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
ALTER TABLE `leads` ADD `missed_calls` smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace_settings` ADD CONSTRAINT `workspace_settings_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;