ALTER TABLE `studio_images` ADD `negative_prompt` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `studio_images` ADD `checkpoint` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `studio_images` ADD `workflow` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `studio_images` ADD `feature` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `studio_images` ADD `campaign_id` integer;
--> statement-breakpoint
ALTER TABLE `studio_images` ADD `favorite` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `studio_images` ADD `tags` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
CREATE TABLE `studio_image_uses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`image_id` integer NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` integer NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`image_id`) REFERENCES `studio_images`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `studio_image_use_unique` ON `studio_image_uses` (`image_id`,`entity_type`,`entity_id`);
