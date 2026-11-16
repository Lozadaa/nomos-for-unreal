/**
 * Plantillas de taller: qué tarjetas tiene cada uno, en qué orden y de cuáles depende cada una.
 * Una tarjeta `opcional` no se ejecuta sola: espera a que alguien la ejecute o la apruebe sin versiones (y queda omitida).
 */
export type Plantilla = '3d' | 'ui';
export type DefTarjeta = {id: string; titulo: string; dependeDe: string[]; opcional?: boolean; soloConHuesos?: boolean};

const tresD: DefTarjeta[] = [
  {id: 'encargo', titulo: 'Encargo', dependeDe: []},
  {id: 'imagen', titulo: 'Imagen', dependeDe: ['encargo']},
  {id: 'vistas', titulo: 'Vistas', dependeDe: ['imagen'], opcional: true},
  {id: 'modelo', titulo: 'Modelo 3D', dependeDe: ['imagen', 'vistas']},
  {id: 'ajustes', titulo: 'Ajustes', dependeDe: ['modelo'], opcional: true},
  {id: 'huesos', titulo: 'Huesos', dependeDe: ['modelo', 'ajustes'], soloConHuesos: true},
  {id: 'poses', titulo: 'Poses', dependeDe: ['huesos'], soloConHuesos: true},
  {id: 'animacion', titulo: 'Animación', dependeDe: ['poses'], soloConHuesos: true},
  {id: 'en-el-juego', titulo: 'En el juego', dependeDe: ['modelo', 'ajustes', 'animacion']},
  {id: 'aprobar', titulo: 'Aprobar', dependeDe: ['en-el-juego']},
];

const ui: DefTarjeta[] = ['encargo', 'maqueta', 'estados', 'en-unreal', 'comparar', 'ajustes', 'en-partida', 'aprobar']
  .map((id, i, todas) => ({id, titulo: {encargo: 'Encargo', maqueta: 'Maqueta', estados: 'Estados', 'en-unreal': 'En Unreal', comparar: 'Comparar',
    ajustes: 'Ajustes', 'en-partida': 'En partida', aprobar: 'Aprobar'}[id]!, dependeDe: i ? [todas[i - 1]] : []}));

export const plantillas: Record<Plantilla, DefTarjeta[]> = {'3d': tresD, ui};
export const definicion = (plantilla: Plantilla, id: string) => plantillas[plantilla].find(d => d.id === id);
