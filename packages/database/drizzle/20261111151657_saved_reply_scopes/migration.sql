CREATE TYPE "savedReplyScope" AS ENUM('mine', 'team');--> statement-breakpoint
ALTER TABLE "SavedReply" ADD COLUMN "scope" "savedReplyScope";--> statement-breakpoint
ALTER TABLE "SavedReply" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "SavedReply" ADD COLUMN "textDocument" jsonb;--> statement-breakpoint
-- Abort without rewriting legacy shortcuts if any workspace contains duplicates.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM "SavedReply"
    WHERE nullif(lower(btrim(ltrim(btrim("shortcut"), '/'))), '') IS NOT NULL
    GROUP BY "workspaceId", nullif(lower(btrim(ltrim(btrim("shortcut"), '/'))), '')
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'SavedReply has duplicate normalized shortcuts; resolve them before applying this migration';
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX "SavedReply_workspaceId_shortcut_normalized_key" ON "SavedReply" ("workspaceId",nullif(lower(btrim(ltrim(btrim("shortcut"), '/'))), ''));
