/** Tipos de los tableros (service/src/tableros.ts): el panel pinta cada vista con su forma de datos fija. */
export type Vista = 'red' | 'calor' | 'galeria' | 'lienzo' | 'fichas'
export interface VistaCatalogo { id: Vista; nombre: string; sirvePara: string; datos: string }
export type VistaPrevia = { tipo: 'imagen' | 'video' | 'tira'; url: string; cuadros?: number } | { tipo: 'calor'; filas: number[][] } | null
export interface TableroResumen { id: string; titulo: string; vista: Vista; descripcion?: string; fuente: string
  /** Lo que enseña su tarjeta del Estudio (service/src/tableros.ts → vistaPrevia). */ vistaPrevia?: VistaPrevia }
export interface Celda { estado: 'bien' | 'error' | 'sin revisar'; nota: string | null; updatedAt: string }
export interface Tablero extends TableroResumen { datos: unknown; leidoEn: string; aviso?: string; celdas?: Record<string, Celda> }

export interface DatosRed {
  izquierda: { id: string; titulo: string; sub?: string; imagen?: string }[]
  derecha: { id: string; titulo: string }[]
  enlaces: { de: string; a: string; clase: string }[]
  clases: { id: string; nombre: string }[]
}
export interface DatosCalor { columnas: string[]; filas: { titulo: string; sub?: string; valores: number[] }[]; unidad: string }
export interface DatosFichas { columnas: { id: string; nombre: string }[]; grupos: { titulo: string; filas: Record<string, string>[] }[] }
export interface Medio { tipo: 'video' | 'tira' | 'imagen'; url: string; cuadros?: number }
export interface DatosGaleria { filas: { id: string; titulo: string; sub?: string; celdas: { id: string; titulo: string; media: Medio }[] }[] }
export interface DatosLienzo { nodos: { id: string; titulo: string; nota?: string; estado: 'hecho' | 'toca' | 'pendiente'; imagen?: string }[]; aristas: [string, string][] }

/** Nombre de persona de cada vista (el chip de su tarjeta). */
export const nombreVista: Record<Vista, string> = {
  red: 'Red', calor: 'Tabla de calor', galeria: 'Galería en movimiento', lienzo: 'Lienzo de pasos', fichas: 'Catálogo de fichas',
}

/** Una imagen o un vídeo del juego: rutas relativas a la carpeta del juego pasan por el servicio; las absolutas, tal cual. */
export const rutaMedio = (url: string) => (/^(https?:|data:|\/)/.test(url) ? url : `/tableros/archivo/${url.split('/').map(encodeURIComponent).join('/')}`)
