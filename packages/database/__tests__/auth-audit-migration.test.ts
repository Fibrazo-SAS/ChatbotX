import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const AUTH_AUDIT_FK = /ALTER TABLE "AuthAuditLog".+FOREIGN KEY/
const migrationPath = fileURLToPath(
  new URL(
    "../drizzle/20261110172703_auth-audit/migration.sql",
    import.meta.url,
  ),
)

describe("immutable authentication audit migration", () => {
  test("has no cascading foreign key and blocks UPDATE, DELETE and TRUNCATE", async () => {
    const sql = await readFile(migrationPath, "utf8")
    expect(sql).toContain('CREATE TABLE "AuthAuditLog"')
    expect(sql).not.toMatch(AUTH_AUDIT_FK)
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON "AuthAuditLog"')
    expect(sql).toContain('BEFORE TRUNCATE ON "AuthAuditLog"')
    expect(sql).toContain('"authAuditView" boolean DEFAULT false NOT NULL')
    expect(sql).toContain('"authAuditExport" boolean DEFAULT false NOT NULL')
  })
})
