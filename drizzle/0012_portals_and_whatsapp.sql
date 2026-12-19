CREATE TABLE `portal_feeds` (
	`id` varchar(36) NOT NULL,
	`portal` enum('property-finder','bayut') NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`token_prefix` varchar(12) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`last_read_at` datetime(3),
	`created_by_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `portal_feeds_id` PRIMARY KEY(`id`),
	CONSTRAINT `portal_feeds_tokenHash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`id` varchar(36) NOT NULL,
	`lead_id` varchar(36),
	`team_id` varchar(36),
	`direction` enum('in','out') NOT NULL,
	`phone` varchar(20) NOT NULL,
	`body` text NOT NULL,
	`wa_message_id` varchar(128),
	`status` enum('sent','delivered','read','failed','received') NOT NULL,
	`error` varchar(200),
	`author_id` varchar(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `whatsapp_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `whatsapp_messages_waMessageId_unique` UNIQUE(`wa_message_id`)
);
--> statement-breakpoint
ALTER TABLE `properties` ADD `publish_property_finder` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `properties` ADD `publish_bayut` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `portal_feeds` ADD CONSTRAINT `portal_feeds_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `whatsapp_messages_lead_idx` ON `whatsapp_messages` (`lead_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_phone_idx` ON `whatsapp_messages` (`phone`);