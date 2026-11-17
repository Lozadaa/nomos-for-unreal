// Capturas del panel de product owner con datos falsos equivalentes a los de la maqueta (docs/design/panel-maqueta.html).
// No arranca ningún servicio de Nomos: un servidor local sirve panel/dist y responde la API con datos inventados; las
// imágenes salen de la propia maqueta. Las fotos de GitHub se interceptan en el navegador (no sale nada a la red).
//   npm run build && node scripts/capturas-po.ts [carpeta]   (por defecto docs/design/hecho)
// GITHUB_REAL=1: deja pasar github.com y avatars.githubusercontent.com, tu ficha usa el usuario público `octocat`, el
// servidor manda la misma Content-Security-Policy que el servicio y las capturas salen como `avatares-*` (solo Tareas).
import { createServer, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { CSP } from '../../service/src/http.ts'

const real = process.env.GITHUB_REAL === '1'

const raiz = resolve(import.meta.dirname, '..'), dist = join(raiz, 'dist')
const salida = resolve(process.argv[2] ?? join(raiz, '../docs/design/hecho'))
mkdirSync(salida, { recursive: true })

// imágenes de la maqueta: `const IMG={…}` con data:image/webp;base64
const maqueta = readFileSync(join(raiz, '../docs/design/panel-maqueta.html'), 'utf8')
const IMG = JSON.parse(/const IMG=(\{.*?\});?\n/s.exec(maqueta)![1]) as Record<string, string>
const imagen = (k: string) => Buffer.from(IMG[k].split(',')[1], 'base64')

const ahora = Date.now(), min = (m: number) => new Date(ahora - m * 60_000).toISOString()
const dia = (d: number, h = 12) => { const x = new Date(ahora); x.setDate(x.getDate() - d); x.setHours(h, 0, 0, 0); return x.toISOString() }
const base = { spec: '', acceptance: [], blockedReason: null, decisionId: null, assigneeRole: null, assigneeProvider: null, parentTaskId: null, dependsOn: [], worktreeId: null, budgetId: null }
// las hechas llevan closedAt (fecha del cierre, lo que da el servicio): las cifras por día salen de ahí
const tarea = (id: string, title: string, over: Record<string, unknown>) => ({ ...base, id, title, createdAt: min(600), updatedAt: min(2), state: 'implementando', area: 'gameplay', ...over,
  ...(over.state === 'done' ? { closedAt: over.updatedAt ?? min(2) } : {}) })
// ELSEFALL=1: como lo vio Richard en Elsefall (cinco tareas en marcha suyas, una atascada de más de un día, una de German, planificador en pausa)
const elsefall = process.env.ELSEFALL === '1'

const HECHAS = ['El cofre temático suena al abrirse', 'La barra de vida parpadea al recibir daño', 'Las arañas saltan desde las paredes', 'El jefe cambia de fase al 50 %',
  'Los atajos del inventario funcionan con mando', 'El minimapa marca las escaleras', 'La extracción espera a los dos jugadores']
// las tareas de la maqueta (las de German llegan por su tarjeta de equipo)
const tareas = [
  tarea('R113', 'El botín se elige también en los cofres', { priority: 3, plannedMinutes: 90, startedAt: min(40), ahora: 'Compilando y comprobando', spec: '## Qué\nVes lo que hay en el cofre y eliges qué te llevas.' }),
  tarea('R116', 'Munición y cargas se reponen jugando', { priority: 3, plannedMinutes: 60, startedAt: min(55), ahora: 'Captura lista para aprobar', state: 'probando', decisionId: 'd-municion', area: 'gameplay',
    spec: '## Qué\nLo que gastas vuelve con el botín.' }),
  tarea('R115', 'El aviso de equipo sale al entrar', { priority: 2, plannedMinutes: 30, state: 'preparada', ahora: 'Espera a R114', area: 'ui', spec: '## Qué\nCada vez que vas a bajar.' }),
  tarea('A110', 'Escaleras y posición', { priority: 1, plannedMinutes: 60, state: 'preparada', ahora: 'Espera turno', area: 'escenarios', spec: '## Qué\nEl piso que toca y cada jugador donde está.' }),
  tarea('H1', 'Del lobby a la partida sin mapa en blanco', { state: 'done', updatedAt: min(60), startedAt: min(140), plannedMinutes: 90 }),
  tarea('H2', 'Los rayos del colapso avisan antes de caer', { state: 'done', updatedAt: min(200), area: 'vfx' }),
  ...(elsefall ? [
    tarea('R109', 'R109 La cámara sigue al jugador al bajar escaleras', { startedAt: min(130), state: 'revisando', ahora: 'El revisor mira el trabajo', area: 'camara' }),
    tarea('R112', 'R112 El minimapa marca las salidas', { startedAt: min(3000), state: 'integrando', ahora: 'Integrando en main', area: 'ui' }),
    tarea('R117', 'R117 Sonido de los cofres temáticos', { startedAt: min(1568), blockedReason: 'orca: cli_error: git worktree add: Preparing worktree (new branch)', motivo: 'No pudo preparar su copia de trabajo', area: 'audio' }),
  ] : []),
  ...[4, 6, 5, 7, 3, 2, 4].flatMap((n, i) => Array.from({ length: n }, (_, j) => tarea(`C${i}${j}`, HECHAS[(i * 7 + j) % HECHAS.length], { state: 'done', updatedAt: dia(6 - i, 9 + j) }))).slice(0, 29),
]
const equipo = { me: { id: 'r', name: 'Richard', frente: 'Interfaz y mapa', github: real ? 'octocat' : 'richard-maqueta', ...(elsefall ? { estado: 'conectado', haciendo: [], pausado: true } : {}) }, peers: [{
  id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: min(1), github: real ? null : 'german-maqueta', leases: [], build: null,
  tasks: elsefall ? [{ id: 'R111', title: 'R111 Los drones se pueden golpear', state: 'implementando', area: 'ia', ahora: 'Implementando' }]
    : [{ id: 'R114', title: 'ADVENTURER no se cae al cambiar de cuerpo', state: 'revisando', area: 'gameplay' }, { id: 'R111', title: 'Los drones se pueden golpear', state: 'implementando', area: 'ia' }],
  done: [{ id: 'g1', title: 'Heavy y Light con animación de caída', summary: '', at: min(100) }, { id: 'g2', title: 'B', summary: '', at: dia(1) }, { id: 'g3', title: 'C', summary: '', at: dia(2) },
    { id: 'g4', title: 'D', summary: '', at: dia(3) }, { id: 'g5', title: 'E', summary: '', at: dia(4) }],
  // lo que publica su ficha nueva: lo que cerró cada día de los últimos 14 (Elsefall: German cerró muchas más que cinco)
  cerradasPorDia: Array.from({ length: 14 }, (_, i) => { const d = new Date(dia(13 - i)); const n = [9, 14, 11, 17, 8, 12, 15, 21, 26, 30, 22, 18, 27, 20][i]
    return { dia: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, n } }), cerradasTotal: 412 }] }
const decisiones = [
  { id: 'd-guante', taskId: 'R116', state: 'open', reason: 'Elige el modelo del guantelete', evidence: [], createdAt: min(20), chosenOptionId: null,
    options: [{ id: 'a', label: 'Este modelo vale', description: '', recommended: true }, { id: 'b', label: 'Otro modelo', description: '' }] },
]
const aprobaciones = { pending: 2, general: [], items: [
  { id: 'ap1', taskId: 'R116', state: 'pending', focus: [], createdAt: min(10), title: 'la captura de munición', area: 'gameplay', comments: [],
    summary: 'El contador de cargas ya se repone al recoger botín.', evidence: [{ id: 'th_hud', taskId: 'R116', kind: 'screenshot', path: 'x', license: null, createdAt: min(10) }] },
  { id: 'ap2', taskId: 'R113', state: 'pending', focus: [], createdAt: min(9), title: 'Inventario: la maqueta contra el juego', area: 'ui', comments: [],
    summary: 'La pantalla real ya está. Hay dos diferencias marcadas.', evidence: [{ id: 'th_inv', taskId: 'R113', kind: 'screenshot', path: 'x', license: null, createdAt: min(9) }] },
] }
const artefactos = [['th_inv', 'R113'], ['th_hud', 'R116'], ['th_lobby', 'H1'], ['th_colapso', 'H2']].map(([id, taskId]) => ({ id, taskId, kind: 'screenshot', path: id, license: null, createdAt: min(5) }))
const proveedores = [
  { id: 'meshy', nombre: 'Meshy', para: 'Modelos 3D', queda: 1240, total: 3000, unidad: 'créditos', renueva: 'el 1 de diciembre' },
  { id: 'elevenlabs', nombre: 'ElevenLabs', para: 'Sonido y voz', queda: 61000, total: 100000, unidad: 'caracteres', renueva: 'el 28 de noviembre' },
  { id: 'claude', nombre: 'Claude', para: 'Workers y director', queda: 62, total: 100, unidad: '% de la semana', renueva: 'el lunes' },
  { id: 'codex', nombre: 'Codex', para: 'Revisiones y arte', queda: 18, total: 100, unidad: '% de la semana', renueva: 'el jueves' },
  { id: 'fal', nombre: 'fal.ai', para: 'Imágenes', queda: null, total: null, unidad: '', renueva: null, apagado: true },
]

// tableros: los de la maqueta, uno por vista
const AR: [string, string, string, Record<string, string>, string?][] = [
  ['Rusty Shortsword', 'Arma', 'mano derecha', { LMB: 'Slash', RMB: 'Heavy Slash', Q: 'Blade Wave' }, 'ob_rusty_shortsword'], ['Ancient Greatsword', 'Arma', 'a dos manos', { LMB: 'Slash', RMB: 'Heavy Slash', Q: 'Blade Wave' }, 'ob_ancient_greatsword'],
  ['Ember Blade', 'Arma', 'mano derecha', { LMB: 'Slash', RMB: 'Heavy Slash', Q: 'Blade Wave' }], ['Chrono Halberd', 'Arma', 'a dos manos', { LMB: 'Slash', RMB: 'Heavy Slash', Q: 'Blade Wave' }],
  ['Spark Dagger', 'Arma', 'mano derecha', { LMB: 'Shock Jab', Q: 'Chain Lightning' }, 'ob_spark_dagger'], ['Storm Gauntlet', 'Habilidad', 'mano derecha', { LMB: 'Shock Jab', Q: 'Chain Lightning' }, 'ob_storm_gauntlet'],
  ['Bone Bow', 'Arma', 'a dos manos', { LMB: 'Draw Shot' }], ['Old Shield', 'Arma', 'mano izquierda', { RMB: 'Shield Bash' }, 'ob_old_shield'],
  ['Infernal Staff', 'Habilidad', 'a dos manos', { LMB: 'Fireball', RMB: 'Flame Burst', Q: 'Fire Wall' }, 'ob_infernal_staff'], ['Temporal Codex', 'Habilidad', 'mano izquierda', { RMB: 'Time Bolt' }]]
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const ataques = [...new Set(AR.flatMap((a) => Object.values(a[3])))]
const red = { izquierda: AR.map(([n, c, m, , im]) => ({ id: slug(n), titulo: n, sub: `${c}, ${m}`, ...(im ? { imagen: `img/${im}.webp` } : {}) })),
  derecha: ataques.map((a) => ({ id: slug(a), titulo: a })), enlaces: AR.flatMap(([n, , , q]) => Object.entries(q).map(([k, v]) => ({ de: slug(n), a: slug(v), clase: k }))),
  clases: [{ id: 'LMB', nombre: 'Clic izquierdo' }, { id: 'RMB', nombre: 'Clic derecho' }, { id: 'Q', nombre: 'Tecla Q' }] }
const BO: [string, string, ...number[]][] = [['Suelto', 'Upper', 65, 25, 8, 2, 0], ['Suelto', 'Depths', 35, 35, 20, 8, 2], ['Suelto', 'Abyss', 15, 30, 30, 18, 7], ['Cofre normal', 'Upper', 50, 32, 14, 4, 0],
  ['Cofre normal', 'Depths', 25, 35, 25, 12, 3], ['Cofre normal', 'Abyss', 8, 25, 32, 25, 10], ['Cofre temático', 'Upper', 25, 35, 25, 12, 3], ['Cofre temático', 'Depths', 10, 25, 30, 25, 10],
  ['Cofre temático', 'Abyss', 2, 10, 25, 38, 25], ['Minijefe', 'Upper', 0, 0, 60, 35, 5], ['Minijefe', 'Depths', 0, 0, 45, 40, 15], ['Minijefe', 'Abyss', 0, 0, 30, 45, 25], ['Jefe', 'cualquiera', 0, 0, 20, 50, 30], ['Doomscroll', 'cualquiera', 0, 0, 0, 50, 50]]
const calor = { columnas: ['Común', 'Poco común', 'Rara', 'Épica', 'Legendaria'], unidad: '%', filas: BO.map(([t, s, ...v]) => ({ titulo: t, sub: s, valores: v })) }
const fichas = { columnas: [{ id: 'nombre', nombre: 'Objeto' }, { id: 'mano', nombre: 'Se lleva' }, { id: 'l', nombre: 'Clic izquierdo' }, { id: 'r', nombre: 'Clic derecho' }, { id: 'q', nombre: 'Tecla Q' }],
  grupos: [['Armas', 'Arma'], ['Habilidades', 'Habilidad']].map(([t, c]) => ({ titulo: t, filas: AR.filter((a) => a[1] === c).map(([n, , m, q]) => ({ nombre: n, mano: m, l: q.LMB ?? '', r: q.RMB ?? '', q: q.Q ?? '' })) })) }
const galeria = { filas: [
  { id: 'arana', titulo: 'Araña cazadora', sub: 'Enemigo. Cuadros reales del juego.', celdas: [['Idle', 'Parada'], ['Walk', 'Andar'], ['Windup', 'Preparar el salto'], ['Leap', 'Salto'], ['Land', 'Aterrizar'], ['Hit', 'Recibir golpe'], ['Death', 'Morir']]
    .map(([k, t]) => ({ id: `arana-${k}`, titulo: t, media: { tipo: 'tira', url: `img/sp_${k}.webp`, cuadros: 6 } })) },
  { id: 'heavy', titulo: 'Aventurero Heavy', sub: 'Jugador. Imágenes fijas: aún no hay cuadros grabados.', celdas: [['parado', 'Parado'], ['andar', 'Andar'], ['golpe', 'Golpe'], ['esquiva', 'Esquiva'], ['caido', 'Caído'], ['muerte', 'Morir']]
    .map(([k, t]) => ({ id: `heavy-${k}`, titulo: t, media: { tipo: 'imagen', url: `img/st_${k}.webp` } })) }] }
const celdas = { 'arana-Idle': 'bien', 'arana-Walk': 'bien', 'arana-Windup': 'error', 'arana-Leap': 'bien', 'arana-Hit': 'bien', 'heavy-parado': 'bien', 'heavy-andar': 'bien', 'heavy-golpe': 'error', 'heavy-esquiva': 'bien' }
const lienzo = { nodos: [['encargo', 'Encargo', 'hecho', 'Prompt aprobado'], ['imagen', 'Imagen', 'hecho', 'Elegida la 2 de 4', 'th_guante'], ['vistas', 'Vistas', 'hecho', 'Frente, lado y espalda', 'th_guante'],
  ['modelo', 'Modelo 3D', 'toca', 'Te toca: ¿vale este modelo?', 'th_guante'], ['ajustes', 'Ajustes', 'pendiente', 'Textura, polígonos, tamaño'], ['huesos', 'Huesos', 'pendiente', 'Esqueleto sobre el modelo'],
  ['poses', 'Poses', 'pendiente', 'Poses de prueba'], ['animacion', 'Animación', 'pendiente', 'Clips en bucle'], ['juego', 'En el juego', 'pendiente', 'Con la cámara del juego'], ['aprobar', 'Aprobar', 'pendiente', 'Entra en el juego']]
  .map(([id, titulo, estado, nota, im]) => ({ id, titulo, estado, nota, ...(im ? { imagen: `img/${im}.webp` } : {}) })),
  aristas: [['encargo', 'imagen'], ['imagen', 'vistas'], ['imagen', 'modelo'], ['vistas', 'modelo'], ['modelo', 'ajustes'], ['modelo', 'huesos'], ['huesos', 'poses'], ['poses', 'animacion'], ['ajustes', 'juego'], ['animacion', 'juego'], ['juego', 'aprobar']] }
const tableros: Record<string, { titulo: string; vista: string; descripcion: string; datos: unknown; celdas?: Record<string, string> }> = {
  armas: { titulo: 'Armas y habilidades', vista: 'red', descripcion: 'Cada línea une un objeto con lo que hace al pulsar un botón. Pasa el ratón por un objeto o por un ataque para ver sus líneas.', datos: red },
  botin: { titulo: 'Rareza del botín', vista: 'calor', descripcion: 'Probabilidad de cada rareza según de dónde sale el objeto y a qué profundidad. Cuanto más intenso el color, más sale.', datos: calor },
  fichas: { titulo: 'Armas en fichas', vista: 'fichas', descripcion: 'Cada objeto que ataca, con la mano en que se lleva y lo que hace cada botón.', datos: fichas },
  animaciones: { titulo: 'Animaciones por personaje', vista: 'galeria', descripcion: 'Cada casilla es la animación moviéndose. Clic para verla grande; clic derecho para reportar un error o darla por buena.', datos: galeria, celdas },
  guantelete: { titulo: 'Guantelete de tormenta', vista: 'lienzo', descripcion: 'Cada tarjeta es un paso. Las verdes están aprobadas; la ámbar espera tu decisión.', datos: lienzo },
}
// lo mismo que calcula vistaPrevia() en el servicio (service/src/tableros.ts)
const maxCalor = Math.max(...calor.filas.flatMap((f) => f.valores))
const previas: Record<string, unknown> = {
  armas: { tipo: 'imagen', url: 'img/ob_rusty_shortsword.webp' },
  botin: { tipo: 'calor', filas: calor.filas.slice(0, 5).map((f) => f.valores.map((v) => v / maxCalor)) },
  animaciones: { tipo: 'tira', url: 'img/sp_Idle.webp', cuadros: 6 },
  guantelete: { tipo: 'imagen', url: 'img/th_guante.webp' },
}
const vistas = [['fichas', 'Catálogo de fichas', 'muchas cosas del mismo tipo para comparar: armas con sus ataques, rarezas y peso'], ['calor', 'Tabla de calor', 'números que dependen de dos ejes: rareza por fuente y profundidad'],
  ['red', 'Red', 'qué está conectado con qué: armas y ataques, recetas y materiales'], ['galeria', 'Galería en movimiento', 'cada cosa moviéndose, una al lado de otra: animaciones, efectos'],
  ['lienzo', 'Lienzo de pasos', 'algo que se hace por etapas y pide decisiones: un modelo 3D, una pantalla']].map(([id, nombre, sirvePara]) => ({ id, nombre, sirvePara, datos: '' }))

const status = { service: true, listener: true, listenerAgeSec: 1, director: 's1', lastAckSeq: 0, lastAckAt: null, pending: 0, paused: false, pedidos: [],
  project: { name: 'Elsefall', uproject: 'Elsefall.uproject' }, workers: { alive: 3, expected: 3, text: '' }, disk: { free: 120 * 2 ** 30, low: false, text: '' }, approvals: 2 }
const play = { build: { path: 'x', builtAt: min(70), size: 1, check: null, testRunId: null, task: null, origin: { commit: 'abc', branch: 'main', builtAt: min(70), task: null, run: null }, stale: false },
  running: null, reason: null, lastPlayedBuiltAt: null }

function api(path: string): unknown {
  if (path === '/session') return { token: 'falso' }
  if (path === '/status') return status
  if (path === '/tasks') return tareas
  if (path.startsWith('/tasks/')) { const t = tareas.find((x) => x.id === decodeURIComponent(path.split('/')[2])); return t ? { task: t, runs: [], events: [], artifacts: [], testRuns: [], decision: null } : null }
  if (path === '/decisions') return decisiones
  if (path === '/approvals') return aprobaciones
  if (path === '/team') return equipo
  if (path === '/proveedores') return proveedores
  if (path === '/artifacts') return artefactos
  if (path === '/play') return play
  if (path === '/projects') return [{ name: 'Elsefall', dir: 'x', port: 1, alive: true, current: true }]
  // ESTUDIO_VACIO=1: el Estudio sin ningún tablero (Elsefall: la captura sin ventana no terminaba)
  if (path === '/tableros' && process.env.ESTUDIO_VACIO === '1') return []
  if (path === '/tableros') return Object.entries(tableros).map(([id, t]) => ({ id, titulo: t.titulo, vista: t.vista, descripcion: t.descripcion, fuente: 'Content/Mundo/Botin/Objetos.csv',
    vistaPrevia: previas[id] ?? null }))
  if (path === '/tableros/vistas') return vistas
  const tb = /^\/tableros\/([^/]+)$/.exec(path)
  if (tb && tableros[tb[1]]) { const t = tableros[tb[1]]; return { id: tb[1], ...t, fuente: 'Content/Mundo/Botin/Objetos.csv', leidoEn: new Date().toISOString(),
    celdas: Object.fromEntries(Object.entries(t.celdas ?? {}).map(([k, e]) => [k, { estado: e, nota: e === 'error' ? 'Las patas traseras atraviesan el cuerpo' : null, updatedAt: '' }])) } }
  if (path === '/resumen' || path === '/messages' || path.startsWith('/runs') || path === '/budget') return []
  return null
}

const tipos: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const enviar = (res: ServerResponse, code: number, type: string, body: string | Buffer) => { res.writeHead(code, { 'Content-Type': type, ...(real ? { 'Content-Security-Policy': CSP } : {}) }); res.end(body) }
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x'), path = url.pathname
  if (path === '/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': hola\n\n'); return }
  const img = /^\/(?:tableros\/archivo\/img\/|artifacts\/)([a-zA-Z_]+?)(?:\.webp|\/file|\/preview)$/.exec(path)
  if (img && IMG[img[1]]) return enviar(res, 200, 'image/webp', imagen(img[1]))
  if (req.method === 'POST') return enviar(res, 200, 'application/json', '{"ok":true}')
  const archivo = join(dist, path)
  if (path !== '/' && existsSync(archivo) && !archivo.endsWith('dist')) return enviar(res, 200, tipos[extname(archivo)] ?? 'application/octet-stream', readFileSync(archivo))
  const datos = api(path)
  if (datos !== null) return enviar(res, 200, 'application/json', JSON.stringify(datos))
  if (/^\/(tareas|equipo|estudio|ajustes)?/.test(path) && !extname(path)) return enviar(res, 200, 'text/html', readFileSync(join(dist, 'index.html')))
  enviar(res, 404, 'application/json', '{"error":"not_found"}')
})
await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
const origen = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`

const pantallas: [string, string][] = [['inicio', '/'], ['tareas', '/tareas'], ['modal', '/tareas?tarea=R113'], ['toca', '/tareas?ver=toca'], ['equipo', '/equipo'], ['estudio', '/estudio'],
  ['red', '/estudio/armas'], ['calor', '/estudio/botin'], ['fichas', '/estudio/fichas'], ['galeria', '/estudio/animaciones'], ['lienzo', '/estudio/guantelete']]
const solo = real ? ['tareas'] : process.env.SOLO?.split(',')
const browser = await chromium.launch()
for (const [nombre, viewport] of [['1440', { width: 1440, height: 1000 }], ['375', { width: 375, height: 812 }]] as const) {
  for (const tema of ['oscuro', 'claro'] as const) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: tema === 'oscuro' ? 'dark' : 'light' })
    if (!real) await ctx.route('https://github.com/**', (route) => route.fulfill({ contentType: 'image/webp', body: imagen(route.request().url().includes('german') ? 'av_G' : 'av_R') }))
    await ctx.addInitScript((m) => { try { localStorage.setItem('nomos.tour.v1', '1'); localStorage.setItem('nomos.tema', m); sessionStorage.setItem('nomos.token', 'falso') } catch { /* sin almacenamiento */ } }, tema)
    const page = await ctx.newPage()
    for (const [pantalla, ruta] of pantallas.filter(([p]) => !solo || solo.includes(p))) {
      await page.goto(origen + ruta)
      await page.waitForTimeout(1200)
      // el lienzo y la red se miden tras pintar; un segundo de margen para las imágenes del servicio
      // el contenido se desplaza dentro de .cuerpo: para verlo entero, la ventana crece hasta su alto y vuelve después
      const alto = await page.evaluate(() => { const c = document.querySelector('.cuerpo'); return c ? c.scrollHeight - c.clientHeight : 0 })
      const entera = !['lienzo', 'modal'].includes(pantalla) && alto > 0
      if (entera) { await page.setViewportSize({ width: viewport.width, height: viewport.height + alto }); await page.waitForTimeout(400) }
      if (real) await page.waitForFunction(() => [...document.querySelectorAll('img.av')].every((i) => (i as HTMLImageElement).complete), null, { timeout: 15_000 }).catch(() => {})
      await page.screenshot({ path: join(salida, `${real ? 'avatares' : process.env.ESTUDIO_VACIO === '1' ? `${pantalla}-vacio` : elsefall ? `${pantalla}-legible` : pantalla}-${nombre}-${tema}.png`) })
      if (entera) await page.setViewportSize(viewport)
    }
    await ctx.close()
  }
}
await browser.close()
servidor.close()
console.log(`Capturas en ${salida}`)
