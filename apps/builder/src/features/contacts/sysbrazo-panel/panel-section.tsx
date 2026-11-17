"use client"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chatbotx.io/ui/components/ui/collapsible"
import { ChevronDownIcon } from "lucide-react"
import { type ReactNode, useState } from "react"

/**
 * Sección del panel de Sysbrazo.
 *
 * Una sola gramática visual para todas las secciones del rail (mockup CRM):
 * fila de cabecera `px-4 py-3` con título 13.5px semibold, acciones opcionales
 * a la derecha y chevron que rota al abrir. El contenido se separa con
 * `px-4 pb-3.5`, nunca con cards flotantes por bloque.
 *
 * El título y el chevron son dos triggers del mismo `Collapsible`, así toda la
 * cabecera abre y cierra sin anidar botones dentro de botones.
 */
type PanelSectionProps = {
  title: ReactNode
  actions?: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  /** Controlled mode: pasa `open` y `onOpenChange` juntos. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
  contentClassName?: string
}

export const PanelSection = ({
  title,
  actions,
  children,
  defaultOpen = false,
  open,
  onOpenChange,
  className,
  contentClassName,
}: PanelSectionProps) => {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const isControlled = open !== undefined
  const isOpen = isControlled ? open : uncontrolledOpen

  const handleOpenChange = (next: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(next)
    }
    onOpenChange?.(next)
  }

  return (
    <Collapsible
      className={`border-border border-b ${className ?? ""}`}
      onOpenChange={handleOpenChange}
      open={isOpen}
    >
      <div className="flex items-center gap-2.5 px-4 py-3.5 transition-colors hover:bg-muted/40">
        <CollapsibleTrigger className="min-w-0 flex-1 truncate text-start font-semibold text-[15.5px] text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {title}
        </CollapsibleTrigger>
        {actions ? (
          <div className="flex shrink-0 items-center gap-2.5">{actions}</div>
        ) : null}
        <CollapsibleTrigger
          aria-label={typeof title === "string" ? title : undefined}
          className="shrink-0 rounded text-muted-foreground transition-colors hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={`size-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <div className={`px-4 pb-4 ${contentClassName ?? ""}`}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}
