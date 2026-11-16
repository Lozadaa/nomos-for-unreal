/**
 * Las vistas del panel. La barra lateral enseña solo las cuatro secciones; el resto se alcanza desde los iconos de abajo
 * (Builds, Gasto, Ajustes), la barra superior (chat) y la paleta («/» o Ctrl+K). Ninguna vista de antes se pierde.
 */
export const secciones = [
  { to: '/', label: 'Inicio' },
  { to: '/tareas', label: 'Tareas' },
  { to: '/equipo', label: 'Equipo' },
  { to: '/estudio', label: 'Estudio' },
] as const
export type Seccion = (typeof secciones)[number]['to']

export const vistas = [
  ...secciones.map((s) => ({ ...s, hint: '' })),
  { to: '/produccion', label: 'Builds y producción', hint: 'Jugar la última build y ver el trabajo por etapas' },
  { to: '/presupuesto', label: 'Gasto', hint: 'Gasto y tokens' },
  { to: '/chat', label: 'Chat con el director', hint: 'La conversación a pantalla completa' },
  { to: '/decisiones', label: 'Decisiones', hint: 'Todas, también las ya respondidas' },
  { to: '/aprobar', label: 'Aprobaciones', hint: 'Lo aprobado y sus comentarios' },
  { to: '/entregas', label: 'Entregas', hint: 'Capturas, vídeos, modelos e informes' },
  { to: '/catalogo', label: 'Catálogo', hint: 'Recursos disponibles para el juego' },
  { to: '/actividad', label: 'Actividad', hint: 'Registro de todo lo que pasa' },
  { to: '/capacidades', label: 'Capacidades', hint: 'Herramientas conectadas' },
  { to: '/proyectos', label: 'Proyectos', hint: 'Los demás juegos de este PC' },
  { to: '/estilo', label: 'Estilo', hint: 'La guía visual del juego' },
  { to: '/ajustes', label: 'Ajustes', hint: 'Tema, pausa y el resto de vistas' },
] as const

/** Sección de la barra a la que pertenece una ruta; las vistas sueltas no marcan ninguna. */
export function seccionDe(pathname: string): Seccion | null {
  if (pathname === '/') return '/'
  if (pathname.startsWith('/estudio')) return '/estudio'
  if (pathname.startsWith('/tareas') || pathname === '/decisiones' || pathname === '/aprobar') return '/tareas'
  if (pathname.startsWith('/equipo')) return '/equipo'
  return null
}
