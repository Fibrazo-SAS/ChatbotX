import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { type Resolver, useForm, useFormContext } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { QuickReplyEditor } from "../src/features/saved-replies/quick-reply-editor"

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }))

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}))
vi.mock("@/env", () => ({ isEnterprise: () => false }))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock(
  "../src/features/saved-replies/actions/create-saved-reply.action",
  () => ({ createSavedReplyAction: vi.fn() }),
)
vi.mock(
  "../src/features/saved-replies/actions/edit-saved-reply.action",
  () => ({
    editSavedReplyAction: vi.fn(),
  }),
)

vi.mock("@next-safe-action/adapter-react-hook-form/hooks", () => ({
  useHookFormAction: (
    _action: unknown,
    resolver: Resolver<Record<string, unknown>>,
    props: { formProps: { defaultValues: Record<string, unknown> } },
  ) => {
    const form = useForm({ ...props.formProps, resolver })
    return {
      form,
      handleSubmitWithAction: form.handleSubmit(submit),
      resetFormAndAction: form.reset,
    }
  },
}))

vi.mock("@chatbotx.io/ui/components/form/input-field", () => ({
  InputField: ({ name }: { name: string }) => {
    const form = useFormContext()
    return (
      <input
        aria-label={name}
        onChange={(event) => form.setValue(name, event.target.value)}
        value={form.watch(name) ?? ""}
      />
    )
  },
}))
vi.mock("@chatbotx.io/ui/components/form/select-field", () => ({
  SelectField: () => null,
}))
vi.mock("@chatbotx.io/ui/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ render }: { render: React.ReactNode }) => render,
  PopoverContent: () => null,
}))
vi.mock("@chatbotx.io/ui/components/uploader/direct-upload-button", () => ({
  DirectUploadButton: ({
    accept,
    maxSize,
    onFileReject,
  }: {
    accept: string
    maxSize: number
    onFileReject: (file: File, message: string) => void
  }) => (
    <div data-accept={accept} data-max-size={maxSize}>
      <button
        onClick={() =>
          onFileReject(
            new File(["image"], "image.gif", { type: "image/gif" }),
            "Invalid file type",
          )
        }
        type="button"
      >
        Reject type
      </button>
      <button
        onClick={() =>
          onFileReject(
            new File(["image"], "large.png", { type: "image/png" }),
            "File too large",
          )
        }
        type="button"
      >
        Reject size
      </button>
    </div>
  ),
}))

vi.mock("@tiptap/extension-emoji", () => ({
  default: { configure: vi.fn() },
  gitHubEmojis: [],
}))
vi.mock("@tiptap/extension-placeholder", () => ({
  default: { configure: vi.fn() },
}))
vi.mock("@tiptap/starter-kit", () => ({ default: {} }))
vi.mock("emoji-picker-react", () => ({ default: () => null }))
vi.mock("@tiptap/react", () => ({
  useEditor: ({
    onUpdate,
  }: {
    onUpdate: (value: { editor: unknown }) => void
  }) => {
    let text = ""
    const editor = {
      can: () => ({ undo: () => false, redo: () => false }),
      isActive: () => false,
      getText: () => text,
      getJSON: () => ({ type: "doc", content: [] }),
      update: (value: string) => {
        text = value
        onUpdate({ editor })
      },
    }
    return editor
  },
  EditorContent: ({
    editor,
  }: {
    editor: { update: (text: string) => void }
  }) => (
    <textarea
      aria-label="message"
      onChange={(event) => editor.update(event.target.value)}
    />
  ),
}))

describe("QuickReplyEditor image rejection", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    submit.mockClear()
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test.each([
    ["Reject type", "quickReplies.imageTypeInvalid"],
    ["Reject size", "quickReplies.imageTooLarge"],
  ])("shows an error for %s without attaching an image or blocking save", async (buttonText, errorKey) => {
    await act(() => {
      root.render(
        <QuickReplyEditor
          onCancel={vi.fn()}
          onSaved={vi.fn()}
          savedReplies={[]}
          workspaceId="1"
        />,
      )
    })

    const name = container.querySelector<HTMLInputElement>(
      'input[aria-label="name"]',
    )
    const message = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="message"]',
    )
    if (!(name && message)) {
      throw new Error("Missing editor fields")
    }
    await act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(name, "Welcome")
      name.dispatchEvent(new Event("input", { bubbles: true }))
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set?.call(message, "Hello there")
      message.dispatchEvent(new Event("input", { bubbles: true }))
    })

    const reject = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === buttonText,
    )
    if (!reject) {
      throw new Error(`Missing button: ${buttonText}`)
    }
    act(() => reject.click())

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      errorKey,
    )
    expect(
      container.querySelector('img[alt="quickReplies.attachedImage"]'),
    ).toBeNull()
    expect(
      container.querySelector(
        'textarea[placeholder="quickReplies.secondTextPlaceholder"]',
      ),
    ).toBeNull()
    expect(
      container.querySelector("[data-accept]")?.getAttribute("data-accept"),
    ).toBe("image/jpeg,image/png")
    expect(
      container.querySelector("[data-max-size]")?.getAttribute("data-max-size"),
    ).toBe(String(5 * 1024 * 1024))

    const save = container.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    )
    expect(save?.disabled).toBe(false)
    await act(async () => save?.click())
    expect(submit).toHaveBeenCalledOnce()
    expect(submit.mock.calls[0]?.[0]).toMatchObject({
      name: "Welcome",
      text: "Hello there",
      imageFileId: undefined,
      removeImage: false,
    })
  })
})
