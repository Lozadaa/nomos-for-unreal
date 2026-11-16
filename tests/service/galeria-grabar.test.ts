import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { acquire, listLeases } from '../../service/src/leases.ts';
import { pythonBin } from '../../service/src/config.ts';
import type { Command } from '../../service/src/model.ts';
import type { WorkerContext } from '../../service/src/runner.ts';
import { codificar, createGaleriaGrabar, maxBytes, scriptGaleria, type Lanzador } from '../../service/src/handlers/galeria.ts';
import { findFfmpeg } from '../../service/src/adapters/ffmpeg.ts';
import { crc32, deflateSync } from 'node:zlib';
import { removeDir } from '../remove-dir.ts';

const fixtures = join(import.meta.dirname, '..', 'fixtures', 'galerias');
const fakeFfmpeg = {bin: process.execPath, baseArgs: [join(import.meta.dirname, '..', 'fakes', 'ffmpeg.mjs')]};
const libre = () => ({freeGb: 32, editors: 0, tools: 0});

/** Juego de mentira con espacios y tildes en la ruta: .uproject, Content con malla y clips, y la galería del fixture. */
function juego(t: any) {
  const raiz = mkdtempSync(join(tmpdir(), 'nomos-galería-grabar-'));
  t.after(() => removeDir(raiz));
  const dir = join(raiz, 'Mi Juego Ñandú'), dataDir = join(dir, '.nomos');
  mkdirSync(join(dir, 'docs', 'galerias'), {recursive: true});
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dir, 'Juego.uproject'), '{}');
  cpSync(join(fixtures, 'animaciones.json'), join(dir, 'docs', 'galerias', 'animaciones.json'));
  for (const a of ['Personajes/Heavy/SK_Heavy', 'Personajes/Heavy/Anims/A_Heavy_Golpe', 'Personajes/Heavy/Anims/A_Heavy_Andar',
    'Enemigos/Esqueleto/SK_Esqueleto', 'Enemigos/Esqueleto/Anims/A_Esq_Morir']) asset(dir, a);
  const db = openDb(':memory:');
  t.after(() => db.close());
  const ctx = {db, dataDir, projectDir: dir, orca: null, git: null} as unknown as WorkerContext;
  return {dir, db, ctx};
}
function asset(dir: string, ruta: string, contenido = 'uasset') {
  const file = join(dir, 'Content', ...ruta.split('/')) + '.uasset';
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, contenido);
}
let n = 0;
const orden = (payload: object) => ({id: `galeria-${++n}`, type: 'galeria.grabar', payload, state: 'running', attempts: 1} as unknown as Command);

/** Lanzador falso: comprueba que tiene el turno, lee el trabajo y deja cuadros e informe como lo haría nomos_galeria.py. */
function falso(t: {db: any}, opts: {falla?: string[]; lanza?: string} = {}) {
  const vistos: {casillas: string[]; turno: boolean; env: Record<string, string>; script: string}[] = [];
  const lanzar: Lanzador = async (_uproject, script, env) => {
    const trabajo = JSON.parse(readFileSync(env.NOMOS_GALERIA, 'utf8'));
    vistos.push({casillas: trabajo.casillas.map((c: {id: string}) => c.id), turno: listLeases(t.db).some(l => l.path === 'editor/Juego'), env, script});
    if (opts.lanza) throw new Error(opts.lanza);
    const casillas = trabajo.casillas.map((c: {id: string; cuadros: string; clip: string}) => {
      if (opts.falla?.includes(c.id)) return {id: c.id, ok: false, error: `La animación ${c.clip} no carga o no es una animación`};
      mkdirSync(c.cuadros, {recursive: true});
      const total = trabajo.segundos * trabajo.fps;
      for (let k = 0; k < total; k++) writeFileSync(join(c.cuadros, `frame_${String(k).padStart(4, '0')}.png`), 'png');
      return {id: c.id, ok: true, cuadros: total};
    });
    writeFileSync(env.NOMOS_REPORT, JSON.stringify({casillas, errores: [], ok: true}));
    return {ok: true, error: null};
  };
  return {lanzar, vistos};
}
const datos = (dir: string) => JSON.parse(readFileSync(join(dir, 'docs', 'galerias', 'animaciones.datos.json'), 'utf8'));

