CREATE TABLE `calendar_feeds` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`last_read_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `calendar_feeds_id` PRIMARY KEY(`id`),
	CONSTRAINT `calendar_feeds_userId_unique` UNIQUE(`user_id`),
	CONSTRAINT `calendar_feeds_tokenHash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `commission_payouts` (
	`id` varchar(36) NOT NULL,
	`deal_id` varchar(36) NOT NULL,
	`agent_id` varchar(36) NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`amount_aed` decimal(15,2) NOT NULL,
	`paid_at` datetime(3) NOT NULL,
	`reference` varchar(80),
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `commission_payouts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `mfa_secret` varchar(200);--> statement-breakpoint
ALTER TABLE `users` ADD `mfa_enabled_at` datetime(3);--> statement-breakpoint
ALTER TABLE `users` ADD `mfa_recovery_codes` json;--> statement-breakpoint
ALTER TABLE `users` ADD `mfa_last_step` int;--> statement-breakpoint
ALTER TABLE `calendar_feeds` ADD CONSTRAINT `calendar_feeds_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payouts` ADD CONSTRAINT `commission_payouts_deal_id_deals_id_fk` FOREIGN KEY (`deal_id`) REFERENCES `deals`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payouts` ADD CONSTRAINT `commission_payouts_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payouts` ADD CONSTRAINT `commission_payouts_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payouts` ADD CONSTRAINT `commission_payouts_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `commission_payouts_deal_idx` ON `commission_payouts` (`deal_id`);--> statement-breakpoint
CREATE INDEX `commission_payouts_agent_idx` ON `commission_payouts` (`agent_id`);--> statement-breakpoint
CREATE INDEX `commission_payouts_paid_idx` ON `commission_payouts` (`paid_at`);--> statement-breakpoint
CREATE INDEX `leads_stage_updated_idx` ON `leads` (`stage`,`updated_at`);