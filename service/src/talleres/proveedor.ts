import { crearMeshyProveedor } from './meshy.ts';

/**
 * Proveedores de los talleres: todos con la misma forma, para que una tarjeta no sepa con quién habla.
 * Meshy es el primero (talleres/meshy.ts); otro proveedor es otro objeto con estas cuatro funciones.
 */
export type Operacion = 'texto-a-imagen' | 'imagen-a-imagen' | 'imagen-a-3d' | 'imagenes-a-3d' | 'retexturizar' | 'remallar' | 'redimensionar' | 'huesos' | 'animacion';
export const operaciones: Operacion[] = ['texto-a-imagen', 'imagen-a-imagen', 'imagen-a-3d', 'imagenes-a-3d', 'retexturizar', 'remallar', 'redimensionar', 'huesos', 'animacion'];
export type Archivo = {tipo: 'imagen' | 'glb' | 'fbx' | 'textura'; url: string};
export type Trabajo = {id: string; estado: 'en cola' | 'en marcha' | 'hecho' | 'falló'; avance: number; archivos: Archivo[]; creditos: number | null; error?: string};
export interface Proveedor {
  id: string; nombre: string; sabe: Operacion[];
  /** créditos estimados antes de ejecutar */
  coste(op: Operacion, params: Record<string, unknown>): number;
  lanzar(op: Operacion, params: Record<string, unknown>): Promise<{id: string}>;
  consultar(op: Operacion, id: string): Promise<Trabajo>;
  saldo(): Promise<number | null>;
}

/** `talleres` en `<datos>/config.json`: proveedor por operación, Meshy con o sin huesos, poses de prueba y Blender. */
export type TalleresConfig = {proveedores?: Partial<Record<Operacion, string>>; meshy?: {huesos?: boolean}; poses?: string[]; blender?: string};
export const talleresConfig = (config: unknown): TalleresConfig => {
  const t = (config as {talleres?: unknown} | undefined)?.talleres;
  return t && typeof t === 'object' && !Array.isArray(t) ? t as TalleresConfig : {};
};

/** El que fija `talleres.proveedores.<op>`, o el primero que sepa hacerla. */
export function proveedorPara(op: Operacion, config: unknown, disponibles: Proveedor[] = [crearMeshyProveedor({config})]): Proveedor {
  const fijado = talleresConfig(config).proveedores?.[op];
  const elegido = fijado ? disponibles.find(p => p.id === fijado) : disponibles.find(p => p.sabe.includes(op));
  if (!elegido) throw new Error(fijado ? `El proveedor «${fijado}» no está disponible` : `Ningún proveedor sabe hacer «${op}»`);
  if (!elegido.sabe.includes(op)) throw new Error(`${elegido.nombre} no sabe hacer «${op}»`);
  return elegido;
}
