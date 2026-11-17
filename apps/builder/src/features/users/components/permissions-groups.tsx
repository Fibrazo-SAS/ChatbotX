"use client"

import type { WorkspaceMemberPermissions } from "@chatbotx.io/database/partials"
import { Switch } from "@chatbotx.io/ui/components/ui/switch"
import { useTranslations } from "next-intl"
import { useId } from "react"
import {
  PERMISSION_FIELDS,
  SYSBRAZO_PANEL_PERMISSION_FIELDS,
} from "../permission-fields"

type Props = {
  permissions: WorkspaceMemberPermissions
  onToggle: (field: keyof WorkspaceMemberPermissions, checked: boolean) => void
  disabled?: boolean
}

type PermissionField =
  | (typeof PERMISSION_FIELDS)[number]
  | (typeof SYSBRAZO_PANEL_PERMISSION_FIELDS)[number]

/**
 * Shared permission editor — used by the platform-users dialog and the
 * `/admin/users/[id]` detail page so both stay in sync. Super-admin member
 * permissions render dimmed while the workspace super admin switch is on.
 * The Sysbrazo client panel section carries a live access dot (vivid when
 * the member has any panel access, muted when not).
 */
export function PermissionsGroups({ permissions, onToggle, disabled }: Props) {
  const t = useTranslations()
  const id = useId()
  const dim = permissions.superAdmin

  const renderSwitch = (field: PermissionField, group: string) => (
    <label
      className="flex items-center gap-2 text-sm"
      htmlFor={`${id}-${group}-${field}`}
      key={field}
    >
      <Switch
        checked={Boolean(permissions[field])}
        disabled={disabled}
        id={`${id}-${group}-${field}`}
        onCheckedChange={(checked) => onToggle(field, checked)}
      />
      <span className={dim ? "opacity-50" : undefined}>
        {/* i18n-check t('fields.permissions.runAutodiagnostic') */}
        {t(`fields.permissions.${field}`)}
      </span>
    </label>
  )

  const panelAccess =
    permissions.superAdmin ||
    SYSBRAZO_PANEL_PERMISSION_FIELDS.some((field) => permissions[field])

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-muted/50 p-3">
        <p className="col-span-full font-medium text-muted-foreground text-xs">
          {t("platformAdmin.users.editWorkspaces.permissions")}
        </p>
        {PERMISSION_FIELDS.map((field) => renderSwitch(field, "permission"))}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-muted/50 p-3">
        <div className="col-span-full flex items-center justify-between gap-2">
          <p className="font-medium text-muted-foreground text-xs">
            {t("platformAdmin.users.detail.sysbrazoPanel")}
          </p>
          <span
            className={
              panelAccess
                ? "inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/15 px-2 py-0.5 font-medium text-primary text-xs"
                : "inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-0.5 font-medium text-muted-foreground text-xs"
            }
            title={t("platformAdmin.users.detail.panelAccessHint")}
          >
            <span
              aria-hidden
              className={
                panelAccess
                  ? "size-1.5 rounded-full bg-primary"
                  : "size-1.5 rounded-full border border-muted-foreground/60"
              }
            />
            {t(
              panelAccess
                ? "platformAdmin.users.detail.panelAccessGranted"
                : "platformAdmin.users.detail.panelAccessDenied",
            )}
          </span>
        </div>
        {SYSBRAZO_PANEL_PERMISSION_FIELDS.map((field) =>
          renderSwitch(field, "panel"),
        )}
      </div>

      <label
        className="flex items-center gap-2 border-t pt-2"
        htmlFor={`${id}-super-admin`}
      >
        <Switch
          checked={permissions.superAdmin}
          disabled={disabled}
          id={`${id}-super-admin`}
          onCheckedChange={(checked) => onToggle("superAdmin", checked)}
        />
        <span className="font-medium text-sm">
          {t("platformAdmin.users.detail.workspaceSuperAdmin")}
        </span>
      </label>
    </div>
  )
}
