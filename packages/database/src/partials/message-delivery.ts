import { z } from "zod"

export const messageDeliveryErrorSourceTypes = z.enum([
  "provider",
  "transport",
  "local",
])

export const messageDeliveryErrorSchema = z.object({
  source: messageDeliveryErrorSourceTypes,
  provider: z.string().min(1),
  code: z.union([z.string(), z.number()]).optional(),
  subcode: z.union([z.string(), z.number()]).optional(),
  httpStatus: z.number().int().optional(),
  message: z.string().max(4000),
  details: z.record(z.string(), z.unknown()).optional(),
})

export const messageDeliveryPartStatusTypes = z.enum([
  "not_dispatched",
  "sending",
  "accepted",
  "delivered",
  "read",
  "failed",
  "unknown",
])

export const messageDeliveryStatusTypes = z.enum([
  "queued",
  "sending",
  "sent",
  "delivered",
  "read",
  "failed",
  "unknown",
])

export const messageDeliveryPartSchema = z.object({
  id: z.string().min(1),
  status: messageDeliveryPartStatusTypes,
  providerMessageId: z.string().optional(),
  attemptId: z.string().min(1).optional(),
  updatedAt: z.string().datetime().optional(),
  error: messageDeliveryErrorSchema.optional(),
})

export const messageDeliverySchema = z.object({
  version: z.literal(1),
  channel: z.string().min(1),
  attemptId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  status: messageDeliveryStatusTypes,
  parts: z.array(messageDeliveryPartSchema),
  updatedAt: z.string().datetime(),
  error: messageDeliveryErrorSchema.optional(),
})

export type MessageDeliveryErrorSource = z.infer<
  typeof messageDeliveryErrorSourceTypes
>
export type MessageDeliveryError = z.infer<typeof messageDeliveryErrorSchema>
export type MessageDeliveryPartStatus = z.infer<
  typeof messageDeliveryPartStatusTypes
>
export type MessageDeliveryStatus = z.infer<typeof messageDeliveryStatusTypes>
export type MessageDeliveryPart = z.infer<typeof messageDeliveryPartSchema>
export type MessageDelivery = z.infer<typeof messageDeliverySchema>
