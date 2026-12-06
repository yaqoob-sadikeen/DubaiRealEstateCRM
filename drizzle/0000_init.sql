CREATE TABLE `activities` (
	`id` varchar(36) NOT NULL,
	`summary` varchar(200) NOT NULL,
	`type` enum('note','call','whatsapp','email','meeting','viewing') NOT NULL,
	`notes` text,
	`occurred_at` datetime(3) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`author_id` varchar(36) NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `activities_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `announcements` (
	`id` varchar(36) NOT NULL,
	`title` varchar(160) NOT NULL,
	`message` text NOT NULL,
	`audience` enum('company','team') NOT NULL DEFAULT 'company',
	`team_id` varchar(36),
	`author_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `announcements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `assistant_conversations` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`messages` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `assistant_conversations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `booking_payments` (
	`id` varchar(36) NOT NULL,
	`reference` varchar(80) NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`deal` varchar(200) NOT NULL,
	`amount` decimal(15,2) NOT NULL,
	`currency` enum('AED','USD','INR','LKR') NOT NULL DEFAULT 'AED',
	`status` enum('pending','received') NOT NULL DEFAULT 'pending',
	`due_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `booking_payments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `crm_tasks` (
	`id` varchar(36) NOT NULL,
	`title` varchar(160) NOT NULL,
	`lead_id` varchar(36),
	`assignee_id` varchar(36) NOT NULL,
	`team_id` varchar(36) NOT NULL,
	`due_at` datetime(3) NOT NULL,
	`status` enum('open','completed') NOT NULL DEFAULT 'open',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `crm_tasks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `developers` (
	`id` varchar(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `developers_id` PRIMARY KEY(`id`),
	CONSTRAINT `developers_name_unique` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `leads` (
	`id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`phone` varchar(40) NOT NULL,
	`email` varchar(254),
	`nationality` varchar(80),
	`residence` varchar(80),
	`language` varchar(50),
	`source` enum('Bayut','Property Finder','Meta Ads','Social Media','Events','Referral','Roadshow') NOT NULL,
	`source_detail` varchar(200),
	`stage` enum('new','contacted','qualified','viewing','negotiation','won','lost') NOT NULL DEFAULT 'new',
	`budget` decimal(15,2),
	`currency` enum('AED','INR','LKR','USD','GBP','EUR') NOT NULL DEFAULT 'AED',
	`purpose` enum('end-use','investment','both'),
	`area` varchar(120),
	`bedrooms` varchar(40),
	`financing` enum('cash','mortgage','unknown'),
	`golden_visa` boolean NOT NULL DEFAULT false,
	`next_follow_up` datetime(3),
	`assigned_agent_id` varchar(36),
	`team_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `leads_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `private_notes` (
	`id` varchar(36) NOT NULL,
	`title` varchar(160) NOT NULL DEFAULT 'Private lead note',
	`body` text NOT NULL,
	`lead_id` varchar(36) NOT NULL,
	`owner_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `private_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` varchar(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`developer_id` varchar(36) NOT NULL,
	`area` varchar(120),
	`status` enum('active','sold-out','archived') NOT NULL DEFAULT 'active',
	`summary` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `projects_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `protected_documents` (
	`id` varchar(36) NOT NULL,
	`title` varchar(160) NOT NULL,
	`document_type` enum('passport','emirates-id','visa','proof-of-funds','reservation-form','spa','project-file','other') NOT NULL,
	`lead_id` varchar(36),
	`project_id` varchar(36),
	`team_id` varchar(36) NOT NULL,
	`uploaded_by_id` varchar(36) NOT NULL,
	`file_name` varchar(255) NOT NULL,
	`mime_type` varchar(120) NOT NULL,
	`file_size` int NOT NULL,
	`storage_key` varchar(255) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `protected_documents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `teams` (
	`id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teams_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` varchar(36) NOT NULL,
	`firebase_uid` varchar(128),
	`email` varchar(254) NOT NULL,
	`name` varchar(120) NOT NULL,
	`role` enum('admin','manager','agent') NOT NULL DEFAULT 'agent',
	`team_id` varchar(36),
	`active` boolean NOT NULL DEFAULT false,
	`languages` json NOT NULL DEFAULT ('[]'),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_firebaseUid_unique` UNIQUE(`firebase_uid`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
ALTER TABLE `activities` ADD CONSTRAINT `activities_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `activities` ADD CONSTRAINT `activities_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `activities` ADD CONSTRAINT `activities_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `announcements` ADD CONSTRAINT `announcements_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `announcements` ADD CONSTRAINT `announcements_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assistant_conversations` ADD CONSTRAINT `assistant_conversations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_payments` ADD CONSTRAINT `booking_payments_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_payments` ADD CONSTRAINT `booking_payments_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `crm_tasks` ADD CONSTRAINT `crm_tasks_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `crm_tasks` ADD CONSTRAINT `crm_tasks_assignee_id_users_id_fk` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `crm_tasks` ADD CONSTRAINT `crm_tasks_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_assigned_agent_id_users_id_fk` FOREIGN KEY (`assigned_agent_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `private_notes` ADD CONSTRAINT `private_notes_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `private_notes` ADD CONSTRAINT `private_notes_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_developer_id_developers_id_fk` FOREIGN KEY (`developer_id`) REFERENCES `developers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `protected_documents` ADD CONSTRAINT `protected_documents_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `protected_documents` ADD CONSTRAINT `protected_documents_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `protected_documents` ADD CONSTRAINT `protected_documents_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `protected_documents` ADD CONSTRAINT `protected_documents_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_team_id_teams_id_fk` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activities_lead_idx` ON `activities` (`lead_id`);--> statement-breakpoint
CREATE INDEX `activities_team_idx` ON `activities` (`team_id`);--> statement-breakpoint
CREATE INDEX `activities_occurred_idx` ON `activities` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `assistant_conversations_user_idx` ON `assistant_conversations` (`user_id`);--> statement-breakpoint
CREATE INDEX `booking_payments_reference_idx` ON `booking_payments` (`reference`);--> statement-breakpoint
CREATE INDEX `booking_payments_lead_idx` ON `booking_payments` (`lead_id`);--> statement-breakpoint
CREATE INDEX `booking_payments_team_idx` ON `booking_payments` (`team_id`);--> statement-breakpoint
CREATE INDEX `crm_tasks_team_idx` ON `crm_tasks` (`team_id`);--> statement-breakpoint
CREATE INDEX `crm_tasks_assignee_idx` ON `crm_tasks` (`assignee_id`);--> statement-breakpoint
CREATE INDEX `crm_tasks_due_idx` ON `crm_tasks` (`due_at`);--> statement-breakpoint
CREATE INDEX `leads_name_idx` ON `leads` (`name`);--> statement-breakpoint
CREATE INDEX `leads_phone_idx` ON `leads` (`phone`);--> statement-breakpoint
CREATE INDEX `leads_stage_idx` ON `leads` (`stage`);--> statement-breakpoint
CREATE INDEX `leads_follow_up_idx` ON `leads` (`next_follow_up`);--> statement-breakpoint
CREATE INDEX `leads_agent_idx` ON `leads` (`assigned_agent_id`);--> statement-breakpoint
CREATE INDEX `leads_team_idx` ON `leads` (`team_id`);--> statement-breakpoint
CREATE INDEX `private_notes_lead_idx` ON `private_notes` (`lead_id`);--> statement-breakpoint
CREATE INDEX `private_notes_owner_idx` ON `private_notes` (`owner_id`);--> statement-breakpoint
CREATE INDEX `projects_name_idx` ON `projects` (`name`);--> statement-breakpoint
CREATE INDEX `projects_developer_idx` ON `projects` (`developer_id`);--> statement-breakpoint
CREATE INDEX `protected_documents_lead_idx` ON `protected_documents` (`lead_id`);--> statement-breakpoint
CREATE INDEX `protected_documents_team_idx` ON `protected_documents` (`team_id`);--> statement-breakpoint
CREATE INDEX `users_name_idx` ON `users` (`name`);--> statement-breakpoint
CREATE INDEX `users_team_idx` ON `users` (`team_id`);