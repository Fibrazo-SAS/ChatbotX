"use client"

import type {
  MessageButtonTemplate,
  MessageStoryReplyEntity,
  MessageTemplateEntity,
} from "@chatbotx.io/sdk"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@chatbotx.io/ui/components/ui/avatar"
import { Button, buttonVariants } from "@chatbotx.io/ui/components/ui/button"
import { Card, CardContent } from "@chatbotx.io/ui/components/ui/card"
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@chatbotx.io/ui/components/ui/carousel"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@chatbotx.io/ui/components/ui/tooltip"
import { cn } from "@chatbotx.io/ui/lib/utils"
import { format } from "date-fns"
import {
  AlertCircleIcon,
  BotIcon,
  CheckCheckIcon,
  CheckIcon,
  ExternalLinkIcon,
  ImageIcon,
  LockIcon,
  PaperclipIcon,
  ReplyIcon,
  RotateCcwIcon,
  ThumbsUp,
} from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { type ReactNode, useState } from "react"
import type { AttachmentResource } from "@/features/attachments/schema/resource"
import { useAttachmentUrl } from "@/features/attachments/utils"
import type { MessageResourceWithRelations } from "../schema/resource"
import { MessageActions, MessageActionsEditor } from "./message-actions"
import { MessageBubble } from "./message-bubble"

type MessageItemProps = {
  message: MessageResourceWithRelations
  guestDisplay?: boolean
  /**
   * Workspace logo shown beside agent/bot bubbles in the guest widget when
   * `IntegrationWebchat.showLogo` is on. Deliberately opt-in and unused by
   * the agent inbox, which renders this same component — passing it only
   * from `webchat-message-list.tsx` keeps inbox rendering unchanged.
   */
  avatarUrl?: string
  onChangeHide?: () => void
  onChangeLike?: () => void
  onDelete?: () => void
  onEdit?: (message: {
    id: string
    createdAt: Date
    text: string
    newAttachmentPath?: string
    newAttachmentPublicUrl?: string
    newAttachmentMimeType?: string
    newAttachmentName?: string
    newAttachmentSize?: number
    removeAttachment?: boolean
  }) => void
  onPostback?: (button: MessageButtonTemplate) => void
  onReply?: (comment: { commentId: string; text: string }) => void
  onPrivateReply?: (comment: { commentId: string; text: string }) => void
  onRetryMessage?: (message: { id: string; createdAt: Date }) => void
  retryPending?: boolean
  retryResult?: "queued" | "failed"
  retryWindowClosed?: boolean
  selectedButtonLabel?: string
}

type DeliveryView = {
  status?: string
  error?: {
    source?: string
    provider?: string
    code?: string | number
    message?: string
    details?: Record<string, unknown>
    retryable?: boolean
  }
}

