import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getDiagnostics: vi.fn(),
  getCapability: vi.fn(),
}))

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock("@/lib/orpc/orpc", () => ({
  client: {
    contactsAPIs: {
      getSysbrazoAutodiagnosticsAuthenticatedAPI: mocks.getDiagnostics,
      getSysbrazoAutodiagnosticCapabilityAuthenticatedAPI: mocks.getCapability,
    },
  },
}))

vi.mock("../src/features/contacts/sysbrazo-panel/panel-section", () => ({
  PanelSection: ({
    actions,
    children,
  }: {
    actions?: ReactNode
    children: ReactNode
  }) => (
    <section>
      <div data-testid="actions">{actions}</div>
      {children}
    </section>
  ),
}))

vi.mock(
  "../src/features/contacts/sysbrazo-panel/autodiagnostic-dialog",
  () => ({
    AutodiagnosticDialog: () => null,
  }),
)

vi.mock(
  "../src/features/contacts/sysbrazo-panel/autodiagnostic-history-dialog",
  () => ({
    AutodiagnosticHistoryDialog: () => null,
  }),
)

import { AutodiagnosticBlock } from "../src/features/contacts/sysbrazo-panel/autodiagnostic-block"

describe("AutodiagnosticBlock", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.resetAllMocks()
    mocks.getDiagnostics.mockResolvedValue({
      found: true,
      items: [],
      total: 0,
    })
    mocks.getCapability.mockResolvedValue({ canRun: true })
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const renderBlock = async (hasCpe: boolean) => {
    await act(async () => {
      root.render(
        <AutodiagnosticBlock
          contactId="contact-1"
          conversationId="conversation-1"
          expectedIdentityVersion="0bf55f10-9506-4da6-9abe-364369f1f8e8"
          hasCpe={hasCpe}
          workspaceId="workspace-1"
        />,
      )
      await Promise.resolve()
    })
  }

  test.each([
    { hasCpe: true, expectedButton: true },
    { hasCpe: false, expectedButton: false },
  ])("shows the run control only when a CPE is assigned: $hasCpe", async ({
    hasCpe,
    expectedButton,
  }) => {
    await renderBlock(hasCpe)

    const runButton = container.querySelector('[data-testid="actions"] button')
    expect(Boolean(runButton)).toBe(expectedButton)
    if (runButton) {
      expect(runButton.getAttribute("aria-label")).toBe("autodiagnostic.run")
    }
  })
})
