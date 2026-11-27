CREATE TYPE "attentionQueueTransferMode" AS ENUM('all', 'none', 'specific');--> statement-breakpoint
CREATE TABLE "AttentionQueueDestination" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"sourceId" bigint NOT NULL,
	"destinationId" bigint NOT NULL,
	CONSTRAINT "AttentionQueueDestination_not_self_check" CHECK ("sourceId" <> "destinationId")
);
--> statement-breakpoint
CREATE TABLE "AttentionQueue" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"inboxTeamId" bigint NOT NULL,
	"queueId" text NOT NULL,
	"name" text NOT NULL,
	"useDefaults" boolean NOT NULL,
	"slots" integer,
	"averageSessionMinutes" integer,
	"userTimeoutSeconds" integer,
	"agentTimeoutSeconds" integer,
	"skillLevel" integer,
	"tagId" bigint,
	"transferMode" "attentionQueueTransferMode" NOT NULL,
	CONSTRAINT "AttentionQueue_parameters_check" CHECK (("useDefaults" AND "slots" IS NULL AND "averageSessionMinutes" IS NULL AND "userTimeoutSeconds" IS NULL AND "agentTimeoutSeconds" IS NULL AND "skillLevel" IS NULL) OR (NOT "useDefaults" AND "slots" IS NOT NULL AND "slots" >= 0 AND "averageSessionMinutes" IS NOT NULL AND "averageSessionMinutes" >= 0 AND "userTimeoutSeconds" IS NOT NULL AND "userTimeoutSeconds" >= 0 AND "agentTimeoutSeconds" IS NOT NULL AND "agentTimeoutSeconds" >= 0 AND "skillLevel" IS NOT NULL AND "skillLevel" >= 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "AttentionQueueDestination_source_destination_key" ON "AttentionQueueDestination" ("sourceId","destinationId");--> statement-breakpoint
CREATE UNIQUE INDEX "AttentionQueue_workspaceId_queueId_key" ON "AttentionQueue" ("workspaceId","queueId");--> statement-breakpoint
CREATE UNIQUE INDEX "AttentionQueue_inboxTeamId_key" ON "AttentionQueue" ("inboxTeamId");--> statement-breakpoint
CREATE UNIQUE INDEX "AttentionQueue_id_workspaceId_key" ON "AttentionQueue" ("id","workspaceId");--> statement-breakpoint
CREATE UNIQUE INDEX "InboxTeam_id_workspaceId_key" ON "InboxTeam" ("id","workspaceId");--> statement-breakpoint
CREATE UNIQUE INDEX "Tag_id_workspaceId_key" ON "Tag" ("id","workspaceId");--> statement-breakpoint
ALTER TABLE "AttentionQueueDestination" ADD CONSTRAINT "AttentionQueueDestination_source_workspace_fkey" FOREIGN KEY ("sourceId","workspaceId") REFERENCES "AttentionQueue"("id","workspaceId") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "AttentionQueueDestination" ADD CONSTRAINT "AttentionQueueDestination_destination_workspace_fkey" FOREIGN KEY ("destinationId","workspaceId") REFERENCES "AttentionQueue"("id","workspaceId") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "AttentionQueue" ADD CONSTRAINT "AttentionQueue_workspaceId_Workspace_id_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "AttentionQueue" ADD CONSTRAINT "AttentionQueue_tagId_Tag_id_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "AttentionQueue" ADD CONSTRAINT "AttentionQueue_inboxTeamId_workspaceId_fkey" FOREIGN KEY ("inboxTeamId","workspaceId") REFERENCES "InboxTeam"("id","workspaceId");--> statement-breakpoint
ALTER TABLE "AttentionQueue" ADD CONSTRAINT "AttentionQueue_tagId_workspaceId_fkey" FOREIGN KEY ("tagId","workspaceId") REFERENCES "Tag"("id","workspaceId");