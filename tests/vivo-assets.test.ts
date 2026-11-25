import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../service/src/db.ts';
import { createServer } from '../service/src/server.ts';
import { ackEvent, createMessage } from '../service/src/store.ts';
import { renderDirectorBrief } from '../service/src/director.ts';
import { validarBloques } from '../service/src/vivo/bloques.ts';
import { registrarPaso } from '../service/src/vivo/pasos.ts';
import { inventarioAssets } from '../service/src/unity/assets.ts';
import { baseUrl, token } from './helpers.ts';
import { removeDir } from './remove-dir.ts';

const cliTs = join(import.meta.dirname, '..', 'service', 'src', 'cli.ts');

/** Un juego de Unity con `Assets/Feel` y una caché de la Asset Store falsa: Feel (1 MB) y Big Pack (51 MB, disperso). */
async function juego(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-assets-')), proyecto = join(root, 'Juego'), dataDir = join(proyecto, '.nomos'), cache = join(root, 'Asset Store-5.x');
  mkdirSync(dataDir, {recursive: true}); mkdirSync(join(proyecto, 'ProjectSettings')); mkdirSync(join(proyecto, 'Assets', 'Feel'), {recursive: true});
  writeFileSync(join(proyecto, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.6.0f1\n');
  mkdirSync(join(proyecto, 'Packages'));
  writeFileSync(join(proyecto, 'Packages', 'manifest.json'), JSON.stringify({dependencies: {'com.unity.ugui': '2.0.0',
    'jp.hadashikick.vcontainer': 'https://github.com/hadashiA/VContainer.git?path=VContainer/Assets/VContainer'}}, null, 2));
  mkdirSync(join(cache, 'More Mountains', 'ScriptingEffects'), {recursive: true}); mkdirSync(join(cache, 'Grandes', '3D ModelsProps'), {recursive: true});
  writeFileSync(join(cache, 'More Mountains', 'ScriptingEffects', 'Feel.unitypackage'), Buffer.alloc(1048576));
  const grande = join(cache, 'Grandes', '3D ModelsProps', 'Big Pack.unitypackage');
  writeFileSync(grande, ''); truncateSync(grande, 51 * 1048576);
  writeFileSync(join(cache, 'Grandes', '3D ModelsProps', 'leeme.txt'), 'no es un paquete');
  const antes = process.env.NOMOS_ASSET_STORE;
  process.env.NOMOS_ASSET_STORE = cache;
  const db = openDb(':memory:'), web = mkdtempSync(join(tmpdir(), 'nomos-web-'));
  writeFileSync(join(web, 'index.html'), '<!doctype html>');
  const server = createServer(db, token, web, dataDir);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {
    if (antes === undefined) delete process.env.NOMOS_ASSET_STORE; else process.env.NOMOS_ASSET_STORE = antes;
    server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); db.close(); removeDir(root); removeDir(web);
  });
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(baseUrl(server) + path, {method, headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json() as any};
  };
  const nomos = (...args: string[]) => promisify(execFile)(process.execPath, [cliTs, 'unity', ...args, '--proyecto', proyecto, '--data', join(root, 'sin-servicio')],
    {windowsHide: true, env: {...process.env, NOMOS_ASSET_STORE: cache}}).then(r => ({code: 0, ...r}), (e: any) => ({code: e.code as number, stdout: e.stdout as string, stderr: e.stderr as string}));
  return {root, proyecto, dataDir, cache, db, call, nomos};
}
const ultima = (stdout: string) => JSON.parse(stdout.trim().split('\n').at(-1)!);

test('inventario: los .unitypackage de la caché con autor, categoría, MB, importado y la nota de uso', async t => {
  const g = await juego(t);
  const lista = inventarioAssets(g.proyecto, g.cache, g.db);
  assert.deepEqual(lista.map(a => a.nombre).sort(), ['Big Pack', 'Feel']);
  const feel = lista.find(a => a.nombre === 'Feel')!, grande = lista.find(a => a.nombre === 'Big Pack')!;
  assert.deepEqual([feel.autor, feel.categoria, feel.mb, feel.importado], ['More Mountains', 'ScriptingEffects', 1, true]);
  assert.match(feel.nota!, /references[\\/]assets[\\/]feel\.md$/);
  assert.deepEqual([grande.mb, grande.importado, grande.nota], [51, false, undefined]);
  assert.deepEqual(inventarioAssets(g.proyecto, join(g.root, 'no-existe')), []);
  // un paso de importar terminado lo da por importado aunque no haya Assets/<nombre>
  registrarPaso(g.db, {id: 'p1', hash: 'h', texto: 'Importo Big Pack', estado: 'ahora'});
  registrarPaso(g.db, {id: 'p1', hash: 'h', texto: 'Importo Big Pack', estado: 'hecho', asset: {nombre: 'Big Pack', ruta: grande.ruta}});
  assert.equal(inventarioAssets(g.proyecto, g.cache, g.db).find(a => a.nombre === 'Big Pack')!.importado, true);
});

