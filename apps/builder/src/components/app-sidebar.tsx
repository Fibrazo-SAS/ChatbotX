"use client"

import type { WorkspaceMemberPermissions } from "@chatbotx.io/database/partials"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarTrigger,
} from "@chatbotx.io/ui/components/ui/sidebar"
import {
  AtomIcon,
  BracesIcon,
  BrainIcon,
  ChartPieIcon,
  ChevronsRight,
  ClockIcon,
  LightbulbIcon,
  type LucideIcon,
  MessageCircleMoreIcon,
  RadioIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  UsersIcon,
  WebhookIcon,
  WorkflowIcon,
  WrenchIcon,
} from "lucide-react"

import Link from "next/link"
import { useTranslations } from "next-intl"
import type { ComponentProps } from "react"
import { NavHelp } from "@/components/nav-help"
import { NavMain } from "@/components/nav-main"
import { NavUsage, type QuotaSummary } from "@/components/nav-usage"
import { NavUser } from "@/components/nav-user"
import { WorkspaceSwitcher } from "@/components/workspace-switcher"
import type { WorkspaceResource } from "@/features/workspaces/schema/resource"
import { authClient } from "@/lib/auth/auth-client"
import {
  hasContactsAccess,
  hasWorkspacePermission,
  PERMISSION_NAV,
  type WorkspacePermissionKey,
} from "@/lib/auth/permission-routes"

type SidebarNavItem = {
  title: string
  url: string
  icon: LucideIcon
  permission: WorkspacePermissionKey
  description?: string
  activePrefix?: string
}

const SETTINGS_GENERAL_URL_SEGMENT = "/settings/general"

