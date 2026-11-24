import type { DatabaseSync } from 'node:sqlite';

/**
 * Componentes en las respuestas de Nomos (docs/vivo-componentes.md): una respuesta es `text` y, si hace falta, de 1 a 6
 * bloques de un catálogo cerrado que valida el servicio. La IA elige entre lo que existe; no inventa componentes.
 */
export const TIPOS = ['texto', 'tarea', 'pregunta', 'opciones', 'pasos', 'objeto', 'imagen', 'codigo', 'decision', 'aprobacion', 'aviso', 'prueba', 'regla', 'ajuste',
  'comparacion', 'asset'] as const;
export type TipoBloque = typeof TIPOS[number];
export type Bloque = {tipo: TipoBloque; id: string; [campo: string]: unknown};
export const MAX_BLOQUES = 6;
const ORDENES = ['iniciar', 'seguir', 'recargar', 'reintentar'];
const NIVELES = ['info', 'atencion', 'error'];
const ESTADOS_PASO = ['hecho', 'ahora', 'pendiente'];
/** `ajuste`: lo que la ventana sabe mover en el objeto (NomosParametros.cs); fuera de esto, `prop:<Componente>.<ruta>`. */
export const PARAMETROS_AJUSTE = ['camara.campo', 'camara.tamano', 'luz.intensidad', 'luz.alcance', 'luz.color', 'posicion.x', 'posicion.y', 'posicion.z',
  'rotacion.y', 'escala', 'audio.volumen', 'material.color'];
const COLORES_AJUSTE = ['luz.color', 'material.color'];
const numero = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
/** `asset`: solo enlaces a una ficha de la tienda (el clic lo da la persona en su navegador). */
export const URL_TIENDA = 'https://assetstore.unity.com/packages/';

/** Un error que dice qué bloque, por qué y cuáles hay: la IA corrige a la primera. */
function mal(cual: string, porque: string): never {
  throw new Error(`invalid_bloque: ${cual}: ${porque}. Tipos válidos: ${TIPOS.join(', ')}`);
}
const texto = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const existe = (db: DatabaseSync, tabla: string, id: unknown) => texto(id) && !!db.prepare(`select 1 from ${tabla} where id=?`).get(String(id));

function opcionesDe(b: Bloque, cual: string, min: number, max: number) {
  const opciones = b.opciones;
  if (!Array.isArray(opciones) || opciones.length < min || opciones.length > max) mal(cual, `«opciones» lleva de ${min} a ${max}`);
  const ids = new Set<string>();
  for (const [i, o] of (opciones as Record<string, unknown>[]).entries()) {
    if (!o || typeof o !== 'object' || !texto(o.id) || !texto(o.etiqueta)) mal(cual, `la opción ${i + 1} necesita «id» y «etiqueta»`);
    if (ids.has(String(o.id))) mal(cual, `el id de opción «${o.id}» se repite`);
    ids.add(String(o.id));
  }
}

