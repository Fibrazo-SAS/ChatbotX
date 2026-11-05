"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Loader2Icon, MailIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { toast } from "sonner"
import { resendPlatformUserInvitationAction } from "../actions/resend-invitation.action"

/**
 * Shown on `/admin/users/[id]` only when the account never set a password.
 * Resends the single-use 24h set-password invitation (a fresh token
 * replaces the pending one).
 */
export function ResendInvitationButton({ userId }: { userId: string }) {
  const t = useTranslations()
  const router = useRouter()

  const { execute, isPending } = useAction(resendPlatformUserInvitationAction, {
    onSuccess: () => {
      toast.success(t("platformAdmin.users.detail.resendInvitationSuccess"))
      router.refresh()
    },
    onError: ({ error }) => {
      toast.error(
        error.serverError ??
          t("platformAdmin.users.detail.resendInvitationError"),
      )
    },
  })

  return (
    <Button
      disabled={isPending}
      onClick={() => execute({ userId })}
      size="sm"
      variant="outline"
    >
      {isPending ? <Loader2Icon className="animate-spin" /> : <MailIcon />}
      {t("platformAdmin.users.detail.resendInvitation")}
    </Button>
  )
}
