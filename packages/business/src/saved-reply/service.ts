import {
  and,
  db,
  eq,
  findOrFail,
  isDatabaseError,
  isNull,
  or,
} from "@chatbotx.io/database/client"
import type { WorkspaceMemberPermissions } from "@chatbotx.io/database/partials"
import { savedReplyModel } from "@chatbotx.io/database/schema"
import { uploader } from "@chatbotx.io/filesystem"
import { createId } from "@chatbotx.io/utils"
import { BaseService } from "../base.service"
import { ChatbotXException, notFoundException } from "../errors"
import { assertDeletable } from "../template/installed-resource.service"
import { workspaceMemberService } from "../workspace-member/service"

export const QUICK_REPLY_MAX_TEXT_LENGTH = 4096
export const QUICK_REPLY_MAX_CAPTION_LENGTH = 1024
export const QUICK_REPLY_MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const QUICK_REPLY_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png"])

const LEADING_SLASHES_RE = /^\/+/
const SHORTCUT_WHITESPACE_RE = /\s/

/**
 * Shortcuts are stored without the leading "/" (the UI renders it), so a
 * user typing "/atajo" never ends up with "//atajo".
 */
export const normalizeShortcut = (shortcut?: string | null): string | null =>
  shortcut?.trim().replace(LEADING_SLASHES_RE, "").trim().toLowerCase() || null

export type SavedReplyContentInput = {
  name: string
  scope: "mine" | "team"
  /** Required when `scope` is "team"; must be absent for "mine". */
  inboxTeamId?: string | null
  shortcut?: string | null
  text: string
  textDocument?: Record<string, unknown> | null
  /** `File` row id of the pre-uploaded image (presigned upload). */
  imageFileId?: string | null
  /** Remove the current image (edit only). */
  removeImage?: boolean
  secondText?: string | null
}

type SavedReplyRow = typeof savedReplyModel.$inferSelect

export type SavedReplyWithTeam = SavedReplyRow & {
  inboxTeamName: string | null
}

class SavedReplyService extends BaseService {
  private editableWhere(input: {
    id: string
    workspaceId: string
    userId: string
  }) {
    return and(
      eq(savedReplyModel.id, input.id),
      eq(savedReplyModel.workspaceId, input.workspaceId),
      or(
        isNull(savedReplyModel.scope),
        eq(savedReplyModel.scope, "team"),
        and(
          eq(savedReplyModel.scope, "mine"),
          eq(savedReplyModel.createdById, input.userId),
        ),
      ),
    )
  }

  private async resolveTeamAccess(input: {
    workspaceId: string
    userId?: string
  }): Promise<{
    isSuperAdmin: boolean
    canManageSavedReplies: boolean
    teamIds: Set<string>
  }> {
    if (!input.userId) {
      return {
        isSuperAdmin: false,
        canManageSavedReplies: false,
        teamIds: new Set(),
      }
    }
    const [membership, teamMemberships] = await Promise.all([
      workspaceMemberService.findMembership({
        workspaceId: input.workspaceId,
        userId: input.userId,
      }),
      db.query.inboxTeamMemberModel.findMany({
        where: { userId: input.userId },
        columns: { inboxTeamId: true },
      }),
    ])
    const permissions = membership?.permissions as
      | WorkspaceMemberPermissions
      | null
      | undefined
    return {
      isSuperAdmin: permissions?.superAdmin === true,
      canManageSavedReplies:
        permissions?.superAdmin === true ||
        permissions?.manageSavedReplies === true,
      teamIds: new Set(teamMemberships.map((row) => row.inboxTeamId)),
    }
  }