/** Valida una lista de bloques contra el catálogo y la base (tareas, decisiones y aprobaciones que existan). */
export function validarBloques(db: DatabaseSync, bloques: unknown): Bloque[] {
  if (bloques === undefined || bloques === null) return [];
  if (!Array.isArray(bloques)) mal('bloques', 'tiene que ser una lista');
  if (bloques.length > MAX_BLOQUES) mal('bloques', `como mucho ${MAX_BLOQUES}, llegaron ${bloques.length}`);
  const ids = new Set<string>();
  return bloques.map((crudo, i) => {
    if (!crudo || typeof crudo !== 'object') mal(`bloque ${i + 1}`, 'no es un objeto');
    const b = crudo as Bloque, cual = `bloque ${i + 1}${texto(b.id) ? ` («${b.id}»)` : ''}`;
    if (!TIPOS.includes(b.tipo)) mal(cual, `el tipo «${String(b.tipo)}» no existe`);
    if (!texto(b.id) || String(b.id).length > 32) mal(cual, 'necesita un «id» corto');
    if (ids.has(b.id)) mal(cual, `el id «${b.id}» se repite en la respuesta`);
    ids.add(b.id);
    switch (b.tipo) {
      case 'texto': if (!texto(b.md)) mal(cual, 'necesita «md»'); break;
      case 'tarea': if (!existe(db, 'tasks', b.taskId)) mal(cual, `la tarea «${String(b.taskId)}» no existe`); break;
      case 'decision': if (!existe(db, 'decisions', b.decisionId)) mal(cual, `la decisión «${String(b.decisionId)}» no existe`); break;
      case 'aprobacion': if (!existe(db, 'approvals', b.approvalId)) mal(cual, `la aprobación «${String(b.approvalId)}» no existe`); break;
      case 'pregunta':
        if (!texto(b.pregunta)) mal(cual, 'necesita «pregunta»');
        opcionesDe(b, cual, 2, 6);
        if (b.varias !== undefined && typeof b.varias !== 'boolean') mal(cual, '«varias» es true o false');
        if (b.libre !== undefined && typeof b.libre !== 'boolean') mal(cual, '«libre» es true o false');
        break;
      case 'opciones': opcionesDe(b, cual, 2, 5); break;
      case 'pasos': {
        const pasos = b.pasos;
        if (!Array.isArray(pasos) || pasos.length < 2 || pasos.length > 8) mal(cual, '«pasos» lleva de 2 a 8');
        for (const [j, p] of (pasos as Record<string, unknown>[]).entries()) {
          if (!p || !texto(p.texto) || !ESTADOS_PASO.includes(String(p.estado))) mal(cual, `el paso ${j + 1} necesita «texto» y «estado» (${ESTADOS_PASO.join(', ')})`);
          if (p.id !== undefined && !texto(p.id)) mal(cual, `el «id» del paso ${j + 1} es un texto corto`);
          // un paso atado a una tarea se marca solo con el estado de la tarea (GET /messages)
          if (p.taskId !== undefined && !existe(db, 'tasks', p.taskId)) mal(cual, `la tarea «${String(p.taskId)}» del paso ${j + 1} no existe`);
        }
        break;
      }
      // al terminar algo jugable: la ventana dibuja «Probar ahora» y entra en Play (no pide nada al servicio)
      case 'prueba':
        if (!texto(b.titulo)) mal(cual, 'necesita «titulo»');
        for (const k of ['objetivo', 'rutaObjeto']) if (b[k] !== undefined && !texto(b[k])) mal(cual, `«${k}» es un texto`);
        break;
      case 'objeto': if (!texto(b.ruta) || !texto(b.etiqueta)) mal(cual, 'necesita «ruta» y «etiqueta»'); break;
      case 'imagen':
        if (!texto(b.ruta) && !texto(b.artifactId)) mal(cual, 'necesita «ruta» (dentro del proyecto) o «artifactId»');
        if (texto(b.ruta) && (String(b.ruta).includes('..') || /^([a-z]:|[\\/])/i.test(String(b.ruta)))) mal(cual, '«ruta» va dentro del proyecto');
        break;
      // antes y después de un paso: dos capturas del proyecto con un divisor que se arrastra
      case 'comparacion':
        if (b.titulo !== undefined && !texto(b.titulo)) mal(cual, '«titulo» es un texto');
        for (const lado of ['antes', 'despues']) {
          const l = b[lado] as Record<string, unknown> | undefined;
          if (!l || typeof l !== 'object' || !texto(l.ruta)) mal(cual, `necesita «${lado}.ruta»`);
          if (String(l.ruta).includes('..') || /^([a-z]:|[\\/])/i.test(String(l.ruta))) mal(cual, `«${lado}.ruta» va dentro del proyecto`);
          if (l.pie !== undefined && !texto(l.pie)) mal(cual, `«${lado}.pie» es un texto`);
        }
        break;
      case 'codigo': if (!texto(b.texto) && !texto(b.ruta)) mal(cual, 'necesita «texto» o «ruta»'); break;
      case 'aviso':
        if (!NIVELES.includes(String(b.nivel)) || !texto(b.texto)) mal(cual, `necesita «nivel» (${NIVELES.join(', ')}) y «texto»`);
        if (b.accion !== undefined) {
          const a = b.accion as Record<string, unknown>;
          if (!a || !texto(a.etiqueta) || !ORDENES.includes(String(a.orden))) mal(cual, `«accion» necesita «etiqueta» y «orden» (${ORDENES.join(', ')})`);
        }
        break;
      // lo publica Nomos solo (reglas.ts) a la segunda corrección de lo mismo
      case 'regla': if (!existe(db, 'reglas', b.reglaId)) mal(cual, `la regla «${String(b.reglaId)}» no existe`); break;
      // un valor de tanteo que la persona mueve en vivo; no despierta al director (POST …/bloques/<id>/ajuste)
      case 'ajuste': {
        if (!texto(b.rutaObjeto) || !texto(b.etiqueta)) mal(cual, 'necesita «rutaObjeto» y «etiqueta»');
        const p = String(b.parametro ?? '');
        if (!PARAMETROS_AJUSTE.includes(p) && !/^prop:[A-Za-z_]\w*\.\S+$/.test(p))
          mal(cual, `el parámetro «${p}» no existe. Parámetros: ${PARAMETROS_AJUSTE.join(', ')} o prop:<Componente>.<propiedad>`);
        if (b.unidad !== undefined && typeof b.unidad !== 'string') mal(cual, '«unidad» es un texto');
        if (COLORES_AJUSTE.includes(p)) {
          for (const k of ['min', 'max', 'paso']) if (b[k] !== undefined) mal(cual, `un color no lleva «${k}»`);
          break;
        }
        // una `prop:` sin rango puede ser un color: lo decide la ventana al leer la propiedad
        if (p.startsWith('prop:') && b.min === undefined && b.max === undefined && b.paso === undefined) break;
        for (const k of ['min', 'max']) if (!numero(b[k])) mal(cual, `un número necesita «${k}»`);
        if ((b.min as number) >= (b.max as number)) mal(cual, '«min» menor que «max»');
        if (b.paso !== undefined && !(numero(b.paso) && (b.paso as number) > 0)) mal(cual, '«paso» es un número mayor que 0');
        break;
      }
      // un asset de la Asset Store: Nomos no entra a la tienda, propone el enlace y el clic lo da la persona
      case 'asset':
        for (const k of ['nombre', 'autor', 'motivo']) if (!texto(b[k])) mal(cual, `necesita «${k}»`);
        if (typeof b.url !== 'string' || !b.url.startsWith(URL_TIENDA)) mal(cual, `«url» empieza por ${URL_TIENDA}`);
        break;
    }
    return b;
  });
}

