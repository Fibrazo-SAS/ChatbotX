import {
  and,
  db,
  eq,
  isUniqueViolationError,
} from "@chatbotx.io/database/client"
import {
  ROOT_TENANT_ID,
  sessionModel,
  userModel,
} from "@chatbotx.io/database/schema"
import type { UserModel } from "@chatbotx.io/database/types"
import { BaseService } from "../base.service"
import { tenantService } from "../enterprise/tenant/service"
import {
  ChatbotXException,
  forbiddenException,
  notFoundException,
} from "../errors"
import { isPlatformSuperAdmin, isSuperAdmin } from "./utils"

class UserService extends BaseService {
  /**
   * Clear the forced-password-change gate for a user. Called server-side ONLY
   * after better-auth has verified the current password and applied the change —
   * never expose a standalone "clear the flag" path to clients, or a provisioned
   * account could keep its temporary password.
   */
  async clearMustChangePassword(userId: string): Promise<void> {
    await db
      .update(userModel)
      .set({ mustChangePassword: false })
      .where(eq(userModel.id, userId))
  }

  async findByIdOrFail(userId: string): Promise<UserModel> {
    const user = await db.query.userModel.findFirst({ where: { id: userId } })
    if (!user) {
      throw notFoundException("User not found")
    }
    return user
  }

  /** Permission reads deliberately bypass session snapshots and caches. */
  async canViewAuthAudit(userId: string): Promise<boolean> {
    const user = await db.query.userModel.findFirst({
      where: { id: userId, tenantId: ROOT_TENANT_ID },
      columns: {
        email: true,
        isPlatformSuperAdmin: true,
        authAuditView: true,
        deactivatedAt: true,
      },
    })
    return Boolean(
      user &&
        !user.deactivatedAt &&
        (isPlatformSuperAdmin(user) || user.authAuditView),
    )
  }

  /** Console administration is separate from viewing audit records. */
  async canManageAuthAuditPermissions(userId: string): Promise<boolean> {
    const user = await db.query.userModel.findFirst({
      where: { id: userId, tenantId: ROOT_TENANT_ID },
      columns: {
        email: true,
        isPlatformSuperAdmin: true,
        deactivatedAt: true,
      },
    })
    return Boolean(user && !user.deactivatedAt && isPlatformSuperAdmin(user))
  }

  /** Export permission alone must never expose records. */
  async canExportAuthAudit(userId: string): Promise<boolean> {
    const user = await db.query.userModel.findFirst({
      where: { id: userId, tenantId: ROOT_TENANT_ID },
      columns: {
        email: true,
        isPlatformSuperAdmin: true,
        authAuditView: true,
        authAuditExport: true,
        deactivatedAt: true,
      },
    })
    return Boolean(
      user &&
        !user.deactivatedAt &&
        (isPlatformSuperAdmin(user) ||
          (user.authAuditView && user.authAuditExport)),
    )
  }

  async updateAuthAuditPermissions(props: {
    actorId: string
    userId: string
    authAuditView?: boolean
    authAuditExport?: boolean
  }): Promise<void> {
    const actor = await db.query.userModel.findFirst({
      where: { id: props.actorId, tenantId: ROOT_TENANT_ID },
      columns: {
        email: true,
        isPlatformSuperAdmin: true,
        deactivatedAt: true,
      },
    })
    if (!actor || actor.deactivatedAt || !isPlatformSuperAdmin(actor)) {
      throw forbiddenException("Acceso no autorizado")
    }
    const target = await db.query.userModel.findFirst({
      where: { id: props.userId, tenantId: ROOT_TENANT_ID },
      columns: { id: true },
    })
    if (!target) {
      throw notFoundException("User not found")
    }
    if (
      props.authAuditView === undefined &&
      props.authAuditExport === undefined
    ) {
      return
    }
    await db
      .update(userModel)
      .set({
        ...(props.authAuditView === undefined
          ? {}
          : { authAuditView: props.authAuditView }),
        ...(props.authAuditExport === undefined
          ? {}
          : { authAuditExport: props.authAuditExport }),
      })
      .where(
        and(
          eq(userModel.id, props.userId),
          eq(userModel.tenantId, ROOT_TENANT_ID),
        ),
      )
  }