  private async assertVisible(
    row: SavedReplyRow,
    input: { workspaceId: string; userId?: string },
  ): Promise<void> {
    if (row.scope === "mine" && row.createdById !== input.userId) {
      throw notFoundException("Saved reply not found")
    }
    if (row.scope === "team") {
      if (!input.userId) {
        throw notFoundException("Saved reply not found")
      }
      const { isSuperAdmin, canManageSavedReplies, teamIds } =
        await this.resolveTeamAccess(input)
      if (
        !(
          isSuperAdmin ||
          canManageSavedReplies ||
          (row.inboxTeamId && teamIds.has(row.inboxTeamId))
        )
      ) {
        throw notFoundException("Saved reply not found")
      }
    }
  }

  async findVisible(input: {
    workspaceId: string
    id: string
    userId?: string
  }) {
    const row = await findOrFail({
      table: savedReplyModel,
      where: { id: input.id, workspaceId: input.workspaceId },
      message: "Saved reply not found",
    })
    await this.assertVisible(row, input)
    return row
  }

  async list(input: { workspaceId: string; userId?: string }) {
    const rows = await db.query.savedReplyModel.findMany({
      where: { workspaceId: input.workspaceId },
      orderBy: { createdAt: "asc" },
      with: {
        createdBy: { columns: { name: true } },
        updatedBy: { columns: { name: true } },
        inboxTeam: { columns: { name: true } },
      },
    })
    const { isSuperAdmin, canManageSavedReplies, teamIds } =
      await this.resolveTeamAccess(input)
    return rows.filter((row) => {
      if (row.scope === "mine") {
        return row.createdById === input.userId
      }
      if (row.scope === "team") {
        return (
          isSuperAdmin ||
          canManageSavedReplies ||
          Boolean(row.inboxTeamId && teamIds.has(row.inboxTeamId))
        )
      }
      return true
    })
  }

  /** Collision checks include private rows, but never reveal another user's name. */
  private async assertShortcutAvailable(input: {
    workspaceId: string
    userId: string
    id?: string
    shortcut?: string | null
  }) {
    const shortcut = normalizeShortcut(input.shortcut)
    if (!shortcut) {
      return
    }
    const rows = await db.query.savedReplyModel.findMany({
      where: { workspaceId: input.workspaceId },
      columns: {
        id: true,
        name: true,
        scope: true,
        createdById: true,
        shortcut: true,
      },
    })
    const conflict = rows.find(
      (row) =>
        row.id !== input.id && normalizeShortcut(row.shortcut) === shortcut,
    )
    if (conflict) {
      const canName =
        conflict.scope !== "mine" || conflict.createdById === input.userId
      throw new ChatbotXException(
        canName
          ? `Shortcut is already used by ${conflict.name ?? conflict.shortcut ?? "another reply"}`
          : "Shortcut is already in use",
        "savedReplyShortcutConflict",
        409,
      )
    }
  }

  private async withShortcutConflict<T>(
    input: {
      workspaceId: string
      userId: string
      id?: string
      shortcut?: string | null
    },
    write: () => Promise<T>,
  ): Promise<T> {
    try {
      return await write()
    } catch (error) {
      if (
        isDatabaseError(error) &&
        error.cause.code === "23505" &&
        "constraint" in error.cause &&
        error.cause.constraint ===
          "SavedReply_workspaceId_shortcut_normalized_key"
      ) {
        await this.assertShortcutAvailable(input)
        throw new ChatbotXException(
          "Shortcut is already in use",
          "savedReplyShortcutConflict",
          409,
        )
      }
      throw error
    }
  }

  private validateContent(content: SavedReplyContentInput): void {
    if (!(content.name?.trim() && ["mine", "team"].includes(content.scope))) {
      throw new ChatbotXException("Name and scope are required")
    }
    if (content.scope === "team" && !content.inboxTeamId) {
      throw new ChatbotXException("A team reply requires an inbox team")
    }
    if (content.scope === "mine" && content.inboxTeamId) {
      throw new ChatbotXException(
        "A personal reply cannot be assigned to an inbox team",
      )
    }
    if (
      !content.text?.trim() ||
      content.text.length > QUICK_REPLY_MAX_TEXT_LENGTH
    ) {
      throw new ChatbotXException("Saved reply text must be 1–4096 characters")
    }
    if ((content.secondText?.length ?? 0) > QUICK_REPLY_MAX_CAPTION_LENGTH) {
      throw new ChatbotXException("Image caption exceeds 1024 characters")
    }
    if (
      content.shortcut &&
      SHORTCUT_WHITESPACE_RE.test(normalizeShortcut(content.shortcut) ?? "")
    ) {
      throw new ChatbotXException("Shortcuts cannot contain spaces")
    }
    if (
      content.textDocument &&
      (content.textDocument.type !== "doc" ||
        JSON.stringify(content.textDocument).length > 50_000)
    ) {
      throw new ChatbotXException("Invalid formatted reply")
    }
  }