export const MessageItem = (props: MessageItemProps) => {
  const {
    message,
    guestDisplay = false,
    avatarUrl,
    onChangeLike,
    onChangeHide,
    onReply,
    onPrivateReply,
    onDelete,
    onEdit,
  } = props
  const t = useTranslations("messages")
  const [isEditing, setIsEditing] = useState(false)
  const delivery = readDelivery(message.contentAttributes)

  const variants: Record<"left" | "right" | "full", string> = {
    left: "rounded-2xl rounded-ss-sm bg-secondary px-4 py-3 shadow-sm",
    right:
      "rounded-2xl rounded-se-sm bg-primary px-4 py-3 text-primary-foreground shadow-sm",
    full: "text-center w-full text-muted-foreground",
  }

  let variant: "left" | "right" | "full" = "full"
  switch (message.messageType) {
    case "incoming":
      variant = guestDisplay ? "right" : "left"
      break
    case "outgoing":
      variant = guestDisplay ? "left" : "right"
      break
    default:
      variant = "full"
      break
  }

  const isComment = message.type === "comment"
  const isDeleted = message.deletedAt != null
  const attributes = message.attributes as {
    liked?: boolean
    hidden?: boolean
  } | null
  const isLiked = attributes?.liked === true
  const isHidden = attributes?.hidden === true
  const hasAttachments = !!message.attachments?.length
  const storyReply = getStoryReplyEntity(message.contentAttributes)
  // Saved replies store their final text as the image row's message text; in
  // the history the image comes first and that text reads as its caption.
  const savedReplyImageCaption =
    (
      message.contentAttributes as {
        savedReplyImageCaption?: boolean
      } | null
    )?.savedReplyImageCaption === true

  return (
    <MessageBubble
      className="group"
      title={format(new Date(message.createdAt), "yyyy/MM/dd HH:mm:ss")}
      variant={variant}
    >
      {variant === "left" && avatarUrl && (
        <Avatar className="mt-2 size-7 self-start">
          <AvatarImage alt="" src={avatarUrl} />
          <AvatarFallback>
            <BotIcon aria-hidden className="size-3.5" />
          </AvatarFallback>
        </Avatar>
      )}
      <div className="flex min-h-11 max-w-[70%] flex-col gap-1">
        {storyReply && <StoryReplyContext story={storyReply.story} />}
        {isComment ? (
          (message.text ||
            (message.attachments && message.attachments.length > 0)) && (
            <div
              className={cn(
                "relative text-sm",
                variants[variant],
                isDeleted && "opacity-50",
                isHidden && "opacity-50",
              )}
            >
              {!isEditing &&
                (isDeleted || (message.text && message.text.length > 0)) && (
                  <pre className="wrap-break-word whitespace-pre-line font-sans">
                    <CommentText
                      deletedLabel={t("messageDeleted")}
                      hiddenLabel={t("commentHidden")}
                      isDeleted={isDeleted}
                      isHidden={isHidden}
                      text={message.text}
                    />
                  </pre>
                )}
              {!(isEditing || isDeleted) && hasAttachments && (
                <RenderAttachments message={message} />
              )}
              {isEditing && onEdit && (
                <MessageActionsEditor
                  message={message}
                  onEdit={onEdit}
                  onEditingChange={setIsEditing}
                />
              )}
              {isLiked && (
                <span className="absolute -end-2 -bottom-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                  <ThumbsUp className="size-3" />
                </span>
              )}
            </div>
          )
        ) : (
          <>
            {savedReplyImageCaption && !isDeleted && hasAttachments && (
              <RenderAttachments message={message} />
            )}
            {(isDeleted || (message.text && message.text.length > 0)) && (
              <div
                className={cn(
                  "text-sm",
                  variants[variant],
                  isDeleted && "opacity-50",
                )}
              >
                <pre className="wrap-break-word whitespace-pre-line font-sans">
                  {isDeleted ? (
                    <span className="text-xs italic">
                      {t("messageDeleted")}
                    </span>
                  ) : (
                    message.text
                  )}
                </pre>
              </div>
            )}
            {!(savedReplyImageCaption || isDeleted) && hasAttachments && (
              <RenderAttachments message={message} />
            )}
          </>
        )}
        {RenderContentAttributes(props)}
        {!(guestDisplay || isComment || isDeleted) && (
          <MessageDeliveryFooter
            delivery={delivery}
            message={message}
            onRetryMessage={props.onRetryMessage}
            retryPending={props.retryPending}
            retryResult={props.retryResult}
            retryWindowClosed={props.retryWindowClosed}
          />
        )}
      </div>

      <div className="flex">
        {message.messageType === "outgoing" &&
          message.sendError &&
          !delivery?.error && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="flex items-center self-center px-1 text-destructive">
                    <AlertCircleIcon aria-hidden className="size-4" />
                  </span>
                }
              />
              <TooltipContent>
                <p>
                  {t("sendFailed")}: {message.sendError}
                </p>
              </TooltipContent>
            </Tooltip>
          )}
        {isComment && !isEditing && message.messageType === "incoming" && (
          <Button
            className="self-center opacity-0 transition-opacity group-hover:opacity-100"
            onClick={onChangeLike}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ThumbsUp className={cn("size-4", isLiked && "fill-current")} />
          </Button>
        )}

        {isComment &&
          !isEditing &&
          onReply &&
          message.messageType === "incoming" &&
          message.sourceId && (
            <Button
              className="self-center opacity-0 transition-opacity group-hover:opacity-100"
              onClick={() =>
                onReply({
                  commentId: message.sourceId as string,
                  text: message.text ?? "",
                })
              }
              size="icon"
              type="button"
              variant="ghost"
            >
              <ReplyIcon className="size-4" />
            </Button>
          )}

        {isComment &&
          !isEditing &&
          onPrivateReply &&
          message.messageType === "incoming" &&
          message.sourceId && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    className="self-center opacity-0 transition-opacity group-hover:opacity-100"
                    onClick={() =>
                      onPrivateReply({
                        commentId: message.sourceId as string,
                        text: message.text ?? "",
                      })
                    }
                    size="icon"
                    type="button"
                    variant="ghost"
                  >
                    <LockIcon className="size-4" />
                  </Button>
                }
              />
              <TooltipContent>
                <p>{t("privateReply")}</p>
              </TooltipContent>
            </Tooltip>
          )}

        {isComment && !isEditing && (
          <MessageActions
            message={message}
            onChangeHide={onChangeHide}
            onDelete={onDelete}
            onEdit={message.messageType === "outgoing" ? onEdit : undefined}
            onEditingChange={setIsEditing}
          />
        )}
      </div>
    </MessageBubble>
  )
}