  /**
   * Platform-level user creation for the super-admin console (/admin/users).
   *
   * Creates the account unverified (`emailVerified=false`); the super admin
   * action then sends a better-auth magic link and the user is verified when
   * they use it. Emails are unique per tenant — platform users live in the
   * root tenant via the column default, so the plain email lookup is correct
   * for this flow.
   */
  async createPlatformUser(props: {
    email: string
    name?: string | null
  }): Promise<UserModel> {
    const email = props.email.trim().toLowerCase()
    const existing = await db.query.userModel.findFirst({
      where: { email },
    })
    if (existing) {
      throw new ChatbotXException(`A user with email ${email} already exists`)
    }

    const [user] = await db
      .insert(userModel)
      .values({
        email,
        name: props.name?.trim() || null,
        emailVerified: false,
      })
      .returning()

    return user
  }

  /**
   * Platform-admin deactivation (/admin/users): the user can no longer create
   * new auth sessions (blocked by the `session.create.before` hook in
   * packages/auth) and all existing sessions are revoked immediately, so the
   * change takes effect on their next request anywhere (builder + realtime).
   * Data is never deleted — reactivation fully restores access.
   */
  /**
   * Grant/revoke /admin console access. Guards:
   *  • only the env PLATFORM_ADMIN_EMAIL admin may call this (checked by the
   *    action; re-asserted here so no other path can flip the flag),
   *  • the env admin's own flag can never be revoked (their access comes from
   *    the env anyway, but the flag must not silently diverge),
   *  • an active reseller owner can never be promoted — they would see every
   *    tenant's users/workspaces, breaking white-label isolation.
   */
  async setPlatformSuperAdmin(props: {
    userId: string
    value: boolean
    actorIsEnvAdmin: boolean
  }): Promise<void> {
    if (!props.actorIsEnvAdmin) {
      throw forbiddenException(
        "Solo la cuenta administradora de la plataforma puede otorgar o quitar el super admin.",
      )
    }
    const user = await this.findByIdOrFail(props.userId)
    if (isSuperAdmin(user) && !props.value) {
      throw forbiddenException(
        "La cuenta administradora de la plataforma no puede perder el super admin.",
      )
    }
    const ownedTenant = await tenantService.findByOwner(user.id)
    if (props.value && ownedTenant?.status === "active") {
      throw forbiddenException(
        "Un dueño de reseller con un tenant activo no puede ser promovido a super admin.",
      )
    }

    await db
      .update(userModel)
      .set({ isPlatformSuperAdmin: props.value })
      .where(eq(userModel.id, props.userId))
  }

  async deactivatePlatformUser(userId: string): Promise<void> {
    const user = await this.findByIdOrFail(userId)
    if (isSuperAdmin(user)) {
      // The PLATFORM_ADMIN_EMAIL account is the platform's recovery anchor:
      // deactivating it would lock the /admin console with no one left to
      // unlock it (and the flag-based promoted admins can't re-grant).
      throw new ChatbotXException(
        "The platform super admin cannot be deactivated",
      )
    }

    await db
      .update(userModel)
      .set({ deactivatedAt: new Date() })
      .where(eq(userModel.id, userId))
    await db.delete(sessionModel).where(eq(sessionModel.userId, userId))
  }

  async reactivatePlatformUser(userId: string): Promise<void> {
    await db
      .update(userModel)
      .set({ deactivatedAt: null })
      .where(eq(userModel.id, userId))
  }

  /**
   * Sysbrazo sync is platform-only. The same email may exist in reseller tenants.
   */
  async findByEmail(email: string): Promise<UserModel | undefined> {
    return await db.query.userModel.findFirst({
      where: { email: email.trim().toLowerCase(), tenantId: ROOT_TENANT_ID },
    })
  }

