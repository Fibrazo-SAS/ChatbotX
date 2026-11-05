"use server"

import { requestPasswordSetup } from "@chatbotx.io/auth/password-setup"
import { userService } from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { headers } from "next/headers"
import { z } from "zod"
import { env } from "@/env"
import { superAdminActionClient } from "@/lib/safe-action"

const resendInvitationRequest = z.object({
  userId: z.string().min(1),
})

/**
 * Platform-admin path (`/admin/users/[id]`): resend the set-password
 * invitation for an account that never completed onboarding (ticket 15137).
 * Mints a fresh single-use 24h token — overwriting any pending one — and
 * re-sends the same email as the create flow. The action refuses to run for
 * accounts that already set a password. Super admin only.
 */
export const resendPlatformUserInvitationAction = superAdminActionClient
  .inputSchema(resendInvitationRequest)
  .action(async ({ parsedInput }) => {
    const user = await userService.findPlatformUserById(parsedInput.userId)

    if (!user) {
      throw new ChatbotXException("Usuario no encontrado.", "userNotFound", 404)
    }

    if (user.onboardingCompletedAt) {
      throw new ChatbotXException(
        "Esta cuenta ya definió su contraseña.",
        "invitationAlreadyAccepted",
        400,
      )
    }

    const requestHeaders = await headers()
    // Synthetic request carrying the incoming headers so
    // `requestPasswordSetup` resolves tenant/brand/SMTP/public origin exactly
    // like the better-auth email hooks do (see create-platform-user.action).
    const headerEntries: [string, string][] = []
    requestHeaders.forEach((value, key) => {
      headerEntries.push([key, value])
    })
    const syntheticRequest = new Request(env.NEXT_PUBLIC_BUILDER_URL, {
      headers: headerEntries,
    })

    try {
      await requestPasswordSetup({
        email: user.email,
        request: syntheticRequest,
      })
    } catch (error) {
      throw new ChatbotXException(
        error instanceof Error ? error.message : "unknown error",
      )
    }

    return { ok: true }
  })