const readDelivery = (
  contentAttributes: MessageResourceWithRelations["contentAttributes"],
): DeliveryView | undefined => {
  if (!contentAttributes || typeof contentAttributes !== "object") {
    return
  }
  const delivery = (contentAttributes as Record<string, unknown>).delivery
  return delivery && typeof delivery === "object"
    ? (delivery as DeliveryView)
    : undefined
}

const MessageDeliveryFooter = ({
  delivery,
  message,
  onRetryMessage,
  retryPending = false,
  retryResult,
  retryWindowClosed = false,
}: {
  delivery?: DeliveryView
  message: MessageResourceWithRelations
  onRetryMessage?: (message: { id: string; createdAt: Date }) => void
  retryPending?: boolean
  retryResult?: "queued" | "failed"
  retryWindowClosed?: boolean
}) => {
  const t = useTranslations("messages")
  const isOutgoing = message.messageType === "outgoing"
  const status = delivery?.status
  const error = delivery?.error
  const details = error?.details
  const providerTitle =
    typeof details?.userTitle === "string" ? details.userTitle : undefined
  const providerMessage =
    typeof details?.userMessage === "string" ? details.userMessage : undefined
  const providerDetails = Object.entries(details ?? {}).filter(
    ([key, value]) =>
      !["userTitle", "userMessage", "retryable", "isRetryable"].includes(key) &&
      (typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"),
  )
  const retryUnavailable =
    error?.retryable === false ||
    details?.retryable === false ||
    details?.isRetryable === false ||
    error?.code === 130_403 ||
    error?.code === "130403" ||
    ((error?.code === 131_047 || error?.code === "131047") && retryWindowClosed)
  const shouldShowRetry = isOutgoing && status === "failed"
  const statusTextKey = {
    accepted: "delivery.sent",
    delivered: "delivery.delivered",
    failed: "delivery.failed",
    read: "delivery.read",
    queued: "delivery.queued",
    sent: "delivery.sent",
    sending: "delivery.sending",
    unknown: "delivery.unknown",
  } as const
  const statusLabel =
    status && status in statusTextKey
      ? t(statusTextKey[status as keyof typeof statusTextKey])
      : undefined
  const showStatus = Boolean(isOutgoing && statusLabel)
  let statusIcon: ReactNode = null
  if (status === "read" || status === "delivered") {
    statusIcon = <CheckCheckIcon aria-hidden="true" className="size-3.5" />
  } else if (status === "sent" || status === "accepted") {
    statusIcon = <CheckIcon aria-hidden="true" className="size-3.5" />
  } else if (status === "failed") {
    statusIcon = <AlertCircleIcon aria-hidden="true" className="size-3.5" />
  }

  return (
    <div className="flex min-h-6 items-center justify-end gap-1.5 px-1 text-muted-foreground text-xs">
      <time dateTime={new Date(message.createdAt).toISOString()}>
        {format(new Date(message.createdAt), "HH:mm")}
      </time>
      {showStatus && (
        <span
          className={cn(
            "inline-flex items-center gap-1",
            status === "failed" && "text-destructive",
            status === "read" && "text-sky-600 dark:text-sky-400",
          )}
        >
          {statusIcon}
          {statusLabel}
        </span>
      )}
      {status === "failed" && error && (
        <Popover>
          <PopoverTrigger
            aria-label={t("delivery.showFailure")}
            className="inline-flex size-6 items-center justify-center rounded-md text-destructive outline-none hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AlertCircleIcon aria-hidden="true" className="size-4" />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-[min(22rem,calc(100dvh-2rem))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-4"
            side="top"
          >
            <p className="font-semibold text-destructive text-xs uppercase tracking-wide">
              {t("delivery.failureHeading")}
            </p>
            <p className="font-semibold text-foreground">
              {providerTitle || error.message || t("delivery.failureFallback")}
            </p>
            {providerMessage && providerMessage !== error.message && (
              <p className="text-muted-foreground">{providerMessage}</p>
            )}
            {error.message && providerTitle && (
              <p className="text-muted-foreground">{error.message}</p>
            )}
            {providerDetails.length > 0 && (
              <div className="space-y-1">
                <p className="font-medium text-xs">
                  {t("delivery.additionalDetails")}
                </p>
                {providerDetails.map(([key, value]) => (
                  <p
                    className="wrap-break-word text-muted-foreground"
                    key={key}
                  >
                    <span className="font-medium text-foreground">{key}:</span>{" "}
                    {String(value)}
                  </p>
                ))}
              </div>
            )}
            {shouldShowRetry && !retryUnavailable && (
              <p className="text-muted-foreground">
                <span className="font-medium text-foreground">
                  {t("delivery.whatToDo")}
                </span>{" "}
                {t("delivery.reviewBeforeRetry")}
              </p>
            )}
            {error.code !== undefined && (
              <>
                <div className="border-t" />
                <p className="text-muted-foreground">
                  {t("delivery.providerCode", {
                    provider:
                      error.provider === "whatsapp"
                        ? "WhatsApp"
                        : error.provider || t("delivery.provider"),
                  })}{" "}
                  <span className="font-medium text-foreground">
                    {error.code}
                  </span>
                </p>
              </>
            )}
          </PopoverContent>
        </Popover>
      )}
      {shouldShowRetry && (
        <Button
          className="h-6 min-w-6 px-2 text-xs"
          disabled={retryUnavailable || retryPending || !onRetryMessage}
          onClick={() => {
            onRetryMessage?.({
              id: message.id,
              createdAt: message.createdAt,
            })
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          <RotateCcwIcon aria-hidden="true" className="size-3" />
          {retryPending ? t("delivery.retrying") : t("delivery.retry")}
        </Button>
      )}
      {shouldShowRetry && retryUnavailable && (
        <span className="text-muted-foreground">
          {t("delivery.retryUnavailable")}
        </span>
      )}
      {retryResult === "queued" && (
        <span aria-live="polite">{t("delivery.retryQueued")}</span>
      )}
      {retryResult === "failed" && (
        <span aria-live="polite" className="text-destructive">
          {t("delivery.retryFailed")}
        </span>
      )}
    </div>
  )
}

const CommentText = (props: {
  deletedLabel: string
  hiddenLabel: string
  isDeleted: boolean
  isHidden: boolean
  text: string | null
}) => {
  const { deletedLabel, hiddenLabel, isDeleted, isHidden, text } = props
  if (isDeleted) {
    return <span className="text-xs italic">{deletedLabel}</span>
  }
  if (isHidden) {
    return <span className="text-xs italic">{hiddenLabel}</span>
  }
  return text
}

const RenderAttachments = (props: {
  message: MessageResourceWithRelations
}) => {
  const { message } = props
  const attachments = message.attachments ?? []
  // Multiple images in one message render as a grid (album-style, matching
  // how channels like Messenger/Instagram/Telegram deliver them); a single
  // image keeps its own aspect-ratio-preserving layout. Non-image attachments
  // (video/audio/file) are unaffected and keep stacking below.
  const imageAttachments = attachments.filter(
    (attachment) => attachment.fileType === "image",
  )
  const otherAttachments = attachments.filter(
    (attachment) => attachment.fileType !== "image",
  )

  return (
    <div className="flex flex-col gap-2">
      {imageAttachments.length > 1 ? (
        <div
          className={cn(
            "grid w-full max-w-80 gap-1",
            // A 3-column grid with exactly 2 images leaves the last cell
            // empty; 2 images look intentional as a 2-up grid instead.
            imageAttachments.length === 2 ? "grid-cols-2" : "grid-cols-3",
          )}
          data-slot="attachment-image-grid"
        >
          {imageAttachments.map((attachment) => (
            <RenderImageGridItem attachment={attachment} key={attachment.id} />
          ))}
        </div>
      ) : (
        imageAttachments.map((attachment) => (
          <RenderAttachmentItem attachment={attachment} key={attachment.id} />
        ))
      )}
      {otherAttachments.map((attachment) => (
        <RenderAttachmentItem attachment={attachment} key={attachment.id} />
      ))}
    </div>
  )
}

const RenderImageGridItem = (props: { attachment: AttachmentResource }) => {
  const { attachment } = props
  const attachmentUrl = useAttachmentUrl(attachment)
  const attachmentLabel =
    attachment.name || attachment.originPath || "Attachment"

  if (!attachmentUrl) {
    // A chat bubble sizes to its own content, so with nothing else to size
    // from (no image yet), this needs an explicit box — `aspect-square`
    // alone has no width to derive a height from here and collapses to 0×0.
    return (
      <div className="flex size-24 items-center justify-center overflow-hidden rounded-lg bg-secondary">
        <PaperclipIcon className="size-5 text-muted-foreground" />
      </div>
    )
  }

  return (
    <Link href={attachmentUrl} target="_blank">
      <div className="relative aspect-square overflow-hidden rounded-lg">
        <Image
          alt={attachmentLabel}
          className="h-full w-full object-cover"
          height={120}
          src={attachmentUrl}
          width={120}
        />
      </div>
    </Link>
  )
}

const RenderAttachmentItem = (props: { attachment: AttachmentResource }) => {
  const { attachment } = props
  const attachmentUrl = useAttachmentUrl(attachment)
  const attachmentLabel =
    attachment.name || attachment.originPath || "Attachment"

  if (!attachmentUrl) {
    return (
      <div className="flex items-center gap-2 overflow-hidden rounded-xl bg-secondary p-3 text-sm">
        <PaperclipIcon className="size-5 flex-none" />
        <span className="truncate">{attachmentLabel}</span>
      </div>
    )
  }

  switch (attachment.fileType) {
    case "image": {
      if (!(attachment.width && attachment.height)) {
        return (
          <Link href={attachmentUrl} target="_blank">
            <div
              className="relative max-w-80 overflow-hidden rounded-xl"
              style={{ aspectRatio: "4/3" }}
            >
              <Image
                alt={attachmentLabel}
                className="object-contain"
                fill
                src={attachmentUrl}
              />
            </div>
          </Link>
        )
      }
      return (
        <Link href={attachmentUrl} target="_blank">
          <Image
            alt={attachmentLabel}
            className="max-w-80 rounded-xl"
            height={attachment.height}
            src={attachmentUrl}
            width={attachment.width}
          />
        </Link>
      )
    }
    case "video":
      return (
        <video controls height="240" preload="none" width="320">
          <track default kind="captions" />
          <source src={attachmentUrl} type={attachment.mimeType} />
        </video>
      )
    case "audio":
      return (
        <audio controls preload="none">
          <track default kind="captions" />
          <source src={attachmentUrl} type={attachment.mimeType} />
        </audio>
      )
    default:
      return (
        <div className="flex items-center gap-2 overflow-hidden rounded-xl bg-secondary p-3 text-sm">
          <PaperclipIcon className="size-5 flex-none" />
          <Link className="truncate" href={attachmentUrl}>
            {attachmentUrl}
          </Link>
        </div>
      )
  }
}

const getStoryReplyEntity = (
  contentAttributes: MessageResourceWithRelations["contentAttributes"],
): MessageStoryReplyEntity | undefined => {
  if (
    !contentAttributes ||
    typeof contentAttributes !== "object" ||
    (contentAttributes as { type?: unknown }).type !== "story_reply"
  ) {
    return
  }

  return contentAttributes as MessageStoryReplyEntity
}

const StoryReplyContext = (props: {
  story: MessageStoryReplyEntity["story"]
}) => {
  const { story } = props
  const t = useTranslations("messages")

  return (
    <div className="flex items-center gap-2 rounded-lg border bg-secondary/50 px-2 py-1.5 text-muted-foreground text-xs">
      {story.url ? (
        <Image
          alt={t("repliedToStory")}
          className="size-8 rounded-md object-cover"
          height={32}
          src={story.url}
          width={32}
        />
      ) : (
        <span className="flex size-8 flex-none items-center justify-center rounded-md bg-secondary">
          <ImageIcon className="size-4" />
        </span>
      )}
      <span>{t("repliedToStory")}</span>
    </div>
  )
}

const RenderContentAttributes = (props: MessageItemProps) => {
  const { message, onPostback, selectedButtonLabel } = props
  const contentAttributes = message.contentAttributes as
    | MessageTemplateEntity
    | undefined

  if (!contentAttributes) {
    return null
  }

  switch (contentAttributes.type) {
    case "template":
      return (
        <div className="mt-1 flex flex-col gap-1">
          {contentAttributes.payload.templateType === "button" &&
            contentAttributes.payload.buttons.map((button) => {
              if (button.buttonType === "url") {
                return (
                  <Link
                    className={buttonVariants({
                      size: "sm",
                      variant: "secondary",
                    })}
                    href={button.url}
                    key={button.id}
                    target="_blank"
                  >
                    <ExternalLinkIcon />
                    {button.label}
                  </Link>
                )
              }
              return (
                <Button
                  className={cn(
                    "min-w-60 bg-secondary text-secondary-foreground disabled:bg-muted disabled:text-muted-foreground dark:bg-secondary dark:text-secondary-foreground dark:disabled:bg-muted dark:disabled:text-muted-foreground",
                    selectedButtonLabel === button.label &&
                      "border-primary bg-primary text-primary-foreground shadow-sm disabled:bg-primary disabled:text-primary-foreground",
                  )}
                  disabled={!onPostback}
                  key={button.id}
                  onClick={() => {
                    onPostback?.(button)
                  }}
                  size="sm"
                  variant="outline"
                >
                  {selectedButtonLabel === button.label && (
                    <CheckIcon aria-hidden="true" className="size-4" />
                  )}
                  {button.label}
                </Button>
              )
            })}
          {contentAttributes.payload.templateType === "carousel" && (
            <Carousel
              opts={{
                align: "start",
              }}
            >
              <CarouselContent className="ms-0">
                {contentAttributes.payload.cards.map((card, _) => (
                  <CarouselItem className="w-32 ps-0" key={card.id}>
                    <div className="p-1">
                      <Card className="py-0">
                        <CardContent className="flex flex-col items-center justify-center overflow-hidden p-0">
                          <div className="flex w-full flex-1 flex-col gap-1">
                            {"imageUrl" in card && card.imageUrl && (
                              <Image
                                alt={card.title || "Attachment"}
                                className="max-h-64 w-full object-contain"
                                height={100}
                                src={card.imageUrl}
                                width={100}
                              />
                            )}
                            <span className="truncate px-2 font-semibold">
                              {card.title}
                            </span>
                            {"subtitle" in card && card.subtitle && (
                              <span className="truncate px-2 text-muted-foreground text-sm">
                                {card.subtitle}
                              </span>
                            )}
                          </div>
                          {"buttons" in card &&
                            card.buttons &&
                            card.buttons.map((button) => (
                              <Button
                                className="w-full"
                                key={button.id}
                                size="sm"
                                variant="secondary"
                              >
                                {button.label}
                              </Button>
                            ))}
                        </CardContent>
                      </Card>
                    </div>
                  </CarouselItem>
                ))}
              </CarouselContent>
              <CarouselPrevious className="-start-2" />
              <CarouselNext className="-end-2" />
            </Carousel>
          )}
        </div>
      )
    default:
      return null
  }
}
