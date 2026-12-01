"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@chatbotx.io/ui/components/ui/accordion"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { client } from "@/lib/orpc/orpc"
import type { ContactAppointmentResource } from "../appointments/schema/resource"
import { useChatStore } from "../chat/store/chat-store-provider"
import { selectConversationById } from "../chat/store/chat-store-selectors"
import { ContactNotesManage } from "../contact-notes/contact-notes-manage"
import type { ContactOnSequenceWithRelations } from "../contact-sequences/schema"
import UpdateContactSequenceField from "../contact-sequences/update-contact-sequence-field"
import { resolveConversationCountryCode } from "../conversations/queries/resolve-conversation-country"
import { SequenceStoreProvider } from "../sequences/provider/sequence-store-context"
import type { TagResource } from "../tags/schema/resource"
import { ContactAppointmentsList } from "./components/contact-appointments-list"
import UpdateContactTagField from "./components/update-contact-tag-field"
import { ContactDetail } from "./contact-detail"
import { useAutoRefreshContactProfile } from "./hooks/use-auto-refresh-contact-profile"
import type { GetContactResponse } from "./schema/query"
import { SysbrazoPanel } from "./sysbrazo-panel/sysbrazo-panel"

type AccordionModule = {
  readonly keyName: string
  readonly content: React.ReactNode
}

