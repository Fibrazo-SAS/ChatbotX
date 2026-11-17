// @vitest-environment node

import { createHmac } from "node:crypto"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const { mockQueueAdd, mockLogger } = vi.hoisted(() => ({
  mockQueueAdd: vi.fn<
    (
      name: string,
      job: { type: string; data: Record<string, unknown> },
      options: { jobId: string },
    ) => Promise<unknown>
  >(async () => undefined),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock("@chatbotx.io/worker-config", () => ({
  integrationQueue: { add: mockQueueAdd },
  IntegrationJobAction: { sysbrazoIncidentRefresh: "sysbrazoIncidentRefresh" },
}))
vi.mock("@/lib/log", () => ({ logger: mockLogger }))

const { POST } = await import(
  "../src/app/api/internal/sysbrazo/incidents/route"
)

const TOKEN = "incident-test-token"
const authHeader = `Bearer ${TOKEN}`

const buildRequest = (payload: unknown, authorization = authHeader) =>
  new Request("https://portal.test/api/internal/sysbrazo/incidents", {
    method: "POST",
    headers: {
      authorization,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  })

const detectedBody = (overrides: Record<string, unknown> = {}) => ({
  event_id: "01JABC",
  event_name: "client.incident.detected",
  data: {
    affected: true,
    source: "odoo",
    client_ids: [101, "102", 101],
    ...overrides,
  },
})

beforeEach(() => {
  vi.resetAllMocks()
  mockQueueAdd.mockResolvedValue(undefined)
  process.env.SYSBRAZO_INCIDENT_WEBHOOK_TOKEN = TOKEN
})

describe("POST /api/internal/sysbrazo/incidents", () => {
  test("rejects a request without the shared token", async () => {
    const response = await POST(buildRequest(detectedBody(), "Bearer wrong"))

    expect(response.status).toBe(401)
    expect(mockQueueAdd).not.toHaveBeenCalled()
  })

  test("enqueues one deduplicated refresh job per batch", async () => {
    const response = await POST(buildRequest(detectedBody()))

    expect(response.status).toBe(202)
    expect(mockQueueAdd).toHaveBeenCalledOnce()
    const [action, job, options] = mockQueueAdd.mock.calls[0] ?? []
    expect(action).toBe("sysbrazoIncidentRefresh")
    expect(job).toMatchObject({
      type: "sysbrazoIncidentRefresh",
      data: {
        affected: true,
        source: "odoo",
        sysbrazoClientIds: ["101", "102"],
      },
    })
    expect(options.jobId).toBe("sysbrazo-incident-01JABC-0")
    expect(options.jobId).not.toContain(":")
  })

  test("rejects a payload without client ids", async () => {
    const response = await POST(buildRequest(detectedBody({ client_ids: [] })))

    expect(response.status).toBe(400)
    expect(mockQueueAdd).not.toHaveBeenCalled()
  })

  test("accepts a Redmine ticket change event", async () => {
    const response = await POST(
      buildRequest({
        ...detectedBody({ source: "redmine" }),
        event_name: "client.tickets.changed",
      }),
    )

    expect(response.status).toBe(202)
    expect(mockQueueAdd.mock.calls[0]?.[1].data.source).toBe("redmine")
  })

  test("accepts a resolved incident event", async () => {
    const response = await POST(
      buildRequest({
        ...detectedBody({ affected: false }),
        event_name: "client.incident.resolved",
      }),
    )

    expect(response.status).toBe(202)
    expect(mockQueueAdd.mock.calls[0]?.[1].data.affected).toBe(false)
  })

  describe("HMAC signatures", () => {
    const SECRET = "incident-hmac-secret"

    const signedRequest = (payload: unknown, timestampOffset = 0) => {
      const body = JSON.stringify(payload)
      const timestamp = String(Math.floor(Date.now() / 1000) + timestampOffset)
      const signature = createHmac("sha256", SECRET)
        .update(`${timestamp}.${body}`)
        .digest("hex")

      return new Request(
        "https://portal.test/api/internal/sysbrazo/incidents",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-sysbrazo-signature": `t=${timestamp},v1=${signature}`,
          },
          body,
        },
      )
    }

    beforeEach(() => {
      process.env.SYSBRAZO_INCIDENT_WEBHOOK_SECRET = SECRET
      delete process.env.SYSBRAZO_INCIDENT_WEBHOOK_TOKEN
    })

    afterEach(() => {
      delete process.env.SYSBRAZO_INCIDENT_WEBHOOK_SECRET
      process.env.SYSBRAZO_INCIDENT_WEBHOOK_TOKEN = TOKEN
    })

    test("accepts a valid signature without the bearer token", async () => {
      const response = await POST(signedRequest(detectedBody()))

      expect(response.status).toBe(202)
    })

    test("rejects a stale signature", async () => {
      const response = await POST(signedRequest(detectedBody(), -600))

      expect(response.status).toBe(401)
      expect(mockQueueAdd).not.toHaveBeenCalled()
    })

    test("rejects a signature computed over a different body", async () => {
      const request = signedRequest(detectedBody())
      const tampered = new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: JSON.stringify(detectedBody({ client_ids: [999] })),
      })

      const response = await POST(tampered)

      expect(response.status).toBe(401)
    })
  })
})
