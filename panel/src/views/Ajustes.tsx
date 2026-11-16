import { Link } from 'react-router'
import { Moon, Sun } from 'lucide-react'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { useAction } from '@/feel/useAction'
import { setMode, useMode } from '@/lib/theme'
import { vistas } from '@/shell/rutas'
import { useStatus } from '@/shell/useStatus'
import { EstadoCard } from './EstadoCard'

const aqui = ['/produccion', '/presupuesto', '/chat', '/decisiones', '/aprobar', '/capacidades', '/proyectos', '/catalogo', '/entregas', '/actividad', '/estilo']

/** Ajustes: el tema, la pausa y el resto de vistas que no caben en la barra (nada de lo que había se pierde). */
export function Ajustes() {
  const mode = useMode()
  const status = useStatus()
  const paused = status?.paused
  const pausa = useAction(() => api(paused ? '/director/resume' : '/director/pause', { method: 'POST', body: {} }),
    { success: () => ({ title: paused ? 'El trabajo sigue' : 'Trabajo en pausa' }) })
  return <>
    <div className="cab"><div><h1>Ajustes</h1><p>El aspecto del panel, la pausa y el resto de vistas.</p></div></div>
    <section className="panel" aria-label="Aspecto y trabajo">
      <div className="acc items-center">
        <Button variant="outline" onClick={() => setMode(mode === 'oscuro' ? 'claro' : 'oscuro')}>
          {mode === 'oscuro' ? <Sun aria-hidden /> : <Moon aria-hidden />}{mode === 'oscuro' ? 'Pasar a tema claro' : 'Pasar a tema oscuro'}
        </Button>
        <Button variant="outline" disabled={paused === undefined || pausa.pending} onClick={() => void pausa.fire()}>
          {paused ? 'Reanudar el trabajo' : 'Pausar el trabajo'}
        </Button>
        <span className="dim text-[13px]">{paused ? 'Ahora no empieza nada nuevo.' : 'Pausar deja terminar lo que está en marcha; no empieza nada nuevo.'}</span>
      </div>
    </section>
    <section className="sec" aria-label="Estado de la máquina">
      <div className="sech"><h2>Estado de la máquina</h2><span>tokens, Meshy, disco y lo que falta instalar</span></div>
      <EstadoCard />
    </section>
    <section className="sec" aria-label="Más vistas">
      <div className="sech"><h2>Más vistas</h2><span>lo que no está en la barra</span></div>
      <ul className="tbs">
        {vistas.filter((v) => aqui.includes(v.to)).map((v) => <li key={v.to} className="contents">
          <Link to={v.to} className="panel gap-1 hover:border-line2"><b className="font-medium">{v.label}</b><small className="dim text-[13px]">{v.hint}</small></Link>
        </li>)}
      </ul>
    </section>
  </>
}
