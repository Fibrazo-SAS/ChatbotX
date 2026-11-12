import { describe, expect, it } from "vitest"
import { buildBotFieldPromptVariableOptions } from "@/components/tiptap/use-prompt-variable-options"

describe("buildBotFieldPromptVariableOptions", () => {
  it("inserts the uppercase NAME of a global variable, so it resolves by name", () => {
    const options = buildBotFieldPromptVariableOptions(
      [
        { id: "1", name: "SUPPORT_HOURS" },
        { id: "2", name: "STORE_ADDRESS" },
      ],
      "Global variables",
    )

    expect(options).toEqual([
      {
        label: "SUPPORT_HOURS",
        value: "SUPPORT_HOURS",
        group: "Global variables",
      },
      {
        label: "STORE_ADDRESS",
        value: "STORE_ADDRESS",
        group: "Global variables",
      },
    ])
  })

  it("returns an empty list for an empty bot field list", () => {
    expect(buildBotFieldPromptVariableOptions([], "Global variables")).toEqual(
      [],
    )
  })

  it("keeps the id token for a legacy lowercase name until it is renamed", () => {
    const [option] = buildBotFieldPromptVariableOptions(
      [{ id: "42", name: "Refund Policy" }],
      "Global variables",
    )

    expect(option?.value).toBe("bot_field:42")
    expect(option?.label).toBe("Refund Policy")
  })

  it("trims the inserted name", () => {
    const [option] = buildBotFieldPromptVariableOptions(
      [{ id: "7", name: "  CONFIGURACION  " }],
      "Global variables",
    )

    expect(option?.value).toBe("CONFIGURACION")
  })
})
