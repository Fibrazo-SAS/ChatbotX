export function AssignedAgentBar({
  title,
  body,
}: {
  title: string
  body: string
}) {
  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="m-3 shrink-0 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-destructive"
    >
      <p className="font-semibold text-sm">{title}</p>
      <p className="mt-1 text-xs leading-relaxed">{body}</p>
    </div>
  )
}
