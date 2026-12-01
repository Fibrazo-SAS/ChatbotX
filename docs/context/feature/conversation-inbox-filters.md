# Conversation inbox: channel, assignee, and creation-date filters

> Ticket: #15860 — implemented 2026-11.

## Surface

The left panel of the chat/inbox layout. Everything below the toolbar is
virtualized through `react-virtuoso`, so rows are only the loaded cursor page;
everything above it (counts, chips) comes from a server aggregate, never from
the rendered rows.

`webchat` stays the persisted `ChannelType`; this inbox is the only surface that
labels it **Portal** (`conversationInbox.channels.portal`). Do not rename the
enum value.

## Request contract

`listConversationsRequest`
(`apps/builder/src/features/conversations/schema/query.ts`) keeps the legacy
fields (`channel`, `assignedId`, `botCategory`, `status`, `tags`, `contactFilter`)
and adds:

| Field | Notes |
|---|---|
| `unreadOnly` | Boolean. Server predicate is `lastActivityAt > agentLastReadAt`. |
| `mineOnly` | Boolean only. The client never sends a user id. |
| `unassignedOnly` | Boolean. |
| `postponedOnly` | Boolean. Shows the current advisor's future postpones and, for members with access to unassigned chats, fully unassigned postpones; fails closed without a member. |
| `channels` | Multi-select. `omnichannel` is dropped server-side (UI sentinel, never stored). |
| `assigneeId` | Single selection, `u_<userId>` / `t_<teamId>` / `unassigned`. |
| `createdAtRange` | `{ preset, from?, to? }`; `custom` requires both dates and `from <= to`. |

**Mías is server-derived.** `listConversations` reads the authenticated member
through `getCurrentUserAndTargetWorkspace` and injects `currentUserId` into
`buildConversationWhere`. If the session has no member, the predicate is
`{ id: { in: [] } }` (fails closed) instead of returning the whole workspace.

Mías and Sin asignar are combined with **AND** (per the ticket), so the
combination can legitimately return zero rows.

Date presets are converted to inclusive local boundaries by
`resolveConversationCreatedAtRange` (`startOfDay`/`endOfDay`), which is the
single source for both the query and the chip label. `listConversations` passes
one `now` so every variant of the summary uses the same window.

## Predicates

`buildConversationWhere` still builds the full page predicate (workspace,
archive/blocked defaults, postponed visibility, cursor, keyword, bot category,
legacy fields, contact filter). Ticket filters are added as `AND` entries
through `addWhereClause`, so they never overwrite each other or the legacy
`assignedId`.

A future `Conversation.postponedUntil` hides the chat from every list and
summary variant. A due value behaves as active even if the cleanup cron has not
cleared the column yet. See `docs/context/feature/conversation-postpone.md`.

`buildConversationFilterSummaryWheres` derives every count variant from the same
input by omitting a dimension:

| Variant | Omits |
|---|---|
| `baseWhere` (unfiltered total) | every ticket filter |
| `filteredWhere` | nothing |
| `unreadWhere` / `mineWhere` / `unassignedWhere` / `postponedWhere` | nothing (the variant turns its own flag on) |
| `channelWhere` | the channel criterion |
| `assigneeWhere` | the assignee criterion |

The WhatsApp-line criterion stays applied in every variant (it narrows the
result set like the other ticket filters), so the counts describe the line the
agent is looking at.

Omitting the dimension is what makes a count match the list the user would get
by selecting that option.

## Summary aggregates

`conversationService.getFilterSummary` (`packages/business/src/conversation/service.ts`)
returns totals, direct counts (`unread`/`mine`/`unassigned`), grouped channel
counts, and grouped user/team assignee counts.

Two implementation details matter:

- Every variant is scoped with `AND: [{ workspaceId }, where]`, so a missing
  workspace filter cannot widen the count.
- The filter is built with **`resolveRelationsFilter`** (exported from
  `packages/database/src/client.ts`), not a bare `relationsFilterToSQL(table,
  where)`. These wheres always carry relation filters (`contact.blockedAt`,
  `contactInboxes.channel`); the two-argument call skips the relation metadata
  and fails at runtime for aggregate/join queries.
- Channel counts join `ContactInbox` on `contactId` and count
  `distinct Conversation.id`, because a contact can have several inboxes on the
  same channel (DM + comment threads).

## Message counts

`IMessageRepository.countByConversationIds({ conversationIds, workspaceId })`
returns `Record<conversationId, number>` for the loaded page only.

