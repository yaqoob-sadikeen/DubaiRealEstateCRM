CREATE TABLE `sales_targets` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`month` varchar(7) NOT NULL,
	`deals` smallint NOT NULL DEFAULT 0,
	`viewings` smallint NOT NULL DEFAULT 0,
	`commission` decimal(15,2) NOT NULL DEFAULT 0,
	`set_by_id` varchar(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `sales_targets_id` PRIMARY KEY(`id`),
	CONSTRAINT `sales_targets_user_month_idx` UNIQUE(`user_id`,`month`)
);
--> statement-breakpoint
ALTER TABLE `sales_targets` ADD CONSTRAINT `sales_targets_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales_targets` ADD CONSTRAINT `sales_targets_set_by_id_users_id_fk` FOREIGN KEY (`set_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;