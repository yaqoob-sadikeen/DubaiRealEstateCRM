CREATE TABLE `lead_properties` (
	`id` varchar(36) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`detail` varchar(200),
	`price` varchar(80),
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `lead_properties_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `leads` MODIFY COLUMN `area` varchar(255);--> statement-breakpoint
ALTER TABLE `leads` ADD `whatsapp` varchar(40);--> statement-breakpoint
ALTER TABLE `leads` ADD `budget_min` decimal(15,2);--> statement-breakpoint
ALTER TABLE `leads` ADD `lost_reason` varchar(200);--> statement-breakpoint
ALTER TABLE `leads` ADD `archived_at` datetime(3);--> statement-breakpoint
ALTER TABLE `lead_properties` ADD CONSTRAINT `lead_properties_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_properties` ADD CONSTRAINT `lead_properties_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `lead_properties_lead_idx` ON `lead_properties` (`lead_id`);