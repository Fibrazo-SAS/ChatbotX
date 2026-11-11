"use client"

import { Switch } from "@chatbotx.io/ui/components/ui/switch"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useState } from "react"
import { toast } from "sonner"
import { updateAuthAuditPermissionsAction } from "../actions/update-auth-audit-permissions.action"
import type { PlatformUserResource } from "../schema/platform-user"

export function AuthAuditPermissions({ user }: { user: PlatformUserResource }) {
  const t = useTranslations("auditoria.permissions")
  const router = useRouter()
  const [view, setView] = useState(user.authAuditView ?? false)
  const [exportAllowed, setExportAllowed] = useState(
    user.authAuditExport ?? false,
  )
  const { execute, isPending } = useAction(updateAuthAuditPermissionsAction, {
    onSuccess: () => {
      toast.success(t("saved"))
      router.refresh()
    },
    onError: () => {
      setView(user.authAuditView ?? false)
      setExportAllowed(user.authAuditExport ?? false)
      toast.error(t("saveError"))
    },
  })

  return (
    <div className="flex flex-col gap-3">
      {user.isPlatformSuperAdmin && (
        <p className="text-muted-foreground text-sm">{t("adminHint")}</p>
      )}
      <label
        className="flex items-center gap-2 text-sm"
        htmlFor="auth-audit-view"
      >
        <Switch
          checked={user.isPlatformSuperAdmin || view}
          disabled={isPending || user.isPlatformSuperAdmin}
          id="auth-audit-view"
          onCheckedChange={(checked) => {
            setView(checked)
            execute({ userId: user.id, authAuditView: checked })
          }}
        />
        {t("view")}
      </label>
      <label
        className="flex items-center gap-2 text-sm"
        htmlFor="auth-audit-export"
      >
        <Switch
          checked={user.isPlatformSuperAdmin || exportAllowed}
          disabled={isPending || user.isPlatformSuperAdmin}
          id="auth-audit-export"
          onCheckedChange={(checked) => {
            setExportAllowed(checked)
            execute({ userId: user.id, authAuditExport: checked })
          }}
        />
        {t("export")}
      </label>
      <p className="text-muted-foreground text-xs">{t("exportHint")}</p>
    </div>
  )
}
