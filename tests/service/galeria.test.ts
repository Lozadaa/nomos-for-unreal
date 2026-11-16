import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buscarAssets, contenidoAsset, escribirDatos, escribirTablero, idDeAsset, leer, pendientes, previas, resolver,
  type Definicion } from '../../service/src/galeria.ts';
import { removeDir } from '../remove-dir.ts';

const fixtures = join(import.meta.dirname, '..', 'fixtures', 'galerias');
/** Un juego de mentira con espacios y tildes en la ruta y las galerías del fixture en docs/galerias. */
function juego(t: any): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'nomos-galería-')), 'Mi Juego Ñandú');
  mkdirSync(join(dir, 'docs', 'galerias'), {recursive: true});
  for (const f of readdirSync(fixtures)) cpSync(join(fixtures, f), join(dir, 'docs', 'galerias', f));
  t.after(() => removeDir(dirname(dir)));
  return dir;
}
const asset = (dir: string, ruta: string, contenido = 'x') => {
  const file = join(dir, 'Content', ...ruta.replace(/^\/Game\//, '').split('/')) + '.uasset';
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, contenido);
};
const encontrados: Record<string, string[]> = {
  '/Game/Personajes/Heavy/Anims/A_Heavy_*': ['/Game/Personajes/Heavy/Anims/A_Heavy_Correr', '/Game/Personajes/Heavy/Anims/A_Heavy_Andar',
    '/Game/Personajes/Heavy/Anims/A_Heavy_Golpe'],
  '/Game/Enemigos/Esqueleto/Anims/A_Esq_*': ['/Game/Enemigos/Esqueleto/Anims/A_Esq_Morir'],
};

test('dos filas y un patrón dan las casillas esperadas, ordenadas; a quien el patrón no encuentra nada no le toca', t => {
  const def = leer(juego(t), 'animaciones');
  const casillas = resolver(def, p => encontrados[p] ?? []);
  assert.deepEqual(casillas.map(c => c.id), ['heavy-hombre:golpe', 'heavy-hombre:andar', 'heavy-hombre:correr', 'esqueleto:morir']);
  const andar = casillas[1];
  assert.equal(andar.titulo, 'Andar');
  assert.equal(andar.clip, '/Game/Personajes/Heavy/Anims/A_Heavy_Andar');
  assert.equal(andar.malla, '/Game/Personajes/Heavy/SK_Heavy');
  assert.equal(andar.salida, 'docs/galerias/animaciones/heavy-hombre/andar.webm');
  assert.ok(!casillas.some(c => c.fila === 'araña'), 'la araña sin clips no tiene casillas ni error');
  assert.equal(new Set(casillas.map(c => c.huella)).size, casillas.length);
});

test('pendientes omite las casillas de la misma huella', t => {
  const def = leer(juego(t), 'animaciones'), casillas = resolver(def, p => encontrados[p] ?? []);
  const previo = casillas.slice(0, 2).map(c => ({id: c.id, huella: c.huella})).concat({id: casillas[2].id, huella: 'vieja'});
  assert.deepEqual(pendientes(casillas, previo).map(c => c.id), ['heavy-hombre:correr', 'esqueleto:morir']);
});

test('la huella sale del contenido de malla, clip y material, no de la fecha', t => {
  const dir = juego(t), def = leer(dir, 'animaciones');
  def.filas[0].materiales = ['/Game/Personajes/Heavy/M_Heavy'];
  for (const a of ['/Game/Personajes/Heavy/SK_Heavy', '/Game/Personajes/Heavy/M_Heavy', ...encontrados['/Game/Personajes/Heavy/Anims/A_Heavy_*']]) asset(dir, a);
  const buscar = (p: string) => buscarAssets(dir, p);
  const antes = resolver(def, buscar, contenidoAsset(dir));
  assert.deepEqual(antes.map(c => c.id), ['heavy-hombre:golpe', 'heavy-hombre:andar', 'heavy-hombre:correr']);
  // reescribir el mismo contenido (otra fecha) no cambia nada
  asset(dir, '/Game/Personajes/Heavy/Anims/A_Heavy_Andar');
  assert.deepEqual(pendientes(resolver(def, buscar, contenidoAsset(dir)), antes), []);
  asset(dir, '/Game/Personajes/Heavy/Anims/A_Heavy_Andar', 'otro clip');
  assert.deepEqual(pendientes(resolver(def, buscar, contenidoAsset(dir)), antes).map(c => c.id), ['heavy-hombre:andar']);
  asset(dir, '/Game/Personajes/Heavy/M_Heavy', 'otro material');
  assert.equal(pendientes(resolver(def, buscar, contenidoAsset(dir)), antes).length, 3);
});

test('escribirDatos produce exactamente el JSON del contrato, con media null y error en la que falló', t => {
  const dir = juego(t), def = leer(dir, 'animaciones'), casillas = resolver(def, p => encontrados[p] ?? []);
  escribirDatos(dir, def, casillas.map(c => c.id === 'heavy-hombre:correr' ? {casilla: c, ok: false, error: 'El clip no carga'} : {casilla: c, ok: true}));
  const datos = JSON.parse(readFileSync(join(dir, 'docs', 'galerias', 'animaciones.datos.json'), 'utf8'));
  const h = (id: string) => casillas.find(c => c.id === id)!.huella;
  assert.deepEqual(datos, {filas: [
    {id: 'heavy-hombre', titulo: 'Heavy hombre', sub: 'Jugador', celdas: [
      {id: 'heavy-hombre:golpe', titulo: 'Golpe', media: {tipo: 'video', url: 'docs/galerias/animaciones/heavy-hombre/golpe.webm'}, huella: h('heavy-hombre:golpe')},
      {id: 'heavy-hombre:andar', titulo: 'Andar', media: {tipo: 'video', url: 'docs/galerias/animaciones/heavy-hombre/andar.webm'}, huella: h('heavy-hombre:andar')},
      {id: 'heavy-hombre:correr', titulo: 'Correr', media: null, error: 'El clip no carga'}]},
    {id: 'esqueleto', titulo: 'Esqueleto', sub: 'Enemigo', celdas: [
      {id: 'esqueleto:morir', titulo: 'Morir', media: {tipo: 'video', url: 'docs/galerias/animaciones/esqueleto/morir.webm'}, huella: h('esqueleto:morir')}]},
    {id: 'araña', titulo: 'Araña', celdas: []}]});
  // la que falló no deja huella: la siguiente pasada la vuelve a intentar
  assert.deepEqual(pendientes(casillas, previas(dir, 'animaciones').filter(c => c.huella) as {id: string; huella: string}[]).map(c => c.id), ['heavy-hombre:correr']);
  escribirTablero(dir, def);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'docs', 'tableros', 'animaciones.json'), 'utf8')),
    {id: 'animaciones', titulo: 'Animaciones', vista: 'galeria', fuente: {tipo: 'json', archivo: 'docs/galerias/animaciones.datos.json'}});
  assert.deepEqual(readdirSync(join(dir, 'docs', 'galerias')).filter(f => f.endsWith('.tmp')), [], 'sin temporales a medias');
});

