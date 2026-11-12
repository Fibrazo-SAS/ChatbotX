ALTER TYPE "customFieldType" ADD VALUE IF NOT EXISTS 'json';--> statement-breakpoint
-- Global variable names are workspace-wide identifiers resolved by NAME in
-- flows, triggers, messages and JavaScript. Two globals collapsing onto the
-- same uppercase name would be ambiguous, so fail loudly with the offending
-- rows instead of silently picking a winner or dropping data.
DO $$
DECLARE
  duplicates text;
BEGIN
  SELECT string_agg(
           format('workspace %s -> %s (%s rows)', d."workspaceId", d.folded, d.total),
           '; '
         )
  INTO duplicates
  FROM (
    SELECT "workspaceId", upper(btrim("name")) AS folded, count(*) AS total
    FROM "BotField"
    GROUP BY "workspaceId", upper(btrim("name"))
    HAVING count(*) > 1
  ) d;

  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot uppercase global variable names: these collapse onto the same name (%). Rename them first.',
      duplicates;
  END IF;
END
$$;--> statement-breakpoint
-- Legacy globals predate the uppercase convention. Renaming keeps every
-- reference working: lookups and message rendering match names
-- case-insensitively, and flows reference globals by `bot_field:<id>`.
UPDATE "BotField"
SET "name" = upper(btrim("name"))
WHERE "name" <> upper(btrim("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "BotField_workspaceId_name_key" ON "BotField" USING btree (
  "workspaceId" ASC NULLS LAST,
  "name" ASC NULLS LAST
);--> statement-breakpoint
ALTER TABLE "BotField"
  ADD CONSTRAINT "BotField_name_uppercase_check"
  CHECK ("name" = upper(btrim("name")));