test('graba cada casilla con el turno de Unreal, une con ffmpeg (VP9, sin audio) y una que falla no detiene las demás', async t => {
  const {dir, db, ctx} = juego(t), f = falso({db}, {falla: ['heavy-hombre:andar']});
  const r = await createGaleriaGrabar({lanzar: f.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones', soloPendientes: false}), ctx) as any;
  assert.equal(f.vistos.length, 1, 'una sola pasada de Unreal por lote');
  assert.deepEqual(f.vistos[0].casillas, ['heavy-hombre:golpe', 'heavy-hombre:andar', 'esqueleto:morir']);
  assert.equal(f.vistos[0].turno, true, 'graba con el turno de editor tomado');
  assert.equal(f.vistos[0].script, scriptGaleria);
  assert.deepEqual(listLeases(db), [], 'y lo suelta al acabar');
  assert.deepEqual({grabadas: r.grabadas, errores: r.errores}, {grabadas: 2, errores: 1});
  const golpe = join(dir, 'docs', 'galerias', 'animaciones', 'heavy-hombre', 'golpe.webm');
  const args = readFileSync(golpe, 'utf8');
  assert.match(args, /^mp4 falso: 72 fotogramas/, '3 s a 24 fps');
  for (const a of ['-framerate 24', '-c:v libvpx-vp9', '-pix_fmt yuv420p', '-an', '-b:v 900k', 'frame_%04d.png']) assert.ok(args.includes(a), a);
  assert.ok(args.trim().endsWith('golpe.webm'));
  const filas = datos(dir).filas;
  assert.deepEqual(filas[0].celdas.map((c: any) => [c.id, c.media?.url ?? null, c.error ?? null]), [
    ['heavy-hombre:golpe', 'docs/galerias/animaciones/heavy-hombre/golpe.webm', null],
    ['heavy-hombre:andar', null, 'La animación /Game/Personajes/Heavy/Anims/A_Heavy_Andar no carga o no es una animación'],
  ]);
  assert.equal(filas[1].celdas[0].media.url, 'docs/galerias/animaciones/esqueleto/morir.webm');
  assert.ok(existsSync(join(dir, 'docs', 'galerias', 'animaciones', 'esqueleto', 'morir.webm')));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'docs', 'tableros', 'animaciones.json'), 'utf8')),
    {id: 'animaciones', titulo: 'Animaciones', vista: 'galeria', fuente: {tipo: 'json', archivo: 'docs/galerias/animaciones.datos.json'}});
  assert.ok(!existsSync(dirname(f.vistos[0].env.NOMOS_GALERIA)), 'los cuadros y el trabajo se borran');
});

