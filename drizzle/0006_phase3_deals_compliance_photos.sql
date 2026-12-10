CREATE TABLE `deals` (
	`id` varchar(36) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`property_id` varchar(36),
	`title` varchar(200) NOT NULL,
	`deal_type` enum('off-plan','secondary','rental') NOT NULL DEFAULT 'secondary',
	`stage` enum('reserved','contract','transfer','completed','cancelled') NOT NULL DEFAULT 'reserved',
	`price_aed` decimal(15,2) NOT NULL,
	`commission_pct` decimal(5,2) NOT NULL,
	`commission_aed` decimal(15,2) NOT NULL,
	`agent_share_pct` decimal(5,2) NOT NULL DEFAULT 50,
	`commission_received_aed` decimal(15,2) NOT NULL DEFAULT 0,
	`payment_method` enum('bank-transfer','mortgage','cheque','cash','virtual-assets','mixed'),
	`cash_amount_aed` decimal(15,2),
	`aml_report_ref` varchar(60),
	`agent_id` varchar(36) NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`expected_close_at` datetime(3),
	`closed_at` datetime(3),
	`cancel_reason` varchar(200),
	`notes` text,
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `deals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `kyc_records` (
	`id` varchar(36) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`checks` json NOT NULL,
	`risk_level` enum('low','medium','high'),
	`source_of_funds` varchar(300),
	`pep_match` boolean NOT NULL DEFAULT false,
	`sanctions_match` boolean NOT NULL DEFAULT false,
	`updated_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `kyc_records_id` PRIMARY KEY(`id`),
	CONSTRAINT `kyc_records_leadId_unique` UNIQUE(`lead_id`)
);
--> statement-breakpoint
CREATE TABLE `property_photos` (
	`id` varchar(36) NOT NULL,
	`property_id` varchar(36) NOT NULL,
	`storage_key` varchar(255) NOT NULL,
	`mime_type` varchar(100) NOT NULL,
	`file_size` int NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`uploaded_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `property_photos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `booking_payments` ADD `deal_id` varchar(36);--> statement-breakpoint
ALTER TABLE `booking_payments` ADD `received_at` datetime(3);--> statement-breakpoint
ALTER TABLE `deals` ADD CONSTRAINT `deals_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deals` ADD CONSTRAINT `deals_property_id_properties_id_fk` FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deals` ADD CONSTRAINT `deals_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deals` ADD CONSTRAINT `deals_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deals` ADD CONSTRAINT `deals_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `kyc_records` ADD CONSTRAINT `kyc_records_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `kyc_records` ADD CONSTRAINT `kyc_records_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `property_photos` ADD CONSTRAINT `property_photos_property_id_properties_id_fk` FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `property_photos` ADD CONSTRAINT `property_photos_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `deals_lead_idx` ON `deals` (`lead_id`);--> statement-breakpoint
CREATE INDEX `deals_team_idx` ON `deals` (`team_id`);--> statement-breakpoint
CREATE INDEX `deals_agent_idx` ON `deals` (`agent_id`);--> statement-breakpoint
CREATE INDEX `deals_stage_idx` ON `deals` (`stage`);--> statement-breakpoint
CREATE INDEX `property_photos_property_idx` ON `property_photos` (`property_id`);--> statement-breakpoint
ALTER TABLE `booking_payments` ADD CONSTRAINT `booking_payments_deal_id_deals_id_fk` FOREIGN KEY (`deal_id`) REFERENCES `deals`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `booking_payments_deal_idx` ON `booking_payments` (`deal_id`);