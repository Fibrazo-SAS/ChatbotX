/**
 * Renders the stored Tiptap document of a saved reply into a channel string.
 *
 * The editor saves a Tiptap JSON document in `textDocument` and a plain
 * rendering in `text`. Chat insertion uses the plain column, so without this
 * renderer every format applied in the editor is lost on delivery.
 *
 * WhatsApp reads its own markers in the message body, so formatting is mapped
 * there. Every other channel keeps the plain rendering it already received.
 */

export type SavedReplyFormatTarget = "whatsapp" | "plain"

type TiptapMark = {
  type?: string
  attrs?: { href?: string } | null
}

type TiptapNode = {
  type?: string
  text?: string
  marks?: TiptapMark[]
  attrs?: Record<string, unknown> | null
  content?: TiptapNode[]
}

/**
 * WhatsApp has no escape character for its markers, so a literal `*`, `_`, `~`
 * or backtick in the reply text would start a format run. Inserting a
 * zero-width space after the character keeps the visible text unchanged while
 * breaking the sequence.
 */
const MARKER_CHARS_RE = /([*_~`])/g
const ZERO_WIDTH_SPACE = "\u200B"
const BLOCK_CODE_RE = /```/

const escapeMarkers = (text: string): string =>
  text.replace(MARKER_CHARS_RE, `$1${ZERO_WIDTH_SPACE}`)

const asNode = (value: unknown): TiptapNode | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as TiptapNode)
    : null

const renderInlineText = (
  node: TiptapNode,
  target: SavedReplyFormatTarget,
): string => {
  const text = node.text ?? ""
  if (target === "plain" || !node.marks?.length) {
    return target === "plain" ? text : escapeMarkers(text)
  }

  let rendered = text
  for (const mark of node.marks) {
    switch (mark.type) {
      case "bold":
        rendered = `*${rendered}*`
        break
      case "italic":
        rendered = `_${rendered}_`
        break
      case "strike":
        rendered = `~${rendered}~`
        break
      case "code":
        // Backticks inside the run would close it early; drop the marker then.
        rendered = BLOCK_CODE_RE.test(text)
          ? escapeMarkers(text)
          : `\`\`\`${text}\`\`\``
        break
      case "link": {
        const href = mark.attrs?.href
        rendered = href ? `${rendered} (${href})` : rendered
        break
      }
      default:
        break
    }
  }
  return rendered
}

const renderInlineContent = (
  nodes: TiptapNode[] | undefined,
  target: SavedReplyFormatTarget,
): string =>
  (nodes ?? [])
    .map((node) => {
      if (node.type === "hardBreak") {
        return "\n"
      }
      if (node.content?.length) {
        return renderInlineContent(node.content, target)
      }
      return renderInlineText(node, target)
    })
    .join("")

const prefixLines = (text: string, prefix: string): string =>
  text
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n")

const renderList = (
  node: TiptapNode,
  target: SavedReplyFormatTarget,
  ordered: boolean,
): string => {
  const items = node.content ?? []
  return items
    .map((item, index) => {
      const content = renderBlocks(item.content, target).trim()
      const marker = ordered ? `${index + 1}. ` : "• "
      return prefixLines(content, marker)
    })
    .join("\n")
}

function renderBlock(node: TiptapNode, target: SavedReplyFormatTarget): string {
  switch (node.type) {
    case "paragraph":
      return renderInlineContent(node.content, target)
    case "heading": {
      const text = renderInlineContent(node.content, target)
      return target === "whatsapp" && text ? `*${text}*` : text
    }
    case "bulletList":
      return renderList(node, target, false)
    case "orderedList":
      return renderList(node, target, true)
    case "blockquote":
      return prefixLines(renderBlocks(node.content, target), "> ")
    case "codeBlock": {
      const code = renderInlineContent(node.content, target)
      return target === "whatsapp" && code ? `\`\`\`\n${code}\n\`\`\`` : code
    }
    case "horizontalRule":
      return "—"
    default:
      if (node.content?.length) {
        return renderBlocks(node.content, target)
      }
      return renderInlineContent([node], target)
  }
}

const renderBlocks = (
  nodes: TiptapNode[] | undefined,
  target: SavedReplyFormatTarget,
): string =>
  (nodes ?? [])
    .map((node) => renderBlock(node, target))
    .filter((block) => block.length > 0)
    .join("\n\n")
/**
 * Returns the reply text for the given target, or `null` when there is no
 * usable document (callers then keep the stored plain text).
 */
export const renderSavedReplyText = (
  document: unknown,
  target: SavedReplyFormatTarget,
): string | null => {
  const doc = asNode(document)
  if (!(doc && doc.type === "doc" && Array.isArray(doc.content))) {
    return null
  }

  const rendered =
    target === "plain"
      ? renderBlocks(doc.content, "plain")
      : renderBlocks(doc.content, "whatsapp")

  const trimmed = rendered.trim()
  return trimmed.length > 0 ? trimmed : null
}
