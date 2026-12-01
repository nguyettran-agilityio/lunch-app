CREATE TYPE "public"."history_kind" AS ENUM('status', 'edit', 'reportMissing');--> statement-breakpoint
CREATE TYPE "public"."line_kind" AS ENUM('fixed', 'plate');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('placed', 'confirmed', 'preparing', 'delivering', 'delivered', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."refund_reason" AS ENUM('cancel', 'edit', 'reject', 'closedDay', 'building');--> statement-breakpoint
CREATE TABLE "cart_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"customer_id" uuid NOT NULL,
	"date" date NOT NULL,
	"kind" "line_kind" NOT NULL,
	"dish_id" uuid,
	"picks" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"qty" integer NOT NULL,
	"added_price" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "cart_lines_qty" CHECK ("cart_lines"."qty" BETWEEN 1 AND 99)
);
--> statement-breakpoint
ALTER TABLE "cart_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "order_counters" (
	"date" date PRIMARY KEY NOT NULL,
	"last" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "order_history" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"kind" "history_kind" NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "order_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"kind" "line_kind" NOT NULL,
	"dish_id" uuid,
	"picks" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"qty" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"date" date NOT NULL,
	"building_id" uuid NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" "order_status" NOT NULL,
	"received" integer DEFAULT 0 NOT NULL,
	"missing" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"end_reason" "refund_reason",
	"kept" boolean DEFAULT false NOT NULL,
	"shop_note" text DEFAULT '' NOT NULL,
	"refund_to" jsonb,
	"placed_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "orders_date_code_unique" UNIQUE("date","code")
);
--> statement-breakpoint
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cart_lines" ADD CONSTRAINT "cart_lines_customer_id_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_lines" ADD CONSTRAINT "cart_lines_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_history" ADD CONSTRAINT "order_history_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cart_lines_customer_date_idx" ON "cart_lines" USING btree ("customer_id","date");--> statement-breakpoint
CREATE INDEX "orders_date_placed_at_idx" ON "orders" USING btree ("date","placed_at");