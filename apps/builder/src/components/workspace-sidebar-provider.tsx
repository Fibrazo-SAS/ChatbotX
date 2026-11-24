"use client"

import { SidebarProvider } from "@chatbotx.io/ui/components/ui/sidebar"
import { usePathname } from "next/navigation"
import { type CSSProperties, type ReactNode, useState } from "react"

const INBOX_PATH_PATTERN = /^\/space\/[^/]+\/inbox(?:\/|$)/

export function WorkspaceSidebarProvider({
  children,
  defaultOpen,
}: {
  children: ReactNode
  defaultOpen: boolean
}) {
  const pathname = usePathname()
  const isInbox = INBOX_PATH_PATTERN.test(pathname ?? "")
  const [workspaceOpen, setWorkspaceOpen] = useState(defaultOpen)
  const [inboxOpen, setInboxOpen] = useState(true)

  return (
    <SidebarProvider
      onOpenChange={isInbox ? setInboxOpen : setWorkspaceOpen}
      open={isInbox ? inboxOpen : workspaceOpen}
      persist={!isInbox}
      style={{ "--sidebar-width-icon": "3.5rem" } as CSSProperties}
    >
      {children}
    </SidebarProvider>
  )
}
