CREATE TABLE `integration_keys` (
	`id` varchar(36) NOT NULL,
	`name` varchar(80) NOT NULL,
	`source` enum('Bayut','Property Finder','Meta Ads','Social Media','Events','Referral','Roadshow') NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`key_hash` varchar(64) NOT NULL,
	`key_prefix` varchar(12) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`last_used_at` datetime(3),
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `integration_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `integration_keys_keyHash_unique` UNIQUE(`key_hash`)
);
--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` varchar(36) NOT NULL,
	`name` varchar(80) NOT NULL,
	`body` text NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `message_templates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `properties` (
	`id` varchar(36) NOT NULL,
	`title` varchar(160) NOT NULL,
	`developer` varchar(120),
	`project` varchar(160),
	`area` varchar(120) NOT NULL,
	`property_type` enum('apartment','villa','townhouse','penthouse','office','retail','plot') NOT NULL DEFAULT 'apartment',
	`bedrooms` int NOT NULL DEFAULT 1,
	`bathrooms` int,
	`size_sqft` int,
	`price_aed` decimal(15,2) NOT NULL,
	`market` enum('off-plan','ready','resale') NOT NULL DEFAULT 'ready',
	`status` enum('available','reserved','sold','off-market') NOT NULL DEFAULT 'available',
	`handover` varchar(40),
	`payment_plan` varchar(120),
	`permit_number` varchar(40),
	`description` text,
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `properties_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `viewings` (
	`id` varchar(36) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`property_id` varchar(36),
	`location` varchar(200),
	`scheduled_at` datetime(3) NOT NULL,
	`agent_id` varchar(36) NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`status` enum('scheduled','completed','cancelled','no-show') NOT NULL DEFAULT 'scheduled',
	`outcome` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `viewings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `lead_properties` ADD `property_id` varchar(36);--> statement-breakpoint
ALTER TABLE `leads` ADD `phone_key` varchar(20);--> statement-breakpoint
ALTER TABLE `teams` ADD `assignment_mode` enum('off','round-robin','least-busy') DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE `teams` ADD `last_assigned_user_id` varchar(36);--> statement-breakpoint
ALTER TABLE `integration_keys` ADD CONSTRAINT `integration_keys_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `integration_keys` ADD CONSTRAINT `integration_keys_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `properties` ADD CONSTRAINT `properties_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `viewings` ADD CONSTRAINT `viewings_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `viewings` ADD CONSTRAINT `viewings_property_id_properties_id_fk` FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `viewings` ADD CONSTRAINT `viewings_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `viewings` ADD CONSTRAINT `viewings_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `properties_area_idx` ON `properties` (`area`);--> statement-breakpoint
CREATE INDEX `properties_status_idx` ON `properties` (`status`);--> statement-breakpoint
CREATE INDEX `properties_price_idx` ON `properties` (`price_aed`);--> statement-breakpoint
CREATE INDEX `viewings_lead_idx` ON `viewings` (`lead_id`);--> statement-breakpoint
CREATE INDEX `viewings_team_idx` ON `viewings` (`team_id`);--> statement-breakpoint
CREATE INDEX `viewings_agent_idx` ON `viewings` (`agent_id`);--> statement-breakpoint
CREATE INDEX `viewings_scheduled_idx` ON `viewings` (`scheduled_at`);--> statement-breakpoint
ALTER TABLE `lead_properties` ADD CONSTRAINT `lead_properties_property_id_properties_id_fk` FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `leads_phone_key_idx` ON `leads` (`phone_key`);--> statement-breakpoint
CREATE INDEX `leads_email_idx` ON `leads` (`email`);--> statement-breakpoint
UPDATE `leads` SET `phone_key` = IF(CHAR_LENGTH(REGEXP_REPLACE(`phone`, '[^0-9]', '')) >= 5, RIGHT(REGEXP_REPLACE(`phone`, '[^0-9]', ''), 9), NULL);
