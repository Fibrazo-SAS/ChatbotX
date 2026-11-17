CREATE TABLE "ConversationSysbrazoIdentificationIntent" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"conversationId" bigint NOT NULL,
	"intentVersion" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "identityVersion" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ConversationSysbrazoIntent_workspace_conversation_key" ON "ConversationSysbrazoIdentificationIntent" ("workspaceId","conversationId");--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoIdentificationIntent" ADD CONSTRAINT "ConversationSysbrazoIdentificationIntent_nBVfOnVKiXBN_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoIdentificationIntent" ADD CONSTRAINT "ConversationSysbrazoIdentificationIntent_tSqUtjYnfrkj_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;