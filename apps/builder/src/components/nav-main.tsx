"use client"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chatbotx.io/ui/components/ui/collapsible"
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@chatbotx.io/ui/components/ui/sidebar"
import { ChevronRight, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

type NavItem = {
  title: string
  url: string
  icon?: LucideIcon
  isActive?: boolean
  items?: NavItem[]
  crossZone?: boolean
  disabled?: boolean
  description?: string
  activePrefix?: string
}

function matchesPath(pathname: string, item: NavItem) {
  const prefix = item.activePrefix ?? item.url
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

function currentPage(pathname: string, item: NavItem) {
  if (!matchesPath(pathname, item)) {
    return
  }
  return pathname === item.url ? "page" : "location"
}

function NavGroup({
  item,
  pathname,
  disabledTooltip,
}: {
  item: NavItem
  pathname: string
  disabledTooltip?: string
}) {
  const { state, isMobile, setOpen } = useSidebar()
  const active = item.items?.some((child) => matchesPath(pathname, child))
  const [open, setGroupOpen] = useState(Boolean(active))
  const iconOnly = state === "collapsed" && !isMobile

  return (
    <Collapsible
      className="group/collapsible"
      onOpenChange={(nextOpen) => {
        if (iconOnly) {
          setOpen(true)
          setGroupOpen(true)
        } else {
          setGroupOpen(nextOpen)
        }
      }}
      open={open && !iconOnly}
      render={
        <SidebarMenuItem>
          <CollapsibleTrigger
            render={
              <SidebarMenuButton
                aria-label={item.title}
                className="h-9 group-data-[collapsible=icon]:size-9!"
                isActive={active}
                tooltip={item.title}
              >
                {item.icon && <item.icon className="size-5 shrink-0" />}
                <span className="group-data-[collapsible=icon]:hidden">
                  {item.title}
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="ms-auto transition-transform group-data-[collapsible=icon]:hidden group-data-[state=open]/collapsible:rotate-90 rtl:rotate-180 rtl:group-data-[state=open]/collapsible:rotate-90"
                />
              </SidebarMenuButton>
            }
          />
          <CollapsibleContent>
            <SidebarMenuSub>
              {item.items?.map((child) => (
                <SidebarMenuSubItem key={child.url}>
                  <SidebarMenuSubButton
                    aria-current={currentPage(pathname, child)}
                    aria-disabled={child.disabled || undefined}
                    className="h-auto min-h-9 py-2 [&>span:last-child]:whitespace-normal"
                    isActive={matchesPath(pathname, child)}
                    render={
                      child.disabled ? (
                        <span title={disabledTooltip} />
                      ) : (
                        <Link href={child.url} />
                      )
                    }
                  >
                    <span className="flex min-w-0 flex-col gap-1 whitespace-normal">
                      <span>{child.title}</span>
                      {child.description && (
                        <span className="text-muted-foreground text-xs">
                          {child.description}
                        </span>
                      )}
                    </span>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      }
    />
  )
}

function NavItemContent({
  item,
  className,
  isDisabled,
  isCrossZone,
  compactIconSidebar,
}: {
  item: NavItem
  className: string
  isDisabled: boolean
  isCrossZone: boolean
  compactIconSidebar: boolean
}) {
  const label = (
    <>
      {item.icon && <item.icon className="size-5 shrink-0" />}
      <span
        className={
          compactIconSidebar
            ? "group-data-[collapsible=icon]:hidden"
            : undefined
        }
      >
        {item.title}
      </span>
    </>
  )

  if (isDisabled) {
    return <span className={className}>{label}</span>
  }

  if (isCrossZone) {
    // Cross-zone: use <a> to force full navigation outside the Next router
    return (
      <a
        aria-label={compactIconSidebar ? item.title : undefined}
        className={className}
        href={item.url}
        rel="noopener noreferrer"
        target="_blank"
      >
        {label}
      </a>
    )
  }

  return (
    <Link
      aria-label={compactIconSidebar ? item.title : undefined}
      className={className}
      href={item.url}
    >
      {label}
    </Link>
  )
}

export function NavMain({
  items,
  label,
  crossZone = false,
  disabledTooltip,
  compactIconSidebar = false,
}: {
  items: NavItem[]
  label?: string
  crossZone?: boolean
  disabledTooltip?: string
  compactIconSidebar?: boolean
}) {
  const pathname = usePathname()

  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarMenu
        className={
          compactIconSidebar
            ? "group-data-[collapsible=icon]:items-center"
            : undefined
        }
      >
        {items.map((item) => {
          if (item.items?.length) {
            return (
              <NavGroup
                disabledTooltip={disabledTooltip}
                item={item}
                key={`${item.title}-${pathname}`}
                pathname={pathname}
              />
            )
          }
          const isActive = pathname.startsWith(item.url) || item.isActive
          const linkClass = `flex w-full items-center gap-2 p-2 ${compactIconSidebar ? "group-data-[collapsible=icon]:h-full group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0" : ""} ${isActive ? "dark:text-gray-50" : "dark:text-gray-400"}`
          const isDisabled = Boolean(item.disabled)
          return (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton
                aria-disabled={isDisabled}
                className={
                  compactIconSidebar
                    ? "h-9 cursor-pointer p-0 group-data-[collapsible=icon]:size-9!"
                    : "h-9 cursor-pointer p-0"
                }
                isActive={isActive}
                tooltip={isDisabled ? disabledTooltip : item.title}
              >
                <NavItemContent
                  className={linkClass}
                  compactIconSidebar={compactIconSidebar}
                  isCrossZone={crossZone || Boolean(item.crossZone)}
                  isDisabled={isDisabled}
                  item={item}
                />
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
