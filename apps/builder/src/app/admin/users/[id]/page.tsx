import { notFound } from "next/navigation"
import { PlatformUserDetail } from "@/features/users/components/platform-user-detail"
import { getPlatformUserById } from "@/features/users/queries/get-platform-user-by-id"

/**
 * Platform user detail. Only reachable by the platform super admin — the
 * `admin/layout.tsx` gate (`isSuperAdmin`) already covers this route; this
 * page itself performs no additional authorization. Permission edits go
 * through `updateUserMembershipAction`, which re-checks super admin on the
 * server.
 */
export default async function AdminUserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const user = await getPlatformUserById(id)

  if (!user) {
    notFound()
  }

  return <PlatformUserDetail user={user} />
}
