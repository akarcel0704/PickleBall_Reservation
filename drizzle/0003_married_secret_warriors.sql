ALTER TABLE `reservations` ADD `request_group_code` text;--> statement-breakpoint
ALTER TABLE `reservations` ADD `payment_deadline` integer;--> statement-breakpoint
ALTER TABLE `reservations` ADD `payment_proof_key` text;--> statement-breakpoint
ALTER TABLE `reservations` ADD `payment_proof_mime_type` text;--> statement-breakpoint
ALTER TABLE `reservations` ADD `payment_proof_uploaded_at` integer;--> statement-breakpoint
UPDATE `reservations`
SET `request_group_code` = substr(`confirmation_code`, 1, length(`confirmation_code`) - 3),
    `payment_deadline` = `created_at` + 3600000
WHERE `request_group_code` IS NULL;
