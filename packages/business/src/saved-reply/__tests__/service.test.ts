import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFile: vi.fn(),
  findSavedReplies: vi.fn(),
  findInboxTeam: vi.fn(),
  findTeamMemberships: vi.fn(),
  findMembership: vi.fn(),
  findOrFail: vi.fn(),
  insertReturning: vi.fn(),
  updateReturning: vi.fn(),
  deleteWhere: vi.fn(),
  deletePredicate: vi.fn(),
  headObject: vi.fn(),
  deleteObject: vi.fn(),
  createId: vi.fn(() => "sr_1"),
  dispatchAuditRecord: vi.fn(),
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    query: {
      fileModel: {
        findFirst: mocks.findFile,
      },
      savedReplyModel: {
        findMany: mocks.findSavedReplies,
      },
      inboxTeamModel: {
        findFirst: mocks.findInboxTeam,
      },
      inboxTeamMemberModel: {
        findMany: mocks.findTeamMemberships,
      },
      workspaceMemberModel: {
        findFirst: mocks.findMembership,
      },
    },
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: mocks.insertReturning,
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: mocks.updateReturning,
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: mocks.deletePredicate,
    })),
  },
  and: vi.fn((...parts) => ({ and: parts })),
  eq: vi.fn((column, value) => ({ column, value })),
  isNull: vi.fn((column) => ({ isNull: column })),
  or: vi.fn((...parts) => ({ or: parts })),
  findOrFail: mocks.findOrFail,
  isDatabaseError: (error: unknown) =>
    typeof error === "object" && error !== null && "cause" in error,
}))

vi.mock("@chatbotx.io/filesystem", () => ({
  uploader: {
    headObject: mocks.headObject,
    deleteObject: mocks.deleteObject,
  },
}))

vi.mock("@chatbotx.io/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@chatbotx.io/utils")>()
  return { ...actual, createId: mocks.createId }
})

vi.mock("../../audit/dispatcher", () => ({
  dispatchAuditRecord: mocks.dispatchAuditRecord,
}))

vi.mock("@chatbotx.io/redis", () => ({
  invalidateCacheByTags: vi.fn(),
}))

vi.mock("../../template/installed-resource.service", () => ({
  assertDeletable: vi.fn(async () => undefined),
}))

import { savedReplyService } from "../service"

const imageFileRow = {
  id: "file_1",
  path: "public/space/ws_1/saved-replies/img.png",
  mimeType: "image/png",
}

const inboxTeamRow = { id: "team_1", name: "Ventas" }

const savedReplyRow = {
  id: "sr_1",
  workspaceId: "ws_1",
  name: "Saludo",
  scope: "team" as const,
  inboxTeamId: "team_1",
  textDocument: null,
  shortcut: null,
  text: "Hola",
  imagePath: null,
  secondText: null,
  createdById: "user_1",
  updatedById: "user_1",
}

const teamContent = {
  name: "Saludo",
  scope: "team" as const,
  inboxTeamId: "team_1",
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findFile.mockResolvedValue(undefined)
  mocks.findSavedReplies.mockResolvedValue([])
  mocks.findInboxTeam.mockResolvedValue(inboxTeamRow)
  mocks.findTeamMemberships.mockResolvedValue([{ inboxTeamId: "team_1" }])
  mocks.findMembership.mockResolvedValue({ permissions: { superAdmin: true } })
  mocks.headObject.mockResolvedValue({ ContentLength: 1000 })
  mocks.insertReturning.mockResolvedValue([savedReplyRow])
  mocks.updateReturning.mockResolvedValue([savedReplyRow])
  mocks.deleteWhere.mockResolvedValue([{ id: "sr_1" }])
  mocks.deletePredicate.mockReturnValue({ returning: mocks.deleteWhere })
  mocks.findOrFail.mockResolvedValue(savedReplyRow)
})

