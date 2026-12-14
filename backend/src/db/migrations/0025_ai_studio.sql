ALTER TABLE `npcs` ADD `voice` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `npcs` ADD `hooks` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `npcs` ADD `stat_block` text;
--> statement-breakpoint
CREATE TABLE `studio_generations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`prompt` text NOT NULL,
	`result_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'complete' NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `studio_images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`generation_id` integer,
	`filename` text NOT NULL,
	`prompt` text NOT NULL,
	`seed` integer,
	`style` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`generation_id`) REFERENCES `studio_generations`(`id`) ON UPDATE no action ON DELETE no action
);
