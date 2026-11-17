"use client"

import { InputField } from "@chatbotx.io/ui/components/form/input-field"
import { SelectField } from "@chatbotx.io/ui/components/form/select-field"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Form } from "@chatbotx.io/ui/components/ui/form"
import { Input } from "@chatbotx.io/ui/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import { Textarea } from "@chatbotx.io/ui/components/ui/textarea"
import { DirectUploadButton } from "@chatbotx.io/ui/components/uploader/direct-upload-button"
import { cn } from "@chatbotx.io/ui/lib/utils"
import { zodResolver } from "@hookform/resolvers/zod"
import { useHookFormAction } from "@next-safe-action/adapter-react-hook-form/hooks"
import Emoji, { gitHubEmojis } from "@tiptap/extension-emoji"
import Placeholder from "@tiptap/extension-placeholder"
import { EditorContent, useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import EmojiPicker, { type EmojiClickData } from "emoji-picker-react"
import ky from "ky"
import {
  Bold,
  Code,
  Image,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2Icon,
  Quote,
  Redo2,
  Smile,
  Strikethrough,
  Undo2,
  X,
} from "lucide-react"
import ImageNext from "next/image"
import { useLocale, useTranslations } from "next-intl"
import { type ComponentProps, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { isEnterprise } from "@/env"
import { createSavedReplyAction } from "./actions/create-saved-reply.action"
import { editSavedReplyAction } from "./actions/edit-saved-reply.action"
import { savedReplyContentRequest } from "./schema/mutation"
import { type SavedReplyResource, withSlashPrefix } from "./schema/resource"
import "@/components/tiptap/tiptap-editor.css"

const MAX_TEXT_LENGTH = 4096
const MAX_SECOND_TEXT_LENGTH = 1024
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const LEADING_SLASHES_RE = /^\/+/
const WHITESPACE_RE = /\s/
type EmojiPickerData = NonNullable<
  ComponentProps<typeof EmojiPicker>["emojiData"]
>
const normalizeShortcut = (value: string) =>
  value.trim().replace(LEADING_SLASHES_RE, "").toLowerCase()
type EditorContentValue = NonNullable<
  Parameters<typeof useEditor>[0]["content"]
>
const asEditorDocument = (
  value: SavedReplyResource["textDocument"],
): Record<string, unknown> | null =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  value.type === "doc"
    ? (value as Record<string, unknown>)
    : null
const editorContent = (value: SavedReplyResource["textDocument"]) =>
  asEditorDocument(value) as EditorContentValue | null

const plainTextToParagraphHtml = (text: string): string =>
  text
    .split("\n")
    .map(
      (line) =>
        `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
    )
    .join("")

type QuickReplyEditorProps = {
  workspaceId: string
  savedReplies: SavedReplyResource[]
  editing?: SavedReplyResource
  onCancel: () => void
  onSaved: (item: SavedReplyResource) => void
}

type ToolbarButton = {
  key: string
  label: string
  icon: typeof Bold
  isActive?: () => boolean
  disabled?: boolean
  onClick: () => void
}

const QuickReplyEditor = ({
  workspaceId,
  savedReplies,
  editing,
  onCancel,
  onSaved,
}: QuickReplyEditorProps) => {
  const t = useTranslations()
  const locale = useLocale()
  const [emojiData, setEmojiData] = useState<EmojiPickerData>()

  const [imageUrl, setImageUrl] = useState<string | null>(
    editing?.imageUrl ?? null,
  )
  const [imageError, setImageError] = useState<string | null>(null)
  const [isUploadingImage, setIsUploadingImage] = useState(false)
  const [isOpenEmoji, setIsOpenEmoji] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState("")
  const [serverShortcutConflict, setServerShortcutConflict] = useState<
    string | null
  >(null)
  const [inboxTeams, setInboxTeams] = useState<{ id: string; name: string }[]>(
    [],
  )
  const imageUploadRef = useRef<HTMLButtonElement | null>(null)
  const localImageUrlRef = useRef<string | null>(null)
  const isUploadingImageRef = useRef(false)

  const createBoundAction = createSavedReplyAction.bind(null, workspaceId)
  const boundAction = (editing
    ? editSavedReplyAction.bind(null, workspaceId, editing.id)
    : createBoundAction) as unknown as typeof createBoundAction

  const {
    form,
    handleSubmitWithAction,
    resetFormAndAction: resetForm,
  } = useHookFormAction(boundAction, zodResolver(savedReplyContentRequest), {
    actionProps: {
      onSuccess: ({ data }) => {
        if (data) {
          onSaved({
            ...(editing ?? ({} as SavedReplyResource)),
            ...data,
            imageUrl: data.imageUrl,
          } as SavedReplyResource)
        }
        toast.success(t("quickReplies.savedToast"))
        resetForm()
        onCancel()
      },
      onError: ({ error }) => {
        if (error.serverError) {
          if (error.serverError.startsWith("Shortcut is already")) {
            setServerShortcutConflict(
              normalizeShortcut(form.getValues("shortcut") ?? ""),
            )
            toast.error(t("quickReplies.shortcutUnavailable"))
          } else {
            toast.error(error.serverError)
          }
        }
      },
    },
    formProps: {
      mode: "onChange",
      defaultValues: {
        name: editing?.name ?? "",
        shortcut: editing?.shortcut ?? "",
        scope: editing?.scope === "team" ? "team" : "mine",
        inboxTeamId:
          editing?.scope === "team" ? (editing.inboxTeamId ?? null) : null,
        text: editing?.text ?? "",
        textDocument: asEditorDocument(editing?.textDocument ?? null),
        imageFileId: undefined,
        removeImage: false,
        secondText: editing?.secondText ?? "",
      },
    },
    errorMapProps: {},
  })

  const text = form.watch("text") ?? ""
  const secondText = form.watch("secondText") ?? ""
  const name = form.watch("name") ?? ""
  const shortcut = form.watch("shortcut") ?? ""
  const scope = form.watch("scope") ?? "mine"
  const inboxTeamId = form.watch("inboxTeamId")
  const teamAvailable = isEnterprise() && inboxTeams.length > 0

  // Team replies need the workspace's inbox teams; load them once.
  useEffect(() => {
    if (!isEnterprise()) {
      return
    }
    ky.get<{ data: { id: string; name: string }[] }>(
      `/api/workspaces/${workspaceId}/inbox-teams`,
    )
      .json()
      .then((response) => {
        const teams = response.data ?? []
        setInboxTeams(teams)
        const selected = form.getValues("inboxTeamId")
        if (selected && !teams.some((team) => team.id === selected)) {
          form.setValue("inboxTeamId", null)
        }
      })
      .catch(() => setInboxTeams([]))
  }, [workspaceId, form])

  useEffect(() => {
    if (!(locale.startsWith("es") || locale.startsWith("pt"))) {
      setEmojiData(undefined)
      return
    }

    let isCurrentLocale = true
    const loadEmojiData = locale.startsWith("es")
      ? import("emoji-picker-react/data/emojis-es")
      : import("emoji-picker-react/data/emojis-pt")

    setEmojiData(undefined)
    loadEmojiData
      .then(({ default: data }) => {
        if (isCurrentLocale) {
          setEmojiData(data as EmojiPickerData)
        }
      })
      .catch(() => {
        if (isCurrentLocale) {
          setEmojiData(undefined)
        }
      })

    return () => {
      isCurrentLocale = false
    }
  }, [locale])

  // Switching back to a personal reply drops the selected team.
  useEffect(() => {
    if (scope === "mine") {
      form.setValue("inboxTeamId", null)
    }
  }, [scope, form])

  const normalizedShortcut = normalizeShortcut(shortcut)
  const duplicateReply = normalizedShortcut
    ? savedReplies.find(
        (reply) =>
          reply.id !== editing?.id &&
          normalizeShortcut(reply.shortcut ?? "") === normalizedShortcut,
      )
    : undefined
  const shortcutInvalid =
    Boolean(duplicateReply) ||
    (Boolean(serverShortcutConflict) &&
      serverShortcutConflict === normalizedShortcut) ||
    WHITESPACE_RE.test(shortcut) ||
    shortcut.length > 100

  const hasImage = Boolean(imageUrl)

  useEffect(
    () => () => {
      if (localImageUrlRef.current) {
        URL.revokeObjectURL(localImageUrlRef.current)
      }
    },
    [],
  )

  const setLocalImagePreview = (file: File) => {
    if (localImageUrlRef.current) {
      URL.revokeObjectURL(localImageUrlRef.current)
    }
    const previewUrl = URL.createObjectURL(file)
    localImageUrlRef.current = previewUrl
    setImageUrl(previewUrl)
  }

  const onEmojiClick = (emojiObject: EmojiClickData) => {
    tiptapEditor?.commands.insertContent(emojiObject.emoji)
    setIsOpenEmoji(false)
  }

  const tiptapEditor = useEditor({
    extensions: [
      StarterKit,
      Emoji.configure({
        emojis: gitHubEmojis,
        enableEmoticons: true,
      }),
      Placeholder.configure({
        placeholder: t("quickReplies.firstTextPlaceholder"),
      }),
    ],
    content:
      editorContent(editing?.textDocument ?? null) ??
      (editing ? plainTextToParagraphHtml(editing.text) : ""),
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor }) => {
      form.setValue("text", editor.getText({ blockSeparator: "\n" }), {
        shouldValidate: true,
      })
      form.setValue("textDocument", editor.getJSON(), { shouldValidate: true })
    },
  })

  // Keep the editor in sync when the target reply changes (reopening the row).
  useEffect(() => {
    if (
      tiptapEditor &&
      editing &&
      tiptapEditor.getText({ blockSeparator: "\n" }) !== editing.text
    ) {
      tiptapEditor.commands.setContent(
        editorContent(editing.textDocument) ??
          plainTextToParagraphHtml(editing.text),
      )
    }
  }, [tiptapEditor, editing?.id, editing?.text, editing])

  const applyLink = () => {
    if (!tiptapEditor) {
      return
    }
    const url = linkUrl.trim()
    if (url === "") {
      tiptapEditor.chain().focus().extendMarkRange("link").unsetLink().run()
    } else {
      tiptapEditor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: url })
        .run()
    }
    setLinkOpen(false)
  }

  const toolbarButtons: ToolbarButton[] = [
    {
      key: "undo",
      label: t("quickReplies.toolbar.undo"),
      icon: Undo2,
      disabled: !(tiptapEditor?.can().undo() ?? false),
      onClick: () => tiptapEditor?.chain().focus().undo().run(),
    },
    {
      key: "redo",
      label: t("quickReplies.toolbar.redo"),
      icon: Redo2,
      disabled: !(tiptapEditor?.can().redo() ?? false),
      onClick: () => tiptapEditor?.chain().focus().redo().run(),
    },
    {
      key: "bold",
      label: t("quickReplies.toolbar.bold"),
      icon: Bold,
      isActive: () => tiptapEditor?.isActive("bold") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleBold().run(),
    },
    {
      key: "italic",
      label: t("quickReplies.toolbar.italic"),
      icon: Italic,
      isActive: () => tiptapEditor?.isActive("italic") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleItalic().run(),
    },
    {
      key: "strike",
      label: t("quickReplies.toolbar.strike"),
      icon: Strikethrough,
      isActive: () => tiptapEditor?.isActive("strike") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleStrike().run(),
    },
    {
      key: "code",
      label: t("quickReplies.toolbar.code"),
      icon: Code,
      isActive: () => tiptapEditor?.isActive("code") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleCode().run(),
    },
    {
      key: "bulletList",
      label: t("quickReplies.toolbar.bulletList"),
      icon: List,
      isActive: () => tiptapEditor?.isActive("bulletList") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleBulletList().run(),
    },
    {
      key: "orderedList",
      label: t("quickReplies.toolbar.orderedList"),
      icon: ListOrdered,
      isActive: () => tiptapEditor?.isActive("orderedList") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleOrderedList().run(),
    },
    {
      key: "blockquote",
      label: t("quickReplies.toolbar.blockquote"),
      icon: Quote,
      isActive: () => tiptapEditor?.isActive("blockquote") ?? false,
      onClick: () => tiptapEditor?.chain().focus().toggleBlockquote().run(),
    },
  ]

  const textTooLong = text.length > MAX_TEXT_LENGTH
  const secondTextTooLong = secondText.length > MAX_SECOND_TEXT_LENGTH

  const saveErrorVisible =
    textTooLong || secondTextTooLong || Boolean(imageError)
  const canSave =
    !(saveErrorVisible || shortcutInvalid || isUploadingImage) &&
    name.trim().length > 0 &&
    name.trim().length <= 200 &&
    text.trim().length > 0 &&
    (scope !== "team" || Boolean(inboxTeamId)) &&
    !form.formState.errors.inboxTeamId &&
    !form.formState.isSubmitting

  return (
    <Form {...form}>
      <form
        className="space-y-4 border-border border-b border-s-2 border-s-primary bg-primary/5 px-4 py-5 sm:px-6"
        onSubmit={(event) => {
          event.preventDefault()
          if (!canSave || isUploadingImageRef.current) {
            return
          }
          form.setValue("shortcut", normalizeShortcut(shortcut))
          form.setValue("textDocument", tiptapEditor?.getJSON() ?? null)
          handleSubmitWithAction(event)
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <InputField label={t("fields.name.label")} name="name" required />
          <div className="space-y-1">
            <label
              className="font-medium text-sm"
              htmlFor="quick-reply-shortcut"
            >
              {t("quickReplies.shortcutColumn")}
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="absolute inset-s-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                /
              </span>
              <Input
                aria-invalid={shortcutInvalid}
                className={cn(
                  "w-full ps-7",
                  shortcutInvalid && "border-destructive",
                )}
                id="quick-reply-shortcut"
                onChange={(event) =>
                  form.setValue(
                    "shortcut",
                    event.target.value.replace(LEADING_SLASHES_RE, ""),
                    {
                      shouldValidate: true,
                    },
                  )
                }
                placeholder={t("quickReplies.shortcutPlaceholder")}
                value={shortcut.replace(LEADING_SLASHES_RE, "")}
              />
            </div>
            {duplicateReply ? (
              <p className="text-destructive text-xs" role="alert">
                {t("quickReplies.duplicateShortcut", {
                  name:
                    duplicateReply.name?.trim() ||
                    withSlashPrefix(duplicateReply.shortcut) ||
                    duplicateReply.text.slice(0, 40),
                })}
              </p>
            ) : null}
            {!duplicateReply &&
            serverShortcutConflict === normalizedShortcut ? (
              <p className="text-destructive text-xs" role="alert">
                {t("quickReplies.shortcutUnavailable")}
              </p>
            ) : null}
            {shortcutInvalid && !duplicateReply ? (
              <p className="text-destructive text-xs">
                {t("quickReplies.fixShortcut")}
              </p>
            ) : null}
          </div>
          <SelectField
            label={t("quickReplies.scopeColumn")}
            name="scope"
            options={[
              { label: t("quickReplies.mine"), value: "mine" },
              ...(teamAvailable || scope === "team"
                ? [{ label: t("quickReplies.team"), value: "team" }]
                : []),
            ]}
            required
          />
        </div>
        {isEnterprise() ? null : (
          <p className="text-muted-foreground text-xs">
            {t("quickReplies.teamUnavailable")}
          </p>
        )}
        {isEnterprise() && !teamAvailable ? (
          <p className="text-muted-foreground text-xs">
            {t("quickReplies.noInboxTeams")}
          </p>
        ) : null}
        {scope === "team" && teamAvailable ? (
          <SelectField
            label={t("fields.inboxTeam.label")}
            name="inboxTeamId"
            options={inboxTeams.map((team) => ({
              label: team.name,
              value: team.id,
            }))}
            required
          />
        ) : null}
        <label
          className="block font-medium text-sm"
          htmlFor="quick-reply-message"
        >
          {t("quickReplies.messageRequired")}
        </label>

        <div
          className="min-h-40 resize overflow-auto rounded-lg border border-input bg-background"
          id="quick-reply-message"
        >
          <div
            aria-controls="quick-reply-editor-content"
            aria-label={t("quickReplies.editorToolbarLabel")}
            className="flex flex-wrap items-center gap-1 border-b bg-background px-2 py-1.5"
            role="toolbar"
          >
            {toolbarButtons.map((button) => (
              <Button
                aria-disabled={button.disabled || undefined}
                aria-label={button.label}
                aria-pressed={button.isActive?.()}
                className={cn(
                  "size-8 p-0",
                  button.isActive?.() && "bg-accent text-accent-foreground",
                  button.disabled &&
                    "cursor-not-allowed bg-muted text-muted-foreground opacity-100 hover:bg-muted hover:text-muted-foreground",
                )}
                key={button.key}
                onClick={(event) => {
                  event.preventDefault()
                  if (button.disabled) {
                    return
                  }
                  button.onClick()
                }}
                size="icon"
                title={button.label}
                type="button"
                variant="ghost"
              >
                <button.icon className="size-4" />
              </Button>
            ))}

            <Popover
              onOpenChange={(open) => {
                if (open) {
                  const currentHref = tiptapEditor?.getAttributes("link")
                    .href as string | undefined
                  setLinkUrl(currentHref ?? "")
                }
                setLinkOpen(open)
              }}
              open={linkOpen}
            >
              <PopoverTrigger
                render={
                  <Button
                    aria-label={t("quickReplies.toolbar.link")}
                    className={cn(
                      "size-8 p-0",
                      tiptapEditor?.isActive("link") &&
                        "bg-accent text-accent-foreground",
                    )}
                    size="icon"
                    title={t("quickReplies.toolbar.link")}
                    type="button"
                    variant="ghost"
                  >
                    <Link2 className="size-4" />
                  </Button>
                }
              />
              <PopoverContent align="start" className="w-72 space-y-2 p-2">
                <Input
                  onChange={(event) => setLinkUrl(event.target.value)}
                  placeholder={t("quickReplies.linkPlaceholder")}
                  value={linkUrl}
                />
                <div className="flex justify-end gap-1">
                  <Button
                    onClick={() => setLinkOpen(false)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t("actions.cancel")}
                  </Button>
                  <Button onClick={applyLink} size="sm" type="button">
                    {t("actions.save")}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            <Button
              aria-label={t("quickReplies.toolbar.image")}
              className="size-8 p-0"
              disabled={hasImage || isUploadingImage}
              onClick={(event) => {
                event.preventDefault()
                imageUploadRef.current?.click()
              }}
              size="icon"
              title={t("quickReplies.toolbar.image")}
              type="button"
              variant="ghost"
            >
              <Image className="size-4" />
            </Button>

            <Popover onOpenChange={setIsOpenEmoji} open={isOpenEmoji}>
              <PopoverTrigger
                render={
                  <Button
                    aria-label={t("quickReplies.toolbar.emoji")}
                    className="size-8 p-0"
                    size="icon"
                    title={t("quickReplies.toolbar.emoji")}
                    type="button"
                    variant="ghost"
                  >
                    <Smile className="size-4" />
                  </Button>
                }
              />
              <PopoverContent align="start" className="w-auto p-0">
                <EmojiPicker
                  emojiData={emojiData}
                  labels={{
                    searchPlaceholder: t(
                      "quickReplies.emojiPicker.searchPlaceholder",
                    ),
                    searchLabel: t("quickReplies.emojiPicker.searchLabel"),
                    searchClear: t("quickReplies.emojiPicker.searchClear"),
                    searchResultsNone: t(
                      "quickReplies.emojiPicker.searchResultsNone",
                    ),
                    searchResultsOne: t(
                      "quickReplies.emojiPicker.searchResultsOne",
                    ),
                    searchResultsMany: t(
                      "quickReplies.emojiPicker.searchResultsMany",
                    ),
                    categoryNavigation: t(
                      "quickReplies.emojiPicker.categoryNavigation",
                    ),
                    reactions: t("quickReplies.emojiPicker.reactions"),
                    expandReactions: t(
                      "quickReplies.emojiPicker.expandReactions",
                    ),
                    loading: t("quickReplies.emojiPicker.loading"),
                    loadingError: t("quickReplies.emojiPicker.loadingError"),
                    retryLoading: t("quickReplies.emojiPicker.retryLoading"),
                    skinToneNeutral: t(
                      "quickReplies.emojiPicker.skinToneNeutral",
                    ),
                    skinToneLight: t("quickReplies.emojiPicker.skinToneLight"),
                    skinToneMediumLight: t(
                      "quickReplies.emojiPicker.skinToneMediumLight",
                    ),
                    skinToneMedium: t(
                      "quickReplies.emojiPicker.skinToneMedium",
                    ),
                    skinToneMediumDark: t(
                      "quickReplies.emojiPicker.skinToneMediumDark",
                    ),
                    skinToneDark: t("quickReplies.emojiPicker.skinToneDark"),
                  }}
                  onEmojiClick={onEmojiClick}
                  previewConfig={{
                    defaultCaption: t("quickReplies.toolbar.emoji"),
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>
          <EditorContent
            className="prose-sm min-h-20 max-w-none px-3 pt-3 [&_.tiptap]:outline-none"
            editor={tiptapEditor}
            id="quick-reply-editor-content"
          />
          <div
            className={cn(
              "flex justify-end px-3 pb-2 text-xs",
              textTooLong ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {text.length} / {MAX_TEXT_LENGTH}
          </div>
          {hasImage && imageUrl ? (
            <div className="relative mx-3 mt-3 w-fit max-w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border bg-muted/20">
              <ImageNext
                alt={t("quickReplies.attachedImage")}
                className="max-h-48 w-auto object-contain"
                height={192}
                src={imageUrl}
                unoptimized
                width={320}
              />
              <Button
                aria-label={t("quickReplies.removeImage")}
                className="absolute end-2 top-2 bg-background/90"
                disabled={isUploadingImage}
                onClick={(event) => {
                  event.preventDefault()
                  form.setValue("removeImage", true)
                  form.setValue("imageFileId", null)
                  setImageUrl(null)
                  if (localImageUrlRef.current) {
                    URL.revokeObjectURL(localImageUrlRef.current)
                    localImageUrlRef.current = null
                  }
                  form.setValue("secondText", "")
                  setImageError(null)
                }}
                size="icon"
                type="button"
                variant="ghost"
              >
                <X />
              </Button>
            </div>
          ) : null}
          {hasImage ? (
            <div className="space-y-1 px-3 pt-2 pb-2">
              <Textarea
                className="w-full"
                onChange={(event) =>
                  form.setValue("secondText", event.target.value, {
                    shouldValidate: true,
                  })
                }
                placeholder={t("quickReplies.secondTextPlaceholder")}
                value={secondText}
              />
              <div
                className={cn(
                  "flex justify-end text-xs",
                  secondTextTooLong
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {secondText.length} / {MAX_SECOND_TEXT_LENGTH}
              </div>
            </div>
          ) : null}
        </div>

        <DirectUploadButton
          accept="image/jpeg,image/png"
          className="hidden"
          label={t("actions.uploadFile")}
          maxSize={MAX_IMAGE_BYTES}
          multiple={false}
          onFileAccept={(file) => {
            isUploadingImageRef.current = true
            setIsUploadingImage(true)
            setImageError(null)
            setLocalImagePreview(file)
          }}
          onFileReject={(_file, message) => {
            setImageError(
              message === "File too large"
                ? t("quickReplies.imageTooLarge")
                : t("quickReplies.imageTypeInvalid"),
            )
          }}
          onUploadError={() => {
            isUploadingImageRef.current = false
            setIsUploadingImage(false)
            setImageUrl(null)
            if (localImageUrlRef.current) {
              URL.revokeObjectURL(localImageUrlRef.current)
              localImageUrlRef.current = null
            }
            setImageError(t("quickReplies.imageUploadFailed"))
          }}
          onUploadSuccess={(_filePath, file, _publicUrl, meta) => {
            isUploadingImageRef.current = false
            setIsUploadingImage(false)
            if (!["image/jpeg", "image/png"].includes(file.type)) {
              setImageError(t("quickReplies.imageTypeInvalid"))
              return
            }
            if (file.size > MAX_IMAGE_BYTES) {
              setImageError(t("quickReplies.imageTooLarge"))
              return
            }
            form.setValue("imageFileId", meta.fileId, {
              shouldValidate: true,
            })
            form.setValue("removeImage", false)
            setImageError(null)
          }}
          triggerRef={imageUploadRef}
          uploadPath={`public/space/${workspaceId}/saved-replies`}
          workspaceId={workspaceId}
        />
        {imageError ? (
          <p className="text-destructive text-xs" role="alert">
            {imageError}
          </p>
        ) : null}

        {saveErrorVisible ? (
          <p className="text-destructive text-xs dark:text-destructive">
            {t("quickReplies.saveError")}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="text-muted-foreground text-xs">
            {shortcutInvalid ? t("quickReplies.fixShortcut") : null}
          </p>
          <div className="flex items-center gap-2">
            <Button onClick={onCancel} type="button" variant="outline">
              {t("actions.cancel")}
            </Button>
            <Button disabled={!canSave} type="submit">
              {form.formState.isSubmitting ? (
                <Loader2Icon className="animate-spin" />
              ) : null}
              {t("actions.save")}
            </Button>
          </div>
        </div>
      </form>
    </Form>
  )
}

export { QuickReplyEditor }