export function AppSidebar({
  workspaceId,
  allWorkspaces,
  isSuperAdmin,
  isPlatformAdmin,
  permissions,
  quota,
  scheduledForDeletion = false,
  ...props
}: ComponentProps<typeof Sidebar> & {
  workspaceId: string
  allWorkspaces: WorkspaceResource[]
  isSuperAdmin?: boolean
  isPlatformAdmin?: boolean
  // Runtime may be a partial object (the jsonb column defaults to `{}`);
  // `hasWorkspacePermission` fails closed on any missing flag.
  permissions: WorkspaceMemberPermissions
  quota: QuotaSummary
  scheduledForDeletion?: boolean
}) {
  const t = useTranslations()
  const { data: session } = authClient.useSession()

  const data = {
    user: {
      name: session?.user.name ?? "",
      email: session?.user.email ?? "",
      avatar: session?.user.image ?? "",
    },
    navMain: [
      {
        title: t("fields.analytics.label"),
        url: `/space/${workspaceId}/dashboard`,
        icon: ChartPieIcon,
        permission: PERMISSION_NAV.dashboard,
      },
      {
        title: t("fields.inbox.label"),
        url: `/space/${workspaceId}/inbox`,
        icon: MessageCircleMoreIcon,
        permission: PERMISSION_NAV.contacts,
      },
      {
        title: t("fields.flows.label"),
        url: `/space/${workspaceId}/flows`,
        icon: WorkflowIcon,
        permission: PERMISSION_NAV.flows,
      },
      {
        title: t("fields.contacts.label"),
        url: `/space/${workspaceId}/contacts`,
        icon: UsersIcon,
        permission: PERMISSION_NAV.contacts,
      },
      {
        title: t("aiAgent.title"),
        url: `/space/${workspaceId}/ai-agents`,
        icon: BrainIcon,
        permission: PERMISSION_NAV.flows,
      },
      {
        title: t("keywords.title"),
        url: `/space/${workspaceId}/automated-responses`,
        icon: AtomIcon,
        permission: "superAdmin",
      },
      {
        title: t("broadcasts.title"),
        url: `/space/${workspaceId}/broadcasts`,
        icon: RadioIcon,
        permission: PERMISSION_NAV.broadcasts,
      },
      {
        title: t("sequences.title"),
        url: `/space/${workspaceId}/sequences`,
        icon: ChevronsRight,
        permission: PERMISSION_NAV.sequences,
      },
      {
        title: t("triggers.title"),
        url: `/space/${workspaceId}/triggers`,
        icon: LightbulbIcon,
        permission: "superAdmin",
      },
      {
        title: t("webhooks.title"),
        url: `/space/${workspaceId}/webhooks`,
        icon: WebhookIcon,
        permission: "superAdmin",
      },
      {
        title: t("tools.title"),
        url: `/space/${workspaceId}/tools`,
        icon: WrenchIcon,
        permission: PERMISSION_NAV.flows,
      },
      {
        title: t("accountFields.title"),
        url: `/space/${workspaceId}/variables`,
        icon: BracesIcon,
        permission: PERMISSION_NAV.variables,
      },
    ] satisfies SidebarNavItem[],
  }

  const filterNavigation = (items: SidebarNavItem[]) =>
    items
      .filter((item) =>
        // Items gated on the `contacts` flag (Contacts, Inbox) use the shared
        // contacts-access rule, which also admits assigned-only members.
        item.permission === PERMISSION_NAV.contacts
          ? hasContactsAccess(permissions)
          : hasWorkspacePermission(permissions, item.permission),
      )
      .map((item) => ({
        ...item,
        disabled:
          scheduledForDeletion &&
          !item.url.endsWith(SETTINGS_GENERAL_URL_SEGMENT),
      }))

  const configurationItems = filterNavigation([
    {
      title: t("settings.title"),
      description: t("settings.sidebarGeneralDescription"),
      url: `/space/${workspaceId}/settings/general`,
      activePrefix: `/space/${workspaceId}/settings`,
      icon: SlidersHorizontalIcon,
      permission: "superAdmin",
    },
    {
      title: t("businessHours.sidebarTitle"),
      description: t("settings.sidebarHoursDescription"),
      url: `/space/${workspaceId}/business-hours`,
      icon: ClockIcon,
      permission: PERMISSION_NAV.flows,
    },
  ])
  const navMain = [
    ...filterNavigation(data.navMain),
    ...(configurationItems.length
      ? [
          {
            title: t("settings.sidebarGroup"),
            url: "",
            icon: SettingsIcon,
            items: configurationItems,
          },
        ]
      : []),
  ]

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader className="gap-0 px-0 py-0">
        <div className="relative h-12 border-b">
          <Link className="flex h-full items-center justify-center" href="/">
            <span className="brand-expanded font-bold text-primary text-sm tracking-tight group-data-[collapsible=icon]:hidden">
              Fibrazo Chat
            </span>
          </Link>
          <SidebarTrigger
            aria-label={t("inboxPanels.toggleNavigation")}
            className="absolute end-2 top-3 z-10 hidden size-6 group-data-[collapsible=icon]:end-1/2 group-data-[collapsible=icon]:translate-x-1/2 md:inline-flex rtl:group-data-[collapsible=icon]:-translate-x-1/2"
          />
        </div>
        <div className="border-b px-1">
          <WorkspaceSwitcher
            isPlatformAdmin={isPlatformAdmin}
            workspaces={allWorkspaces}
          />
        </div>
      </SidebarHeader>
      <SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
        <NavMain
          compactIconSidebar
          disabledTooltip={t("workspace.deletion.navDisabledTooltip")}
          items={navMain}
        />
      </SidebarContent>
      <SidebarFooter>
        <NavUsage
          metrics={quota.metrics}
          planStatus={quota.planStatus}
          trialEndsAt={quota.trialEndsAt}
        />
        <div className="group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:justify-center">
          <NavUser
            isPlatformAdmin={isPlatformAdmin}
            isSuperAdmin={isSuperAdmin}
            planName={quota.planName}
            user={data.user}
          />
        </div>
        <div className="group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:justify-center">
          <NavHelp />
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}
