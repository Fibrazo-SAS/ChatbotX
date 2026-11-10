"use server"

import {
  isPlatformSuperAdmin,
  isSuperAdmin,
  userService,
} from "@chatbotx.io/business"
import { db } from "@chatbotx.io/database/client"
import { forbidden } from "next/navigation"
import { getCurrentUserId } from "@/lib/auth/utils"
import type { PlatformUserResource } from "../schema/platform-user"

/**
 * Single platform user for the super-admin console (`/admin/users/[id]`).
 * Same visibility as `listPlatformUsers` — it is gated upstream by
 * `admin/layout.tsx` (`isSuperAdmin`).
 */
export async function getPlatformUserById(
  id: string,
): Promise<PlatformUserResource | null> {
  const actorId = await getCurrentUserId()
  if (
    !(actorId && (await userService.canManageAuthAuditPermissions(actorId)))
  ) {
    forbidden()
  }
  const user = await db.query.userModel.findFirst({
    where: { id },
    columns: {
      id: true,
      name: true,
      email: true,
      username: true,
      phone: true,
      image: true,
      createdAt: true,
      deactivatedAt: true,
      onboardingCompletedAt: true,
      sysbrazoSyncedAt: true,
      isPlatformSuperAdmin: true,
      authAuditView: true,
      authAuditExport: true,
      tenantId: true,
    },
    with: {
      workspaceMembers: {
        columns: {
          id: true,
          workspaceId: true,
          role: true,
          permissions: true,
        },
        with: {
          workspace: {
            columns: { id: true, name: true },
          },
        },
      },
    },
  })

  if (!user) {
    return null
  }

  return {
    ...user,
    isPlatformSuperAdmin: isPlatformSuperAdmin(user),
    isEnvSuperAdmin: isSuperAdmin(user),
  }
}
