import { APIError } from "better-auth"
import { describe, expect, test } from "vitest"
import { resolveAuthAuditEvent } from "../src/server"

describe("Better Auth audit event mapping", () => {
  test("captures a completed email sign-in with its user snapshot", () => {
    expect(
      resolveAuthAuditEvent("1", {
        path: "/sign-in/email",
        body: { email: "a@example.com", password: "never-log-me" },
        newSession: { user: { id: "8", name: "A", email: "a@example.com" } },
      }),
    ).toEqual([
      {
        tenantId: "1",
        event: "sign_in_success",
        result: "success",
        method: "email",
        userId: "8",
        userName: "A",
        userEmail: "a@example.com",
      },
    ])
  })

  test("captures rejected email with attempted identifier, not password or raw error", () => {
    const events = resolveAuthAuditEvent("1", {
      path: "/sign-in/email",
      body: { email: "missing@example.com", password: "secret" },
      returned: new APIError("UNAUTHORIZED", {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "secret",
      }),
    })
    expect(events).toEqual([
      {
        tenantId: "1",
        event: "sign_in_rejected",
        result: "rejected",
        method: "email",
        attemptedIdentifier: "missing@example.com",
        reason: "invalid_credentials",
      },
    ])
    expect(JSON.stringify(events)).not.toContain("secret")
  })

  test("does not count an OAuth initiation as a successful sign-in", () => {
    expect(
      resolveAuthAuditEvent("1", {
        path: "/sign-in/social",
        body: { provider: "google" },
        returned: { url: "https://google.com" },
      }),
    ).toEqual([])
  })

  test("records Google callback success only after a session is created", () => {
    expect(
      resolveAuthAuditEvent("1", {
        path: "/callback/:id",
        params: { id: "google" },
        returned: new APIError("FOUND", { message: "redirect" }),
        newSession: { user: { id: "5", name: "G", email: "g@example.com" } },
      }),
    ).toEqual([
      {
        tenantId: "1",
        event: "sign_in_success",
        result: "success",
        method: "google",
        userId: "5",
        userName: "G",
        userEmail: "g@example.com",
      },
    ])
    expect(
      resolveAuthAuditEvent("1", {
        path: "/callback/:id",
        params: { id: "google" },
        returned: new APIError(
          "FOUND",
          { message: "redirect" },
          new Headers({
            location: "https://app.example.com/login?error=invalid_code",
          }),
        ),
      })[0],
    ).toMatchObject({ event: "sign_in_rejected", method: "google" })
    expect(
      resolveAuthAuditEvent("1", {
        path: "/callback/:id",
        params: { id: "google" },
        returned: new APIError(
          "FOUND",
          undefined,
          new Headers({ location: "https://app.example.com/account" }),
        ),
      }),
    ).toEqual([])
    expect(
      resolveAuthAuditEvent("1", {
        path: "/callback/:id",
        params: { id: "facebook" },
        newSession: { user: { id: "5" } },
      }),
    ).toEqual([])
  })

  test("separates email magic-link request and consumption from phone access links", () => {
    expect(
      resolveAuthAuditEvent("1", {
        path: "/sign-in/magic-link",
        body: { email: "a@example.com" },
        returned: { status: true },
      })[0],
    ).toMatchObject({
      event: "email_magic_link_requested",
      result: "success",
    })
    expect(
      resolveAuthAuditEvent("1", {
        path: "/magic-link/verify",
        query: { token: "do-not-log" },
        newSession: { user: { id: "3", email: "a@example.com" } },
      }).map((event) => event.event),
    ).toEqual(["email_magic_link_used", "sign_in_success"])
    const rejected = resolveAuthAuditEvent("1", {
      path: "/magic-link/verify",
      query: { token: "do-not-log" },
      returned: new APIError(
        "FOUND",
        { message: "invalid link" },
        new Headers({
          location: "https://app.example.com/login?error=INVALID_TOKEN",
        }),
      ),
    })
    expect(rejected[0]).toMatchObject({
      event: "email_magic_link_used",
      result: "rejected",
    })
    expect(JSON.stringify(rejected)).not.toContain("do-not-log")
  })

  test("leaves sign-out to the route so it can capture the user before deletion", () => {
    expect(
      resolveAuthAuditEvent("1", {
        path: "/sign-out",
        returned: { success: true },
      }),
    ).toEqual([])
  })

  test("records the existing reset request", () => {
    expect(
      resolveAuthAuditEvent("1", {
        path: "/request-password-reset",
        body: { email: "a@example.com" },
        returned: { status: true },
      })[0],
    ).toMatchObject({
      event: "password_reset_requested",
      channel: "email",
      result: "success",
    })
  })
})
