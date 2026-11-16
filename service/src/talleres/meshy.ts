import { asUrl, createMeshy } from '../adapters/meshy.ts';
import { meshyAccounts } from '../adapters/meshy-accounts.ts';
import { operaciones, talleresConfig, type Archivo, type Operacion, type Proveedor, type Trabajo } from './proveedor.ts';

/**
 * Meshy como proveedor de talleres. Rutas, cuerpos y costes comprobados en docs.meshy.ai (páginas `api/*.md` y
 * `api/pricing.md`, y `llms.txt`) el 2026-11-16. Ninguna prueba llama a Meshy de verdad: todas usan `fetch` falso.
 */
const rutas: Record<Operacion, string> = {
  'texto-a-imagen': '/openapi/v1/text-to-image', 'imagen-a-imagen': '/openapi/v1/image-to-image',
  'imagen-a-3d': '/openapi/v1/image-to-3d', 'imagenes-a-3d': '/openapi/v1/multi-image-to-3d',
  retexturizar: '/openapi/v1/retexture', remallar: '/openapi/v1/remesh', redimensionar: '/openapi/v1/resize',
  huesos: '/openapi/v1/rigging', animacion: '/openapi/v1/animations',
};
/** Créditos por petición de imagen según `ai_model` (texto a imagen / imagen a imagen). */
const imagen: Record<string, [number, number]> = {'nano-banana': [3, 3], 'nano-banana-2': [6, 6], 'nano-banana-2-lite': [3, 3],
  'nano-banana-2-1': [4, 4], 'nano-banana-pro': [9, 9]};   // los de GPT Image: 9 y 12
const ligeros = ['meshy-6-lite', 'meshy-t2', 'meshy-t2.5'];
const SIN_HUESOS = 'Este proyecto no usa Meshy para huesos ni animación';

type P = Record<string, unknown>;
const texto = (v: unknown) => typeof v === 'string' && v.trim() ? v : undefined;
const lista = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
/** Entrada de la tarjeta anterior: el id del trabajo remoto si lo hay (Meshy no cobra subirla), si no la URL o el archivo. */
const entrada = (p: P, campo: string) => texto(p.origen) ? {input_task_id: p.origen} : lista(p.archivos).length ? {[campo]: asUrl(lista(p.archivos)[0])} : {};

export function coste(op: Operacion, p: P): number {
  const modelo = texto(p.modelo);
  if (op === 'texto-a-imagen' || op === 'imagen-a-imagen') return (imagen[modelo ?? 'nano-banana'] ?? [9, 12])[op === 'texto-a-imagen' ? 0 : 1];
  if (op === 'imagen-a-3d' || op === 'imagenes-a-3d') {
    const ligero = ligeros.includes(modelo ?? ''), conTextura = p.textura !== false;
    const base = ligero ? (conTextura ? 15 : 5) : (conTextura ? (p.resolucion === '8k' ? 35 : 30) : 20);
    return base + (!ligero && ['2k', '4k'].includes(String(p.geometria)) ? 5 : 0);
  }
  if (op === 'retexturizar') return p.resolucion === '8k' ? 15 : 10;
  if (op === 'remallar' || op === 'huesos') return 5;
  if (op === 'redimensionar') return 1;
  return 3 * Math.max(1, Array.isArray(p.acciones) ? p.acciones.length : 1);   // 3 por acción
}

