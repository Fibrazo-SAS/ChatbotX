ALTER TABLE "SavedReply" ADD COLUMN "inboxTeamId" bigint;--> statement-breakpoint
ALTER TABLE "SavedReply" ADD CONSTRAINT "SavedReply_inboxTeamId_InboxTeam_id_fkey" FOREIGN KEY ("inboxTeamId") REFERENCES "InboxTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
-- Team replies created before inbox teams were linked had no team assigned.
-- Revert them to the legacy state instead of guessing a team.
UPDATE "SavedReply" SET "scope" = NULL WHERE "scope" = 'team';--> statement-breakpoint
CREATE INDEX "SavedReply_inboxTeamId_idx" ON "SavedReply" ("inboxTeamId");--> statement-breakpoint
ALTER TABLE "SavedReply" ADD CONSTRAINT "SavedReply_team_requires_inboxTeamId_check" CHECK ("scope" <> 'team' OR "inboxTeamId" IS NOT NULL);