- Selects read shards with `getConversationReadShards(new Date(0), workspaceId)`,
  which includes the workspace write shard (back-dated imports live there).
- Runs one `GROUP BY conversationId` per shard with `workspaceId` in the where,
  then sums in memory.
- Conversations without messages are returned as `0` (the map is pre-seeded).
- A shard failure throws `MessageShardUnavailableError` instead of reporting a
  partial total. Callers must not swallow it.

Both `listConversations` and `findConversation` enrich the resource with
`messageCount`.

## Store

`chat-store.ts` holds `conversationSummary`.

- It is replaced only while `isFirstLoadConversation` is true. `resetState()`
  (called by every filter change) sets that flag, so a filter reload refreshes
  the summary, while cursor pages never overwrite it.
- `readConversation` drops the row and decrements `filteredTotal` / `direct.unread`
  when an unread filter is active (`filters.unreadOnly` or the legacy
  `tags: ["unread"]`), and also decrements `total` for the legacy tag path,
  where the total was itself the unread set.

## UI

`conversation-filter.tsx` renders the menu in three groups: three direct
toggles (Sin leer, Mías, Sin asignar), "Novedad conocida" (Con ticket abierto /
Incidente masivo), and "Filtrar por" (WhatsApp number, channel, bot, support
queue, assignee, creation date). Nested submenus keep the back affordance, live
counts, and the green active/open trigger with a count badge.

- Channels use `role="checkbox"` inside a `<fieldset>`; assignee and date use
  `role="radio"` inside `role="radiogroup"`. Direct toggles expose
  `aria-pressed`.
- The custom range is a `<Calendar mode="range">` localized through
  `resolveDateFnsLocale` (en/es/pt-BR/pt-PT).
- The advanced contact-filter dialog is deliberately **outside** the six-option
  menu (separate icon button), so arbitrary contact conditions stay reachable.
- `conversation-list.tsx` renders the summary line, the amber unassigned
  shortcut, one removable chip per active criterion, and "Limpiar".