  /**
   * Sysbrazo user sync (ticket 15418): match by email and update in place;
   * missing accounts are created unverified. Existing accounts keep every
   * other field untouched (password, emailVerified, roles, workspaces,
   * deactivatedAt). The caller sends the invitation email when `created`.
   */
  async upsertSyncedUser(input: {
    email: string
    name: string
    username: string | null
    phone: string | null
  }): Promise<{ result: "created" | "updated"; user: UserModel }> {
    const email = input.email.trim().toLowerCase()
    const name = input.name.trim()
    const username = input.username?.trim() || null
    const phone = input.phone?.trim() || null
    const existing = await this.findByEmail(email)

    // Single stamp for every non-error sync path.
    const stamp = { sysbrazoSyncedAt: new Date() }

    if (existing) {
      const [user] = await db
        .update(userModel)
        .set({ name, username, phone, ...stamp })
        .where(eq(userModel.id, existing.id))
        .returning()

      return { result: "updated", user }
    }

    try {
      const [user] = await db
        .insert(userModel)
        .values({
          email,
          name,
          username,
          phone,
          emailVerified: false,
          ...stamp,
        })
        .returning()

      return { result: "created", user }
    } catch (error) {
      if (!isUniqueViolationError(error, "User_email_tenant_key")) {
        throw error
      }

      const [user] = await db
        .update(userModel)
        .set({ name, username, phone, ...stamp })
        .where(
          and(
            eq(userModel.email, email),
            eq(userModel.tenantId, ROOT_TENANT_ID),
          ),
        )
        .returning()

      return { result: "updated", user }
    }
  }

  /**
   * Stamp the account as successfully synced with Sysbrazo (ticket 15418).
   * Used only by the sync paths — manual /admin actions must not touch it.
   */
  private async markSysbrazoSynced(userId: string): Promise<void> {
    await db
      .update(userModel)
      .set({ sysbrazoSyncedAt: new Date() })
      .where(eq(userModel.id, userId))
  }

  /**
   * Sysbrazo deactivate sync: blocks new sessions (via the `session.create.before`
   * hook) and deletes every existing session row. The env PLATFORM_ADMIN_EMAIL
   * account is never deactivated from Sysbrazo — it is the platform recovery anchor.
   */
  async deactivateSyncedUser(
    email: string,
  ): Promise<
    "deactivated" | "already_in_state" | "protected_user" | "user_not_found"
  > {
    const user = await this.findByEmail(email)
    if (!user) {
      return "user_not_found"
    }
    if (isSuperAdmin(user)) {
      return "protected_user"
    }
    if (user.deactivatedAt) {
      await this.markSysbrazoSynced(user.id)
      return "already_in_state"
    }

    await this.deactivatePlatformUser(user.id)
    await this.markSysbrazoSynced(user.id)
    return "deactivated"
  }

  async reactivateSyncedUser(
    email: string,
  ): Promise<"reactivated" | "already_in_state" | "user_not_found"> {
    const user = await this.findByEmail(email)
    if (!user) {
      return "user_not_found"
    }
    if (!user.deactivatedAt) {
      await this.markSysbrazoSynced(user.id)
      return "already_in_state"
    }

    await this.reactivatePlatformUser(user.id)
    await this.markSysbrazoSynced(user.id)
    return "reactivated"
  }

  /**
   * Minimal lookup for the /admin/users/[id] resend-invitation action.
   * Returns null when the user does not exist.
   */
  async findPlatformUserById(userId: string): Promise<{
    id: string
    email: string
    name: string | null
    onboardingCompletedAt: Date | null
  } | null> {
    const user = await db.query.userModel.findFirst({
      where: { id: userId },
      columns: {
        id: true,
        email: true,
        name: true,
        onboardingCompletedAt: true,
      },
    })

    return user ?? null
  }

  /**
   * Remove an UNVERIFIED platform user (rollback of createPlatformUser when
   * the sign-in email fails). Guarded by `emailVerified=false` so a verified
   * account can never be deleted through this path.
   */
  async deleteUnverifiedPlatformUser(userId: string): Promise<void> {
    await db
      .delete(userModel)
      .where(and(eq(userModel.id, userId), eq(userModel.emailVerified, false)))
  }
}

export const userService = new UserService()
