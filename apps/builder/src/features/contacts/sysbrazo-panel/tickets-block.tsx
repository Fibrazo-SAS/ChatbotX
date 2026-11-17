"use client"

import { CheckIcon, ExternalLinkIcon, Loader2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useRef, useState } from "react"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { client } from "@/lib/orpc/orpc"
import type { SysbrazoTicket } from "../schema/sysbrazo-support"
import { formatTicketDate, minutesSince } from "./format-support"
import { PanelSection } from "./panel-section"
import { TICKETS_SECTION_ID, ticketRowId } from "./ticket-anchors"

/**
 * Bloque "Tickets" del panel (#15466): hasta 3 tickets visibles (abiertos
 * primero, luego por fecha) con "Ver más (N restantes)" que trae el resto.
 *
 * El ticket abierto se resalta (fondo rojo claro + barra lateral). Toda la
 * fila abre el ticket en el sistema de origen (pestaña nueva). "No
 * verificado" se muestra solo cuando NINGÚN proveedor respondió; si al menos
 * uno verificó, se listan sus tickets sin inventar un total.
 */

const INITIAL_VISIBLE = 3
const HIGHLIGHT_DURATION_MS = 2200

const ticketAnchor = (ticket: SysbrazoTicket): string =>
  ticket.display_id?.trim() || String(ticket.id)

type TicketsState =
  | { status: "loading" }
  | { status: "ok"; items: SysbrazoTicket[]; total: number }
  | { status: "unverified" }
  | { status: "error" }
  | { status: "notFound" }

const TicketStatusBadge = ({ ticket }: { ticket: SysbrazoTicket }) => {
  const t = useTranslations("sysbrazoPanel")

  if (!ticket.is_open) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-primary uppercase tracking-wide">
        <CheckIcon aria-hidden="true" className="size-3 stroke-[2.5]" />
        {t("tickets.finished")}
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-[13px] text-amber-700 dark:text-amber-200">
      <span
        aria-hidden="true"
        className="inline-block size-2 rounded-full bg-amber-500"
      />
      {ticket.status?.trim() || t("tickets.inProgress")}
    </span>
  )
}

const TicketRow = ({
  ticket,
  highlighted,
}: {
  ticket: SysbrazoTicket
  highlighted: boolean
}) => {
  const t = useTranslations("sysbrazoPanel")
  const updatedMinutes = minutesSince(ticket.updated_at)

  const content = (
    <>
      <div className="flex flex-wrap items-center gap-2 pe-6">
        <span className="text-[13px] text-muted-foreground">
          {t("tickets.numberLabel")}{" "}
          <strong className="font-semibold text-card-foreground tabular-nums">
            {ticket.display_id ?? ticket.id}
          </strong>
        </span>
        <TicketStatusBadge ticket={ticket} />
      </div>

      {ticket.title?.trim() ? (
        <p className="mt-1 font-semibold text-[13.5px] text-card-foreground leading-snug">
          {ticket.title.trim()}
        </p>
      ) : null}

      {ticket.team?.trim() ? (
        <p className="mt-1 text-[13px] text-muted-foreground">
          {t("tickets.teamLabel")}{" "}
          <span className="text-card-foreground">{ticket.team.trim()}</span>
        </p>
      ) : null}

      <p className="mt-1 text-[13px] text-muted-foreground">
        {ticket.city?.trim() ? <>{ticket.city.trim()} · </> : null}
        <span className="tabular-nums">
          {formatTicketDate(ticket.opened_at)}
        </span>
        {ticket.is_massive
          ? ` · ${t("tickets.affectedClients", {
              count: ticket.affected_clients ?? 0,
            })}`
          : ` · ${t("tickets.individual")}`}
      </p>

      {ticket.is_open && updatedMinutes !== null ? (
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          {t("tickets.updatedAgo", { minutes: updatedMinutes })}
        </p>
      ) : null}
    </>
  )

  const baseClass = `relative block px-3.5 py-3 transition-colors ${
    ticket.is_open
      ? "rounded-r-lg border-destructive border-l-[3.5px] bg-destructive/5"
      : "rounded-lg border border-border bg-card hover:bg-muted/40"
  }${highlighted ? " ring-2 ring-primary ring-offset-1" : ""}`

  const externalIcon = ticket.url ? (
    <span className="absolute top-3 right-3 text-muted-foreground">
      <ExternalLinkIcon
        aria-hidden="true"
        className="size-4"
        strokeWidth={1.9}
      />
    </span>
  ) : null

  if (ticket.url) {
    return (
      <a
        className={baseClass}
        href={ticket.url}
        id={ticketRowId(ticketAnchor(ticket))}
        rel="noopener noreferrer"
        target="_blank"
      >
        {content}
        {externalIcon}
      </a>
    )
  }

  return (
    <div className={baseClass} id={ticketRowId(ticketAnchor(ticket))}>
      {content}
      {externalIcon}
    </div>
  )
}

