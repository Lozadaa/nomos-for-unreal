import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../service/src/db.ts';
import { cargar, crear, decidir, guardar, rehacer, siguiente, tarjeta, type Taller } from '../../service/src/talleres/modelo.ts';

const estados = (t: Taller) => Object.fromEntries(t.tarjetas.map(c => [c.id, c.estado]));
/** Simula que la tarjeta terminó y espera decisión, con una versión nueva. */
function hecha(db: ReturnType<typeof openDb>, t: Taller, id: string, creditos = 0) {
  const c = tarjeta(cargar(db, t.id), id);
  guardar(db, t.id, {...c, estado: 'espera decisión', versiones: [...c.versiones, {n: c.versiones.length + 1, artefactos: [`${id}.png`], creditos, creada: 'ahora'}]});
}

test('plantilla 3d: orden y dependencias exactas; sin huesos nacen omitidas', () => {
  const db = openDb(':memory:');
  const t = crear(db, {plantilla: '3d', titulo: 'Espada de brasas'});
  assert.deepEqual(t.tarjetas.map(c => [c.id, c.dependeDe]), [
    ['encargo', []], ['imagen', ['encargo']], ['vistas', ['imagen']], ['modelo', ['imagen', 'vistas']], ['ajustes', ['modelo']],
    ['huesos', ['modelo', 'ajustes']], ['poses', ['huesos']], ['animacion', ['poses']], ['en-el-juego', ['modelo', 'ajustes', 'animacion']],
    ['aprobar', ['en-el-juego']]]);
  assert.deepEqual([estados(t).huesos, estados(t).poses, estados(t).animacion], ['omitida', 'omitida', 'omitida']);
  assert.equal(t.decide, 'persona');
  const p = crear(db, {plantilla: '3d', titulo: 'Esqueleto', conHuesos: true, decide: 'director'});
  assert.equal(estados(p).huesos, 'pendiente');
  assert.equal(p.decide, 'director');
  assert.deepEqual(tarjeta(p, 'vistas').opcional, true);
});

test('plantilla ui: ocho tarjetas en cadena', () => {
  const db = openDb(':memory:');
  const t = crear(db, {plantilla: 'ui', titulo: 'Inventario'});
  assert.deepEqual(t.tarjetas.map(c => [c.id, c.dependeDe.join()]), [['encargo', ''], ['maqueta', 'encargo'], ['estados', 'maqueta'],
    ['en-unreal', 'estados'], ['comparar', 'en-unreal'], ['ajustes', 'comparar'], ['en-partida', 'ajustes'], ['aprobar', 'en-partida']]);
  assert.throws(() => crear(db, {plantilla: 'ui', titulo: ' '}), /invalid_titulo/);
});

test('camino de un objeto sin huesos: siguiente en cada punto y salto de ajustes a en-el-juego', () => {
  const db = openDb(':memory:');
  let t = crear(db, {plantilla: '3d', titulo: 'Cofre'});
  const paso = (id: string) => { assert.equal(siguiente(t)?.id, id); hecha(db, t, id); t = decidir(db, t.id, id, {accion: 'aprobar'}); };
  paso('encargo'); paso('imagen');
  assert.equal(siguiente(t)?.id, 'vistas');
  t = decidir(db, t.id, 'vistas', {accion: 'aprobar'});   // opcional sin hacer: se salta
  assert.equal(tarjeta(t, 'vistas').estado, 'omitida');
  paso('modelo'); paso('ajustes');
  assert.equal(siguiente(t)?.id, 'en-el-juego');
  paso('en-el-juego'); paso('aprobar');
  assert.equal(siguiente(t), null);
  assert.equal(tarjeta(t, 'modelo').elegida, 1);
});

test('decidir: aprobar fija la elegida; ajustar y otra vuelven a pendiente conservando versiones', () => {
  const db = openDb(':memory:');
  let t = crear(db, {plantilla: '3d', titulo: 'Guantelete'});
  assert.throws(() => decidir(db, t.id, 'encargo', {accion: 'aprobar'}), /tarjeta_no_espera/);
  hecha(db, t, 'encargo'); t = decidir(db, t.id, 'encargo', {accion: 'aprobar'});
  hecha(db, t, 'imagen'); hecha(db, t, 'imagen');
  assert.equal(siguiente(t = cargar(db, t.id)), null, 'la que espera no deja pasar a la siguiente');
  t = decidir(db, t.id, 'imagen', {accion: 'ajustar', nota: 'sin capa', parametros: {cantidad: 2}, version: 1});
  let c = tarjeta(t, 'imagen');
  assert.equal(c.estado, 'pendiente');
  assert.deepEqual(c.parametros, {cantidad: 2, nota: 'sin capa', base: 1});
  assert.equal(c.versiones.length, 2);
  hecha(db, t, 'imagen');
  t = decidir(db, t.id, 'imagen', {accion: 'otra'});
  c = tarjeta(t, 'imagen');
  assert.deepEqual(c.parametros, {cantidad: 2}, 'otra no cambia parámetros ni arrastra la nota');
  hecha(db, t, 'imagen');
  t = decidir(db, t.id, 'imagen', {accion: 'aprobar', version: 2});
  assert.equal(tarjeta(t, 'imagen').elegida, 2);
  assert.equal(siguiente(t)?.id, 'vistas');
  assert.throws(() => decidir(db, t.id, 'imagen', {accion: 'aprobar', version: 9}), /tarjeta_no_espera|unknown_version/);
});

test('rehacer marca por rehacer solo las descendientes aprobadas y no toca las demás', () => {
  const db = openDb(':memory:');
  let t = crear(db, {plantilla: '3d', titulo: 'Escudo'});
  for (const id of ['encargo', 'imagen']) { hecha(db, t, id); t = decidir(db, t.id, id, {accion: 'aprobar'}); }
  t = decidir(db, t.id, 'vistas', {accion: 'aprobar'});
  hecha(db, t, 'modelo'); t = decidir(db, t.id, 'modelo', {accion: 'aprobar'});
  hecha(db, t, 'ajustes');   // espera decisión: no estaba aprobada
  t = rehacer(db, t.id, 'imagen');
  assert.deepEqual(estados(t), {encargo: 'aprobada', imagen: 'pendiente', vistas: 'omitida', modelo: 'por rehacer', ajustes: 'espera decisión',
    huesos: 'omitida', poses: 'omitida', animacion: 'omitida', 'en-el-juego': 'pendiente', aprobar: 'pendiente'});
  assert.equal(tarjeta(t, 'modelo').versiones.length, 1, 'el modelo hecho no se pierde');
  assert.equal(siguiente(t)?.id, 'imagen');
});
