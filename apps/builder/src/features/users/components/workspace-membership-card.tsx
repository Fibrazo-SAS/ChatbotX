"use client"

import {
  type WorkspaceMemberPermissions,
  workspaceMemberPermissionsSchema,
  workspaceMemberRoles,
} from "@chatbotx.io/database/partials"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chatbotx.io/ui/components/ui/select"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { isCommunity } from "@/env"
import { normalizeContactsPermissions } from "@/features/workspace-members/helpers"
import { updateUserMembershipAction } from "../actions/update-user-membership.action"
import type { PlatformUserResource } from "../schema/platform-user"
import { PermissionsGroups } from "./permissions-groups"

type Membership = PlatformUserResource["workspaceMembers"][number]

/**
 * Always-expanded workspace membership editor for `/admin/users/[id]`.
 * Same rules as the Users-page dialog (auto-save on change, contacts ↔
 * onlyAssigned normalization, demote-only owner select, system super admin
 * switch) but permanently visible — no expand/collapse.
 */
export function WorkspaceMembershipCard({
  userId,
  membership,
}: {
  userId: string
  membership: Membership
}) {
  const t = useTranslations()
  const router = useRouter()
  const initialRef = useRef({
    role: membership.role,
    permissions: workspaceMemberPermissionsSchema.parse(membership.permissions),
  })
  const [role, setRole] = useState(membership.role)
  const [permissions, setPermissions] = useState(
    () => initialRef.current.permissions,
  )

  const { execute, isPending } = useAction(updateUserMembershipAction, {
    onSuccess: () => {
      toast.success(t("platformAdmin.users.editWorkspaces.success"))
      router.refresh()
    },
    onError: ({ error }) => {
      if (error.serverError) {
        toast.error(error.serverError)
      }
      setRole(initialRef.current.role)
      setPermissions(initialRef.current.permissions)
    },
  })

  const save = (
    nextRole: Membership["role"],
    nextPermissions: WorkspaceMemberPermissions,
  ) => {
    execute({
      userId,
      workspaceId: membership.workspaceId,
      role: nextRole,
      permissions: nextPermissions,
    })
  }

  const onRoleChange = (value: string) => {
    const nextRole = value as Membership["role"]
    if (nextRole === role) {
      return
    }
    setRole(nextRole)
    save(nextRole, permissions)
  }

  const onToggle = (
    field: keyof WorkspaceMemberPermissions,
    checked: boolean,
  ) => {
    const next = normalizeContactsPermissions({
      ...permissions,
      [field]: checked,
    })
    setPermissions(next)
    save(role, next)
  }

  const roleOptions =
    role === "owner"
      ? workspaceMemberRoles.options
      : // "owner" only appears to reflect the current state — the admin can
        // demote but never promote to owner from here (server guard too).
        workspaceMemberRoles.options.filter((option) => option !== "owner")

  return (
    <section className="rounded-lg border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="truncate font-medium">{membership.workspace.name}</h3>
        <Select
          disabled={isPending}
          onValueChange={(value) => onRoleChange(String(value))}
          value={role}
        >
          <SelectTrigger className="w-36" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {roleOptions.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`fields.role.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isCommunity() ? (
        <p className="mt-3 text-muted-foreground text-sm">
          {t("platformAdmin.users.detail.communityNote")}
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <PermissionsGroups
            disabled={isPending}
            onToggle={onToggle}
            permissions={permissions}
          />
        </div>
      )}
    </section>
  )
}
