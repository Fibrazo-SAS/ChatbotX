// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, test, vi } from "vitest"
import { type Locale, locales } from "@/i18n/config"
import { messagesByLocale } from "@/i18n/messages"

const mocks = vi.hoisted(() => ({
  pathname: "/space/ws-1/settings/chat",
  appTab: vi.fn((_props: { tabs: unknown[] }) => null),
  translate: vi.fn(),
  guard: vi.fn(),
  workspace: vi.fn(),
  queues: vi.fn(async () => []),
  tags: vi.fn(async () => []),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  notFound: () => {
    throw new Error("notFound")
  },
}))
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))
vi.mock("next-intl/server", () => ({
  getTranslations: async () => mocks.translate,
}))
vi.mock("@/hooks/routing", () => ({
  useWorkspaceId: () => "ws-1",
}))
vi.mock("@/components/app-tab", () => ({
  AppTab: mocks.appTab,
}))
vi.mock("@/lib/auth/require-workspace-permission", () => ({
  resolveGuardedWorkspaceId: mocks.guard,
}))
vi.mock("@/lib/auth/utils", () => ({
  getCurrentUserAndTargetWorkspace: mocks.workspace,
}))
vi.mock("@chatbotx.io/business", () => ({
  chatSettingsService: { get: async () => ({}) },
  inactivityMarkerService: { list: async () => [] },
  isWorkspaceScheduledForDeletion: (workspace: {
    scheduledDeletionAt: Date | null
  }) => workspace.scheduledDeletionAt !== null,
}))
vi.mock("@/features/attention-queues/queries", () => ({
  listAttentionQueues: mocks.queues,
}))
vi.mock("@/features/attention-queues/queries/tags", () => ({
  listAttentionQueueTagOptions: mocks.tags,
}))
vi.mock("@/features/attention-queues/queries/general", () => ({
  countGeneralWaiting: vi.fn(async () => 0),
}))
vi.mock("@/features/chat-settings/attention-queues-settings", () => ({
  AttentionQueuesSettings: () => <section data-section="queues" />,
}))
vi.mock("@/features/chat-settings/chat-behavior-settings", () => ({
  ChatBehaviorSetting: ({ field }: { field: string }) => (
    <section data-section={field} />
  ),
}))
vi.mock("@/features/conversation-types/conversation-types-section", () => ({
  ConversationTypesSection: () => <section data-section="types" />,
}))
vi.mock("@/features/inactivity-markers/inactivity-marker-settings", () => ({
  InactivityMarkerSettings: () => <section data-section="markers" />,
}))

import ChatSettingsPage from "../src/app/space/[workspaceId]/(settings)/settings/chat/page"
import SettingLayout from "../src/app/space/[workspaceId]/(settings)/settings/layout"
import { SettingsTab } from "../src/app/space/[workspaceId]/(settings)/settings/tab"
import {
  ChatTimeFormatInfo,
  ChatWaitingTimeInfo,
} from "../src/features/chat-settings/chat-settings-info"

type Tab = {
  href: string
  isActive: boolean
  disabled: boolean
}

const interactiveElementPattern = /<(button|input|select|form)\b/

function renderedTabs(): Tab[] {
  return mocks.appTab.mock.calls.at(-1)?.[0].tabs as Tab[]
}

describe("chat settings route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.pathname = "/space/ws-1/settings/chat"
  })

  test("uses the shared settings layout's superAdmin guard", async () => {
    const params = Promise.resolve({ workspaceId: "ws-1" })
    mocks.guard.mockResolvedValue("ws-1")
    mocks.workspace.mockResolvedValue({
      targetWorkspace: { scheduledDeletionAt: new Date() },
    })

    const layout = await SettingLayout({
      params,
      children: await ChatSettingsPage({ params }),
    })

    expect(mocks.guard).toHaveBeenCalledWith(params, "superAdmin")
    expect(layout.props.children[0].props.scheduledForDeletion).toBe(true)
  })

  test("loads real queues before rendering and orders sections per the ticket", async () => {
    mocks.translate.mockImplementation((key: string) => key)
    const page = await ChatSettingsPage({
      params: Promise.resolve({ workspaceId: "ws-1" }),
    })

    const markup = renderToStaticMarkup(page)
    expect(mocks.queues).toHaveBeenCalledWith({ workspaceId: "ws-1" })
    expect(mocks.tags).toHaveBeenCalledWith({ workspaceId: "ws-1" })
    const order = ["queues", "types", "markers"].map((section) =>
      markup.indexOf(`data-section="${section}"`),
    )
    expect(order.every((position) => position >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  test("marks chat active and preserves all existing settings links", () => {
    renderToStaticMarkup(<SettingsTab />)

    expect(renderedTabs()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          href: "/space/ws-1/settings/chat",
          isActive: true,
          disabled: false,
        }),
        ...["general", "channels", "integrations", "admins", "inbox-teams"].map(
          (segment) =>
            expect.objectContaining({
              href: `/space/ws-1/settings/${segment}`,
              isActive: false,
            }),
        ),
        expect.objectContaining({
          href: "/space/ws-1/audit-logs",
          isActive: false,
        }),
      ]),
    )
    expect(renderedTabs()).toHaveLength(7)
  })

  test("disables chat, but not general, when deletion is scheduled", () => {
    renderToStaticMarkup(<SettingsTab scheduledForDeletion />)

    expect(
      renderedTabs().find((tab) => tab.href.endsWith("/chat"))?.disabled,
    ).toBe(true)
    expect(
      renderedTabs().find((tab) => tab.href.endsWith("/general"))?.disabled,
    ).toBe(false)
  })

  test("keeps the audit logs route active outside the settings subtree", () => {
    mocks.pathname = "/space/ws-1/audit-logs"
    renderToStaticMarkup(<SettingsTab />)

    expect(
      renderedTabs().find((tab) => tab.href.endsWith("/audit-logs"))?.isActive,
    ).toBe(true)
  })
})

describe("static chat information", () => {
  test.each(
    locales,
  )("renders four translated steps and examples in %s", async (locale: Locale) => {
    const messages = messagesByLocale[locale].chatSettings as {
      waitingTime: Record<string, string>
      timeFormat: Record<string, string>
    }
    mocks.translate.mockImplementation((key: string) => {
      const [group, name] = key.split(".")
      return messages[group as "waitingTime" | "timeFormat"][name]
    })

    const markup = renderToStaticMarkup(
      <>
        {await ChatWaitingTimeInfo()}
        {await ChatTimeFormatInfo()}
      </>,
    )

    expect(markup).toContain(messages.waitingTime.title)
    expect(markup).toContain(messages.timeFormat.title)
    expect(markup.match(/<li>/g)).toHaveLength(8)
    for (const value of [
      "0:09",
      "12:04",
      "1:05:20",
      messages.timeFormat.dayExample,
    ]) {
      expect(markup).toContain(value)
    }
    expect(markup).not.toMatch(interactiveElementPattern)
  })
})