describe("savedReplyService.create", () => {
  test("creates a reply without shortcut and no image", async () => {
    mocks.insertReturning.mockResolvedValue([
      { ...savedReplyRow, createdById: "user_1", updatedById: "user_1" },
    ])

    await savedReplyService.create({
      workspaceId: "ws_1",
      userId: "user_1",
      content: { ...teamContent, text: "Hola" },
    })

    expect(mocks.insertReturning).toHaveBeenCalledOnce()
    expect(mocks.dispatchAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: "create" }),
    )
  })

  test("resolves the image path from the uploaded File row", async () => {
    mocks.findFile.mockResolvedValue(imageFileRow)

    await savedReplyService.create({
      workspaceId: "ws_1",
      userId: "user_1",
      content: {
        ...teamContent,
        text: "Con imagen",
        imageFileId: "file_1",
        secondText: "Debajo de la imagen",
      },
    })

    expect(mocks.findFile).toHaveBeenCalledWith({
      where: { id: "file_1", workspaceId: "ws_1" },
    })
    expect(mocks.insertReturning).toHaveBeenCalledOnce()
  })

  test("throws when the uploaded File row does not exist", async () => {
    mocks.findFile.mockResolvedValue(undefined)

    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          ...teamContent,
          text: "Con imagen",
          imageFileId: "file_1",
        },
      }),
    ).rejects.toThrow("Image not found")
  })

  test("throws when the image is not JPEG or PNG", async () => {
    mocks.findFile.mockResolvedValue({ ...imageFileRow, mimeType: "image/gif" })

    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          ...teamContent,
          text: "Con imagen",
          imageFileId: "file_1",
        },
      }),
    ).rejects.toThrow("Only JPEG or PNG images are supported")
  })

  test("throws when the image exceeds 5 MB", async () => {
    mocks.findFile.mockResolvedValue(imageFileRow)
    mocks.headObject.mockResolvedValue({ ContentLength: 6 * 1024 * 1024 })

    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          ...teamContent,
          text: "Con imagen",
          imageFileId: "file_1",
        },
      }),
    ).rejects.toThrow("Image exceeds the 5 MB limit")
  })

  test("throws when secondText is provided without an image", async () => {
    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          ...teamContent,
          text: "Solo texto",
          secondText: "No debería estar",
        },
      }),
    ).rejects.toThrow("Second text requires an image")
  })

  test("throws when a team reply has no inbox team", async () => {
    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: { name: "Saludo", scope: "team", text: "Hola" },
      }),
    ).rejects.toThrow("A team reply requires an inbox team")
  })

  test("throws when a personal reply is assigned an inbox team", async () => {
    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          name: "Saludo",
          scope: "mine",
          inboxTeamId: "team_1",
          text: "Hola",
        },
      }),
    ).rejects.toThrow("A personal reply cannot be assigned to an inbox team")
  })

  test("throws when the inbox team is not in this workspace", async () => {
    mocks.findInboxTeam.mockResolvedValue(undefined)

    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: { ...teamContent, text: "Hola" },
      }),
    ).rejects.toThrow("Inbox team not found")
  })
})

describe("savedReplyService.update", () => {
  const existing = {
    ...savedReplyRow,
    imagePath: "public/space/ws_1/saved-replies/old.png",
    secondText: "Antigua",
  }

  test("keeps the current image when no new upload or removal is given", async () => {
    mocks.findOrFail.mockResolvedValue(existing)
    mocks.updateReturning.mockResolvedValue([existing])

    await savedReplyService.update({
      workspaceId: "ws_1",
      id: "sr_1",
      userId: "user_2",
      content: { ...teamContent, text: "Editado", secondText: "Antigua" },
    })

    expect(mocks.deleteObject).not.toHaveBeenCalled()
    expect(mocks.updateReturning).toHaveBeenCalledOnce()
  })

  test("replaces the image and deletes the previous object", async () => {
    mocks.findOrFail.mockResolvedValue(existing)
    mocks.findFile.mockResolvedValue({
      ...imageFileRow,
      path: "public/space/ws_1/saved-replies/new.png",
    })
    mocks.updateReturning.mockResolvedValue([
      { ...existing, imagePath: "public/space/ws_1/saved-replies/new.png" },
    ])

    await savedReplyService.update({
      workspaceId: "ws_1",
      id: "sr_1",
      userId: "user_2",
      content: {
        ...teamContent,
        text: "Editado",
        imageFileId: "file_1",
      },
    })

    expect(mocks.deleteObject).toHaveBeenCalledWith(
      "public/space/ws_1/saved-replies/old.png",
    )
  })

  test("removes the image and its object when removeImage is set", async () => {
    mocks.findOrFail.mockResolvedValue(existing)
    mocks.updateReturning.mockResolvedValue([
      { ...existing, imagePath: null, secondText: null },
    ])

    await savedReplyService.update({
      workspaceId: "ws_1",
      id: "sr_1",
      userId: "user_2",
      content: {
        ...teamContent,
        text: "Solo texto",
        removeImage: true,
      },
    })

    expect(mocks.deleteObject).toHaveBeenCalledWith(
      "public/space/ws_1/saved-replies/old.png",
    )
  })

  test("throws when secondText remains without a final image", async () => {
    mocks.findOrFail.mockResolvedValue(existing)

    await expect(
      savedReplyService.update({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_2",
        content: {
          ...teamContent,
          text: "Editado",
          removeImage: true,
          secondText: "Huérfano",
        },
      }),
    ).rejects.toThrow("Second text requires an image")
  })
})

