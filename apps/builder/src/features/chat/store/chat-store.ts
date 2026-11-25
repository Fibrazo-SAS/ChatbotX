import type {
  ChannelType,
  ConversationBotCategory,
  ConversationStatus,
} from "@chatbotx.io/database/partials"
import type {
  RealtimeEventConversationAssigned,
  RealtimeEventMessageDeliveryUpdated,
  RealtimeMessageDelivery,
} from "@chatbotx.io/partysocket-config"
import ky from "ky"
import { createStore } from "zustand/vanilla"
import type { ContactFilterRequest } from "@/features/contact-filter/schema"
import type { ContactResource } from "@/features/contacts/schema/resource"
import type {
  ConversationCreatedAtRange,
  PostDetails,
} from "@/features/conversations/schema/query"
import type {
  ConversationFilterSummaryResource,
  ConversationResource,
  ListConversationItemResource,
  ListConversationsResponse,
} from "@/features/conversations/schema/resource"
import { shouldRecordTakeoverNotice } from "@/features/conversations/utils/assignment"
import type { ListMessagesResponse } from "@/features/messages/schema/query"
import type {
  MessageResource,
  MessageResourceWithRelations,
} from "@/features/messages/schema/resource"
import { client } from "@/lib/orpc/orpc"

export type ConversationFilters = {
  botCategory?: ConversationBotCategory
  assignedId?: string
  channel?: ChannelType
  channels?: ChannelType[]
  unreadOnly?: boolean
  mineOnly?: boolean
  unassignedOnly?: boolean
  hasOpenSysbrazoTicket?: boolean
  hasMassiveSysbrazoIncident?: boolean
  assigneeId?: string | null
  queueId?: string | null
  whatsappInboxId?: string | null
  createdAtRange?: ConversationCreatedAtRange
  status?: ConversationStatus[]
  keyword?: string
  tags?: ("noAdminReply" | "unread" | "followUp" | "archived" | "blocked")[]
  contactFilter?: ContactFilterRequest["contactFilter"]
}

type LoadMoreConversationsOptions = {
  respectUrlConversationId?: boolean
}

export type ChatState = {
  // conversation list
  isFirstLoadConversation: boolean
  conversations: ListConversationsResponse["data"]
  assignmentNotices: Record<string, string>
  nextCursorConversation: string | null
  isLoadingConversation: boolean
  isBootstrappingUrlConversation: boolean
  activeConversationId: string | null
  hasNextConversationPage: boolean
  conversationSummary: ConversationFilterSummaryResource | null
  filters: ConversationFilters

  // message list
  messages: MessageResourceWithRelations[]
  nextCursorMessage: string | null
  isLoadMoreMessage: boolean
  hasNextMessagePage: boolean

  // message reply selection
  replyToMessage: MessageResourceWithRelations | null
  // true when replyToMessage should be sent as a private-reply DM instead of
  // a public comment reply
  isPrivateReply: boolean

  // active facebook post (for comment conversations)
  activePost: PostDetails | null
  // Client-only file staged by an auxiliary panel. The advisor still submits it.
  composerDraftFiles: File[]

  // Señal realtime de "un custom field del contacto cambió" (p.ej. el flujo
  // guardó `document_id`). El panel de contacto la observa y re-consulta.
  customFieldChangeSignal: { contactId: string; nonce: number } | null

  // Enlace "ticket" de la tarjeta de la bandeja: pide al bloque de tickets del
  // panel de contacto que se abra y resalte el ticket (o la sección si el
  // ticket no tiene número visible).
  ticketsFocus: {
    conversationId: string
    displayId: string | null
    nonce: number
  } | null
}

