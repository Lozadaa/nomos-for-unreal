import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { createServer } from '../../service/src/server.ts';
import { leerDefiniciones, parseCsv, resolver, validar, VISTAS, type Definicion } from '../../service/src/tableros.ts';
import { cliPath } from '../cli-helpers.ts';
import { removeDir } from '../remove-dir.ts';

const fuente = join(import.meta.dirname, '../fixtures/tableros');

/** Un juego con los dos tableros de ejemplo (armas y rareza, recortados de Elsefall) y su servicio en un puerto libre. */
async function juego() {
  const root = mkdtempSync(join(tmpdir(), 'nomos-tableros-')), dir = join(root, 'Juego'), dataDir = join(dir, '.nomos');
  cpSync(fuente, dir, {recursive: true});
  mkdirSync(dataDir, {recursive: true});
  const db = openDb(join(dataDir, 'nomos.db'));
  const server = createServer(db, 'secret', 'service/web', dataDir);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const request = (path: string, data?: unknown) => fetch(base + path, {method: data === undefined ? 'GET' : 'POST', headers: {Authorization: 'Bearer secret'},
    ...(data === undefined ? {} : {body: JSON.stringify(data)})});
  return {dir, dataDir, db, request, async close() { await new Promise<void>(r => server.close(() => r())); db.close(); removeDir(root); }};
}

test('tableros: parseCsv entiende comas entre comillas, comillas dobladas, saltos dentro de comillas y líneas vacías', () => {
  const filas = parseCsv('﻿Nombre,Profundidad,Nota\r\n\r\nRusty,"Upper, Depths","dice ""hola"""\n\nCodex,Abyss,"dos\nlíneas"\n,,\n');
  assert.deepEqual(filas, [
    {Nombre: 'Rusty', Profundidad: 'Upper, Depths', Nota: 'dice "hola"'},
    {Nombre: 'Codex', Profundidad: 'Abyss', Nota: 'dos\nlíneas'},
  ]);
  assert.deepEqual(parseCsv(''), []);
});

test('tableros: la red de armas da sus objetos, sus ataques y un enlace por botón desde la columna Acciones', () => {
  const [armas] = leerDefiniciones(join(fuente)).filter(d => d.id === 'armas');
  const t = resolver(fuente, armas);
  assert.equal(t.aviso, undefined);
  const datos = t.datos as any;
  assert.deepEqual(datos.izquierda.map((o: any) => o.titulo), ['Rusty Shortsword', 'Ancient Greatsword', 'Ember Blade', 'Chrono Halberd', 'Spark Dagger', 'Storm Gauntlet',
    'Bone Bow', 'Old Shield', 'Infernal Staff', 'Temporal Codex'], 'solo armas y habilidades: el tomo y la poción se filtran');
  assert.deepEqual(datos.derecha.map((a: any) => a.titulo), ['Slash', 'Heavy Slash', 'Blade Wave', 'Shock Jab', 'Chain Lightning', 'Draw Shot', 'Shield Bash', 'Fireball',
    'Flame Burst', 'Fire Wall', 'Time Bolt']);
  assert.deepEqual(datos.clases, [{id: 'LMB', nombre: 'Clic izquierdo'}, {id: 'RMB', nombre: 'Clic derecho'}, {id: 'Q', nombre: 'Tecla Q'}]);
  assert.deepEqual(datos.enlaces.filter((e: any) => e.de === 'rusty-shortsword'), [
    {de: 'rusty-shortsword', a: 'slash', clase: 'LMB'}, {de: 'rusty-shortsword', a: 'heavy-slash', clase: 'RMB'}, {de: 'rusty-shortsword', a: 'blade-wave', clase: 'Q'}]);
  assert.equal(datos.enlaces.filter((e: any) => e.a === 'slash').length, 4, 'cuatro armas comparten Slash');
  assert.equal(datos.izquierda[0].imagen, 'Arte/Iconos/rusty_shortsword.png');
  assert.equal(datos.izquierda[1].imagen, undefined);
});