/**
 * Bloques escritos dentro del texto de una respuesta (una valla ```nomos, o ```json con una lista de objetos con `tipo`):
 * salen del texto y se suman a `bloques`. Los que no validan se pierden, pero la valla se quita igual: nunca llega JSON
 * crudo a la persona. Un ```json que no parece una lista de bloques (un ejemplo de código) se queda en el texto.
 */
export function bloquesDelTexto(db: DatabaseSync, text: string, bloques: unknown): {text: string; bloques: Bloque[]} {
  const explicitos = validarBloques(db, bloques);
  const sacados: Bloque[] = [];
  const limpio = text.replace(/```(nomos|json)[^\S\r\n]*\r?\n([\s\S]*?)```/g, (valla, tipo: string, cuerpo: string) => {
    let lista: unknown;
    try { lista = JSON.parse(cuerpo); } catch { return tipo === 'nomos' ? '' : valla; }
    const pareceBloques = (v: unknown) => !!v && typeof v === 'object' && 'tipo' in (v as object);
    const items = Array.isArray(lista) ? lista : (lista as {bloques?: unknown})?.bloques ?? lista;
    if (tipo === 'json' && !(Array.isArray(items) ? items.length > 0 && items.every(pareceBloques) : pareceBloques(items))) return valla;
    for (const b of Array.isArray(items) ? items : [items]) {
      try { sacados.push(...validarBloques(db, [b])); } catch { /* no valida: no llega a la persona */ }
    }
    return '';
  });
  let todos = explicitos;
  if (sacados.length) {
    try { todos = validarBloques(db, [...explicitos, ...sacados.filter(b => !explicitos.some(e => e.id === b.id))]); }
    catch { todos = explicitos; }   // más de 6 entre los dos: mandan los que vinieron en `bloques`
  }
  return {text: limpio === text ? text : limpio.replace(/\n{3,}/g, '\n\n').trim(), bloques: todos};
}

/** `pasos` con `taskId`: su estado al día según la tarea (hecha → hecho, en marcha → ahora; sin empezar, el que puso la IA). */
export function pasosAlDia(db: DatabaseSync, b: Bloque): Bloque {
  if (b.tipo !== 'pasos' || !Array.isArray(b.pasos)) return b;
  const estadoDe = (taskId: string) => db.prepare('select state from tasks where id=?').get(taskId)?.state as string | undefined;
  return {...b, pasos: (b.pasos as Record<string, unknown>[]).map(p => {
    const s = typeof p.taskId === 'string' ? estadoDe(p.taskId) : undefined;
    return !s ? p : {...p, estado: s === 'done' ? 'hecho' : ['pendiente', 'preparada'].includes(s) ? p.estado : 'ahora'};
  })};
}

/** `regla`: su texto, su estado y la cita más reciente al día (la persona contesta con POST /reglas/<id>). */
export function reglaAlDia(db: DatabaseSync, b: Bloque): Bloque {
  if (b.tipo !== 'regla') return b;
  const r = db.prepare('select texto, estado, citas from reglas where id=?').get(String(b.reglaId));
  return r ? {...b, texto: r.texto, estado: r.estado, cita: (JSON.parse(r.citas as string) as {cita: string}[]).at(-1)?.cita ?? ''} : b;
}

/** Qué se puede contestar desde el chat y cómo se lee lo elegido. */
export function respuestaDeBloque(b: Bloque, elegidas: unknown, libre: unknown): {elegidas: string[]; texto: string} {
  if (b.tipo !== 'pregunta' && b.tipo !== 'opciones') throw new Error(`invalid_respuesta: el bloque «${b.id}» (${b.tipo}) no se contesta`);
  const opciones = b.opciones as {id: string; etiqueta: string}[];
  const lista = Array.isArray(elegidas) ? elegidas.map(String) : [];
  const otra = typeof libre === 'string' ? libre.trim() : '';
  if (otra && !(b.tipo === 'pregunta' && b.libre)) throw new Error('invalid_respuesta: este bloque no admite «Otra cosa»');
  if (!lista.length && !otra) throw new Error('invalid_respuesta: elige al menos una opción');
  if (lista.length > 1 && !(b.tipo === 'pregunta' && b.varias)) throw new Error('invalid_respuesta: solo se puede elegir una');
  const desconocida = lista.find(id => !opciones.some(o => o.id === id));
  if (desconocida) throw new Error(`invalid_respuesta: la opción «${desconocida}» no existe`);
  const etiquetas = lista.map(id => opciones.find(o => o.id === id)!.etiqueta);
  return {elegidas: lista, texto: [...etiquetas, ...(otra ? [otra] : [])].join(', ')};
}
