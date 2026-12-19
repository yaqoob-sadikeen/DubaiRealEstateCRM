ALTER TABLE `kyc_records` ADD `id_type` enum('emirates-id','passport','id-card');--> statement-breakpoint
ALTER TABLE `kyc_records` ADD `id_number` varchar(30);--> statement-breakpoint
ALTER TABLE `kyc_records` ADD `id_expiry` varchar(10);--> statement-breakpoint
ALTER TABLE `kyc_records` ADD `date_of_birth` varchar(10);--> statement-breakpoint
ALTER TABLE `kyc_records` ADD `id_nationality` varchar(3);