export type ChatActions = {
  // Conversation actions
  prependConversation: (newConversation: ListConversationItemResource) => void
  initActiveConversationFromUrl: (workspaceId: string) => Promise<void>
  loadMoreConversations: (
    workspaceId: string,
    options?: LoadMoreConversationsOptions,
  ) => Promise<void>
  setActiveConversationId: (activeConversationId: string | null) => void
  updateConversation: (
    conversationId: string,
    data: Partial<ConversationResource>,
  ) => void
  updateConversations: (
    conversationIds: string[],
    data: Partial<ConversationResource>,
  ) => void
  applyConversationAssignment: (
    props: RealtimeEventConversationAssigned["data"] & {
      currentUserId: string | null | undefined
    },
  ) => void
  refreshConversationAssignment: (
    workspaceId: string,
    conversationId: string,
  ) => Promise<void>
  updateConversationViaMessage: (message: MessageResource) => void

  deleteConversation: (conversationId: string) => void
  readConversation: (conversationId: string) => void

  // Filter actions
  resetState: () => void
  setAssignee: (value: string | null, conversationId?: string) => void
  setFilters: (filters: ConversationFilters) => void
  refreshConversationSummary: (workspaceId: string) => void
  refreshSysbrazoTicketStatuses: (
    workspaceId: string,
    conversationIds: string[],
  ) => Promise<void>
  reconcileConversations: (workspaceId: string) => Promise<void>
  reconcileMessages: (workspaceId: string) => Promise<void>

  // Message actions
  appendMessage: (message: MessageResourceWithRelations) => void
  markMessagesDeleted: (messageIds: string[]) => void
  markMessagesRestored: (messageIds: string[]) => void
  markMessageFailed: (
    messageId: string,
    clientId: string | undefined,
    error: string | null,
  ) => void
  assignMessageCommentId: (messageId: string, commentId: string) => void
  updateMessageAttributes: (
    messageId: string,
    attributes: { liked: boolean; hidden: boolean },
  ) => void
  updateMessageText: (
    messageId: string,
    newText: string,
    attachmentUpdate?: {
      newAttachmentPath: string | null
      newAttachmentPublicUrl?: string | null
      newAttachmentMimeType?: string | null
      newAttachmentWidth?: number
      newAttachmentHeight?: number
      removedAttachment: boolean
    },
  ) => void
  loadMoreMessages: (workspaceId: string, perPage: number) => Promise<void>
  handleNewMessage: (message: MessageResourceWithRelations) => void
  updateMessageDelivery: (
    event: RealtimeEventMessageDeliveryUpdated["data"],
  ) => void
  setReplyToMessage: (
    message: MessageResourceWithRelations | null,
    isPrivate?: boolean,
  ) => void
  setComposerDraftFiles: (files: File[]) => void

  // Post actions
  loadActivePost: (workspaceId: string) => Promise<void>

  // Contact actions
  updateContact: (contactId: string, data: Partial<ContactResource>) => void
  notifyContactCustomFieldChanged: (contactId: string) => void
  focusConversationTickets: (
    conversationId: string,
    displayId?: string | null,
  ) => void
  clearConversationTicketsFocus: (nonce: number) => void
}

export type ChatStore = ChatState & ChatActions

const appendUniqueConversations = (
  current: ListConversationsResponse["data"],
  incoming: ListConversationsResponse["data"],
): ListConversationsResponse["data"] => {
  const existingIds = new Set(current.map((conversation) => conversation.id))
  return [
    ...current,
    ...incoming.filter((conversation) => !existingIds.has(conversation.id)),
  ]
}

const hasConversationIdInUrl = () =>
  !!new URLSearchParams(
    typeof window === "undefined" ? "" : window.location.search,
  ).get("conversationId")

const shouldAutoSelectConversation = ({
  activeConversationId,
  hasUrlConversationId,
  conversations,
}: {
  activeConversationId: string | null
  hasUrlConversationId: boolean
  conversations: ListConversationsResponse["data"]
}) =>
  !(activeConversationId || hasUrlConversationId) && conversations.length > 0

const getMessageDelivery = (
  message: MessageResourceWithRelations,
): RealtimeMessageDelivery | undefined => {
  const attributes = message.contentAttributes
  if (!attributes || typeof attributes !== "object") {
    return
  }
  const delivery = (attributes as Record<string, unknown>).delivery
  return delivery && typeof delivery === "object"
    ? (delivery as RealtimeMessageDelivery)
    : undefined
}

const getNewerDelivery = (
  current: RealtimeMessageDelivery | undefined,
  incoming: RealtimeMessageDelivery | undefined,
) => {
  if (!incoming) {
    return current
  }
  if (!current || incoming.revision > current.revision) {
    return incoming
  }
  // A revision belongs to one attempt. At equal revision, retain the current
  // record rather than letting a duplicate or conflicting snapshot replace it.
  return current
}

const withDelivery = (
  message: MessageResourceWithRelations,
  delivery: RealtimeMessageDelivery | undefined,
): MessageResourceWithRelations => {
  if (!delivery) {
    return message
  }
  const attributes =
    message.contentAttributes && typeof message.contentAttributes === "object"
      ? message.contentAttributes
      : {}
  return {
    ...message,
    contentAttributes: {
      ...attributes,
      delivery,
    },
  }
}

const MAX_PENDING_DELIVERY_UPDATES = 100

