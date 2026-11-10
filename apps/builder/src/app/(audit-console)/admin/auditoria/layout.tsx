import {
  hasEnterpriseFeatures,
  isPlatformSuperAdmin,
  userService,
} from "@chatbotx.io/business"
import { forbidden } from "next/navigation"
import { AdminSidebar } from "@/features/admin/components/admin-sidebar"
import { ManageLayout } from "@/features/manage/manage-layout"
import { enforcePasswordCurrent } from "@/lib/auth/require-password-current"
import { getCurrentUser } from "@/lib/auth/utils"

/** This route group does not inherit the super-admin-only app/admin layout. */
export default async function AuthAuditLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getCurrentUser()
  if (!(user && (await userService.canViewAuthAudit(user.id)))) {
    forbidden()
  }
  enforcePasswordCurrent(user)

  const isAdmin = isPlatformSuperAdmin(user)
  const showEnterpriseItems = isAdmin && (await hasEnterpriseFeatures())
  return (
    <ManageLayout
      sidebar={
        <AdminSidebar
          canViewAuthAudit
          isPlatformSuperAdmin={isAdmin}
          showEnterpriseItems={showEnterpriseItems}
        />
      }
    >
      {children}
    </ManageLayout>
  )
}
