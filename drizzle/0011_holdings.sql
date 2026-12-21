CREATE TABLE `holding_classes` (
	`key` text PRIMARY KEY NOT NULL,
	`asset_class` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `holdings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sfin_account_id` integer NOT NULL,
	`external_id` text,
	`symbol` text,
	`description` text NOT NULL,
	`shares` real,
	`market_value_cents` integer NOT NULL,
	`cost_basis_cents` integer,
	`currency` text DEFAULT 'USD' NOT NULL,
	`as_of` text,
	FOREIGN KEY (`sfin_account_id`) REFERENCES `simplefin_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `holdings_account_idx` ON `holdings` (`sfin_account_id`);