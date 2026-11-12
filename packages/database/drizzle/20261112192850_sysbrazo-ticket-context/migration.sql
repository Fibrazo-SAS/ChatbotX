ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "hasOpenTicket" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "hasMassiveIncident" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "openTicketCount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "openTicketDisplayIds" text[] DEFAULT ARRAY[]::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "ticketStatusVerified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ConversationSysbrazoClientContext" ADD COLUMN "ticketStatusCheckedAt" timestamp(6) with time zone;