export const createChatStore = () => {
  // Realtime bursts (several messages in a row) collapse into one summary
  // request. Scoped per store instance, so a remounted inbox gets a clean timer.
  let summaryRefreshTimer: ReturnType<typeof setTimeout> | null = null
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null
  // Workspace events can beat messageCreated. Keep a small per-store buffer so
  // an early event can be applied when its matching message snapshot arrives.
  const pendingDeliveryUpdates = new Map<
    string,
    RealtimeEventMessageDeliveryUpdated["data"]
  >()

  const mergeDeliveryEvent = (
    message: MessageResourceWithRelations,
    event: RealtimeEventMessageDeliveryUpdated["data"] | undefined,
  ) => {
    if (
      !event ||
      message.id !== event.messageId ||
      message.conversationId !== event.conversationId
    ) {
      return message
    }
    const delivery = getNewerDelivery(
      getMessageDelivery(message),
      event.delivery,
    )
    return withDelivery(message, delivery)
  }

  return createStore<ChatStore>((set, get, store) => ({
    // default conversation state
    isFirstLoadConversation: true,
    conversations: [],
    assignmentNotices: {},
    nextCursorConversation: null,
    isLoadingConversation: false,
    isBootstrappingUrlConversation: false,
    hasNextConversationPage: true,
    conversationSummary: null,
    activeConversationId: null,
    filters: {},
    customFieldChangeSignal: null,
    ticketsFocus: null,

    // default message state
    messages: [],
    nextCursorMessage: null,
    isLoadMoreMessage: false,
    hasNextMessagePage: true,
    replyToMessage: null,
    isPrivateReply: false,
    activePost: null,
    composerDraftFiles: [],

    prependConversation: (newConversation: ListConversationItemResource) =>
      set((state) => ({
        conversations: [
          newConversation,
          ...state.conversations.filter((c) => c.id !== newConversation.id),
        ],
      })),

    initActiveConversationFromUrl: async (workspaceId: string) => {
      const urlParams = new URLSearchParams(
        typeof window === "undefined" ? "" : window.location.search,
      )
      const conversationId = urlParams.get("conversationId")
      if (!conversationId) {
        return
      }

      const {
        activeConversationId,
        isBootstrappingUrlConversation,
        prependConversation,
        setActiveConversationId,
      } = get()
      if (activeConversationId || isBootstrappingUrlConversation) {
        return
      }

      set({ isBootstrappingUrlConversation: true })

      try {
        if (get().isFirstLoadConversation && get().isLoadingConversation) {
          await new Promise<void>((resolve) => {
            const unsubscribe = store.subscribe((state) => {
              if (
                !(state.isFirstLoadConversation && state.isLoadingConversation)
              ) {
                unsubscribe()
                resolve()
              }
            })
          })
        }

        const { conversations: latestConversations } = get()
        const loadedConversation = latestConversations.find(
          (conversation) => conversation.id === conversationId,
        )
        if (loadedConversation) {
          prependConversation(loadedConversation)
          setActiveConversationId(conversationId)
          return
        }

        const response =
          await client.conversationsAPI.findConversationAuthenticatedAPI({
            workspaceId,
            id: conversationId,
          })
        prependConversation(response.data)
        setActiveConversationId(conversationId)
      } catch {
        //
      } finally {
        set({ isBootstrappingUrlConversation: false })
      }
    },

    loadMoreConversations: async (
      workspaceId: string,
      options: LoadMoreConversationsOptions = {},
    ) => {
      const { isLoadingConversation, hasNextConversationPage } = get()
      if (isLoadingConversation || !hasNextConversationPage) {
        return
      }

      // fetch next conversation list
      const { nextCursorConversation, activeConversationId, filters } = get()
      const shouldRespectUrlConversationId =
        options.respectUrlConversationId ?? true
      set({ isLoadingConversation: true })

      try {
        const {
          data: newConversations,
          nextCursor,
          summary,
        } = await ky
          .post<ListConversationsResponse>(
            `/api/workspaces/${workspaceId}/conversations/list`,
            {
              json: {
                perPage: "20",
                cursor: nextCursorConversation ?? "",
                ...filters,
              },
              // Default ky timeout (10s) is too tight for this endpoint: it
              // fans out into per-conversation sharded message lookups, which
              // can legitimately take longer under cold caches or dev-server
              // recompiles, so a stricter timeout was tripping spuriously.
              timeout: 30_000,
            },
          )
          .json()

        const hasUrlConversationId =
          shouldRespectUrlConversationId && hasConversationIdInUrl()
        const firstConversationToOpen = shouldAutoSelectConversation({
          activeConversationId,
          hasUrlConversationId,
          conversations: newConversations,
        })
          ? newConversations[0]
          : null

        set((state) => ({
          conversations: appendUniqueConversations(
            state.conversations,
            newConversations,
          ),
          nextCursorConversation: nextCursor,
          conversationSummary: state.isFirstLoadConversation
            ? summary
            : state.conversationSummary,
          isLoadingConversation: false,
          isFirstLoadConversation: false,
        }))

        if (firstConversationToOpen) {
          get().setActiveConversationId(firstConversationToOpen.id)
        }
      } catch (error) {
        set({
          isLoadingConversation: false,
          isFirstLoadConversation: false,
        })
        throw error
      }
    },

    setActiveConversationId: (activeConversationId: string | null) => {
      const { activeConversationId: oldActiveConversationId } = get()
      if (oldActiveConversationId !== activeConversationId) {
        set({
          activeConversationId,
          messages: [],
          nextCursorMessage: null,
          hasNextMessagePage: true,
          isLoadMoreMessage: false,
          replyToMessage: null,
          isPrivateReply: false,
          activePost: null,
          composerDraftFiles: [],
        })
      }
    },

    setComposerDraftFiles: (composerDraftFiles: File[]) =>
      set({ composerDraftFiles }),

    deleteConversation: (conversationId: string) => {
      const { conversations, activeConversationId, assignmentNotices } = get()
      const updatedConversations = conversations.filter(
        (c) => c.id !== conversationId,
      )
      const updatedAssignmentNotices = { ...assignmentNotices }
      delete updatedAssignmentNotices[conversationId]
      let newActiveConversationId = activeConversationId
      if (activeConversationId === conversationId) {
        newActiveConversationId =
          updatedConversations.length > 0 ? updatedConversations[0].id : null
      }
      set({
        conversations: updatedConversations,
        assignmentNotices: updatedAssignmentNotices,
        activeConversationId: newActiveConversationId,
      })
    },

    readConversation: (conversationId: string) => {
      const { conversationSummary, conversations, filters } = get()
      const conversationIndex = conversations.findIndex(
        (c) => c.id === conversationId,
      )

      if (conversationIndex > -1) {
        const updatedConversations = [...conversations]
        const conversation = { ...updatedConversations[conversationIndex] }
        conversation.agentLastReadAt = new Date()

        updatedConversations[conversationIndex] = conversation
        const isUnreadFilterActive = Boolean(
          filters.unreadOnly || filters.tags?.includes("unread"),
        )
        const nextConversations = isUnreadFilterActive
          ? updatedConversations.filter(
              (conversation) => conversation.id !== conversationId,
            )
          : updatedConversations
        const updatedSummary =
          isUnreadFilterActive && conversationSummary
            ? {
                ...conversationSummary,
                total: filters.tags?.includes("unread")
                  ? Math.max(0, conversationSummary.total - 1)
                  : conversationSummary.total,
                filteredTotal: Math.max(
                  0,
                  conversationSummary.filteredTotal - 1,
                ),
                direct: {
                  ...conversationSummary.direct,
                  unread: Math.max(0, conversationSummary.direct.unread - 1),
                },
              }
            : conversationSummary

        set({
          conversations: nextConversations,
          conversationSummary: updatedSummary,
        })
      }
    },

    resetState: () => {
      set({
        isFirstLoadConversation: true,
        conversations: [],
        assignmentNotices: {},
        nextCursorConversation: null,
        isLoadingConversation: false,
        isBootstrappingUrlConversation: false,
        hasNextConversationPage: true,
        activeConversationId: null,
        conversationSummary: null,

        messages: [],
        nextCursorMessage: null,
        isLoadMoreMessage: false,
        hasNextMessagePage: true,
      })
    },

    setFilters: (filters: ConversationFilters) => {
      set({ filters })
    },

    refreshConversationSummary: (workspaceId: string) => {
      if (typeof window === "undefined") {
        return
      }
      if (summaryRefreshTimer) {
        clearTimeout(summaryRefreshTimer)
      }

      summaryRefreshTimer = setTimeout(() => {
        summaryRefreshTimer = null
        const { filters } = get()
        client.conversationsAPI
          .getConversationFilterSummaryAuthenticatedAPI({
            workspaceId,
            ...filters,
          })
          .then((summary) => {
            set({ conversationSummary: summary })
          })
          .catch(() => undefined)
      }, 1500)
    },

    refreshSysbrazoTicketStatuses: async (
      workspaceId: string,
      conversationIds: string[],
    ) => {
      const loaded = new Set(get().conversations.map((c) => c.id))
      const targets = conversationIds.filter((id) => loaded.has(id))
      if (targets.length === 0) {
        return
      }

      const results = await Promise.all(
        targets.map(async (conversationId) => {
          try {
            const response =
              await client.conversationsAPI.findConversationAuthenticatedAPI({
                workspaceId,
                id: conversationId,
              })
            return [conversationId, response.data.sysbrazoTicketStatus] as const
          } catch {
            return null
          }
        }),
      )
      const statusById = new Map(results.filter((entry) => entry !== null))

      if (statusById.size > 0) {
        set({
          conversations: get().conversations.map((conversation) => {
            if (!statusById.has(conversation.id)) {
              return conversation
            }
            return {
              ...conversation,
              sysbrazoTicketStatus: statusById.get(conversation.id) ?? null,
            }
          }),
        })
      }

      get().refreshConversationSummary(workspaceId)

      // Rows already on screen must respect the ticket filters they are under:
      // a ticket-close webhook cannot leave a row visible under "con ticket
      // abierto". Rows that start matching are picked up on the next page load.
      const { filters } = get()
      const requiresOpenTicket = Boolean(filters.hasOpenSysbrazoTicket)
      const requiresMassive = Boolean(filters.hasMassiveSysbrazoIncident)
      if (!(requiresOpenTicket || requiresMassive)) {
        return
      }

      const current = get()
      const kept = current.conversations.filter((conversation) => {
        const status = conversation.sysbrazoTicketStatus
        if (requiresOpenTicket && !status?.hasOpenTicket) {
          return false
        }
        if (requiresMassive && !status?.hasMassiveIncident) {
          return false
        }
        return true
      })
      if (kept.length === current.conversations.length) {
        return
      }

      // Under a ticket filter the first page may now include rows that were
      // not loaded. Re-run the head of the list after the burst settles
      // instead of refetching once per webhook.
      if (reconcileTimer) {
        clearTimeout(reconcileTimer)
      }
      reconcileTimer = setTimeout(() => {
        reconcileTimer = null
        get()
          .reconcileConversations(workspaceId)
          .catch(() => undefined)
      }, 2000)

      set({
        conversations: kept,
        activeConversationId:
          current.activeConversationId &&
          !kept.some(
            (conversation) => conversation.id === current.activeConversationId,
          )
            ? null
            : current.activeConversationId,
      })
    },

    reconcileConversations: async (workspaceId: string) => {
      const { filters, isLoadingConversation } = get()
      if (isLoadingConversation) {
        return
      }

      try {
        const { data: fresh, nextCursor } = await ky
          .post<ListConversationsResponse>(
            `/api/workspaces/${workspaceId}/conversations/list`,
            {
              json: {
                perPage: "20",
                cursor: "",
                ...filters,
              },
              timeout: 30_000,
            },
          )
          .json()

        set((state) => {
          const freshIds = new Set(fresh.map((conversation) => conversation.id))
          return {
            conversations: [
              ...fresh,
              ...state.conversations.filter(
                (conversation) => !freshIds.has(conversation.id),
              ),
            ],
            nextCursorConversation: state.nextCursorConversation ?? nextCursor,
          }
        })
      } catch {
        // A reconnect that cannot reach the API keeps the previous list; the
        // next event or manual reload will reconcile it.
        return
      }

      get().refreshConversationSummary(workspaceId)
    },

    reconcileMessages: async (workspaceId: string) => {
      const { activeConversationId } = get()
      if (!activeConversationId) {
        return
      }

      try {
        const { data } = await ky
          .get<ListMessagesResponse>(
            `/api/workspaces/${workspaceId}/messages`,
            {
              searchParams: {
                perPage: 20,
                cursor: "",
                conversationId: activeConversationId,
              },
            },
          )
          .json()

        set((state) => {
          if (state.activeConversationId !== activeConversationId) {
            return state
          }
          const activeConversation = state.conversations.find(
            (conversation) => conversation.id === activeConversationId,
          )
          const freshById = new Map(
            data.map((message) => [message.id, message]),
          )
          return {
            messages: state.messages.map((message) => {
              const fresh = freshById.get(message.id)
              if (!fresh || fresh.conversationId !== activeConversationId) {
                return message
              }
              const delivery = getNewerDelivery(
                getMessageDelivery(message),
                getMessageDelivery(fresh),
              )
              const merged = withDelivery({ ...message, ...fresh }, delivery)
              const pending = pendingDeliveryUpdates.get(message.id)
              const pendingInboxMatches =
                activeConversation?.contactInboxes?.some(
                  (contactInbox) => contactInbox.inboxId === pending?.inboxId,
                )
              if (pendingInboxMatches) {
                pendingDeliveryUpdates.delete(message.id)
              }
              return pendingInboxMatches
                ? mergeDeliveryEvent(merged, pending)
                : merged
            }),
          }
        })
      } catch {
        // Reconnect reconciliation is best effort; keep the currently rendered
        // messages and let a later reconnect or reload fill the gap.
      }
    },

    setAssignee: (value, conversationId) => {
      set((state) => {
        const targetId = conversationId ?? state.activeConversationId
        if (!(targetId && state.conversations.some((c) => c.id === targetId))) {
          return state
        }
        const assignmentNotices = { ...state.assignmentNotices }
        delete assignmentNotices[targetId]

        return {
          assignmentNotices,
          conversations: state.conversations.map((conversation) => {
            if (conversation.id !== targetId) {
              return conversation
            }
            if (value === null) {
              return {
                ...conversation,
                assignedUser: null,
                assignedUserId: null,
                assignedInboxTeam: null,
                assignedInboxTeamId: null,
              }
            }
            if (value.startsWith("u_")) {
              return {
                ...conversation,
                assignedUserId: value.slice(2),
                assignedInboxTeamId: null,
              }
            }
            if (value.startsWith("t_")) {
              return {
                ...conversation,
                assignedUserId: null,
                assignedInboxTeamId: value.slice(2),
              }
            }
            return conversation
          }),
        }
      })
    },

    applyConversationAssignment: ({
      conversationIds,
      assignedUserId,
      assignedInboxTeamId,
      assignedBy,
      currentUserId,
    }) => {
      if (conversationIds.length === 0) {
        return
      }

      set((state) => {
        const targets = new Set(conversationIds)
        const assignmentNotices = { ...state.assignmentNotices }
        for (const conversationId of targets) {
          if (
            !assignedUserId ||
            assignedUserId === currentUserId ||
            assignmentNotices[conversationId] !== assignedUserId
          ) {
            delete assignmentNotices[conversationId]
          }
        }

        const conversations = state.conversations.map((conversation) => {
          if (!targets.has(conversation.id)) {
            return conversation
          }
          if (
            assignedUserId &&
            shouldRecordTakeoverNotice({
              previousAssignedUserId: conversation.assignedUserId,
              assignedUserId,
              assignedBy,
              currentUserId,
            })
          ) {
            assignmentNotices[conversation.id] = assignedUserId
          }
          return { ...conversation, assignedUserId, assignedInboxTeamId }
        })

        return { conversations, assignmentNotices }
      })
    },

    refreshConversationAssignment: async (workspaceId, conversationId) => {
      const { data } =
        await client.conversationsAPI.findConversationAuthenticatedAPI({
          workspaceId,
          id: conversationId,
        })

      set((state) => {
        const assignmentNotices = { ...state.assignmentNotices }
        if (
          !data.assignedUserId ||
          assignmentNotices[conversationId] !== data.assignedUserId
        ) {
          delete assignmentNotices[conversationId]
        }
        return {
          assignmentNotices,
          conversations: state.conversations.map((conversation) =>
            conversation.id === conversationId &&
            conversation.workspaceId === workspaceId
              ? {
                  ...conversation,
                  assignedUserId: data.assignedUserId,
                  assignedInboxTeamId: data.assignedInboxTeamId,
                  assignedUser: data.assignedUser,
                  assignedInboxTeam: data.assignedInboxTeam,
                }
              : conversation,
          ),
        }
      })
      get().refreshConversationSummary(workspaceId)
    },

    setReplyToMessage: (message, isPrivate = false) =>
      set({
        replyToMessage: message,
        isPrivateReply: message ? isPrivate : false,
      }),

    appendMessage: (message: MessageResourceWithRelations) => {
      const { updateConversationViaMessage } = get()
      set((state) => {
        if (state.messages.some((m) => m.id === message.id)) {
          return state
        }
        const messageTime = new Date(message.createdAt).getTime()
        const insertIndex = state.messages.findIndex(
          (m) => new Date(m.createdAt).getTime() > messageTime,
        )
        if (insertIndex === -1) {
          return { messages: [...state.messages, message] }
        }
        const messages = [...state.messages]
        messages.splice(insertIndex, 0, message)
        return { messages }
      })
      updateConversationViaMessage(message)
    },

    updateMessageAttributes: (messageId, attributes) => {
      set((state) => ({
        messages: state.messages.map((message) =>
          message.id === messageId ? { ...message, attributes } : message,
        ),
      }))
    },

    markMessagesDeleted: (messageIds: string[]) => {
      const idSet = new Set(messageIds)
      const now = new Date()
      set((state) => ({
        messages: state.messages.map((message) =>
          idSet.has(message.id) ? { ...message, deletedAt: now } : message,
        ),
      }))
    },

    markMessagesRestored: (messageIds: string[]) => {
      const idSet = new Set(messageIds)
      set((state) => ({
        messages: state.messages.map((message) =>
          idSet.has(message.id) ? { ...message, deletedAt: null } : message,
        ),
      }))
    },

    markMessageFailed: (
      messageId: string,
      clientId: string | undefined,
      error: string | null,
    ) => {
      set((state) => {
        const matchesByClientId =
          clientId && state.messages.some((m) => m.clientId === clientId)
        return {
          messages: state.messages.map((message) =>
            (
              matchesByClientId
                ? message.clientId === clientId
                : message.id === messageId
            )
              ? { ...message, sendError: error }
              : message,
          ),
        }
      })
    },

    assignMessageCommentId: (messageId, commentId) => {
      set((state) => ({
        messages: state.messages.map((message): typeof message =>
          message.id === messageId
            ? { ...message, sourceId: commentId }
            : message,
        ),
      }))
    },

    updateMessageText: (messageId, newText, attachmentUpdate) => {
      set((state) => ({
        messages: state.messages.map((message): typeof message => {
          if (message.id !== messageId) {
            return message
          }
          const base = { ...message, text: newText }
          if (!attachmentUpdate) {
            return base
          }
          if (attachmentUpdate.removedAttachment) {
            return { ...base, attachments: [] }
          }
          if (attachmentUpdate.newAttachmentPath) {
            const mimeType =
              attachmentUpdate.newAttachmentMimeType ??
              "application/octet-stream"
            let fileType: "image" | "video" | "audio" | "file" = "file"
            if (mimeType.startsWith("image/")) {
              fileType = "image"
            } else if (mimeType.startsWith("video/")) {
              fileType = "video"
            } else if (mimeType.startsWith("audio/")) {
              fileType = "audio"
            }
            return {
              ...base,
              attachments: [
                {
                  id: "pending",
                  workspaceId: message.workspaceId,
                  conversationId: message.conversationId,
                  messageId: message.id,
                  messageCreatedAt: message.createdAt,
                  originPath: attachmentUpdate.newAttachmentPath,
                  fileType,
                  mimeType,
                  url: attachmentUpdate.newAttachmentPublicUrl ?? null,
                  name: null,
                  size: 0,
                  width: attachmentUpdate.newAttachmentWidth ?? null,
                  height: attachmentUpdate.newAttachmentHeight ?? null,
                  sourceId: null,
                  thumbnailPath: null,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ],
            }
          }
          return base
        }),
      }))
    },

    loadMoreMessages: async (workspaceId: string, perPage: number) => {
      const { isLoadMoreMessage, hasNextMessagePage } = get()
      if (isLoadMoreMessage || !hasNextMessagePage) {
        return
      }

      const { nextCursorMessage, messages, activeConversationId } = get()
      set({ isLoadMoreMessage: true })

      const { data, nextCursor } = await ky
        .get<ListMessagesResponse>(`/api/workspaces/${workspaceId}/messages`, {
          searchParams: {
            perPage,
            cursor: nextCursorMessage ?? "",
            conversationId: activeConversationId ?? "",
          },
        })
        .json()
      set({
        messages: [...data.reverse(), ...messages],
        nextCursorMessage: nextCursor,
        hasNextMessagePage: nextCursor !== null,
        isLoadMoreMessage: false,
      })
    },

    updateConversationViaMessage: async (message: MessageResource) => {
      const { conversations, prependConversation } = get()
      const conversationIndex = conversations.findIndex(
        (c) => c.id === message.conversationId,
      )

      if (conversationIndex > -1) {
        // Update existing conversation
        const updatedConversations = [...conversations]
        const conversation = { ...updatedConversations[conversationIndex] }

        // Update the latest message
        conversation.messages = [message]
        conversation.lastActivityAt = message.createdAt

        // Remove conversation from current position
        updatedConversations.splice(conversationIndex, 1)

        // Add to the beginning of the list
        set({ conversations: [conversation, ...updatedConversations] })
      } else {
        // New conversation, we'll need basic details
        const newConversation =
          await client.conversationsAPI.findConversationAuthenticatedAPI({
            workspaceId: message.workspaceId,
            id: message.conversationId,
          })
        newConversation.data.messages = [message]
        prependConversation(newConversation.data)
      }
    },

    updateConversation: (
      conversationId: string,
      data: Partial<ConversationResource>,
    ) => {
      const { conversations } = get()
      const conversationIndex = conversations.findIndex(
        (c) => c.id === conversationId,
      )
      if (conversationIndex > -1) {
        const updatedConversations = [...conversations]
        updatedConversations[conversationIndex] = {
          ...updatedConversations[conversationIndex],
          ...data,
        }

        set({ conversations: updatedConversations })
      }
    },

    updateConversations: (
      conversationIds: string[],
      data: Partial<ConversationResource>,
    ) => {
      if (conversationIds.length === 0) {
        return
      }

      const { conversations } = get()
      const updatedConversations = [...conversations]

      for (const conversationId of conversationIds) {
        const conversationIndex = conversations.findIndex(
          (c) => c.id === conversationId,
        )
        if (conversationIndex > -1) {
          updatedConversations[conversationIndex] = {
            ...updatedConversations[conversationIndex],
            ...data,
          }
        }
      }
      set({ conversations: updatedConversations })
    },

    handleNewMessage: async (message: MessageResourceWithRelations) => {
      const {
        activeConversationId,
        appendMessage,
        updateConversationViaMessage,
        updateConversation,
      } = get()

      // Update last seen timestamps
      if (message.messageType === "incoming") {
        const currentConversation = get().conversations.find(
          (c) => c.id === message.conversationId,
        )
        const updatedContactInboxes = currentConversation?.contactInboxes?.map(
          (ci, i) =>
            i === 0 ? { ...ci, lastIncomingMessageAt: message.createdAt } : ci,
        )
        updateConversation(message.conversationId, {
          contactRepliedAt: message.createdAt,
          contactLastReadAt: message.createdAt,
          ...(updatedContactInboxes
            ? { contactInboxes: updatedContactInboxes }
            : {}),
        })
      }
      if (
        message.messageType === "outgoing" ||
        (message.messageType === "incoming" &&
          message.conversationId === activeConversationId)
      ) {
        updateConversation(message.conversationId, {
          agentLastReadAt: new Date(),
          adminRepliedAt: new Date(),
        })
      }

      // Update the conversation list
      updateConversationViaMessage(message)

      // Add to messages list if this is the active conversation
      if (message.conversationId !== activeConversationId) {
        return
      }

      const pendingUpdate = pendingDeliveryUpdates.get(message.id)
      const pendingConversation = get().conversations.find(
        (conversation) => conversation.id === message.conversationId,
      )
      const pendingMatches =
        Boolean(pendingUpdate) &&
        (!pendingConversation ||
          Boolean(
            pendingConversation.contactInboxes?.some(
              (contactInbox) => contactInbox.inboxId === pendingUpdate?.inboxId,
            ),
          ))
      const snapshotWithPending = pendingMatches
        ? mergeDeliveryEvent(message, pendingUpdate)
        : message
      if (pendingMatches) {
        pendingDeliveryUpdates.delete(message.id)
      }

      const messages = get().messages
      // If the message contains the clientId, it can be sent from this tab itself.
      if (snapshotWithPending.clientId) {
        const messageIndex = messages.findIndex(
          (m) => m.clientId === snapshotWithPending.clientId,
        )

        // let replace the returned content if found
        if (messageIndex > -1) {
          const newMessages = [...messages]
          const existingMessage = newMessages[messageIndex]
          const delivery = getNewerDelivery(
            getMessageDelivery(existingMessage),
            getMessageDelivery(snapshotWithPending),
          )
          newMessages[messageIndex] = {
            ...existingMessage,
            ...snapshotWithPending,
            ...(delivery
              ? {
                  contentAttributes: {
                    ...(snapshotWithPending.contentAttributes &&
                    typeof snapshotWithPending.contentAttributes === "object"
                      ? snapshotWithPending.contentAttributes
                      : {}),
                    delivery,
                  },
                }
              : {}),
            // messageCreated's payload is captured before the async send job
            // runs, so its sendError is always null at broadcast time — keep
            // a sendError already recorded by markMessageFailed instead of
            // letting this stale snapshot clobber it.
            sendError:
              newMessages[messageIndex].sendError ??
              snapshotWithPending.sendError,
          }
          set({
            messages: newMessages,
          })
        } else {
          // New conversation, we'll need basic details
          const newMessage = await ky
            .get<MessageResourceWithRelations>(
              `/api/workspaces/${snapshotWithPending.workspaceId}/messages/${snapshotWithPending.id}`,
              {
                searchParams: {
                  createdAt: new Date(
                    snapshotWithPending.createdAt,
                  ).toISOString(),
                },
              },
            )
            .json()
          appendMessage(mergeDeliveryEvent(newMessage, pendingUpdate))
        }
      } else {
        // just append the messages to the end of messages list
        appendMessage(snapshotWithPending)
      }
    },

    updateMessageDelivery: (event) => {
      if (
        !(event.messageId && event.conversationId && event.inboxId) ||
        event.attemptId !== event.delivery.attemptId ||
        event.revision !== event.delivery.revision
      ) {
        return
      }
      const state = get()
      const conversation = state.conversations.find(
        (candidate) => candidate.id === event.conversationId,
      )
      const inboxMatches = conversation?.contactInboxes?.some(
        (contactInbox) => contactInbox.inboxId === event.inboxId,
      )
      const message = state.messages.find(
        (candidate) =>
          candidate.id === event.messageId &&
          candidate.conversationId === event.conversationId,
      )

      if (message && inboxMatches) {
        const current = getMessageDelivery(message)
        if (current && event.revision <= current.revision) {
          return
        }
        set((currentState) => ({
          messages: currentState.messages.map((candidate) =>
            candidate.id === event.messageId &&
            candidate.conversationId === event.conversationId
              ? withDelivery(candidate, event.delivery)
              : candidate,
          ),
        }))
        return
      }

      // The message may not have been created/loaded yet. Do not cache events
      // for a known conversation with a mismatched inbox.
      if (conversation && !inboxMatches) {
        return
      }
      const previous = pendingDeliveryUpdates.get(event.messageId)
      if (
        previous &&
        previous.conversationId === event.conversationId &&
        previous.revision >= event.revision
      ) {
        return
      }
      pendingDeliveryUpdates.delete(event.messageId)
      pendingDeliveryUpdates.set(event.messageId, event)
      if (pendingDeliveryUpdates.size > MAX_PENDING_DELIVERY_UPDATES) {
        const oldestMessageId = pendingDeliveryUpdates.keys().next().value
        if (oldestMessageId) {
          pendingDeliveryUpdates.delete(oldestMessageId)
        }
      }
    },

    loadActivePost: async (workspaceId: string) => {
      const { conversations, activeConversationId } = get()
      const conversation = conversations.find(
        (c) => c.id === activeConversationId,
      )
      const contactInbox = conversation?.contactInboxes?.[0]

      if (
        !conversation?.sourceId ||
        (contactInbox?.channel !== "messenger" &&
          contactInbox?.channel !== "instagram") ||
        !contactInbox?.inboxId
      ) {
        set({ activePost: null })
        return
      }

      try {
        const post =
          await client.conversationsAPI.getPostDetailsAuthenticatedAPI({
            workspaceId,
            inboxId: contactInbox.inboxId,
            postId: conversation.sourceId,
            channel: contactInbox.channel,
          })
        set({ activePost: post })
      } catch {
        set({ activePost: null })
      }
    },

    updateContact: (contactId: string, data: Partial<ContactResource>) => {
      const { conversations } = get()
      const hasMatch = conversations.some((c) => c.contactId === contactId)
      if (!hasMatch) {
        return
      }

      set({
        conversations: conversations.map((conversation) =>
          conversation.contactId === contactId && conversation.contact
            ? {
                ...conversation,
                contact: { ...conversation.contact, ...data },
              }
            : conversation,
        ),
      })
    },

    notifyContactCustomFieldChanged: (contactId: string) =>
      set((state) => ({
        customFieldChangeSignal: {
          contactId,
          nonce: (state.customFieldChangeSignal?.nonce ?? 0) + 1,
        },
      })),

    focusConversationTickets: (conversationId, displayId = null) =>
      set((state) => ({
        ticketsFocus: {
          conversationId,
          displayId,
          nonce: (state.ticketsFocus?.nonce ?? 0) + 1,
        },
      })),

    clearConversationTicketsFocus: (nonce) =>
      set((state) =>
        state.ticketsFocus?.nonce === nonce ? { ticketsFocus: null } : {},
      ),
  }))
}
