import { attentionQueueTransferModes } from "@chatbotx.io/database/partials"
import { z } from "zod"

const POSTGRES_ID_REGEX = /^[1-9]\d{0,18}$/
const postgresId = z
  .string()
  .refine(
    (value) =>
      POSTGRES_ID_REGEX.test(value) &&
      BigInt(value) <= 9_223_372_036_854_775_807n,
  )

export const attentionQueueWorkspaceParams: [typeof postgresId] = [postgresId]

const parameter = z.number().int().min(0).max(2_147_483_647).nullable()

export const attentionQueueSettingsSchema = z
  .object({
    name: z.string().trim().min(1),
    useDefaults: z.boolean(),
    slots: parameter,
    averageSessionMinutes: parameter,
    sessionTimeoutMinutes: parameter.default(null),
    userTimeoutSeconds: parameter,
    agentTimeoutSeconds: parameter,
    skillLevel: parameter,
    tagId: postgresId.nullable(),
    transferMode: attentionQueueTransferModes,
    destinationIds: z.array(postgresId),
  })
  .strict()
  .superRefine((settings, ctx) => {
    const values = [
      settings.slots,
      settings.averageSessionMinutes,
      settings.userTimeoutSeconds,
      settings.agentTimeoutSeconds,
      settings.skillLevel,
    ]
    const defaultableValues = [...values, settings.sessionTimeoutMinutes]
    if (
      settings.useDefaults
        ? defaultableValues.some((value) => value !== null)
        : values.some((value) => value === null)
    ) {
      ctx.addIssue({ code: "custom", path: ["useDefaults"] })
    }
    if (
      (settings.transferMode !== "specific" &&
        settings.destinationIds.length > 0) ||
      new Set(settings.destinationIds).size !== settings.destinationIds.length
    ) {
      ctx.addIssue({ code: "custom", path: ["destinationIds"] })
    }
  })

export const createAttentionQueueRequest = z
  .object({
    queueId: z.string().trim().min(1),
    settings: attentionQueueSettingsSchema,
  })
  .strict()

export const linkAttentionQueueRequest = z
  .object({
    queueId: z.string().trim().min(1),
    inboxTeamId: postgresId,
    settings: attentionQueueSettingsSchema,
  })
  .strict()

export const updateAttentionQueueRequest = z
  .object({ id: postgresId, settings: attentionQueueSettingsSchema })
  .strict()

export const deleteAttentionQueueRequest = z.object({ id: postgresId }).strict()

export const attentionQueueQueryRequest = z
  .object({ workspaceId: postgresId })
  .strict()
