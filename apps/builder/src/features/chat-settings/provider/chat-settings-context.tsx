"use client"

import type { InactivityMarkerSettings } from "@chatbotx.io/database/partials"
import { createContext, type ReactNode, useContext, useMemo } from "react"

export type ChatBehaviorSettings = {
  prioritizeFewerQueues: boolean
  assignReplyToAgent: boolean
  readOnlyOnReply: boolean
}

export type ChatSettingsContextValue = ChatBehaviorSettings & {
  markers: InactivityMarkerSettings[]
}

const DEFAULTS: ChatSettingsContextValue = {
  prioritizeFewerQueues: false,
  assignReplyToAgent: false,
  readOnlyOnReply: false,
  markers: [],
}

const ChatSettingsContext = createContext<ChatSettingsContextValue | null>(null)

export function ChatSettingsProvider({
  settings,
  markers,
  children,
}: {
  settings: ChatBehaviorSettings
  markers: InactivityMarkerSettings[]
  children: ReactNode
}) {
  const value = useMemo(
    () => ({ ...DEFAULTS, ...settings, markers }),
    [settings, markers],
  )
  return (
    <ChatSettingsContext.Provider value={value}>
      {children}
    </ChatSettingsContext.Provider>
  )
}

/**
 * Behavior flags for inbox/chat UI. Defaults to the legacy behavior when no
 * provider is mounted (tests, isolated components).
 */
export function useChatSettings(): ChatSettingsContextValue {
  return useContext(ChatSettingsContext) ?? DEFAULTS
}
