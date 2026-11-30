CREATE TABLE "building_times" (
	"building_id" uuid NOT NULL,
	"until" date NOT NULL,
	"time" integer,
	CONSTRAINT "building_times_building_id_until_pk" PRIMARY KEY("building_id","until")
);
--> statement-breakpoint
ALTER TABLE "building_times" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "building_times" ADD CONSTRAINT "building_times_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;