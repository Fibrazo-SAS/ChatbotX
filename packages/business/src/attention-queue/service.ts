import {
  and,
  type DatabaseClient,
  db,
  eq,
  isForeignKeyViolationError,
  type Transaction,
} from "@chatbotx.io/database/client"
import { attentionQueueTransferModes } from "@chatbotx.io/database/partials"
import {
  attentionQueueDestinationModel,
  attentionQueueModel,
  inboxTeamModel,
} from "@chatbotx.io/database/schema"
import { createId } from "@chatbotx.io/utils"
import { z } from "zod"
import { BaseService } from "../base.service"
import { ChatbotXException, notFoundException } from "../errors"
import { logger } from "../logger"

const idSchema = z.string().trim().min(1)
const parameterSchema = z.number().int().min(0).max(2_147_483_647)

const queueSettingsSchema = z
  .object({
    name: z.string().trim().min(1),
    useDefaults: z.boolean(),
    slots: parameterSchema.nullable(),
    averageSessionMinutes: parameterSchema.nullable(),
    sessionTimeoutMinutes: parameterSchema.nullable().default(null),
    userTimeoutSeconds: parameterSchema.nullable(),
    agentTimeoutSeconds: parameterSchema.nullable(),
    skillLevel: parameterSchema.nullable(),
    tagId: idSchema.nullable(),
    transferMode: attentionQueueTransferModes,
    destinationIds: z.array(idSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    const parameters = [
      value.slots,
      value.averageSessionMinutes,
      value.userTimeoutSeconds,
      value.agentTimeoutSeconds,
      value.skillLevel,
    ]
    const defaultableParameters = [...parameters, value.sessionTimeoutMinutes]
    if (
      value.useDefaults
        ? defaultableParameters.some((parameter) => parameter !== null)
        : parameters.some((parameter) => parameter === null)
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "Default parameters must be unset; custom parameters are required",
      })
    }
    if (value.transferMode !== "specific" && value.destinationIds.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: "Only specific transfer mode accepts destinations",
      })
    }
    if (new Set(value.destinationIds).size !== value.destinationIds.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate destinations" })
    }
  })

const createSchema = z
  .object({
    queueId: idSchema,
    inboxTeamId: idSchema,
    settings: queueSettingsSchema,
  })
  .strict()

const createWithNewTeamSchema = z
  .object({
    queueId: idSchema,
    settings: queueSettingsSchema,
  })
  .strict()

export type AttentionQueueSettings = z.input<typeof queueSettingsSchema>
export type CreateAttentionQueue = z.input<typeof createSchema>
export type CreateAttentionQueueWithNewTeam = z.input<
  typeof createWithNewTeamSchema
>

function parseSettings(settings: AttentionQueueSettings) {
  const parsed = queueSettingsSchema.safeParse(settings)
  if (!parsed.success) {
    throw new ChatbotXException("Invalid queue configuration", "invalidQueue")
  }
  return parsed.data
}

async function validateReferences(
  tx: Transaction,
  workspaceId: string,
  sourceId: string,
  settings: z.output<typeof queueSettingsSchema>,
) {
  if (settings.tagId) {
    const tag = await tx.query.tagModel.findFirst({
      where: {
        id: settings.tagId,
        workspaceId,
        deletedAt: { isNull: true },
      },
      columns: { id: true },
    })
    if (!tag) {
      throw new ChatbotXException("Tag not found in workspace", "invalidQueue")
    }
  }

  if (settings.destinationIds.includes(sourceId)) {
    throw new ChatbotXException(
      "A queue cannot transfer to itself",
      "invalidQueue",
    )
  }
  if (settings.destinationIds.length > 0) {
    const destinations = await tx.query.attentionQueueModel.findMany({
      where: { workspaceId, id: { in: settings.destinationIds } },
      columns: { id: true },
    })
    if (destinations.length !== settings.destinationIds.length) {
      throw new ChatbotXException(
        "Destination queue not found in workspace",
        "invalidQueue",
      )
    }
  }
}

async function replaceDestinations(
  tx: Transaction,
  workspaceId: string,
  sourceId: string,
  destinationIds: string[],
) {
  await tx
    .delete(attentionQueueDestinationModel)
    .where(
      and(
        eq(attentionQueueDestinationModel.workspaceId, workspaceId),
        eq(attentionQueueDestinationModel.sourceId, sourceId),
      ),
    )
  if (destinationIds.length > 0) {
    await tx.insert(attentionQueueDestinationModel).values(
      destinationIds.map((destinationId) => ({
        workspaceId,
        sourceId,
        destinationId,
      })),
    )
  }
}

async function insertQueue(
  tx: Transaction,
  workspaceId: string,
  inboxTeamId: string,
  queueId: string,
  settings: z.output<typeof queueSettingsSchema>,
) {
  const { destinationIds, ...fields } = settings
  await validateReferences(tx, workspaceId, "", settings)
  const [queue] = await tx
    .insert(attentionQueueModel)
    .values({ workspaceId, inboxTeamId, queueId, ...fields })
    .returning()
  if (!queue) {
    throw new ChatbotXException("Queue could not be created")
  }
  await replaceDestinations(tx, workspaceId, queue.id, destinationIds)
  return queue
}

