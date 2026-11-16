import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { dbFile } from '../../service/src/legacy.ts';
import { appendEvent } from '../../service/src/store.ts';
import { crear } from '../../service/src/cli-galeria.ts';
import { galeriasAfectadas, regrabarTrasIntegrar } from '../../service/src/handlers/galeria.ts';
import { cli } from '../cli-helpers.ts';
import { removeDir } from '../remove-dir.ts';

const fixtures = join(import.meta.dirname, '..', 'fixtures', 'galerias');
function juego(t: any) {
  const raiz = mkdtempSync(join(tmpdir(), 'nomos-galería-cli-'));
  t.after(() => removeDir(raiz));
  const dir = join(raiz, 'Mi Juego'), dataDir = join(dir, '.nomos');
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dir, 'Juego.uproject'), '{}');
  return {dir, dataDir};
}
const comandos = (db: any) => db.prepare(`select type, payload from commands where type='galeria.grabar' order by rowid`).all()
  .map((r: any) => JSON.parse(r.payload));
const integrar = (db: any, files: string[]) => appendEvent(db, 'integration.completed', null, {taskId: 'T1', runId: 'r1', files});

test('galeria crear rechaza una definición inválida diciendo qué falta; una válida queda en docs/galerias', t => {
  const {dir, dataDir} = juego(t);
  const mala = cli(dataDir, 'galeria', 'crear', '--file', join(fixtures, 'sin-malla.json'));
  assert.equal(mala.status, 1);
  assert.match(mala.stderr, /Falta "malla" en la fila light-mujer/);
  assert.ok(!existsSync(join(dir, 'docs', 'galerias', 'sin-malla.json')));
  const otra = join(dir, 'otra.json');
  writeFileSync(otra, JSON.stringify({id: 'x', filas: [{id: 'a', titulo: 'A', malla: '/Game/SK_A', clips: []}]}));
  assert.throws(() => crear(dir, otra), /Falta "titulo"\nFalta "clips" en la fila a/);
  const buena = cli(dataDir, 'galeria', 'crear', '--file', join(fixtures, 'animaciones.json'));
  assert.equal(buena.status, 0, buena.stderr);
  assert.equal(buena.stdout.trim(), 'docs/galerias/animaciones.json');
  assert.equal(JSON.parse(readFileSync(join(dir, 'docs', 'galerias', 'animaciones.json'), 'utf8')).titulo, 'Animaciones');
  const lista = cli(dataDir, 'galeria', 'listar');
  assert.equal(lista.stdout.trim(), 'animaciones  Animaciones  sin grabar');
});

test('galeria grabar encola galeria.grabar (solo lo pendiente salvo --todo)', t => {
  const {dir, dataDir} = juego(t);
  crear(dir, join(fixtures, 'animaciones.json'));
  assert.equal(cli(dataDir, 'galeria', 'grabar', 'animaciones').status, 0);
  const todo = cli(dataDir, 'galeria', 'grabar', 'animaciones', '--todo');
  assert.equal(todo.status, 0, todo.stderr);
  const db = openDb(dbFile(dataDir));
  try {
    assert.deepEqual(comandos(db), [{projectDir: dir, id: 'animaciones', soloPendientes: true}, {projectDir: dir, id: 'animaciones', soloPendientes: false}]);
    assert.equal(db.prepare(`select lane from commands where type='galeria.grabar' limit 1`).get()!.lane, 'long', 'abre Unreal: carril largo');
  } finally { db.close(); }
  assert.match(cli(dataDir, 'galeria', 'grabar', 'no-existe').stderr, /No existe la galería no-existe/);
});

test('tras una integración que toca un clip de la galería se encola una sola orden; una que no toca nada no encola', t => {
  const {dir, dataDir} = juego(t);
  crear(dir, join(fixtures, 'animaciones.json'));
  const db = openDb(':memory:');
  t.after(() => db.close());
  integrar(db, ['Content/Personajes/Heavy/Anims/A_Heavy_Golpe.uasset']);
  assert.deepEqual(regrabarTrasIntegrar(db, dataDir, dir), [], 'la primera pasada arranca en el presente: no regraba la historia');
  integrar(db, ['Source/Juego/Algo.cpp', 'Content/Mapas/L_Dungeon.umap', 'docs/gdd.md']);
  assert.deepEqual(regrabarTrasIntegrar(db, dataDir, dir), []);
  assert.deepEqual(comandos(db), []);
  integrar(db, ['Content/Personajes/Heavy/Anims/A_Heavy_Golpe.uasset', 'Content/Personajes/Heavy/SK_Heavy.uasset']);
  integrar(db, ['Content/Personajes/Heavy/Anims/A_Heavy_Golpe.uasset']);
  assert.deepEqual(regrabarTrasIntegrar(db, dataDir, dir), ['animaciones']);
  assert.deepEqual(comandos(db), [{projectDir: dir, id: 'animaciones', soloPendientes: true}], 'una sola orden por dos integraciones');
  assert.deepEqual(regrabarTrasIntegrar(db, dataDir, dir), [], 'lo visto no se vuelve a mirar');
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'galeria-cursor.json'), 'utf8')).seq > 0, true);
});

test('afecta a la galería un clip nuevo que cae en un patrón, la malla o un material declarado; no un clip de otra carpeta', t => {
  const {dir} = juego(t);
  crear(dir, join(fixtures, 'animaciones.json'));
  assert.deepEqual(galeriasAfectadas(dir, ['Content/Enemigos/Arana/Anims/A_Arana_Saltar.uasset']), ['animaciones'], 'la araña estrena animación');
  assert.deepEqual(galeriasAfectadas(dir, ['Content/Enemigos/Esqueleto/SK_Esqueleto.uasset']), ['animaciones']);
  assert.deepEqual(galeriasAfectadas(dir, ['Content/Enemigos/Arana/Otros/A_Arana_Saltar.uasset', 'Content/Enemigos/Arana/Anims/B_Arana.uasset']), []);
  const def = JSON.parse(readFileSync(join(fixtures, 'animaciones.json'), 'utf8'));
  def.id = 'materiales'; def.filas[0].materiales = ['/Game/Personajes/Heavy/M_Heavy'];
  const f = join(dir, 'm.json');
  writeFileSync(f, JSON.stringify(def));
  crear(dir, f);
  assert.deepEqual(galeriasAfectadas(dir, ['Content/Personajes/Heavy/M_Heavy.uasset']), ['materiales']);
});

test('un juego sin galerías no deja cursor ni encola nada', t => {
  const {dir, dataDir} = juego(t);
  const db = openDb(':memory:');
  t.after(() => db.close());
  integrar(db, ['Content/X.uasset']);
  assert.deepEqual(regrabarTrasIntegrar(db, dataDir, dir), []);
  assert.ok(!existsSync(join(dataDir, 'galeria-cursor.json')));
});