test('tableros: un CSV con más campos que cabecera avisa y sigue; con "cabecera" a mano, Acciones lee su columna', () => {
  // recorte de Objetos.csv de Elsefall: 13 nombres, 14 campos por fila (una columna sin nombre entre Variante y Uso)
  // y una segunda línea que empieza vacía y la nombra
  const root = mkdtempSync(join(tmpdir(), 'nomos-csv-'));
  try {
    const nombres = ['Nombre', 'Categoria', 'Tema', 'Profundidad', 'RarezaMin', 'RarezaMax', 'Peso', 'Variante', 'Uso', 'Icono', 'Fuente', 'Notas', 'Acciones'];
    writeFileSync(join(root, 'Objetos.csv'), [nombres.join(','), ',,,,,,,,Manos,,,,,',
      'Rusty Shortsword,Arma,Skeleton,"Upper, Depths",Común,Poco común,3,Oxidada,mano derecha,Equipar,,Cofre,,LMB:Slash|RMB:Heavy Slash|Q:Blade Wave',
      'Old Shield,Arma,Skeleton,Upper,Común,Rara,4,,mano izquierda,Equipar,,Cofre,,RMB:Shield Bash', ''].join('\n'));
    const def: Definicion = {id: 'armas', titulo: 'Armas', vista: 'red', fuente: {tipo: 'csv', archivo: 'Objetos.csv', columnas: {titulo: 'Nombre', enlaces: 'Acciones'}}};
    const sin = resolver(root, def);
    assert.equal(sin.aviso, 'Las filas tienen 14 campos y la cabecera 13: revisa las columnas');
    assert.equal((sin.datos as any).izquierda.length, 2, 'la línea de debajo de la cabecera que empieza vacía no es un dato');
    const cabecera = [...nombres.slice(0, 8), 'Manos', ...nombres.slice(8)];
    assert.equal(validar({...def, fuente: {...def.fuente, cabecera}}).ok, true);
    assert.equal(validar({...def, fuente: {...def.fuente, cabecera: 'Nombre'}}).ok, false);
    const con = resolver(root, {...def, fuente: {...def.fuente, cabecera}});
    assert.equal(con.aviso, undefined);
    const datos = con.datos as any;
    assert.deepEqual(datos.enlaces.filter((e: any) => e.de === 'rusty-shortsword').map((e: any) => `${e.clase}:${datos.derecha.find((d: any) => d.id === e.a).titulo}`).join('|'),
      'LMB:Slash|RMB:Heavy Slash|Q:Blade Wave');
  } finally { removeDir(root); }
});

test('tableros: la tabla de calor de rareza da 14 filas por 5 columnas', () => {
  const rareza = leerDefiniciones(fuente).find(d => d.id === 'rareza')!;
  const datos = resolver(fuente, rareza).datos as any;
  assert.deepEqual(datos.columnas, ['Común', 'Poco común', 'Rara', 'Épica', 'Legendaria']);
  assert.equal(datos.unidad, '%');
  assert.equal(datos.filas.length, 14);
  assert.ok(datos.filas.every((f: any) => f.valores.length === 5));
  assert.deepEqual(datos.filas[8], {titulo: 'Cofre temático', sub: 'Abyss', valores: [2, 10, 25, 38, 25]});
});

test('tableros: sin archivo o con columnas distintas, datos vacíos y un aviso en una frase; nunca lanza', () => {
  const sin: Definicion = {id: 'x', titulo: 'X', vista: 'red', fuente: {tipo: 'csv', archivo: 'Content/Mundo/Botin/NoEsta/Objetos.csv', columnas: {titulo: 'Nombre', enlaces: 'Acciones'}}};
  const t = resolver(fuente, sin);
  assert.equal(t.aviso, 'No encuentro Content/Mundo/Botin/NoEsta/Objetos.csv');
  assert.deepEqual(t.datos, {izquierda: [], derecha: [], enlaces: [], clases: []});
  const otras = resolver(fuente, {...sin, vista: 'fichas', fuente: {tipo: 'csv', archivo: 'Content/Mundo/Botin/Rareza.csv', columnas: {nombre: 'Nombre', peso: 'Peso'}}});
  assert.equal(otras.aviso, 'A Content/Mundo/Botin/Rareza.csv le faltan las columnas Nombre, Peso');
  assert.deepEqual(otras.datos, {columnas: [], grupos: []});
  const roto = resolver(fuente, {id: 'j', titulo: 'J', vista: 'lienzo', fuente: {tipo: 'json', archivo: 'Content/Mundo/Botin/Rareza.csv'}});
  assert.match(roto.aviso!, /^No pude leer Content\/Mundo\/Botin\/Rareza\.csv/);
  assert.equal(resolver(fuente, {...sin, fuente: {...sin.fuente, archivo: '../fuera.csv'}}).aviso, 'El archivo ../fuera.csv está fuera de la carpeta del juego');
});