class AttentionQueueService extends BaseService {
  async list({
    workspaceId,
    tx = db,
  }: {
    workspaceId: string
    tx?: DatabaseClient
  }) {
    return await tx.query.attentionQueueModel.findMany({
      where: { workspaceId },
      with: { destinations: true },
      orderBy: { createdAt: "asc" },
    })
  }

  async find({
    workspaceId,
    id,
    tx = db,
  }: {
    workspaceId: string
    id: string
    tx?: DatabaseClient
  }) {
    const queue = await tx.query.attentionQueueModel.findFirst({
      where: { workspaceId, id },
      with: { destinations: true },
    })
    if (!queue) {
      throw notFoundException("Queue not found")
    }
    return queue
  }

  async create(props: {
    workspaceId: string
    data: CreateAttentionQueue
    tx?: DatabaseClient
  }) {
    const parsed = createSchema.safeParse(props.data)
    if (!parsed.success) {
      throw new ChatbotXException("Invalid queue configuration", "invalidQueue")
    }
    const { queueId, inboxTeamId, settings } = parsed.data
    return await (props.tx ?? db).transaction(async (tx) => {
      const team = await tx.query.inboxTeamModel.findFirst({
        where: { workspaceId: props.workspaceId, id: inboxTeamId },
        columns: { id: true },
      })
      if (!team) {
        throw notFoundException("Inbox team not found")
      }
      return await insertQueue(
        tx,
        props.workspaceId,
        inboxTeamId,
        queueId,
        settings,
      )
    })
  }

  async createWithNewTeam(props: {
    workspaceId: string
    data: CreateAttentionQueueWithNewTeam
  }) {
    const parsed = createWithNewTeamSchema.safeParse(props.data)
    if (!parsed.success) {
      throw new ChatbotXException("Invalid queue configuration", "invalidQueue")
    }
    const { queueId, settings } = parsed.data
    const inboxTeamId = createId()
    const queue = await db.transaction(async (tx) => {
      await tx.insert(inboxTeamModel).values({
        id: inboxTeamId,
        workspaceId: props.workspaceId,
        name: settings.name,
      })
      return await insertQueue(
        tx,
        props.workspaceId,
        inboxTeamId,
        queueId,
        settings,
      )
    })
    // The team and queue have committed. Secondary failures must not invite a
    // retry of the creation, and a cache failure must not skip the audit.
    try {
      await this.invalidateCacheTags([
        "inbox-teams",
        `inbox-teams:${props.workspaceId}`,
      ])
    } catch (err) {
      logger.warn(
        { err, workspaceId: props.workspaceId, inboxTeamId, queueId: queue.id },
        "Queue created but team cache invalidation failed",
      )
    }
    try {
      await this.audit("create", `created a new team (#${inboxTeamId})`)
    } catch (err) {
      logger.warn(
        { err, workspaceId: props.workspaceId, inboxTeamId, queueId: queue.id },
        "Queue created but team audit failed",
      )
    }
    return queue
  }

  async update(props: {
    workspaceId: string
    id: string
    settings: AttentionQueueSettings
    tx?: DatabaseClient
  }) {
    const settings = parseSettings(props.settings)
    const { destinationIds, ...fields } = settings
    return await (props.tx ?? db).transaction(async (tx) => {
      // The UPDATE locks the source row before the replace-write, serializing
      // concurrent edits of the same destination list.
      const [queue] = await tx
        .update(attentionQueueModel)
        .set(fields)
        .where(
          and(
            eq(attentionQueueModel.workspaceId, props.workspaceId),
            eq(attentionQueueModel.id, props.id),
          ),
        )
        .returning()
      if (!queue) {
        throw notFoundException("Queue not found")
      }
      await validateReferences(tx, props.workspaceId, queue.id, settings)
      await replaceDestinations(tx, props.workspaceId, queue.id, destinationIds)
      return queue
    })
  }

  async delete({
    workspaceId,
    id,
    tx = db,
  }: {
    workspaceId: string
    id: string
    tx?: DatabaseClient
  }) {
    const linked = await tx.query.conversationTypeQueueModel.findFirst({
      where: { workspaceId, attentionQueueId: id },
      columns: { id: true },
    })
    if (linked) {
      throw new ChatbotXException(
        "Remove this queue from conversation types before deleting it.",
        "queueInUse",
        409,
      )
    }
    try {
      const deleted = await tx
        .delete(attentionQueueModel)
        .where(
          and(
            eq(attentionQueueModel.workspaceId, workspaceId),
            eq(attentionQueueModel.id, id),
          ),
        )
        .returning({ id: attentionQueueModel.id })
      if (deleted.length === 0) {
        throw notFoundException("Queue not found")
      }
    } catch (error) {
      // The FK also closes the race with a concurrent type update.
      if (isForeignKeyViolationError(error)) {
        throw new ChatbotXException(
          "Remove this queue from conversation types before deleting it.",
          "queueInUse",
          409,
        )
      }
      throw error
    }
  }
}

export const attentionQueueService = new AttentionQueueService()
