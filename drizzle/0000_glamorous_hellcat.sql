CREATE TABLE `api_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`scope` text NOT NULL,
	`token_hash` text NOT NULL,
	`token_prefix` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_tokens_hash` ON `api_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `artwork_cache` (
	`cache_key` text PRIMARY KEY NOT NULL,
	`art_url` text,
	`local_file` text,
	`status` text NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `consumption_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`kind` text NOT NULL,
	`logged_at` integer NOT NULL,
	`logged_date` text NOT NULL,
	`duration_minutes` integer,
	`progress_percent` real,
	`season` integer,
	`ep_start` integer,
	`ep_end` integer,
	`page_start` integer,
	`page_end` integer,
	`pages_read` integer,
	`rating` real,
	`note` text,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `consumption_logs_date_at` ON `consumption_logs` (`logged_date`,`logged_at`);--> statement-breakpoint
CREATE INDEX `consumption_logs_kind_date` ON `consumption_logs` (`kind`,`logged_date`);--> statement-breakpoint
CREATE INDEX `consumption_logs_item_at` ON `consumption_logs` (`item_id`,`logged_at`);--> statement-breakpoint
CREATE TABLE `game_now_playing` (
	`id` integer PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`external_game_id` text,
	`item_id` text,
	`game_name` text NOT NULL,
	`poster_url` text,
	`started_at` integer,
	`updated_at` integer NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `game_sync_state` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`external_game_id` text NOT NULL,
	`item_id` text,
	`game_name` text NOT NULL,
	`last_playtime_minutes` integer NOT NULL,
	`last_played_at` integer,
	`synced_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `game_sync_state_platform_external` ON `game_sync_state` (`platform`,`external_game_id`);--> statement-breakpoint
CREATE INDEX `game_sync_state_item` ON `game_sync_state` (`item_id`);--> statement-breakpoint
CREATE TABLE `media_items` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`provider` text NOT NULL,
	`external_id` text NOT NULL,
	`title` text NOT NULL,
	`subtitle` text,
	`year` integer,
	`poster_url` text,
	`local_poster` text,
	`runtime_minutes` integer,
	`page_count` integer,
	`episode_count` integer,
	`metadata_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_items_provider_kind_external` ON `media_items` (`provider`,`kind`,`external_id`);--> statement-breakpoint
CREATE INDEX `media_items_kind_title` ON `media_items` (`kind`,`title`);--> statement-breakpoint
CREATE TABLE `music_listens` (
	`id` text PRIMARY KEY NOT NULL,
	`listened_at` integer NOT NULL,
	`listened_date` text NOT NULL,
	`track_name` text NOT NULL,
	`artist_name` text NOT NULL,
	`album_name` text,
	`duration_ms` integer,
	`recording_mbid` text,
	`release_mbid` text,
	`artist_mbid` text,
	`source` text NOT NULL,
	`norm_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `music_listens_at` ON `music_listens` (`listened_at`);--> statement-breakpoint
CREATE INDEX `music_listens_date` ON `music_listens` (`listened_date`);--> statement-breakpoint
CREATE INDEX `music_listens_norm_at` ON `music_listens` (`norm_key`,`listened_at`);--> statement-breakpoint
CREATE INDEX `music_listens_artist_date` ON `music_listens` (`artist_name`,`listened_date`);--> statement-breakpoint
CREATE INDEX `music_listens_album_date` ON `music_listens` (`album_name`,`listened_date`);--> statement-breakpoint
CREATE TABLE `music_now_playing` (
	`id` integer PRIMARY KEY NOT NULL,
	`track_name` text NOT NULL,
	`artist_name` text NOT NULL,
	`album_name` text,
	`duration_ms` integer,
	`art_url` text,
	`updated_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
