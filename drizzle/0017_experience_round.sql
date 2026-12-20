CREATE TABLE `follow_up_runs` (
	`id` varchar(36) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`step` varchar(40) NOT NULL,
	`outcome` varchar(20) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `follow_up_runs_id` PRIMARY KEY(`id`),
	CONSTRAINT `follow_up_runs_lead_step_idx` UNIQUE(`lead_id`,`step`)
);
--> statement-breakpoint
CREATE TABLE `known_devices` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`device_hash` varchar(64) NOT NULL,
	`device` varchar(120),
	`last_seen_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `known_devices_id` PRIMARY KEY(`id`),
	CONSTRAINT `known_devices_user_device_idx` UNIQUE(`user_id`,`device_hash`)
);
--> statement-breakpoint
CREATE TABLE `lead_mentions` (
	`id` varchar(36) NOT NULL,
	`activity_id` varchar(36) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`author_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `lead_mentions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `service_status` (
	`service` varchar(40) NOT NULL,
	`last_ok_at` datetime(3),
	`last_error_at` datetime(3),
	`last_error` varchar(200),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `service_status_service` PRIMARY KEY(`service`)
);
--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `new_device` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `known_device_id` varchar(36);--> statement-breakpoint
ALTER TABLE `users` ADD `quiet_hours` json;--> statement-breakpoint
ALTER TABLE `follow_up_runs` ADD CONSTRAINT `follow_up_runs_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `known_devices` ADD CONSTRAINT `known_devices_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_mentions` ADD CONSTRAINT `lead_mentions_activity_id_activities_id_fk` FOREIGN KEY (`activity_id`) REFERENCES `activities`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_mentions` ADD CONSTRAINT `lead_mentions_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_mentions` ADD CONSTRAINT `lead_mentions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_mentions` ADD CONSTRAINT `lead_mentions_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `lead_mentions_user_idx` ON `lead_mentions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `lead_mentions_lead_idx` ON `lead_mentions` (`lead_id`);--> statement-breakpoint
ALTER TABLE `user_sessions` ADD CONSTRAINT `user_sessions_known_device_id_known_devices_id_fk` FOREIGN KEY (`known_device_id`) REFERENCES `known_devices`(`id`) ON DELETE set null ON UPDATE no action;