export const ContactInboxPanel = ({
  workspaceId,
  activeConversationId,
}: {
  workspaceId: string
  activeConversationId: string | null
}) => {
  const t = useTranslations()

  const customFieldChangeSignal = useChatStore(
    (state) => state.customFieldChangeSignal,
  )

  const activeConversation = useChatStore((state) =>
    selectConversationById(state, activeConversationId),
  )
  const storeContact = activeConversation?.contact ?? null

  const [contactData, setContactData] = useState<GetContactResponse | null>(
    null,
  )

  // Guards `getContactAuthenticatedAPI` against out-of-order resolution:
  // the initial fetch (below) and the auto-refresh convergence re-fetch
  // (`onProfileUpdated`) can both be in flight for the same contact, and
  // whichever request was issued LAST must win regardless of which settles
  // first — otherwise a slow initial fetch resolving after the refresh
  // patch would silently overwrite the just-applied name/avatar.
  const requestSeqRef = useRef(0)

  const fetchContactData = useCallback(
    (contactId: string, preserveOnError = false) => {
      const seq = ++requestSeqRef.current
      client.contactsAPIs
        .getContactAuthenticatedAPI({ workspaceId, contactId })
        .then((data) => {
          if (requestSeqRef.current === seq) {
            setContactData(data)
          }
        })
        .catch(() => {
          // On the INITIAL open fetch, a failure must clear stale data from
          // the previous contact. On the auto-refresh convergence re-fetch
          // (`preserveOnError: true`), the hook has already patched
          // `contactData` with the fresh name/avatar — a transport blip on
          // this re-fetch must not wipe that out; keeping the patched state
          // is strictly better than showing nothing.
          if (requestSeqRef.current === seq && !preserveOnError) {
            setContactData(null)
          }
        })
    },
    [workspaceId],
  )

  // Re-fetch the canonical contact once the auto-refresh applies an update,
  // so `contactData` converges even if the initial fetch below is still in
  // flight and resolves afterwards.
  const onProfileUpdated = useCallback(
    (contactId: string) => fetchContactData(contactId, true),
    [fetchContactData],
  )

  useAutoRefreshContactProfile({
    workspaceId,
    conversation: activeConversation,
    setContactData,
    onProfileUpdated,
  })
  const [coupons, setCoupons] = useState<
    Array<{ id: string; topicName: string; code: string; usedAt: Date | null }>
  >([])
  const [appointments, setAppointments] = useState<
    ContactAppointmentResource[]
  >([])

  useEffect(() => {
    const contactId = storeContact?.id

    // Clear every contact-scoped surface before starting the next lookup. This
    // prevents the previous contact's profile, coupons, appointments, and
    // custom fields from being rendered while the new contact is loading.
    requestSeqRef.current += 1
    setContactData(null)
    setCoupons([])
    setAppointments([])

    if (!(activeConversationId && contactId)) {
      return
    }

    let cancelled = false
    fetchContactData(contactId)

    client.couponsAPI
      .listContactCouponsAPI({ workspaceId, contactId })
      .then((data) => {
        if (!cancelled) {
          setCoupons(data)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCoupons([])
        }
      })

    client.appointmentsAPI
      .listContactAppointmentsAPI({ workspaceId, contactId })
      .then((data) => {
        if (!cancelled) {
          setAppointments(data)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAppointments([])
        }
      })

    return () => {
      cancelled = true
    }
  }, [activeConversationId, storeContact?.id, workspaceId, fetchContactData])

  // Realtime: cuando un custom field del contacto activo cambia (p.ej. el
  // flujo guarda `document_id` tras pedírselo al cliente), re-consulta el
  // contacto para que el panel de Sysbrazo aparezca/actualice al momento, sin
  // refrescar la página.
  useEffect(() => {
    const contactId = storeContact?.id
    if (!(customFieldChangeSignal && contactId)) {
      return
    }
    if (customFieldChangeSignal.contactId !== contactId) {
      return
    }
    setContactData(null)
    fetchContactData(contactId, true)
  }, [customFieldChangeSignal, storeContact?.id, fetchContactData])

  const accordionModules: AccordionModule[] = useMemo(() => {
    if (!contactData) {
      return []
    }

    return [
      {
        keyName: t("coupons.title"),
        content: (
          <div className="grid gap-2 px-2 text-sm">
            {coupons.length > 0 ? (
              coupons.map((coupon) => (
                <div className="rounded-md border p-2" key={coupon.id}>
                  <div className="font-medium">{coupon.topicName}</div>
                  <div className="font-mono">{coupon.code}</div>
                  <div className="text-muted-foreground">
                    {coupon.usedAt
                      ? t("coupons.usageStatuses.used")
                      : t("coupons.usageStatuses.notUsed")}
                  </div>
                </div>
              ))
            ) : (
              <div className="text-muted-foreground">
                {t("coupons.messages.empty")}
              </div>
            )}
          </div>
        ),
      },
      {
        keyName: t("appointments.title"),
        content: <ContactAppointmentsList appointments={appointments} />,
      },
      {
        keyName: t("fields.tags.label"),
        content: (
          <UpdateContactTagField
            contact={contactData}
            onSuccess={(updatedTags: TagResource[]) => {
              setContactData({ ...contactData, tags: updatedTags })
            }}
            tags={contactData.tags}
            workspaceId={workspaceId}
          />
        ),
      },
      {
        keyName: t("sequences.title"),
        content: (
          <SequenceStoreProvider
            autoInitialize={true}
            workspaceId={workspaceId}
          >
            <UpdateContactSequenceField
              contact={contactData}
              onSuccess={(updatedSequences) => {
                setContactData({
                  ...contactData,
                  contactsOnSequences:
                    updatedSequences as ContactOnSequenceWithRelations[],
                })
              }}
              sequences={
                contactData.contactsOnSequences as ContactOnSequenceWithRelations[]
              }
            />
          </SequenceStoreProvider>
        ),
      },
    ]
  }, [contactData, workspaceId, t, coupons, appointments])

  if (!(storeContact && activeConversation)) {
    return null
  }

  const lastInteractionAt =
    activeConversation.contactInboxes[0]?.lastIncomingMessageAt ?? null
  const contactCountryCode = resolveConversationCountryCode(
    contactData ?? storeContact,
  )

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-xl border border-border bg-background">
      <SysbrazoPanel
        contactId={storeContact.id}
        contactName={storeContact.fullName}
        contextRefreshSignal={
          customFieldChangeSignal?.contactId === storeContact.id
            ? customFieldChangeSignal
            : undefined
        }
        conversationId={activeConversation.id}
        countryCode={contactCountryCode}
        lastInteractionAt={lastInteractionAt}
        workspaceId={workspaceId}
      />

      <Accordion className="w-full" defaultValue={[t("contacts.panelTitle")]}>
        <AccordionItem value={t("contacts.panelTitle")}>
          <AccordionTrigger className="rounded-none border-border border-b px-4 py-3 font-semibold text-card-foreground text-sm transition-all hover:no-underline">
            {t("contacts.panelTitle")}
          </AccordionTrigger>
          <AccordionContent className="px-4">
            <ContactDetail
              activeConversationId={activeConversationId}
              contact={contactData}
            />
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <div className="border-border border-b px-4 py-3">
        <ContactNotesManage contactNotes={contactData?.contactNotes ?? []} />
      </div>

      <Accordion className="w-full">
        {accordionModules.map((module, index) => (
          <AccordionItem
            className="transition-all hover:data-[state=open]:rounded-none"
            key={module.keyName}
            value={module.keyName}
          >
            <AccordionTrigger
              className={`rounded-none px-4 py-3 font-semibold text-card-foreground text-sm transition-all hover:no-underline ${index === 0 ? "border-t" : ""}`}
            >
              <div className="flex items-center gap-2">{module.keyName}</div>
            </AccordionTrigger>
            <AccordionContent>{module.content}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  )
}