describe("savedReplyService.delete", () => {
  test("deletes the row and the stored image object", async () => {
    mocks.findOrFail.mockResolvedValue({
      ...savedReplyRow,
      imagePath: "public/space/ws_1/saved-replies/img.png",
    })

    await savedReplyService.delete({
      workspaceId: "ws_1",
      id: "sr_1",
      userId: "user_1",
    })

    expect(mocks.deleteWhere).toHaveBeenCalledOnce()
    expect(mocks.deletePredicate).toHaveBeenCalledWith({
      and: expect.arrayContaining([
        expect.objectContaining({ value: "sr_1" }),
        expect.objectContaining({ value: "ws_1" }),
        expect.objectContaining({ value: "user_1" }),
      ]),
    })
    expect(mocks.deleteObject).toHaveBeenCalledWith(
      "public/space/ws_1/saved-replies/img.png",
    )
  })

  test.each([
    { scope: "team", createdById: "user_2" },
    { scope: null, createdById: "user_2" },
    { scope: null, createdById: null },
  ])("rejects deletion when the creator differs or is unknown: $scope", async (row) => {
    mocks.findMembership.mockResolvedValue({
      permissions: { superAdmin: false, manageSavedReplies: false },
    })
    mocks.findOrFail.mockResolvedValue({ ...savedReplyRow, ...row })

    await expect(
      savedReplyService.delete({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_1",
      }),
    ).rejects.toThrow("Saved reply not found")
    expect(mocks.deletePredicate).not.toHaveBeenCalled()
    expect(mocks.deleteObject).not.toHaveBeenCalled()
  })

  test.each([
    { scope: "team", createdById: "user_2" },
    { scope: null, createdById: null },
  ])("lets a member with manageSavedReplies delete a shared reply: $scope", async (row) => {
    mocks.findMembership.mockResolvedValue({
      permissions: { superAdmin: false, manageSavedReplies: true },
    })
    mocks.findOrFail.mockResolvedValue({ ...savedReplyRow, ...row })

    await savedReplyService.delete({
      workspaceId: "ws_1",
      id: "sr_1",
      userId: "user_1",
    })

    expect(mocks.deleteWhere).toHaveBeenCalledOnce()
    expect(mocks.deletePredicate).toHaveBeenCalledWith(
      expect.objectContaining({
        and: expect.arrayContaining([
          expect.objectContaining({ value: "sr_1" }),
          expect.objectContaining({ value: "ws_1" }),
        ]),
      }),
    )
  })

  test("manageSavedReplies never reaches another member's personal reply", async () => {
    mocks.findMembership.mockResolvedValue({
      permissions: { superAdmin: true, manageSavedReplies: true },
    })
    mocks.findOrFail.mockResolvedValue({
      ...savedReplyRow,
      scope: "mine",
      createdById: "user_2",
    })

    await expect(
      savedReplyService.delete({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_1",
      }),
    ).rejects.toThrow("Saved reply not found")
    expect(mocks.deletePredicate).not.toHaveBeenCalled()
  })

  test.each([
    "mine",
    "team",
    null,
  ])("allows the creator to delete a visible reply with scope %s", async (scope) => {
    mocks.findOrFail.mockResolvedValue({ ...savedReplyRow, scope })

    await savedReplyService.delete({
      workspaceId: "ws_1",
      id: "sr_1",
      userId: "user_1",
    })

    expect(mocks.deleteWhere).toHaveBeenCalledOnce()
  })

  test("does not remove the image when the guarded delete affects no rows", async () => {
    mocks.findOrFail.mockResolvedValue({
      ...savedReplyRow,
      imagePath: "public/space/ws_1/saved-replies/img.png",
    })
    mocks.deleteWhere.mockResolvedValue([])

    await expect(
      savedReplyService.delete({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_1",
      }),
    ).rejects.toThrow("Saved reply not found")
    expect(mocks.deleteObject).not.toHaveBeenCalled()
  })
})

