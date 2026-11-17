import { beforeEach, describe, expect, test, vi } from "vitest"

// ---------------------------------------------------------------------------
// Covers the merge logic in the `updateMessengerContactData` flow-step handler
// (apps/worker/src/integration/handlers/messenger-contact-data.ts). We mock the
// Messenger context resolver, the profile fetch (runChannelHandler), and the
// contact service; we assert only which fields get written and that runtime
// failures are silent no-ops that never throw.
// ---------------------------------------------------------------------------

type Profile = {
  firstName?: string
  lastName?: string
  locale?: string
  timezone?: string
  gender?: string
}

const state = {
  context: null as unknown,
  profile: undefined as Profile | undefined,
  profileThrows: false,
}

const runChannelHandler = vi.fn(() =>
  state.profileThrows
    ? Promise.reject(new Error("graph error"))
    : Promise.resolve(state.profile),
)

const resolveMessengerUserContext = vi.fn(() => Promise.resolve(state.context))
vi.mock("../src/integration/handlers/messenger-context", () => ({
  resolveMessengerUserContext,
}))

const update = vi.fn(async () => undefined)

// `applyContactProfile` and `buildContactProfileUpdate` are the shared
// helpers this handler delegates to (see
// packages/business/src/contact/profile-refresh) — unit-tested exhaustively
// there. Here they are reproduced against this file's own `update` mock so
// the assertions below keep verifying the same observable behaviour.
// Ticket #15869: la imagen del cliente ya no existe, así que el perfil nunca
// escribe `Contact.avatar`.
const PROFILE_FIELDS = [
  "firstName",
  "lastName",
  "locale",
  "timezone",
  "gender",
] as const

const buildContactProfileUpdate = vi.fn((profile: Profile) => {
  const profileUpdate: Profile = {}
  for (const field of PROFILE_FIELDS) {
    if (profile[field] !== undefined) {
      profileUpdate[field] = profile[field]
    }
  }
  return profileUpdate
})

const applyContactProfile = vi.fn(
  async (input: { workspaceId: string; contactId: string; update: Profile }) =>
    await update(
      { workspaceId: input.workspaceId, id: input.contactId },
      input.update,
    ),
)

vi.mock("@chatbotx.io/business", () => ({
  applyContactProfile,
  buildContactProfileUpdate,
}))

const loggerError = vi.fn()
vi.mock("../src/lib/logger", () => ({
  logger: { error: loggerError, warn: vi.fn(), info: vi.fn() },
}))

const { updateMessengerContactData } = await import(
  "../src/integration/handlers/messenger-contact-data"
)

function props(workspaceId = "ws-1", contactId = "c-1") {
  return {
    conversation: { workspaceId, contactId },
    step: { id: "s-1", stepType: "updateMessengerContactData" },
  } as unknown as Parameters<typeof updateMessengerContactData>[0]
}

function reset() {
  vi.clearAllMocks()
  state.context = {
    integration: { runChannelHandler },
    ctx: {},
    psid: "psid-1",
  }
  state.profile = {
    firstName: "Jane",
    lastName: "Doe",
    locale: "en_US",
    timezone: "+07:00",
    gender: "female",
  }
  state.profileThrows = false
  runChannelHandler.mockImplementation(() =>
    state.profileThrows
      ? Promise.reject(new Error("graph error"))
      : Promise.resolve(state.profile),
  )
}

describe("updateMessengerContactData", () => {
  beforeEach(reset)

  test("writes every field the profile returned, overwriting current values", async () => {
    await updateMessengerContactData(props())

    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(
      { workspaceId: "ws-1", id: "c-1" },
      {
        firstName: "Jane",
        lastName: "Doe",
        locale: "en_US",
        timezone: "+07:00",
        gender: "female",
      },
    )
  })

  test("undefined profile fields are never written", async () => {
    state.profile = { firstName: "Jane" }

    await updateMessengerContactData(props())

    expect(update).toHaveBeenCalledWith(
      { workspaceId: "ws-1", id: "c-1" },
      { firstName: "Jane" },
    )
  })

  test("no Messenger inbox → silent no-op", async () => {
    state.context = null

    await updateMessengerContactData(props())

    expect(runChannelHandler).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(loggerError).not.toHaveBeenCalled()
  })

  test("profile fetch error → logged, no update, does not throw", async () => {
    state.profileThrows = true

    await expect(updateMessengerContactData(props())).resolves.toBeUndefined()

    expect(update).not.toHaveBeenCalled()
    expect(loggerError).toHaveBeenCalledTimes(1)
  })

  test("empty profile → no update", async () => {
    state.profile = {}

    await updateMessengerContactData(props())

    expect(update).not.toHaveBeenCalled()
  })
})