test('nomos unity assets e importar: pide permiso pasado 50 MB, desconocido y editor cerrado', async t => {
  const g = await juego(t);
  const lista = await g.nomos('assets', '--json');
  assert.equal(lista.code, 0, lista.stderr);
  assert.deepEqual(JSON.parse(lista.stdout).map((a: any) => a.nombre).sort(), ['Big Pack', 'Feel']);
  const grande = await g.nomos('importar', 'big pack');
  assert.equal(grande.code, 1);
  assert.deepEqual(ultima(grande.stdout), {ok: false, error: 'pide_permiso', mb: 51});
  const nada = await g.nomos('importar', 'Odin');
  assert.equal(nada.code, 1);
  assert.deepEqual(ultima(nada.stdout), {ok: false, error: 'asset_desconocido'});
  const cerrado = await g.nomos('importar', 'Big Pack', '--si');
  assert.equal(cerrado.code, 1);
  assert.deepEqual(ultima(cerrado.stdout), {ok: false, error: 'editor_cerrado'});
});

test('asset: solo enlaces de la tienda; GET /messages trae descargado e importado al día', async t => {
  const g = await juego(t);
  const asset = {tipo: 'asset', id: 'a1', nombre: 'Feel', autor: 'More Mountains', url: 'https://assetstore.unity.com/packages/tools/particles-effects/feel-183370', motivo: 'Temblor y rebote al golpear'};
  assert.equal(validarBloques(g.db, [asset]).length, 1);
  assert.throws(() => validarBloques(g.db, [{...asset, url: 'https://example.com/packages/feel'}]), /«url» empieza por https:\/\/assetstore\.unity\.com\/packages\//);
  assert.throws(() => validarBloques(g.db, [{...asset, motivo: ''}]), /«motivo»/);
  const m = createMessage(g.db, 'que el golpe se sienta', 'unity');
  ackEvent(g.db, m.seq, 'director');
  const otros = [{...asset, id: 'a2', nombre: 'Big Pack', autor: 'Grandes'}, {...asset, id: 'a3', nombre: 'Odin', autor: 'Sirenix'}];
  assert.equal((await g.call('POST', `/messages/${m.messageId}/reply`, {text: 'Tienes Feel.', bloques: [asset, ...otros]})).status, 201);
  const bloques = (await g.call('GET', '/messages')).body.find((x: any) => x.id === m.messageId).replies[0].bloques;
  assert.deepEqual(bloques.map((b: any) => [b.nombre, b.descargado, b.importado]), [['Feel', true, true], ['Big Pack', true, false], ['Odin', false, false]]);
});

test('el brief trae una línea de assets y no pasa de 60', async t => {
  const g = await juego(t);
  const brief = renderDirectorBrief(g.db, g.dataDir);
  assert.match(brief, /Assets y paquetes: 2 assets descargados \(importados: Feel\), 10 paquetes instalables en el catálogo \(instalados: VContainer\); `nomos unity assets` \/ `nomos unity paquetes`\. Úsalos antes de escribir a mano lo que ya hacen; para instalar, pregunta\. Bibliotecas propias: Loro Kit · Fuentes \(sin instalar\), Loro Kit · UI \(sin instalar\), Loro Kit · Base \(sin instalar\)\./);
  assert.equal(brief.match(/Assets y paquetes/g)!.length, 1, 'una sola línea');
  assert.ok(brief.split('\n').length <= 60);
});

test('paquetes: el catálogo marca lo instalado; instalar pide permiso, solo lo instalable, y edita el manifest como un paso', async t => {
  const g = await juego(t);
  const lista = await g.nomos('paquetes', '--json');
  assert.equal(lista.code, 0, lista.stderr);
  const filas = JSON.parse(lista.stdout);
  assert.deepEqual(filas.filter((p: any) => p.instalado).map((p: any) => p.nombre), ['VContainer']);
  assert.deepEqual(filas.filter((p: any) => p.instalable).map((p: any) => p.nombre).sort(),
    ['LitMotion', 'LiteNetLib', 'Loro Kit · Base', 'Loro Kit · Fuentes', 'Loro Kit · Trazo', 'Loro Kit · UI', 'My-Hierarchy', 'Reflex', 'ScriptableObjectCollection', 'VContainer']);
  assert.ok(filas.find((p: any) => p.nombre === 'UniRx').estado.startsWith('no usar'));
  const manifest = () => JSON.parse(readFileSync(join(g.proyecto, 'Packages', 'manifest.json'), 'utf8')).dependencies;

  const sin = await g.nomos('paquete', 'LitMotion');
  assert.equal(sin.code, 1);
  assert.deepEqual(ultima(sin.stdout), {ok: false, error: 'pide_permiso'});
  assert.equal(manifest()['com.annulusgames.lit-motion'], undefined, 'sin --si no se toca');
  assert.equal(ultima((await g.nomos('paquete', 'Zenject', '--si')).stdout).error, 'no_instalable');
  assert.equal(ultima((await g.nomos('paquete', 'Odin', '--si')).stdout).error, 'paquete_desconocido');
  assert.equal(ultima((await g.nomos('paquete', 'VContainer', '--si')).stdout).ya, true);

  const si = await g.nomos('paquete', 'litmotion', '--si');
  assert.equal(si.code, 0, si.stderr);
  assert.deepEqual(ultima(si.stdout), {ok: true, paquete: 'com.annulusgames.lit-motion', instalado: 'LitMotion', url: 'https://github.com/annulusgames/LitMotion.git?path=src/LitMotion/Assets/LitMotion'});
  assert.equal(manifest()['com.annulusgames.lit-motion'], 'https://github.com/annulusgames/LitMotion.git?path=src/LitMotion/Assets/LitMotion');
  assert.equal(manifest()['com.unity.ugui'], '2.0.0', 'lo demás sigue igual');
  assert.equal((await g.nomos('paquete', 'LitMotion', '--quitar', '--si')).code, 0);
  assert.equal(manifest()['com.annulusgames.lit-motion'], undefined, 'deshacer es quitar la línea');
});

/** Un catálogo de prueba con las dos bibliotecas de la casa: Loro Kit · UI requiere Loro Kit · Fuentes. */
function catalogoPropio(t: TestContext, g: {root: string}) {
  const archivo = join(g.root, 'paquetes.md'), antes = process.env.NOMOS_PAQUETES;
  writeFileSync(archivo, ['| Nombre | Para qué | Paquete | URL de git (UPM) | Licencia | Último cambio | Estado | Requiere |', '|---|---|---|---|---|---|---|---|',
    '| Loro Kit · Fuentes | Fuentes libres con Font Assets; propia | com.loro.kit.fuentes | https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.fuentes#fuentes/v0.2.0 | OFL-1.1 | 2026-11-24 | instalable | — |',
    '| Loro Kit · UI | Elementos de UI Toolkit por tokens; propia | com.loro.kit.ui | https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.ui#ui/v0.4.3 | propia | 2026-11-24 | instalable | Loro Kit · Fuentes |',
    '| LitMotion | Tweens | com.annulusgames.lit-motion | https://github.com/annulusgames/LitMotion.git | MIT | 2026-11-22 | instalable |', ''].join('\n'));
  process.env.NOMOS_PAQUETES = archivo;
  t.after(() => { if (antes === undefined) delete process.env.NOMOS_PAQUETES; else process.env.NOMOS_PAQUETES = antes; });
}

test('paquetes: instalar una fila instala también lo que requiere; quitarla no arrastra a lo requerido', async t => {
  const g = await juego(t);
  catalogoPropio(t, g);
  const manifest = () => JSON.parse(readFileSync(join(g.proyecto, 'Packages', 'manifest.json'), 'utf8')).dependencies;
  const filas = JSON.parse((await g.nomos('paquetes', '--json')).stdout);
  assert.deepEqual(filas.map((p: any) => [p.nombre, p.requiere, p.propia]), [['Loro Kit · Fuentes', [], true], ['Loro Kit · UI', ['Loro Kit · Fuentes'], true], ['LitMotion', [], false]]);

  const si = await g.nomos('paquete', 'Loro Kit · UI', '--si');
  assert.equal(si.code, 0, si.stderr);
  assert.deepEqual(ultima(si.stdout).requiere, ['Loro Kit · Fuentes']);
  assert.match(manifest()['com.loro.kit.ui'], /loro-kit\.git\?path=paquetes\/com\.loro\.kit\.ui/);
  assert.match(manifest()['com.loro.kit.fuentes'], /loro-kit\.git\?path=paquetes\/com\.loro\.kit\.fuentes/);
  assert.equal(ultima((await g.nomos('paquete', 'Loro Kit · UI', '--si')).stdout).ya, true, 'con las dos puestas no hay nada que hacer');

  assert.equal((await g.nomos('paquete', 'Loro Kit · UI', '--quitar', '--si')).code, 0);
  assert.equal(manifest()['com.loro.kit.ui'], undefined);
  assert.match(manifest()['com.loro.kit.fuentes'], /loro-kit\.git\?path=paquetes\/com\.loro\.kit\.fuentes/, 'Fuentes se queda');
  const otra = await g.nomos('paquete', 'Loro Kit · UI', '--si');
  assert.equal(ultima(otra.stdout).requiere, undefined, 'Fuentes ya estaba: no se reescribe');
});

test('el brief nombra las bibliotecas propias y dice si están instaladas', async t => {
  const g = await juego(t);
  catalogoPropio(t, g);
  const manifest = join(g.proyecto, 'Packages', 'manifest.json'), m = JSON.parse(readFileSync(manifest, 'utf8'));
  m.dependencies['com.loro.kit.fuentes'] = 'https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.fuentes';
  writeFileSync(manifest, JSON.stringify(m));
  const brief = renderDirectorBrief(g.db, g.dataDir);
  assert.ok(brief.includes('Bibliotecas propias: Loro Kit · Fuentes (instalada), Loro Kit · UI (sin instalar). Antes de elegir una fuente o escribir UI, instálalas (pregunta)'
    + ' y lee `references/biblioteca-loro-kit-fuentes.md` y `references/biblioteca-loro-kit-ui.md`.'), brief);
  assert.ok(brief.split('\n').length <= 60);
});
