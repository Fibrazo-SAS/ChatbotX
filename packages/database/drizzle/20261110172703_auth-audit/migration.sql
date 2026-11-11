CREATE TYPE "authAuditChannel" AS ENUM('email', 'phone', 'whatsapp');--> statement-breakpoint
CREATE TYPE "authAuditCountry" AS ENUM('co', 'ar', 'unknown');--> statement-breakpoint
CREATE TYPE "authAuditEvent" AS ENUM('sign_in_success', 'sign_in_rejected', 'email_magic_link_requested', 'email_magic_link_used', 'sign_out', 'sign_out_inactivity', 'access_link_requested', 'access_link_used', 'access_link_expired', 'password_reset_requested', 'password_reset_completed', 'password_reset_failed', 'account_locked', 'account_unlocked', 'user_deactivated', 'recaptcha_disabled', 'recaptcha_enabled');--> statement-breakpoint
CREATE TYPE "authAuditMethod" AS ENUM('google', 'email', 'access_link');--> statement-breakpoint
CREATE TYPE "authAuditResult" AS ENUM('success', 'rejected');--> statement-breakpoint
CREATE TABLE "AuthAuditLog" (
	"id" bigint PRIMARY KEY,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL,
	"country" "authAuditCountry" NOT NULL,
	"userId" bigint,
	"userName" text,
	"userEmail" text,
	"attemptedIdentifier" text,
	"method" "authAuditMethod",
	"channel" "authAuditChannel",
	"targetUserId" bigint,
	"targetUserName" text,
	"targetUserEmail" text,
	"event" "authAuditEvent" NOT NULL,
	"result" "authAuditResult" NOT NULL,
	"reason" text,
	"ipAddress" text,
	"userAgent" text,
	"actorUserId" bigint,
	"actorUserName" text,
	"actorUserEmail" text
);
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN "authAuditView" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN "authAuditExport" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "AuthAuditLog_createdAt_id_idx" ON "AuthAuditLog" ("createdAt" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "AuthAuditLog_country_createdAt_idx" ON "AuthAuditLog" ("country","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "AuthAuditLog_event_createdAt_idx" ON "AuthAuditLog" ("event","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "AuthAuditLog_result_createdAt_idx" ON "AuthAuditLog" ("result","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "AuthAuditLog_userEmail_createdAt_idx" ON "AuthAuditLog" ("userEmail","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "AuthAuditLog_attemptedIdentifier_createdAt_idx" ON "AuthAuditLog" ("attemptedIdentifier","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "AuthAuditLog_ipAddress_createdAt_idx" ON "AuthAuditLog" ("ipAddress","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE FUNCTION "reject_auth_audit_mutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuthAuditLog is append-only' USING ERRCODE = '42501';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "AuthAuditLog_reject_update_delete"
  BEFORE UPDATE OR DELETE ON "AuthAuditLog"
  FOR EACH ROW EXECUTE FUNCTION "reject_auth_audit_mutation"();--> statement-breakpoint
CREATE TRIGGER "AuthAuditLog_reject_truncate"
  BEFORE TRUNCATE ON "AuthAuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_auth_audit_mutation"();
