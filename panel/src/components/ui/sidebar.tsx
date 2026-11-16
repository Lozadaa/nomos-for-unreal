import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "@/lib/utils"

/*
 * Barra lateral de shadcn (`npx shadcn add sidebar`, estilo base-nova) recortada a lo que usa el panel: proveedor,
 * barra, cabecera, menú, botón, insignia y pie. Dos cambios sobre el original: el estado plegado se guarda en
 * localStorage (`nomos.barra`) en vez de en una cookie, y en móvil la barra no se abre como cajón sino que pasa abajo
 * con las cuatro entradas (lo pide la maqueta aprobada). El aspecto vive en theme.css (`.barra-lat`).
 */

const KEY = "nomos.barra"

type SidebarContextProps = { plegada: boolean; alternar: () => void }
const SidebarContext = React.createContext<SidebarContextProps | null>(null)

const leer = () => { try { return localStorage.getItem(KEY) === "plegada" } catch { return false } }

function useSidebar(): SidebarContextProps {
  const context = React.useContext(SidebarContext)
  if (!context) throw new Error("useSidebar must be used within a SidebarProvider.")
  return context
}

function SidebarProvider({ className, children, ...props }: React.ComponentProps<"div">) {
  const [plegada, setPlegada] = React.useState(leer)
  const alternar = React.useCallback(() => setPlegada((antes) => {
    const ahora = !antes
    try { localStorage.setItem(KEY, ahora ? "plegada" : "abierta") } catch { /* sin almacenamiento: dura esta visita */ }
    return ahora
  }), [])
  const value = React.useMemo(() => ({ plegada, alternar }), [plegada, alternar])
  return (
    <SidebarContext.Provider value={value}>
      <div data-slot="sidebar-wrapper" data-plegada={plegada || undefined} className={cn("app", className)} {...props}>{children}</div>
    </SidebarContext.Provider>
  )
}

function Sidebar({ className, ...props }: React.ComponentProps<"nav">) {
  return <nav data-slot="sidebar" className={cn("barra-lat", className)} {...props} />
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sidebar-header" className={cn("barra-cab", className)} {...props} />
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sidebar-footer" className={cn("pie", className)} {...props} />
}

function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul data-slot="sidebar-menu" className={cn("menu-lat", className)} {...props} />
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
  return <li data-slot="sidebar-menu-item" className={cn("contents", className)} {...props} />
}

function SidebarMenuButton({ render, isActive = false, className, ...props }: useRender.ComponentProps<"button"> & { isActive?: boolean }) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">({ className: cn("nav", className), ...(isActive ? { "aria-current": "page" } : {}) }, props),
    render,
    state: { slot: "sidebar-menu-button", active: isActive },
  })
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="sidebar-menu-badge" className={cn("cuenta", className)} {...props} />
}

export { Sidebar, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useSidebar }