  /**
   * Validates the uploaded image: the `File` row must belong to the workspace
   * (ownership proof for the presigned upload), be JPEG/PNG, and its object
   * must be at most 5 MB. Returns the S3 object key.
   */
  private async resolveImagePath(input: {
    workspaceId: string
    fileId?: string | null
  }): Promise<string | null> {
    if (!input.fileId) {
      return null
    }

    const file = await db.query.fileModel.findFirst({
      where: { id: input.fileId, workspaceId: input.workspaceId },
    })
    if (!file) {
      throw new Error("Image not found")
    }
    if (!QUICK_REPLY_IMAGE_MIME_TYPES.has(file.mimeType)) {
      throw new Error("Only JPEG or PNG images are supported")
    }

    const head = await uploader.headObject(file.path)
    if ((head.ContentLength ?? 0) > QUICK_REPLY_MAX_IMAGE_BYTES) {
      throw new Error("Image exceeds the 5 MB limit")
    }

    return file.path
  }

  /**
   * Team replies must reference an inbox team of this workspace. Returns the
   * team name so the write path can attach it to the returned row.
   */
  private async assertInboxTeam(input: {
    workspaceId: string
    scope: "mine" | "team"
    inboxTeamId?: string | null
  }): Promise<string | null> {
    if (input.scope !== "team") {
      return null
    }
    const team = await db.query.inboxTeamModel.findFirst({
      where: {
        id: input.inboxTeamId ?? "",
        workspaceId: input.workspaceId,
      },
      columns: { id: true, name: true },
    })
    if (!team) {
      throw new ChatbotXException("Inbox team not found")
    }
    return team.name
  }

  private assertSecondTextOnlyWithImage(input: {
    imagePath: string | null
    secondText?: string | null
  }) {
    if (input.secondText?.trim() && !input.imagePath) {
      throw new Error("Second text requires an image")
    }
  }

  async create(input: {
    workspaceId: string
    userId: string
    content: SavedReplyContentInput
  }): Promise<SavedReplyWithTeam> {
    this.validateContent(input.content)
    await this.assertShortcutAvailable({
      workspaceId: input.workspaceId,
      userId: input.userId,
      shortcut: input.content.shortcut,
    })
    const inboxTeamName = await this.assertInboxTeam({
      workspaceId: input.workspaceId,
      scope: input.content.scope,
      inboxTeamId: input.content.inboxTeamId,
    })
    const imagePath = await this.resolveImagePath({
      workspaceId: input.workspaceId,
      fileId: input.content.imageFileId,
    })
    this.assertSecondTextOnlyWithImage({
      imagePath,
      secondText: input.content.secondText,
    })

    const [savedReply] = await this.withShortcutConflict(
      {
        workspaceId: input.workspaceId,
        userId: input.userId,
        shortcut: input.content.shortcut,
      },
      async () =>
        await db
          .insert(savedReplyModel)
          .values({
            id: createId(),
            workspaceId: input.workspaceId,
            name: input.content.name.trim(),
            scope: input.content.scope,
            inboxTeamId:
              input.content.scope === "team" ? input.content.inboxTeamId : null,
            shortcut: normalizeShortcut(input.content.shortcut),
            text: input.content.text,
            textDocument: input.content.textDocument ?? null,
            imagePath,
            secondText: input.content.secondText?.trim() || null,
            createdById: input.userId,
            updatedById: input.userId,
          })
          .returning(),
    )

    await this.audit("create", `created saved reply #${savedReply.id}`)
    return { ...savedReply, inboxTeamName }
  }

