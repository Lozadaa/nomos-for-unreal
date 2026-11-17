import { useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export interface EntradaMenu { label: string; onSelect?: () => void; motivo?: string; peligro?: boolean }
export type Entradas = (EntradaMenu | '-')[]

/** Un punto de la pantalla como ancla del menú (clic derecho donde está el puntero). */
const punto = (x: number, y: number) => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) })

/**
 * El mismo menú por clic derecho sobre el elemento y por su botón «⋯» (para táctil y teclado). Sin filas fijas de
 * botones: las acciones viven aquí. Una entrada sin `onSelect` sale desactivada y su `motivo` va en el `title`.
 */
export function ConMenu({ titulo, entradas, children, className = 'envoltura', role }: { titulo: string; entradas: Entradas; children: ReactNode; className?: string; role?: string }) {
  const [abierto, setAbierto] = useState(false)
  const [ancla, setAncla] = useState<ReturnType<typeof punto> | undefined>()
  return (
    <div className={className} role={role} onContextMenu={(e) => { e.preventDefault(); setAncla(punto(e.clientX, e.clientY)); setAbierto(true) }}>
      {children}
      <DropdownMenu open={abierto} onOpenChange={(open) => { setAbierto(open); if (!open) setAncla(undefined) }}>
        <DropdownMenuTrigger render={<button type="button" className="mas" aria-label={`Acciones de «${titulo}»`} title="Acciones" />}
          onClick={() => setAncla(undefined)}>
          <MoreHorizontal className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent anchor={ancla} align="end" className="w-auto min-w-52">
          {entradas.map((e, i) => e === '-' ? <DropdownMenuSeparator key={i} />
            : <DropdownMenuItem key={e.label} disabled={!e.onSelect} title={e.onSelect ? undefined : e.motivo} variant={e.peligro ? 'destructive' : undefined}
              onClick={() => e.onSelect?.()}>{e.label}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