test('si Unreal falla, suelta el turno igual y todas las casillas del lote dicen por qué', async t => {
  const {dir, db, ctx} = juego(t), f = falso({db}, {lanza: 'El editor caliente se cerró durante el script'});
  const r = await createGaleriaGrabar({lanzar: f.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones'}), ctx) as any;
  assert.equal(f.vistos[0].turno, true);
  assert.deepEqual(listLeases(db), []);
  assert.equal(r.errores, 3);
  assert.ok(datos(dir).filas.flatMap((fl: any) => fl.celdas).every((c: any) =>
    c.media === null && c.error === 'Unreal no la grabó: El editor caliente se cerró durante el script'));
  // sin Unreal instalado la orden falla (y el turno también se suelta)
  const sin = falso({db}, {lanza: 'unreal_missing'});
  await assert.rejects(createGaleriaGrabar({lanzar: sin.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones'}), ctx), /unreal_missing/);
  assert.deepEqual(listLeases(db), []);
});

test('soloPendientes graba solo las casillas de huella distinta y conserva las demás', async t => {
  const {dir, db, ctx} = juego(t);
  const primera = falso({db});
  await createGaleriaGrabar({lanzar: primera.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones'}), ctx);
  asset(dir, 'Personajes/Heavy/Anims/A_Heavy_Andar', 'clip retocado');
  const segunda = falso({db});
  const r = await createGaleriaGrabar({lanzar: segunda.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones', soloPendientes: true}), ctx) as any;
  assert.deepEqual(segunda.vistos[0].casillas, ['heavy-hombre:andar']);
  assert.deepEqual({grabadas: r.grabadas, conservadas: r.conservadas}, {grabadas: 1, conservadas: 2});
  assert.ok(datos(dir).filas.flatMap((fl: any) => fl.celdas).every((c: any) => c.media && c.huella));
  // nada cambió: no se abre Unreal
  const tercera = falso({db});
  const s = await createGaleriaGrabar({lanzar: tercera.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones', soloPendientes: true}), ctx) as any;
  assert.equal(tercera.vistos.length, 0);
  assert.equal(s.grabadas, 0);
});

test('con Unreal ocupado por otra tarea o un editor ajeno abierto, la orden espera sin tocar nada', async t => {
  const {db, ctx} = juego(t), f = falso({db});
  acquire(db, 'run-otra', 'R12', ['editor/Juego']);
  const r = await createGaleriaGrabar({lanzar: f.lanzar, ffmpeg: () => fakeFfmpeg, probe: libre})(orden({id: 'animaciones'}), ctx) as any;
  assert.deepEqual([r.deferred, r.reason], [true, 'Espera a que R12 suelte Unreal']);
  assert.equal(f.vistos.length, 0);
  assert.deepEqual(listLeases(db).map(l => l.taskId), ['R12']);
  const ajeno = await createGaleriaGrabar({lanzar: f.lanzar, ffmpeg: () => fakeFfmpeg, probe: () => ({freeGb: 32, editors: 1, tools: 0})})(orden({id: 'animaciones'}), ctx) as any;
  assert.equal(ajeno.deferred, true);
});

test('nomos_galeria.py: plan de cuadros que cierra el bucle, encuadre por los límites y nombres (python -I, sin Unreal)', t => {
  const [py, ...pre] = pythonBin();
  const probe = spawnSync(py, [...pre, '-I', '-c', 'print(1)'], {encoding: 'utf8'});
  if (probe.status !== 0) { t.skip('sin Python en la máquina'); return; }
  const codigo = `import json, math, sys
sys.path.insert(0, sys.argv[1])
import nomos_galeria as g
assert g.unreal is None
out = {}
out['nombre'] = g.nombre_cuadro(7)
p = g.plan_cuadros(1.0, 3, 24)
out['plan'] = [len(p), p[0], p[-1], max(p) < 1.0]
p2 = g.plan_cuadros(1.4, 3, 24)
out['plan2'] = [len(p2), max(p2) < 1.4]
out['largo'] = len(g.plan_cuadros(20.0, 3, 24))
out['fija'] = g.plan_cuadros(0, 3, 24)[:2]
cam = g.camara_de({})
out['cam'] = [cam['pitch'], cam['yaw'], cam['ortografica']]
out['frente'] = g.camara_de({'camara': 'frente', 'camaraJuego': {'pitch': -60}})['pitch']
caja = g.unir([((-30, -20, 0), (30, 20, 180)), ((-50, -20, 0), (60, 25, 170))])
out['caja'] = caja
e = g.encuadre(caja, cam, 1.0)
c = tuple((a + b) / 2 for a, b in zip(*caja))
d = math.dist(e['ubicacion'], c)
f = g.adelante(*e['rotacion'][:2])
mira = [(c[i] - e['ubicacion'][i]) / d for i in range(3)]
out['mira'] = all(abs(mira[i] - f[i]) < 1e-6 for i in range(3))
r = math.sqrt(sum(((b - a) / 2) ** 2 for a, b in zip(*caja))) * 1.12
out['cabe'] = abs(r / d - math.sin(math.radians(15))) < 1e-6
o = g.encuadre(caja, {'pitch': -45, 'yaw': -135, 'fov': 30, 'ortografica': True, 'distancia': 2000}, 16 / 9)
out['ortho'] = [round(o['ortho'], 3), o['distancia'], round(2 * r * 16 / 9, 3)]
out['muestras'] = g.muestras(2.0, 5)
print(json.dumps(out))`;
  const r = spawnSync(py, [...pre, '-I', '-c', codigo, dirname(scriptGaleria)], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.nombre, 'frame_0007.png');
  assert.deepEqual(o.plan, [72, 0, 0.95833, true], 'tres vueltas de un clip de 1 s: el cuadro que sigue al último es el primero');
  assert.deepEqual(o.plan2, [67, true], 'clip de 1,4 s: dos vueltas enteras (2,8 s), no 3 s cortados a medias');
  assert.equal(o.largo, 192, 'un clip larguísimo se corta a 8 s');
  assert.deepEqual(o.fija, [0, 0]);
  assert.deepEqual(o.cam, [-35, -135, false], 'sin camaraJuego: tres cuartos a 35°');
  assert.equal(o.frente, -8);
  assert.deepEqual(o.caja, [[-50, -20, 0], [60, 25, 180]]);
  assert.equal(o.mira, true, 'la cámara mira al centro de la caja');
  assert.equal(o.cabe, true, 'la esfera de la caja toca justo el borde del campo de visión');
  assert.equal(o.ortho[0], o.ortho[2]);
  assert.equal(o.ortho[1], 2000);
  assert.deepEqual(o.muestras, [0, 0.5, 1, 1.5, 2]);
});

/** PNG RGB de w×h: fondo gris y un cuadrado que se desplaza con `k` (para que haya movimiento que codificar). */
function png(file: string, w: number, h: number, k: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dentro = Math.abs(x - (k * 9) % w) < 40 && Math.abs(y - h / 2) < 60;
    raw.set(dentro ? [230, 120, 40] : [70 + (x ^ y) % 16, 72, 80], y * (w * 3 + 1) + 1 + x * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header.set([8, 2, 0, 0, 0], 8);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

test('ffmpeg de verdad sobre cuadros de la prueba: WebM VP9 sin audio por debajo de 400 KB, en una ruta con espacios y tildes', async t => {
  const ff = findFfmpeg();
  if (!ff) { t.skip('sin ffmpeg en la máquina'); return; }
  const raiz = mkdtempSync(join(tmpdir(), 'nomos-galería-ffmpeg-'));
  t.after(() => removeDir(raiz));
  const cuadros = join(raiz, 'cuadros 0');
  mkdirSync(cuadros);
  for (let k = 0; k < 72; k++) png(join(cuadros, `frame_${String(k).padStart(4, '0')}.png`), 480, 480, k);
  const salida = join(raiz, 'Mi Juego', 'docs', 'galerias', 'animaciones', 'Araña grande', 'caída.webm');
  await codificar(ff, cuadros, 24, salida);
  const bytes = readFileSync(salida);
  assert.deepEqual([...bytes.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], 'cabecera EBML de WebM');
  assert.ok(bytes.includes(Buffer.from('V_VP9')), 'pista VP9');
  assert.ok(!bytes.includes(Buffer.from('A_OPUS')) && !bytes.includes(Buffer.from('A_VORBIS')), 'sin audio');
  assert.ok(statSync(salida).size < maxBytes, `${statSync(salida).size} bytes`);
});