  async update(input: {
    workspaceId: string
    id: string
    userId: string
    content: SavedReplyContentInput
  }): Promise<SavedReplyWithTeam> {
    const savedReply = await this.findVisible(input)
    this.validateContent(input.content)
    await this.assertShortcutAvailable({
      workspaceId: input.workspaceId,
      userId: input.userId,
      id: input.id,
      shortcut: input.content.shortcut,
    })
    const inboxTeamName = await this.assertInboxTeam({
      workspaceId: input.workspaceId,
      scope: input.content.scope,
      inboxTeamId: input.content.inboxTeamId,
    })

    const newImagePath = await this.resolveImagePath({
      workspaceId: input.workspaceId,
      fileId: input.content.imageFileId,
    })

    const imagePath =
      newImagePath ?? (input.content.removeImage ? null : savedReply.imagePath)
    this.assertSecondTextOnlyWithImage({
      imagePath,
      secondText: input.content.secondText,
    })

    const [updatedSavedReply] = await this.withShortcutConflict(
      {
        workspaceId: input.workspaceId,
        userId: input.userId,
        id: input.id,
        shortcut: input.content.shortcut,
      },
      async () =>
        await db
          .update(savedReplyModel)
          .set({
            name: input.content.name.trim(),
            scope: input.content.scope,
            inboxTeamId:
              input.content.scope === "team" ? input.content.inboxTeamId : null,
            shortcut: normalizeShortcut(input.content.shortcut),
            text: input.content.text,
            textDocument: input.content.textDocument ?? null,
            imagePath,
            secondText: input.content.secondText?.trim() || null,
            updatedById: input.userId,
          })
          .where(this.editableWhere(input))
          .returning(),
    )

    if (!updatedSavedReply) {
      throw notFoundException("Saved reply not found")
    }

    // Remove the replaced/removed object only after the row updated successfully.
    if (savedReply.imagePath && savedReply.imagePath !== imagePath) {
      await uploader.deleteObject(savedReply.imagePath)
    }

    await this.audit("update", `updated saved reply #${savedReply.id}`)
    return { ...updatedSavedReply, inboxTeamName }
  }

  async delete(input: {
    workspaceId: string
    id: string
    userId: string
  }): Promise<void> {
    const savedReply = await this.findVisible(input)

    const isCreator = savedReply.createdById === input.userId
    let canManageSavedReplies = false
    if (!isCreator) {
      const access = await this.resolveTeamAccess(input)
      canManageSavedReplies = access.canManageSavedReplies
      if (!canManageSavedReplies) {
        throw notFoundException("Saved reply not found")
      }
    }

    await assertDeletable({
      workspaceId: input.workspaceId,
      resourceKind: "savedReply",
      resourceIds: [input.id],
    })

    const [deleted] = await db
      .delete(savedReplyModel)
      .where(
        canManageSavedReplies
          ? and(
              eq(savedReplyModel.id, input.id),
              eq(savedReplyModel.workspaceId, input.workspaceId),
              or(
                isNull(savedReplyModel.scope),
                eq(savedReplyModel.scope, "team"),
              ),
            )
          : and(
              eq(savedReplyModel.id, input.id),
              eq(savedReplyModel.workspaceId, input.workspaceId),
              eq(savedReplyModel.createdById, input.userId),
            ),
      )
      .returning({ id: savedReplyModel.id })
    if (!deleted) {
      throw notFoundException("Saved reply not found")
    }

    if (savedReply.imagePath) {
      await uploader.deleteObject(savedReply.imagePath)
    }

    await this.audit("delete", `deleted saved reply #${savedReply.id}`)
  }
}

export const savedReplyService = new SavedReplyService()