- `conversation-item.tsx` renders the avatar channel badge, unread name/dot,
  creation age (`createdAt`), preview, channel pill (channel of the last
  message's inbox), assignee/team/unassigned pill, Ads pill, message count, and
  the green selected background.

## i18n

All labels live under the `conversationInbox` namespace in `en`, `es`,
`pt-BR`, and `pt-PT`. Channel and date labels are resolved through exhaustive
maps (`features/conversations/utils/inbox-labels.ts`), so a new `ChannelType`
fails to compile instead of rendering an untranslated chip.

## Status filters (secondary menu)

The ticket's six-option menu deliberately does not include the conversation
status tags, but the old popover exposed them (`archived`, `noAdminReply`,
`followUp`, `blocked`). `conversation-status-filter.tsx` keeps them reachable
from a separate "Status filters" button next to the main filter:

- One checkbox per tag, backed by the existing `tags` request field.
- Archived is special: `buildConversationWhere` only hides archived rows when
  the tag is absent, so selecting it switches the list to the archive view.
- Chips and "Limpiar" cover these tags as well; the summary counts follow
  automatically because the variants are built from the same input.

## Realtime summary refresh

`getConversationFilterSummary` (`queries/list-conversations.query.ts`) is exposed
as `POST /workspaces/{workspaceId}/conversations/summary` and returns only the
aggregate summary for the current filters.

`chat-store.refreshConversationSummary(workspaceId)` debounces 1.5s and calls
it; `chat-realtime.tsx` triggers it on `messageCreated`,
`conversationCreated`, and `conversationAssigned`. The list itself is not
reloaded, so rows never move under the agent. Failures are swallowed and keep
the previous summary.

Ticket #15945 adds targeted assignment membership reconciliation. The
session-authenticated `POST /workspaces/{workspaceId}/conversations/membership`
checks up to 100 conversation IDs against the same server filter builder,
independently of cursor position. The store removes rows that stop matching
"Mías" or another assignee filter and adds matching recipient rows that were
absent from the loaded page. Selection and pagination cursors are preserved.

The open detail is retained separately in `activeConversationDetail`, so the
sender still sees the blocked transfer state after the row leaves "Mías".
Missing-row insertion on a subsequent message also checks assignment-filter
membership; it cannot silently put the transferred chat back in the sender's
personal inbox. A filter/reset epoch discards previous-view responses;
per-conversation mutation versions refetch changed targets without losing
unrelated assignment updates. See `conversation-assignment.md` for the
transition and notice rules.

## Sysbrazo ticket updates

Sysbrazo pushes `client.incident.detected` / `client.incident.resolved` (batches
of up to 500 Sysbrazo client ids) to
`POST /api/internal/sysbrazo/incidents`, authenticated with
`SYSBRAZO_INCIDENT_WEBHOOK_TOKEN`. The receiver enqueues
`sysbrazoIncidentRefresh` jobs; the worker re-reads the authoritative snapshot
per active conversation and writes it only when the context still holds the same
`identityVersion` and has not expired.

The worker then broadcasts `sysbrazoTicketStatusChanged` with the affected
conversation and contact ids. `chat-store.refreshSysbrazoTicketStatuses` refetches
only conversations already loaded, patches their `sysbrazoTicketStatus`, and
refreshes the summary. With `hasOpenSysbrazoTicket` or
`hasMassiveSysbrazoIncident` active, rows that stop matching are removed and an
active conversation is deselected. Rows that start matching appear on the next
page load — the list is never re-sorted under the agent.

## Sysbrazo ticket context

The “Known issue” submenu is backed by the existing conversation-scoped
`ConversationSysbrazoClientContext`, not by `Contact.document_id`. Confirming a
document persists the Sysbrazo client identity for 24 hours; every incoming
message renews that duration. On confirmation, the worker requests
`GET /api/botmaker/client/{clientId}/tickets?page=1&per_page=100` and stores a
snapshot on the same context: open-ticket count/display IDs, open/massive
booleans, verification result and timestamp.

`hasOpenSysbrazoTicket` and `hasMassiveSysbrazoIncident` are SQL predicates over
that active (`expiresAt > now`), verified snapshot. Counts use the same predicate
variants as the other filters. Expired contexts and unverified providers do not
match either filter; neither is treated as “no tickets”. The list resource only
returns this display-safe snapshot — never the `documentId` or
`sysbrazoClientId`.

## Visual refactor (Figma A-01…A-05)

The Figma file `YkSeUiRk5ZobmfgG90EP31` (node `55:2290`) replaced the earlier
reference. The file has no published variables, so the values below are the raw
ones read from the layers.

**Filter menu.** White card, `#d9e3de` border, radius 12, padding 8, shadow
`0 8 24 rgba(0,0,0,.14)`, options 272×44 (`h-11`) with radius 8 and 12px
padding. Labels 14px medium `#09090b`; icons 18px `#525259`. Counters are
pills: `#f4f4f5` / `#525259`; the selected option switches to `#f3f7f5` and its
counter to `#fff4d6` / `#8a5900`. A separator closes the direct-filter group.

**Submenus.** 40px header with an 18px back chevron and a 14px semibold title,
separator below. Channels use a leading 18px checkbox (checked: `#2a8c65`
fill and border, white check) and a plain count. Dates use a leading 18px radio
(`#2a8c65` when selected) with no counts; "Rango personalizado" sits after a
separator with a trailing chevron.

**Triggers.** 44×44 (`size-11`), radius 12. Active/open state: `#e3f1ea`
background, `#2a8c65` border and icon. The count badge is an 18px pill
(`#2a8c65`, white 11px semibold) hanging off the top-right corner.

**Summary and applied filters.** With no filters: "N conversaciones" on the left
(12px `#63636e`) and the amber unassigned shortcut on the right
(`#fff4d6`/`#8a5900`, 19px high). With filters: the summary line is replaced by
the applied-filter row — chips 27px high, radius 14, `#e3f1ea` background,
`#2a8c65` border, `#176647` text, 14px X — plus a "Limpiar" text link.

**Rows.** `rounded-xl` with a 1px border: default `#f9fafc` / `#ccd6e5`,
selected `#fbfdfc` / `#aeeacc`, and hover slightly darker. Name 15px semibold
when unread, 13px preview, 12px age (`createdAt`). Unread adds an 8px
`#2a8c65` dot before the age. The channel badge is a 24px brand-colored circle
with a 2px white ring on the avatar's bottom-right; the country flag (18×13)
sits bottom-left. The server resolves `countryCode` per row
(`resolve-conversation-country.ts`): a two-letter `Contact.country` wins,
otherwise the phone number is parsed with libphonenumber. Channels without a
reliable phone (webchat, Messenger, Instagram) return null and render no flag.
Bottom line: Ads pill, assignee/team chip (`#f4f4f5`/`#525259`) or unassigned
chip (`#fff4d6`/`#8a5900`), and the message count (14px icon + 12px medium).

Removed from the row: the channel text pill (the avatar badge carries it now)
and the assignee avatar inside the chip (the reference uses a person icon).

## Feedback round 2026-11-17 (journal 69301)

Eight adjustments were requested after QA on `dev-chatbotx`. Items 1, 2, 4, 7
(icon) and 8 are implemented in the inbox; the rest are tracked below.

**Rows.** Country flag bottom-left and the brand circle channel badge
bottom-right, both on the avatar; `webchat` renders a globe ("Portal"). The row
the agent is currently inside uses a light-green background with a strong green
border. Tickets sit next to the abbreviated agent name: one ticket renders
`#64933`, several render `Tickets N`. A single open ticket also renders a
top band (`Ticket abierto #64933`, blue) or, when it is a massive incident, a
pink `Masivo #64933` band. With several open tickets the band states the
condition without inventing a number. The message icon is a gray outline while
unread and sky-blue filled once read.

**Ticket links.** The band number and the ticket chip are real `<a>` elements.
They select the conversation and hand `ticketsFocus` to the chat store
(`focusConversationTickets`), which the tickets block consumes: it opens the
section, scrolls to the ticket row and rings it for ~2 s. With several tickets
the link targets the section (`#sysbrazo-tickets`) instead of one row. Ids are
shared through `contacts/sysbrazo-panel/ticket-anchors.ts`. To keep the markup
valid, the row's primary action is a transparent stretched `<button>` and the
links sit above it — no interactive element is nested inside another.

**Menu.** "Novedad conocida" is a section with two direct options (descriptions,
blue and pink counters). "Filtrar por" now holds five entries: WhatsApp number,
channel, bot, support queue, and assignee, plus the creation date at the end.
The selected option uses the light-green fill. "Por bot" maps to
`botEnabled`, "Por cola de atención" to `assignedInboxTeamId`, and "Por número de
WhatsApp" to `whatsappInboxId`.

**WhatsApp line predicate.** `Conversation` has no inbox column: a contact owns
the `ContactInbox` rows, and one DM conversation can span the contact's
channels. The predicate therefore matches `contactInboxes` with both
`channel: whatsapp` and the selected `inboxId` — the same precision the existing
channel filter already has, documented rather than silently widened.

## Known gaps

- **Context freshness.** Ticket status is intentionally a snapshot for the
  active 24-hour conversation context. A ticket closed after confirmation can
  remain visible until the next document confirmation; this is the agreed
  context-window behavior, not an activity heuristic.
- **Status filters stay outside the reference.** Archived / follow-up / blocked
  keep their own secondary menu and "Por agente" stays in the main menu, per the
  product decision — the Figma menu only has five entries.
- **Approximated values.** The Figma file publishes no variables: separator
  color (`#e6ecea`), unchecked radio/checkbox border (`#a1a1a8`), and the
  summary/“Limpiar” text styling were inferred from adjacent layers after the
  Figma MCP hit its per-seat call limit.
- **Status changes made elsewhere do not refresh the summary.** The
  `conversationUpdated` realtime event (archive, follow-up, read status) is not
  handled by the inbox realtime subscriber, so those counts refresh on the next
  list reload.
- Coverage thresholds (`packages/vitest-config/src/node.ts`) still apply to the
  full suites; the full builder suite has three pre-existing
  `broadcasts-calendar` failures unrelated to this feature.
- **Waiting-time colour and format (#15917).** The avatar colour ramp
  (gray/green/yellow/red), its matching dot beside the time, and the
  `m:ss` / `h:mm:ss` / `d hh:mm:ss` formats depend on the per-country
  inactivity configuration of ticket #15917, which is still `New`. Nothing is
  hardcoded here; the row keeps the relative date-fns age until that
  configuration exists.
- **Read-on-reply (#15917).** "Marcar conversación como leída solo cuando el
  agente responde" is one of #15917's switches. Until it exists there is no
  setting to read, so the default behaviour stays: opening a conversation marks
  it read and the message icon turns sky blue at that moment.
- **Massive ticket number with several open tickets.** The snapshot stores the
  display ids of open tickets and the massive flag, but not which open ticket is
  the massive one, so the band never guesses an id. Storing per-ticket URLs
  would also allow direct external links; both need a context-snapshot column
  and a migration.