describe("savedReplyService access and shortcut boundaries", () => {
  test("lists team and legacy rows but only the caller's own personal rows", async () => {
    mocks.findSavedReplies.mockResolvedValue([
      savedReplyRow,
      { ...savedReplyRow, id: "legacy", scope: null, createdById: null },
      { ...savedReplyRow, id: "mine", scope: "mine", createdById: "user_1" },
      { ...savedReplyRow, id: "other", scope: "mine", createdById: "user_2" },
    ])

    const forMember = await savedReplyService.list({
      workspaceId: "ws_1",
      userId: "user_1",
    })
    expect(forMember.map((row) => row.id)).toEqual(["sr_1", "legacy", "mine"])

    const forToken = await savedReplyService.list({ workspaceId: "ws_1" })
    expect(forToken.map((row) => row.id)).toEqual(["legacy"])
    expect(mocks.findSavedReplies).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: "ws_1" } }),
    )
  })

  test("hides team replies from members of other teams", async () => {
    mocks.findMembership.mockResolvedValue({
      permissions: { superAdmin: false },
    })
    mocks.findTeamMemberships.mockResolvedValue([])
    mocks.findSavedReplies.mockResolvedValue([
      savedReplyRow,
      { ...savedReplyRow, id: "legacy", scope: null, createdById: null },
      { ...savedReplyRow, id: "mine", scope: "mine", createdById: "user_1" },
    ])

    const rows = await savedReplyService.list({
      workspaceId: "ws_1",
      userId: "user_1",
    })
    expect(rows.map((row) => row.id)).toEqual(["legacy", "mine"])
  })

  test("shows team replies to members of the team", async () => {
    mocks.findMembership.mockResolvedValue({
      permissions: { superAdmin: false },
    })
    mocks.findTeamMemberships.mockResolvedValue([{ inboxTeamId: "team_1" }])
    mocks.findSavedReplies.mockResolvedValue([
      savedReplyRow,
      { ...savedReplyRow, id: "legacy", scope: null, createdById: null },
    ])

    const rows = await savedReplyService.list({
      workspaceId: "ws_1",
      userId: "user_1",
    })
    expect(rows.map((row) => row.id)).toEqual(["sr_1", "legacy"])
  })

  test("does not read, edit or delete another member's private reply", async () => {
    mocks.findOrFail.mockResolvedValue({
      ...savedReplyRow,
      scope: "mine",
      createdById: "user_2",
    })
    await expect(
      savedReplyService.findVisible({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_1",
      }),
    ).rejects.toThrow("Saved reply not found")
    await expect(
      savedReplyService.update({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_1",
        content: { ...teamContent, text: "Hola" },
      }),
    ).rejects.toThrow("Saved reply not found")
    await expect(
      savedReplyService.delete({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_1",
      }),
    ).rejects.toThrow("Saved reply not found")
    expect(mocks.updateReturning).not.toHaveBeenCalled()
    expect(mocks.deleteWhere).not.toHaveBeenCalled()
  })

  test("does not reveal a team reply to a member of another team", async () => {
    mocks.findOrFail.mockResolvedValue(savedReplyRow)
    mocks.findMembership.mockResolvedValue({
      permissions: { superAdmin: false },
    })
    mocks.findTeamMemberships.mockResolvedValue([])

    await expect(
      savedReplyService.findVisible({
        workspaceId: "ws_1",
        id: "sr_1",
        userId: "user_2",
      }),
    ).rejects.toThrow("Saved reply not found")
  })

  test("rejects normalized shortcuts shared by personal, team and legacy replies", async () => {
    mocks.findSavedReplies.mockResolvedValue([
      { ...savedReplyRow, id: "legacy", shortcut: "/Recarga", scope: null },
    ])
    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          name: "Nueva",
          scope: "mine",
          shortcut: "recarga",
          text: "Hola",
        },
      }),
    ).rejects.toThrow("Shortcut is already used by Saludo")
    expect(mocks.insertReturning).not.toHaveBeenCalled()
  })

  test("does not reveal another user's personal reply name on conflict", async () => {
    mocks.findSavedReplies.mockResolvedValue([
      {
        ...savedReplyRow,
        id: "other",
        shortcut: "Recarga",
        scope: "mine",
        createdById: "user_2",
        name: "Secreto",
      },
    ])
    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          name: "Nueva",
          scope: "mine",
          shortcut: "/recarga",
          text: "Hola",
        },
      }),
    ).rejects.toThrow("Shortcut is already in use")
  })

  test("maps a concurrent unique-index violation to a named conflict", async () => {
    mocks.findSavedReplies.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        ...savedReplyRow,
        id: "other",
        name: "Otro saludo",
        shortcut: "/recarga",
      },
    ])
    mocks.insertReturning.mockRejectedValue({
      cause: {
        code: "23505",
        constraint: "SavedReply_workspaceId_shortcut_normalized_key",
      },
    })
    await expect(
      savedReplyService.create({
        workspaceId: "ws_1",
        userId: "user_1",
        content: {
          name: "Nueva",
          scope: "mine",
          shortcut: "Recarga",
          text: "Hola",
        },
      }),
    ).rejects.toThrow("Shortcut is already used by Otro saludo")
  })
})
