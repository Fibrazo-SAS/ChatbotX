CREATE TYPE "inactivityMarkerMode" AS ENUM('none', 'user', 'agent', 'either');--> statement-breakpoint
CREATE TYPE "conversationTypeQueueMode" AS ENUM('all', 'specific');--> statement-breakpoint
CREATE TABLE "InactivityMarker" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"countryCode" text NOT NULL,
	"mode" "inactivityMarkerMode" NOT NULL,
	"graySeconds" bigint,
	"greenSeconds" bigint,
	"yellowSeconds" bigint,
	"redSeconds" bigint,
	CONSTRAINT "InactivityMarker_country_check" CHECK ("countryCode" ~ '^[A-Z]{2}$'),
	CONSTRAINT "InactivityMarker_seconds_check" CHECK (("graySeconds" IS NULL OR "graySeconds" BETWEEN 0 AND 9007199254740991)
        AND ("greenSeconds" IS NULL OR "greenSeconds" BETWEEN 0 AND 9007199254740991)
        AND ("yellowSeconds" IS NULL OR "yellowSeconds" BETWEEN 0 AND 9007199254740991)
        AND ("redSeconds" IS NULL OR "redSeconds" BETWEEN 0 AND 9007199254740991)),
	CONSTRAINT "InactivityMarker_enabled_thresholds_check" CHECK ("mode" = 'none' OR ("greenSeconds" IS NOT NULL AND "yellowSeconds" IS NOT NULL AND "redSeconds" IS NOT NULL)),
	CONSTRAINT "InactivityMarker_red_yellow_check" CHECK ("redSeconds" > "yellowSeconds")
);
--> statement-breakpoint
CREATE TABLE "ChatSettings" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"prioritizeFewerQueues" boolean DEFAULT false NOT NULL,
	"assignReplyToAgent" boolean DEFAULT false NOT NULL,
	"readOnlyOnReply" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ConversationType" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"typeId" text NOT NULL,
	"name" text NOT NULL,
	"condition" jsonb,
	"queueMode" "conversationTypeQueueMode" DEFAULT 'all'::"conversationTypeQueueMode" NOT NULL,
	CONSTRAINT "ConversationType_identity_check" CHECK (length(trim("typeId")) > 0 AND "typeId" = trim("typeId") AND length(trim("name")) > 0),
	CONSTRAINT "ConversationType_condition_check" CHECK ("condition" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "ConversationTypeQueue" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"workspaceId" bigint NOT NULL,
	"conversationTypeId" bigint NOT NULL,
	"attentionQueueId" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "InactivityMarker_workspace_country_key" ON "InactivityMarker" ("workspaceId","countryCode");--> statement-breakpoint
CREATE UNIQUE INDEX "ChatSettings_workspaceId_key" ON "ChatSettings" ("workspaceId");--> statement-breakpoint
CREATE UNIQUE INDEX "ConversationType_workspaceId_typeId_key" ON "ConversationType" ("workspaceId","typeId");--> statement-breakpoint
CREATE UNIQUE INDEX "ConversationType_id_workspaceId_key" ON "ConversationType" ("id","workspaceId");--> statement-breakpoint
CREATE UNIQUE INDEX "ConversationTypeQueue_type_queue_key" ON "ConversationTypeQueue" ("conversationTypeId","attentionQueueId");--> statement-breakpoint
CREATE INDEX "ConversationTypeQueue_attentionQueueId_idx" ON "ConversationTypeQueue" ("attentionQueueId");--> statement-breakpoint
ALTER TABLE "InactivityMarker" ADD CONSTRAINT "InactivityMarker_workspaceId_Workspace_id_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ChatSettings" ADD CONSTRAINT "ChatSettings_workspaceId_Workspace_id_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "ConversationType" ADD CONSTRAINT "ConversationType_workspaceId_Workspace_id_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ConversationTypeQueue" ADD CONSTRAINT "ConversationTypeQueue_type_workspace_fkey" FOREIGN KEY ("conversationTypeId","workspaceId") REFERENCES "ConversationType"("id","workspaceId") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ConversationTypeQueue" ADD CONSTRAINT "ConversationTypeQueue_queue_workspace_fkey" FOREIGN KEY ("attentionQueueId","workspaceId") REFERENCES "AttentionQueue"("id","workspaceId");