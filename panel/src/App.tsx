import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout } from '@/shell/Layout'
import { Inicio } from '@/views/Inicio'
import { Produccion } from '@/views/Produccion'
import { Actividad } from '@/views/Actividad'
import { Ajustes } from '@/views/Ajustes'
import { Capacidades } from '@/views/Capacidades'
import { Catalogo } from '@/views/Catalogo'
import { Chat } from '@/views/Chat'
import { Decisiones } from '@/views/Decisiones'
import { Entregas } from '@/views/Entregas'
import { Equipo } from '@/views/Equipo'
import { Estilo } from '@/views/Estilo'
import { Presupuesto } from '@/views/Presupuesto'
import { Proyectos } from '@/views/Proyectos'
import { PorAprobar } from '@/views/PorAprobar'
import { Tareas } from '@/views/Tareas'
import { Estudio } from '@/views/Estudio'
import { TableroPagina } from '@/views/TableroPagina'

// Router de datos: <Link viewTransition> y navigate(..., { viewTransition }) lo exigen.
export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Inicio /> },
      { path: 'tareas', element: <Tareas /> },
      { path: 'equipo', element: <Equipo /> },
      { path: 'estudio', element: <Estudio /> },
      { path: 'estudio/:tablero', element: <TableroPagina /> },
      { path: 'ajustes', element: <Ajustes /> },
      { path: 'produccion', element: <Produccion /> },
      { path: 'aprobar', element: <PorAprobar /> },
      { path: 'actividad', element: <Actividad /> },
      { path: 'entregas', element: <Entregas /> },
      { path: 'catalogo', element: <Catalogo /> },
      { path: 'chat', element: <Chat /> },
      { path: 'decisiones', element: <Decisiones /> },
      { path: 'presupuesto', element: <Presupuesto /> },
      { path: 'capacidades', element: <Capacidades /> },
      { path: 'estilo', element: <Estilo /> },
      { path: 'proyectos', element: <Proyectos /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
