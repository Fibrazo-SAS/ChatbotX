import {
  and,
  type DatabaseClient,
  db,
  eq,
  inArray,
  isForeignKeyViolationError,
  isUniqueViolationError,
  type Transaction,
} from "@chatbotx.io/database/client"
import {
  type ConversationTypeSettings,
  type CreateConversationType,
  conversationTypeDatabaseId,
  conversationTypeSettingsSchema,
  createConversationTypeSchema,
} from "@chatbotx.io/database/partials"
import {
  conversationTypeModel,
  conversationTypeQueueModel,
} from "@chatbotx.io/database/schema"
import { z } from "zod"
import { BaseService } from "../base.service"
import { ChatbotXException } from "../errors"

export type ConversationTypeFailure =
  | "invalid"
  | "duplicate"
  | "missing"
  | "queue"
  | "inUse"

export class ConversationTypeException extends ChatbotXException {
  readonly reason: ConversationTypeFailure

  constructor(reason: ConversationTypeFailure) {
    super(`Conversation type: ${reason}`, "conversationType")
    this.reason = reason
  }
}

function validateIdentity(workspaceId: string, id?: string) {
  if (
    !conversationTypeDatabaseId.safeParse(workspaceId).success ||
    (id !== undefined && !conversationTypeDatabaseId.safeParse(id).success)
  ) {
    throw new ConversationTypeException("invalid")
  }
}

async function validateQueues(
  tx: Transaction,
  workspaceId: string,
  queueIds: string[],
) {
  if (queueIds.length === 0) {
    return
  }
  const queues = await tx.query.attentionQueueModel.findMany({
    where: { workspaceId, id: { in: queueIds } },
    columns: { id: true },
  })
  if (queues.length !== queueIds.length) {
    throw new ConversationTypeException("queue")
  }
}

async function insertQueues(
  tx: Transaction,
  workspaceId: string,
  conversationTypeId: string,
  queueIds: string[],
) {
  if (queueIds.length > 0) {
    await tx.insert(conversationTypeQueueModel).values(
      queueIds.map((attentionQueueId) => ({
        workspaceId,
        conversationTypeId,
        attentionQueueId,
      })),
    )
  }
}

function rethrowWriteError(error: unknown): never {
  if (isUniqueViolationError(error)) {
    throw new ConversationTypeException("duplicate")
  }
  if (isForeignKeyViolationError(error)) {
    throw new ConversationTypeException("queue")
  }
  throw error
}

class ConversationTypeService extends BaseService {
  async list({
    workspaceId,
    tx = db,
  }: {
    workspaceId: string
    tx?: DatabaseClient
  }) {
    validateIdentity(workspaceId)
    return await tx.query.conversationTypeModel.findMany({
      where: { workspaceId },
      with: { queues: true },
      orderBy: { createdAt: "asc", id: "asc" },
    })
  }

  async create({
    workspaceId,
    data,
    tx = db,
  }: {
    workspaceId: string
    data: CreateConversationType
    tx?: DatabaseClient
  }) {
    validateIdentity(workspaceId)
    const parsed = createConversationTypeSchema.safeParse(data)
    if (!parsed.success) {
      throw new ConversationTypeException("invalid")
    }
    const { typeId, settings } = parsed.data
    const { queueIds, ...fields } = settings
    try {
      return await tx.transaction(async (transaction) => {
        await validateQueues(transaction, workspaceId, queueIds)
        const [created] = await transaction
          .insert(conversationTypeModel)
          .values({ workspaceId, typeId, ...fields })
          .returning()
        if (!created) {
          throw new ConversationTypeException("missing")
        }
        await insertQueues(transaction, workspaceId, created.id, queueIds)
        return created
      })
    } catch (error) {
      rethrowWriteError(error)
    }
  }

  async update({
    workspaceId,
    id,
    settings,
    tx = db,
  }: {
    workspaceId: string
    id: string
    settings: ConversationTypeSettings
    tx?: DatabaseClient
  }) {
    validateIdentity(workspaceId, id)
    const parsed = conversationTypeSettingsSchema.safeParse(settings)
    if (!parsed.success) {
      throw new ConversationTypeException("invalid")
    }
    const { queueIds, ...fields } = parsed.data
    try {
      return await tx.transaction(async (transaction) => {
        // Lock the type row before replacing its queue links. Concurrent edits
        // serialize on this UPDATE, not just on the surrounding transaction.
        const [updated] = await transaction
          .update(conversationTypeModel)
          .set(fields)
          .where(
            and(
              eq(conversationTypeModel.workspaceId, workspaceId),
              eq(conversationTypeModel.id, id),
            ),
          )
          .returning()
        if (!updated) {
          throw new ConversationTypeException("missing")
        }
        await validateQueues(transaction, workspaceId, queueIds)
        await transaction
          .delete(conversationTypeQueueModel)
          .where(
            and(
              eq(conversationTypeQueueModel.workspaceId, workspaceId),
              eq(conversationTypeQueueModel.conversationTypeId, id),
            ),
          )
        await insertQueues(transaction, workspaceId, id, queueIds)
        return updated
      })
    } catch (error) {
      rethrowWriteError(error)
    }
  }

  async deleteMany({
    workspaceId,
    ids,
    tx = db,
  }: {
    workspaceId: string
    ids: string[]
    tx?: DatabaseClient
  }) {
    validateIdentity(workspaceId)
    const parsed = z
      .array(conversationTypeDatabaseId)
      .min(1)
      .refine((values) => new Set(values).size === values.length)
      .safeParse(ids)
    if (!parsed.success) {
      throw new ConversationTypeException("invalid")
    }
    try {
      return await tx.transaction(async (transaction) => {
        // A mixed stale/foreign selection must roll back, not partly delete.
        const deleted = await transaction
          .delete(conversationTypeModel)
          .where(
            and(
              eq(conversationTypeModel.workspaceId, workspaceId),
              inArray(conversationTypeModel.id, parsed.data),
            ),
          )
          .returning({ id: conversationTypeModel.id })
        if (deleted.length !== parsed.data.length) {
          throw new ConversationTypeException("missing")
        }
        return deleted
      })
    } catch (error) {
      if (isForeignKeyViolationError(error)) {
        throw new ConversationTypeException("inUse")
      }
      throw error
    }
  }
}

export const conversationTypeService = new ConversationTypeService()