export const TicketsBlock = ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
}: {
  workspaceId: string
  contactId: string
  conversationId: string
  expectedIdentityVersion: string
}) => {
  const t = useTranslations("sysbrazoPanel")
  const [state, setState] = useState<TicketsState>({ status: "loading" })
  const [loadingMore, setLoadingMore] = useState(false)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(true)
  const [highlightedAnchor, setHighlightedAnchor] = useState<string | null>(
    null,
  )
  const [pendingFocus, setPendingFocus] = useState<{
    displayId: string | null
  } | null>(null)
  const ticketsFocus = useChatStore((state) => state.ticketsFocus)
  const clearConversationTicketsFocus = useChatStore(
    (state) => state.clearConversationTicketsFocus,
  )
  const handledFocusRef = useRef(0)
  const sectionRef = useRef<HTMLDivElement | null>(null)
  const requestSeqRef = useRef(0)

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setPage(1)
      setState((current) =>
        current.status === "ok"
          ? { ...current, items: current.items.slice(0, INITIAL_VISIBLE) }
          : current,
      )
    }
  }

  useEffect(() => {
    const seq = ++requestSeqRef.current
    setState({ status: "loading" })
    setLoadingMore(false)
    setPage(1)
    setOpen(true)

    client.contactsAPIs
      .getSysbrazoTicketsAuthenticatedAPI({
        workspaceId,
        contactId,
        conversationId,
        expectedIdentityVersion,
        page: 1,
        perPage: INITIAL_VISIBLE,
      })
      .then((res) => {
        if (requestSeqRef.current !== seq) {
          return
        }
        if (!res.found) {
          setState({ status: "notFound" })
          return
        }
        const providers = res.providers ?? []
        if (providers.length > 0 && providers.every((p) => !p.verified)) {
          setState({ status: "unverified" })
          return
        }
        setState({ status: "ok", items: res.items, total: res.total })
      })
      .catch(() => {
        if (requestSeqRef.current === seq) {
          setState({ status: "error" })
        }
      })

    return () => {
      // Cambio de contacto: descarta respuestas en vuelo del cliente anterior.
      requestSeqRef.current += 1
    }
  }, [workspaceId, contactId, conversationId, expectedIdentityVersion])

  // Enlace "ticket" de la tarjeta de la bandeja (#15860 puntos 5 y 6): abre la
  // sección y lleva el foco al ticket pedido. La señal se consume una sola vez
  // por nonce; el desplazamiento espera a que las filas estén renderizadas.
  useEffect(() => {
    if (!ticketsFocus || ticketsFocus.conversationId !== conversationId) {
      return
    }
    if (handledFocusRef.current === ticketsFocus.nonce) {
      return
    }
    handledFocusRef.current = ticketsFocus.nonce
    setOpen(true)
    setPendingFocus({ displayId: ticketsFocus.displayId })
    clearConversationTicketsFocus(ticketsFocus.nonce)
  }, [ticketsFocus, conversationId, clearConversationTicketsFocus])

  useEffect(() => {
    if (!(pendingFocus && open)) {
      return
    }
    if (state.status === "loading") {
      // El bloque ya se abrió; se espera a las filas para apuntar al ticket.
      return
    }
    const row = pendingFocus.displayId
      ? document.getElementById(ticketRowId(pendingFocus.displayId))
      : null
    const target = row ?? sectionRef.current
    if (!target) {
      // Aún cargando: al llegar los tickets el efecto se vuelve a ejecutar.
      return
    }
    target.scrollIntoView({ behavior: "smooth", block: "center" })
    if (row && pendingFocus.displayId) {
      setHighlightedAnchor(pendingFocus.displayId)
    }
    setPendingFocus(null)
  }, [pendingFocus, open, state.status])

  useEffect(() => {
    if (!highlightedAnchor) {
      return
    }
    const timeout = setTimeout(
      () => setHighlightedAnchor(null),
      HIGHLIGHT_DURATION_MS,
    )
    return () => clearTimeout(timeout)
  }, [highlightedAnchor])

  const handleLoadMore = async () => {
    if (state.status !== "ok" || loadingMore) {
      return
    }
    setLoadingMore(true)
    const seq = requestSeqRef.current
    const nextPage = page + 1
    try {
      const res = await client.contactsAPIs.getSysbrazoTicketsAuthenticatedAPI({
        workspaceId,
        contactId,
        conversationId,
        expectedIdentityVersion,
        page: nextPage,
        perPage: INITIAL_VISIBLE,
      })
      if (requestSeqRef.current !== seq || !res.found) {
        return
      }
      setState((current) =>
        current.status === "ok"
          ? {
              status: "ok",
              items: [...current.items, ...res.items],
              total: res.total,
            }
          : current,
      )
      setPage(nextPage)
    } catch {
      // El resto no pudo cargarse: se mantiene lo ya visible, sin falsear el
      // total (el botón sigue mostrando los restantes).
    } finally {
      if (requestSeqRef.current === seq) {
        setLoadingMore(false)
      }
    }
  }

  const remaining =
    state.status === "ok" ? Math.max(0, state.total - state.items.length) : 0

  return (
    <PanelSection
      onOpenChange={handleOpenChange}
      open={open}
      title={t("tickets.title")}
    >
      <div id={TICKETS_SECTION_ID} ref={sectionRef}>
        {state.status === "loading" ? (
          <p className="flex items-center justify-center gap-1.5 py-3 font-medium text-[12.5px] text-muted-foreground">
            <Loader2Icon aria-hidden="true" className="size-3.5 animate-spin" />
            {t("tickets.loading")}
          </p>
        ) : null}

        {state.status === "unverified" ? (
          <p className="py-3 text-[12.5px] text-muted-foreground">
            {t("tickets.notVerified")}
          </p>
        ) : null}

        {state.status === "error" ? (
          <p className="py-3 text-[12.5px] text-destructive">
            {t("tickets.error")}
          </p>
        ) : null}

        {state.status === "notFound" ? (
          <p className="py-3 text-[12.5px] text-muted-foreground">
            {t("tickets.notFound")}
          </p>
        ) : null}

        {state.status === "ok" && state.items.length === 0 ? (
          <p className="py-3 text-[12.5px] text-muted-foreground">
            {t("tickets.empty")}
          </p>
        ) : null}

        {state.status === "ok" && state.items.length > 0 ? (
          <>
            <div className="space-y-2">
              {state.items.map((ticket) => (
                <TicketRow
                  highlighted={highlightedAnchor === ticketAnchor(ticket)}
                  key={`${ticket.provider}-${ticket.id}`}
                  ticket={ticket}
                />
              ))}
            </div>

            {remaining > 0 ? (
              <div className="mt-3 flex justify-center">
                <button
                  className="inline-flex w-full items-center justify-center rounded-lg border border-border bg-card px-3.5 py-1.5 font-medium text-[13px] text-card-foreground transition-colors hover:bg-muted/40 disabled:opacity-60"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  type="button"
                >
                  {loadingMore ? (
                    <Loader2Icon
                      aria-hidden="true"
                      className="mx-auto size-3.5 animate-spin"
                    />
                  ) : (
                    t("tickets.seeMore", { count: remaining })
                  )}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </PanelSection>
  )
}