test('tableros: crear valida contra el catálogo y copia a docs/tableros; una vista desconocida se rechaza con las válidas', async () => {
  const j = await juego();
  try {
    assert.equal(VISTAS.length, 5);
    assert.deepEqual(validar({id: 'enemigos', titulo: 'Enemigos', vista: 'mapa', fuente: {tipo: 'json', archivo: 'a.json'}}),
      {ok: false, motivo: 'Vista desconocida «mapa»; las válidas son fichas, calor, red, galeria, lienzo'});
    const file = join(j.dir, 'def.json');
    writeFileSync(file, JSON.stringify({id: 'enemigos', titulo: 'Enemigos', vista: 'mapa', fuente: {tipo: 'json', archivo: 'a.json'}}));
    const mal = spawnSync(process.execPath, [cliPath, 'tablero', 'crear', '--file', file, '--data', j.dataDir], {encoding: 'utf8'});
    assert.notEqual(mal.status, 0); assert.match(mal.stderr, /las válidas son fichas, calor, red, galeria, lienzo/);
    writeFileSync(file, JSON.stringify({id: 'fichas-armas', titulo: 'Armas en fichas', vista: 'fichas', fuente: {tipo: 'csv', archivo: 'Content/Mundo/Botin/Objetos.csv',
      filtro: {Categoria: ['Arma']}, columnas: {grupo: 'Tema', nombre: 'Nombre', peso: 'Peso'}}}));
    const bien = spawnSync(process.execPath, [cliPath, 'tablero', 'crear', '--file', file, '--data', j.dataDir], {encoding: 'utf8'});
    assert.equal(bien.status, 0, bien.stderr);
    assert.ok(existsSync(join(j.dir, 'docs/tableros/fichas-armas.json')));
    const listar = JSON.parse(spawnSync(process.execPath, [cliPath, 'tablero', 'listar', '--data', j.dataDir], {encoding: 'utf8'}).stdout);
    assert.deepEqual(listar.map((t: any) => t.id), ['armas', 'fichas-armas', 'rareza']);
    const ver = JSON.parse(spawnSync(process.execPath, [cliPath, 'tablero', 'ver', 'fichas-armas', '--data', j.dataDir], {encoding: 'utf8'}).stdout);
    assert.deepEqual(ver.datos.grupos.map((g: any) => g.titulo), ['Skeleton', 'Golem', 'Temporal', 'Robot']);
    assert.deepEqual(ver.datos.columnas, [{id: 'nombre', nombre: 'Nombre'}, {id: 'peso', nombre: 'Peso'}]);
    const vistas = JSON.parse(spawnSync(process.execPath, [cliPath, 'tablero', 'vistas', '--data', j.dataDir], {encoding: 'utf8'}).stdout);
    assert.deepEqual(vistas.map((v: any) => v.id), ['fichas', 'calor', 'red', 'galeria', 'lienzo']);
  } finally { await j.close(); }
});