test('una definición sin malla dice «Falta "malla" en la fila <id>»', t => {
  const dir = juego(t);
  assert.throws(() => leer(dir, 'sin-malla'), /Falta "malla" en la fila light-mujer/);
  assert.throws(() => leer(dir, 'no-existe'), /No existe la galería no-existe/);
});

test('nombres con tildes y espacios: ids de clip declarados y patrón recursivo sobre Content', t => {
  const dir = juego(t);
  for (const a of ['/Game/Bichos/Anims/A_Araña_Caída', '/Game/Bichos/Anims/Sub/A_Araña_Salto', '/Game/Bichos/Anims/Otro']) asset(dir, a);
  assert.deepEqual(buscarAssets(dir, '/Game/Bichos/Anims/A_*'), ['/Game/Bichos/Anims/A_Araña_Caída']);
  assert.deepEqual(buscarAssets(dir, '/Game/Bichos/Anims/**/A_Araña_*'), ['/Game/Bichos/Anims/A_Araña_Caída', '/Game/Bichos/Anims/Sub/A_Araña_Salto']);
  assert.equal(idDeAsset('A_Araña_Caída', 'A_Araña_*'), 'caída');
  assert.equal(idDeAsset('A_GolpeFuerte', 'A_*'), 'golpe-fuerte');
  const def: Definicion = {id: 'bichos', titulo: 'Bichos', filas: [{id: 'Araña grande', titulo: 'Araña grande', malla: '/Game/Bichos/SK_Araña',
    clips: [{id: 'caída', titulo: 'Caída', asset: '/Game/Bichos/Anims/A_Araña_Caída'}]}]};
  const [c] = resolver(def, () => []);
  assert.equal(c.salida, 'docs/galerias/bichos/Araña grande/caída.webm');
  escribirDatos(dir, def, [{casilla: c, ok: true}]);
  assert.equal(previas(dir, 'bichos')[0].id, 'Araña grande:caída');
});
