"use client"

import type { ConversationAttributes } from "@chatbotx.io/database/partials"
import { Avatar, AvatarFallback } from "@chatbotx.io/ui/components/ui/avatar"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@chatbotx.io/ui/components/ui/resizable"
import { cn } from "@chatbotx.io/ui/lib/utils"
import {
  BotIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  MessagesSquareIcon,
  UserRoundIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { ContactInboxPanel } from "../contacts/contact-inbox-panel"
import { disableBotAction } from "../conversations/actions/disable-bot.action"
import ConversationList from "../conversations/conversation-list"
import type { ConversationResource } from "../conversations/schema/resource"
import {
  BOT_DISABLE_DURATION_MS,
  isConversationActive,
} from "../conversations/utils/bot-state"
import { MessageComposer } from "../messages/components/message-composer"
import MessageHead from "../messages/message-head"
import { MessageList } from "../messages/message-list"
import { QuickRepliesPanel } from "../saved-replies/quick-replies-panel"
import type { SavedReplyResource } from "../saved-replies/schema/resource"
import { ChatRealtime } from "./chat-realtime"
import { useChatStore } from "./store/chat-store-provider"

type ChatLayoutProps = {
  canManageSavedReplies?: boolean
  canViewEmailAndPhone?: boolean
  workspaceId: string
  layout?: [number, number, number]
}

const WHITESPACE_PATTERN = /\s+/

export const ChatLayout = (props: ChatLayoutProps) => {
  const t = useTranslations()
  const {
    canManageSavedReplies = false,
    canViewEmailAndPhone = true,
    workspaceId,
    layout = [25, 50, 25],
  } = props

  const {
    conversations,
    isFirstLoadConversation,
    isLoadingConversation,
    isBootstrappingUrlConversation,
    activeConversationId,
    updateConversation,
  } = useChatStore((state) => state)

  const [activeConversation, setActiveConversation] =
    useState<ConversationResource | null>(null)
  const [activeTab, setActiveTab] = useState<"chat" | "quickReplies">("chat")
  const [contactCollapsed, setContactCollapsed] = useState(false)
  const collapseButtonRef = useRef<HTMLButtonElement>(null)
  const expandButtonRef = useRef<HTMLButtonElement>(null)
  const restoreToggleFocusRef = useRef(false)
  const contactPanelId = useId()
  const [pendingStage, setPendingStage] = useState<{
    conversationId: string
    reply: SavedReplyResource
  } | null>(null)
  const isResolvingConversation =
    (isFirstLoadConversation && isLoadingConversation) ||
    isBootstrappingUrlConversation
  const shouldShowEmptyState = !(
    activeConversation ||
    isFirstLoadConversation ||
    isBootstrappingUrlConversation
  )
  const selectedContact = conversations.find(
    (conversation) => conversation.id === activeConversationId,
  )?.contact
  const contactInitials = (selectedContact?.fullName ?? "")
    .trim()
    .split(WHITESPACE_PATTERN)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
  const listSize = layout[0] ?? 25
  const chatSize = layout[1] ?? 50
  const mainSize = listSize + chatSize
  const listShare = mainSize > 0 ? (listSize / mainSize) * 100 : 100 / 3

  useEffect(() => {
    if (restoreToggleFocusRef.current) {
      const button = contactCollapsed ? expandButtonRef : collapseButtonRef
      button.current?.focus()
      restoreToggleFocusRef.current = false
    }
  }, [contactCollapsed])

  const { execute: disableBot, isExecuting: isDisablingBot } = useAction(
    disableBotAction.bind(null, workspaceId),
    {
      onSuccess: () => {
        if (activeConversation) {
          updateConversation(activeConversation.id, {
            botEnabled: false,
            botResumeAt: new Date(Date.now() + BOT_DISABLE_DURATION_MS),
          })
        }
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  useEffect(() => {
    const selectedConversation = conversations.find(
      (c) => c.id === activeConversationId,
    )
    if (selectedConversation) {
      setActiveConversation({
        ...selectedConversation,
        additionalAttributes:
          selectedConversation.additionalAttributes as ConversationAttributes,
      })
    } else {
      setActiveConversation(null)
    }
  }, [activeConversationId, conversations])

  return (
    <div className="flex h-dvh min-h-0 min-w-0 bg-background">
      <div className="h-full min-w-0 flex-1">
        <ResizablePanelGroup className="h-full min-w-0">
          {/* CONVERSATION LIST */}
          <ResizablePanel
            className="border-border border-e bg-card p-3"
            defaultSize={`${listShare}%`}
            groupResizeBehavior="preserve-pixel-size"
            maxSize={"40%"}
            minSize={"20%"}
          >
            <ConversationList
              canViewEmailAndPhone={canViewEmailAndPhone}
              workspaceId={workspaceId}
            />
          </ResizablePanel>

          <ResizableHandle withHandle />

          {/* MESSAGE LIST */}
          <ResizablePanel
            className="bg-background"
            defaultSize={`${100 - listShare}%`}
            minSize="20%"
          >
            <div className="relative flex h-full w-full flex-col overflow-hidden bg-card">
              <div className="flex items-center gap-1 border-b px-2">
                <Button
                  className={cn(
                    "rounded-none border-transparent border-b-2 px-6 font-medium data-[active=true]:border-foreground data-[active=true]:bg-muted/60 data-[active=true]:font-semibold",
                  )}
                  data-active={activeTab === "chat"}
                  onClick={() => setActiveTab("chat")}
                  type="button"
                  variant="ghost"
                >
                  {t("quickReplies.chatTab")}
                </Button>
                <Button
                  className={cn(
                    "rounded-none border-transparent border-b-2 px-6 font-medium data-[active=true]:border-foreground data-[active=true]:bg-muted/60 data-[active=true]:font-semibold",
                  )}
                  data-active={activeTab === "quickReplies"}
                  onClick={() => setActiveTab("quickReplies")}
                  type="button"
                  variant="ghost"
                >
                  {t("quickReplies.title")}
                </Button>
              </div>

              {activeTab === "quickReplies" ? (
                <div className="min-h-0 flex-1">
                  <QuickRepliesPanel
                    canManageSavedReplies={canManageSavedReplies}
                    onStageReply={(reply) => {
                      if (!activeConversationId) {
                        return
                      }
                      setPendingStage({
                        conversationId: activeConversationId,
                        reply,
                      })
                      setActiveTab("chat")
                    }}
                  />
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col">
                  {isResolvingConversation && (
                    <Loader2Icon className="mx-auto my-4 animate-spin" />
                  )}
                  {activeConversation && (
                    <div className="flex h-full w-full flex-col overflow-hidden">
                      <MessageHead />
                      {isConversationActive(activeConversation) && (
                        <Button
                          className="rounded-none border-primary/20 border-y bg-primary/10 text-primary hover:bg-primary/15"
                          disabled={isDisablingBot}
                          onClick={() => {
                            disableBot({ ids: [activeConversation.id] })
                          }}
                          variant="secondary"
                        >
                          <BotIcon />
                          {t("messages.botIsActive")}
                        </Button>
                      )}
                      <MessageList />
                      <MessageComposer
                        key={activeConversation.id}
                        onManageQuickReplies={() =>
                          setActiveTab("quickReplies")
                        }
                        onStaged={() => setPendingStage(null)}
                        pendingStage={pendingStage}
                      />
                    </div>
                  )}
                  {shouldShowEmptyState && (
                    <div
                      aria-live="polite"
                      className="flex h-full w-full flex-col items-center justify-center px-6 text-center"
                    >
                      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted">
                        <MessagesSquareIcon
                          aria-hidden="true"
                          className="size-7 text-muted-foreground"
                        />
                      </div>
                      <h3 className="font-semibold text-base">
                        {t("messages.selectConversationTitle")}
                      </h3>
                      <p className="mt-1 max-w-sm text-muted-foreground text-sm">
                        {t("messages.selectConversationDescription")}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <ChatRealtime />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* CONTACT DETAIL */}
      <aside
        className={cn(
          "relative h-full shrink-0 border-border border-s bg-background",
          contactCollapsed ? "w-14" : "w-[min(25%,22.5rem)]",
        )}
      >
        {!contactCollapsed && (
          <Button
            aria-controls={contactPanelId}
            aria-expanded={true}
            aria-label={t("inboxPanels.collapseContact")}
            className="absolute start-0 top-1/2 z-20 size-7 -translate-y-1/2 rounded-full border bg-background shadow-sm ltr:-translate-x-1/2 rtl:translate-x-1/2"
            onClick={() => {
              restoreToggleFocusRef.current = true
              setContactCollapsed(true)
            }}
            ref={collapseButtonRef}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronRightIcon className="size-4 rtl:rotate-180" />
          </Button>
        )}
        {contactCollapsed && (
          <div className="flex h-full flex-col items-center gap-6 py-4">
            <Button
              aria-controls={contactPanelId}
              aria-expanded={false}
              aria-label={t("inboxPanels.expandContact")}
              className="size-9 border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
              onClick={() => {
                restoreToggleFocusRef.current = true
                setContactCollapsed(false)
              }}
              ref={expandButtonRef}
              size="icon"
              type="button"
              variant="ghost"
            >
              <ChevronLeftIcon className="size-4 rtl:rotate-180" />
            </Button>
            {contactInitials && (
              <Avatar className="size-9">
                <AvatarFallback className="bg-primary/10 font-semibold text-primary text-xs">
                  {contactInitials}
                </AvatarFallback>
              </Avatar>
            )}
            <span className="rotate-180 font-medium text-muted-foreground text-xs [writing-mode:vertical-rl]">
              {t("inboxPanels.contactDetails")}
            </span>
          </div>
        )}
        <div
          className="h-full overflow-y-auto px-4 py-3"
          hidden={contactCollapsed}
          id={contactPanelId}
        >
          {isResolvingConversation && (
            <Loader2Icon className="mx-auto my-4 animate-spin" />
          )}
          {activeConversation && (
            <ContactInboxPanel
              activeConversationId={activeConversation.id}
              workspaceId={workspaceId}
            />
          )}
          {shouldShowEmptyState && (
            <div
              aria-live="polite"
              className="flex h-full w-full flex-col items-center justify-center px-6 text-center"
            >
              <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-muted">
                <UserRoundIcon
                  aria-hidden="true"
                  className="size-7 text-muted-foreground"
                />
              </div>
              <h3 className="font-semibold text-base">
                {t("messages.selectConversationContactTitle")}
              </h3>
              <p className="mt-1 max-w-sm text-muted-foreground text-sm">
                {t("messages.selectConversationContactDescription")}
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