test('tableros: rutas de lista, catálogo, resuelto, casillas, reportes y archivos limitados a la carpeta del juego', async () => {
  const j = await juego();
  try {
    writeFileSync(join(j.dir, 'docs/tableros/anim.json'), JSON.stringify({id: 'anim', titulo: 'Animaciones', vista: 'galeria', fuente: {tipo: 'json', archivo: 'docs/tableros/anim-datos.json'}}));
    writeFileSync(join(j.dir, 'docs/tableros/anim-datos.json'), JSON.stringify({filas: [{id: 'arana', titulo: 'Araña cazadora', celdas: [
      {id: 'arana-salto', titulo: 'Preparar el salto', media: {tipo: 'tira', url: 'Arte/arana_salto.png', cuadros: 6}},
      {id: 'arana-andar', titulo: 'Andar', media: {tipo: 'video', url: 'Arte/arana_andar.mp4'}}]}]}));
    mkdirSync(join(j.dir, 'Arte'), {recursive: true}); writeFileSync(join(j.dir, 'Arte/arana_salto.png'), 'png');
    writeFileSync(join(j.dir, '..', 'secreto.png'), 'no');

    const lista = await (await j.request('/tableros')).json() as any[];
    assert.deepEqual(lista.map(t => [t.id, t.vista]), [['anim', 'galeria'], ['armas', 'red'], ['rareza', 'calor']]);
    assert.equal(lista[0].datos, undefined, 'la lista no lleva datos');
    assert.deepEqual(lista[0].vistaPrevia, {tipo: 'tira', url: 'Arte/arana_salto.png', cuadros: 6}, 'galería: el medio de su primera casilla');
    assert.deepEqual(lista[1].vistaPrevia, {tipo: 'imagen', url: 'Arte/Iconos/rusty_shortsword.png'}, 'red: la primera imagen de sus datos');
    assert.equal(lista[2].vistaPrevia.tipo, 'calor'); assert.deepEqual(lista[2].vistaPrevia.filas[0], [1, 0.38, 0.12, 0.03, 0]);
    assert.equal(((await (await j.request('/tableros/vistas')).json()) as any[]).length, 5);
    const armas = await (await j.request('/tableros/armas')).json() as any;
    assert.equal(armas.datos.izquierda.length, 10); assert.deepEqual(armas.celdas, {});
    assert.equal((await j.request('/tableros/no-existe')).status, 404);

    // estado de una casilla: se guarda y vuelve en GET
    assert.equal((await j.request('/tableros/anim/celdas/arana-salto', {estado: 'regular'})).status, 400);
    assert.equal((await j.request('/tableros/anim/reportes', {})).status, 200);
    assert.deepEqual(await (await j.request('/tableros/anim/reportes', {})).json(), {taskId: null, reportes: 0}, 'sin errores, ninguna tarea');
    assert.equal((await j.request('/tableros/anim/celdas/arana-salto', {estado: 'error', nota: 'Las patas traseras atraviesan el cuerpo'})).status, 200);
    assert.equal((await j.request('/tableros/anim/celdas/arana-andar', {estado: 'error', nota: 'Patina'})).status, 200);
    assert.equal((await j.request('/tableros/anim/celdas/arana-salto', {estado: 'error', nota: 'Las patas traseras atraviesan el cuerpo'})).status, 200);
    const anim = await (await j.request('/tableros/anim')).json() as any;
    assert.equal(anim.celdas['arana-salto'].estado, 'error'); assert.equal(anim.celdas['arana-andar'].nota, 'Patina');

    const reporte = await (await j.request('/tableros/anim/reportes', {})).json() as any;
    assert.equal(reporte.reportes, 2);
    const tareas = await (await j.request('/tasks')).json() as any[];
    assert.equal(tareas.length, 1, 'una sola tarea con todos los reportes');
    assert.match(tareas[0].spec, /Araña cazadora, Preparar el salto: Las patas traseras atraviesan el cuerpo/);
    assert.match(tareas[0].spec, /Araña cazadora, Andar: Patina/);

    // archivos del juego: sí dentro, nunca fuera de su carpeta
    const img = await j.request('/tableros/archivo/Arte/arana_salto.png');
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.equal(await img.text(), 'png');
    for (const ruta of ['/tableros/archivo/..%2Fsecreto.png', '/tableros/archivo/Arte/..%2F..%2Fsecreto.png', '/tableros/archivo/Content/Mundo/Botin/Objetos.csv'])
      assert.equal((await j.request(ruta)).status, 404, ruta);
  } finally { await j.close(); }
});
