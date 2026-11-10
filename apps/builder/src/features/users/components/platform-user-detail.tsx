"use client"

import { Badge } from "@chatbotx.io/ui/components/ui/badge"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@chatbotx.io/ui/components/ui/card"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@chatbotx.io/ui/components/ui/tooltip"
import { ChevronLeftIcon } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import type { PlatformUserResource } from "../schema/platform-user"
import { AuthAuditPermissions } from "./auth-audit-permissions"
import { ResendInvitationButton } from "./resend-invitation-button"
import { WorkspaceMembershipCard } from "./workspace-membership-card"

const formatDateTime = (value: Date | string): string =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value))

function ProfileField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-medium text-muted-foreground text-xs">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  )
}

export function PlatformUserDetail({ user }: { user: PlatformUserResource }) {
  const t = useTranslations()
  const displayName = user.name ?? user.email
  const initial = (displayName.trim()[0] ?? "?").toUpperCase()
  const invitationPending = user.onboardingCompletedAt == null
  const sysbrazoSyncedAt = user.sysbrazoSyncedAt
    ? new Date(user.sysbrazoSyncedAt)
    : null

  return (
    <div className="flex flex-col gap-4">
      <Link
        className="inline-flex w-fit items-center gap-1 text-muted-foreground text-sm hover:text-foreground"
        href="/admin/users"
      >
        <ChevronLeftIcon className="size-4" />
        {t("platformAdmin.users.detail.back")}
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-6 pt-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div
              aria-hidden
              className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-2xl text-primary"
            >
              {initial}
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="truncate font-semibold text-xl">{displayName}</h1>
              <p className="truncate text-muted-foreground text-sm">
                {user.email}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {sysbrazoSyncedAt ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Badge
                          className="border-primary bg-primary/10 font-normal text-primary"
                          variant="outline"
                        >
                          {t("platformAdmin.users.sysbrazoSynced")}
                        </Badge>
                      }
                    />
                    <TooltipContent>
                      <p>
                        {t("platformAdmin.users.sysbrazoSyncedTooltip", {
                          date: formatDateTime(sysbrazoSyncedAt),
                        })}
                      </p>
                    </TooltipContent>
                  </Tooltip>
                ) : null}
                {invitationPending ? (
                  <>
                    <Badge variant="secondary">
                      {t("platformAdmin.users.detail.invitationPending")}
                    </Badge>
                    <ResendInvitationButton userId={user.id} />
                  </>
                ) : null}
                {user.deactivatedAt ? (
                  <Badge variant="destructive">
                    {t("platformAdmin.users.deactivated")}
                  </Badge>
                ) : null}
                {user.isPlatformSuperAdmin ? (
                  <Badge variant="default">
                    {t("platformAdmin.users.platformSuperAdmin")}
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
            <ProfileField label={t("fields.name.label")} value={displayName} />
            <ProfileField label={t("fields.email.label")} value={user.email} />
            <ProfileField
              label={t("fields.username.label")}
              value={user.username ?? "—"}
            />
            <ProfileField
              label={t("fields.phone.label")}
              value={user.phone ?? "—"}
            />
            <ProfileField
              label={t("platformAdmin.users.registeredAt")}
              value={formatDateTime(user.createdAt)}
            />
            <ProfileField
              label={t("platformAdmin.users.detail.lastSysbrazoSync")}
              value={
                sysbrazoSyncedAt
                  ? formatDateTime(sysbrazoSyncedAt)
                  : t("platformAdmin.users.detail.neverSynced")
              }
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("auditoria.permissions.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <AuthAuditPermissions user={user} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t("platformAdmin.users.detail.workspacesTitle")} (
            {user.workspaceMembers.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {user.workspaceMembers.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t("platformAdmin.users.detail.emptyWorkspaces")}
            </p>
          ) : (
            user.workspaceMembers.map((membership) => (
              <WorkspaceMembershipCard
                key={membership.id}
                membership={membership}
                userId={user.id}
              />
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