function cuerpo(op: Operacion, p: P): object {
  const modelo = texto(p.modelo);
  switch (op) {
    case 'texto-a-imagen': return {ai_model: modelo ?? 'nano-banana', prompt: p.prompt, ...(p.multivista ? {generate_multi_view: true} : {})};
    case 'imagen-a-imagen': return {ai_model: modelo ?? 'nano-banana', prompt: p.prompt, ...(texto(p.origen) ? {input_task_id: p.origen}
      : {reference_image_urls: lista(p.archivos).slice(0, 5).map(asUrl)}), ...(p.multivista ? {generate_multi_view: true} : {})};
    case 'imagen-a-3d': return {...entrada(p, 'image_url'), ai_model: modelo ?? 'latest', should_texture: p.textura !== false};
    case 'imagenes-a-3d': return {...(texto(p.origen) ? {input_task_id: p.origen} : {image_urls: lista(p.archivos).slice(0, 4).map(asUrl)}),
      ai_model: modelo ?? 'latest', should_texture: p.textura !== false};
    case 'retexturizar': return {...entrada(p, 'model_url'), text_style_prompt: p.prompt, ...(texto(p.resolucion) ? {texture_resolution: p.resolucion} : {})};
    case 'remallar': return {...entrada(p, 'model_url'), target_polycount: p.poligonos ?? 30000, topology: p.topologia ?? 'triangle'};
    case 'redimensionar': return {...entrada(p, 'model_url'), ...(typeof p.alto === 'number' ? {resize_height: p.alto}
      : typeof p.ladoMayor === 'number' ? {resize_longest_side: p.ladoMayor} : {auto_size: true}), origin_at: p.origen_en ?? 'bottom'};
    case 'huesos': return {...entrada(p, 'model_url'), height_meters: p.alto ?? 1.7};
    case 'animacion': return {rig_task_id: p.origen, action_ids: (p.acciones as unknown[] | undefined) ?? []};
  }
}

const estados: Record<string, Trabajo['estado']> = {PENDING: 'en cola', IN_PROGRESS: 'en marcha', SUCCEEDED: 'hecho', FAILED: 'falló', CANCELED: 'falló'};
function archivos(t: any): Archivo[] {
  const r = t.result && typeof t.result === 'object' ? t.result : {};
  const salida: Archivo[] = [...lista(t.image_urls).map(url => ({tipo: 'imagen' as const, url}))];
  const glb = t.model_urls?.glb ?? r.rigged_character_glb_url ?? r.animation_glb_url, fbx = t.model_urls?.fbx ?? r.rigged_character_fbx_url ?? r.animation_fbx_url;
  if (glb) salida.push({tipo: 'glb', url: glb});
  else if (fbx) salida.push({tipo: 'fbx', url: fbx});
  for (const [mapa, url] of Object.entries((Array.isArray(t.texture_urls) ? t.texture_urls[0] : null) ?? {}))
    if (typeof url === 'string') salida.push({tipo: 'textura', url: `${url}#${mapa}`});
  return salida;
}

export function crearMeshyProveedor(opts: {config?: unknown; apiKey?: string; fetch?: typeof fetch; baseUrl?: string} = {}): Proveedor {
  const huesos = talleresConfig(opts.config).meshy?.huesos === true;
  const clave = () => opts.apiKey ?? meshyAccounts()[0]?.key();
  const cliente = () => {
    const apiKey = clave();
    if (!apiKey) throw new Error('Falta la clave de Meshy');
    return createMeshy({apiKey, fetch: opts.fetch, baseUrl: opts.baseUrl});
  };
  const permitida = (op: Operacion) => { if (!huesos && (op === 'huesos' || op === 'animacion')) throw new Error(SIN_HUESOS); };
  return {
    id: 'meshy', nombre: 'Meshy', sabe: operaciones, coste,
    async lanzar(op, p) {
      permitida(op);
      const {result} = await cliente().call('POST', rutas[op], cuerpo(op, p));
      if (typeof result !== 'string') throw new Error('Meshy respondió sin id de trabajo');
      return {id: result};
    },
    async consultar(op, id) {
      const t = await cliente().call('GET', `${rutas[op]}/${encodeURIComponent(id)}`);
      return {id, estado: estados[t.status] ?? 'en marcha', avance: Number(t.progress ?? 0), archivos: t.status === 'SUCCEEDED' ? archivos(t) : [],
        creditos: typeof t.consumed_credits === 'number' ? t.consumed_credits : null,
        ...(t.task_error?.message ? {error: String(t.task_error.message)} : {})};
    },
    saldo: async () => cliente().balance(),
  };
}
