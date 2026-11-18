import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import LocalizedEmojiPicker from "../src/components/localized-emoji-picker"

const state = vi.hoisted(() => ({ locale: "es", props: vi.fn() }))

vi.mock("next-intl", () => ({
  useLocale: () => state.locale,
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}))

vi.mock("emoji-picker-react", () => ({
  Categories: {
    SUGGESTED: "suggested",
    CUSTOM: "custom",
    SMILEYS_PEOPLE: "smileys_people",
    ANIMALS_NATURE: "animals_nature",
    FOOD_DRINK: "food_drink",
    TRAVEL_PLACES: "travel_places",
    ACTIVITIES: "activities",
    OBJECTS: "objects",
    SYMBOLS: "symbols",
    FLAGS: "flags",
  },
  default: (props: unknown) => {
    state.props(props)
    return <div data-testid="picker" />
  },
}))
vi.mock("emoji-picker-react/data/emojis-es", () => ({
  default: { locale: "es" },
}))
vi.mock("emoji-picker-react/data/emojis-pt", () => ({
  default: { locale: "pt" },
}))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  state.locale = "es"
  state.props.mockClear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

test("uses translated labels and the Spanish emoji data", async () => {
  await act(() => {
    root.render(<LocalizedEmojiPicker onEmojiClick={vi.fn()} />)
    return Promise.resolve()
  })
  expect(state.props).toHaveBeenLastCalledWith(
    expect.objectContaining({
      emojiData: { locale: "es" },
      categories: expect.arrayContaining([
        {
          category: "smileys_people",
          name: "quickReplies.emojiPicker.categories.smileysPeople",
        },
      ]),
      labels: expect.objectContaining({
        searchPlaceholder: "quickReplies.emojiPicker.searchPlaceholder",
        searchLabel: "quickReplies.emojiPicker.searchLabel",
      }),
      previewConfig: expect.objectContaining({
        defaultCaption: "quickReplies.toolbar.emoji",
      }),
    }),
  )
})

test("retains English when the user selects English", async () => {
  state.locale = "en"
  await act(() => {
    root.render(<LocalizedEmojiPicker onEmojiClick={vi.fn()} />)
    return Promise.resolve()
  })
  expect(state.props).toHaveBeenLastCalledWith(
    expect.objectContaining({ emojiData: undefined }),
  )
})
