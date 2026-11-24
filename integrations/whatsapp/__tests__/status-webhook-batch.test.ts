import { describe, expect, test } from "vitest"
import { extractWhatsappStatusPayloads } from "../src/handlers/webhook"

describe("extractWhatsappStatusPayloads", () => {
  test("extracts every status with recipient, callback correlation, and errors", () => {
    const body = {
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "phone-1" },
                statuses: [
                  {
                    id: "wamid-1",
                    status: "delivered",
                    timestamp: "1700000000",
                    recipient_id: "15551234567",
                    recipient_user_id: "bsuid-1",
                    biz_opaque_callback_data: "msg:attempt:part",
                  },
                  {
                    id: "wamid-2",
                    status: "failed",
                    timestamp: "1700000001",
                    recipient_id: "",
                    recipient_user_id: "bsuid-2",
                    errors: [
                      {
                        code: 987_654_321,
                        title: "Unknown provider error",
                        message: "Original provider explanation",
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    }

    expect(extractWhatsappStatusPayloads(body)).toEqual([
      {
        phoneNumberId: "phone-1",
        payload: {
          phoneID: "phone-1",
          phone: "15551234567",
          recipientUserId: "bsuid-1",
          messageId: "wamid-1",
          status: "delivered",
          timestamp: "1700000000",
          callbackData: "msg:attempt:part",
        },
      },
      {
        phoneNumberId: "phone-1",
        payload: {
          phoneID: "phone-1",
          phone: "",
          recipientUserId: "bsuid-2",
          messageId: "wamid-2",
          status: "failed",
          timestamp: "1700000001",
          error: {
            code: 987_654_321,
            title: "Unknown provider error",
            message: "Original provider explanation",
          },
        },
      },
    ])
  })

  test("ignores malformed statuses and unrelated webhook changes", () => {
    expect(
      extractWhatsappStatusPayloads({
        entry: [
          {
            changes: [
              { field: "history", value: { statuses: [{ id: "ignored" }] } },
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: "phone-1" },
                  statuses: [
                    { id: 1, status: "read", timestamp: "1700000000" },
                    { id: "valid-id", status: "read" },
                  ],
                },
              },
            ],
          },
        ],
      }),
    ).toEqual([])
  })
})
