import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalogo, guardar, leer, listarFichas, validar, type Ficha } from '../../service/src/ficha-ui.ts';
import { openDb } from '../../service/src/db.ts';
import { createServer } from '../../service/src/server.ts';

/** Servicio de prueba con la carpeta de datos dentro de un juego propio (las rutas /ui leen el juego). */
async function servicio() {
  const juego = join(mkdtempSync(join(tmpdir(), 'nomos-ficha-')), 'Mi Juego'), dataDir = join(juego, '.nomos');
  mkdirSync(dataDir, {recursive: true});
  const db = openDb(join(dataDir, 'nomos.db')), server = createServer(db, 'secret', 'service/web', dataDir);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as {port: number}).port}`;
  return {db, juego, base, request: (path: string) => fetch(base + path, {headers: {Authorization: 'Bearer secret'}}),
    close: async () => { await new Promise<void>(r => server.close(() => r())); db.close(); }};
}

const cat = {fuentes: ['FF_PatrickHand'], materiales: ['MI_MetalGastado']};
const buena = (): Ficha => ({pantalla: 'Inventario', version: 0, base: [1920, 1080], entrada: {ms: 200, curva: 'suave'}, raiz: {id: 'Raiz', tipo: 'caja',
  estilo: {fondo: '#101018', radio: 12, borde: {grosor: 2, color: '#6b3312'}, relleno: [16, 16, 16, 16], material: 'MI_MetalGastado'}, hijos: [
    {id: 'Titulo', tipo: 'texto', estilo: {fuente: 'FF_PatrickHand', tamanoLetra: 32, color: '#eee0c8', sombra: {x: 1, y: 2, desenfoque: 0, color: '#000000aa'}}},
    {id: 'Usar', tipo: 'boton', estilo: {ancho: 200, alto: 48, opacidad: 1}, estados: {encima: {fondo: '#ff6b17'}, pulsado: {radio: 4}},
      transicion: {ms: 120, curva: 'rebote'}, nota: 'esto va de metal gastado'}]}});
const errores = (f: unknown) => { const r = validar(f, cat); assert.equal(r.ok, false); return (r as {errores: {campo: string; motivo: string}[]}).errores; };

test('validar: una ficha buena pasa; cada valor imposible sale con su campo y motivo', () => {
  assert.equal(validar(buena(), cat).ok, true);
  const mal = buena();
  mal.raiz.estilo.radio = -3;
  assert.deepEqual(errores(mal), [{campo: 'raiz.estilo.radio', motivo: 'tiene que ser un número ≥ 0'}]);
  const color = buena(); color.raiz.hijos![0].estilo.color = 'rojo';
  assert.deepEqual(errores(color).map(e => e.campo), ['raiz.hijos[0].estilo.color']);
  const borde = buena(); borde.raiz.estilo.borde = {grosor: 2, color: '#12345'};
  assert.match(errores(borde)[0].motivo, /color mal escrito/);
  const fuente = buena(); fuente.raiz.hijos![0].estilo.fuente = 'Arial';
  assert.deepEqual(errores(fuente), [{campo: 'raiz.hijos[0].estilo.fuente', motivo: 'la fuente «Arial» no está en Content/Fuentes'}]);
  const material = buena(); material.raiz.hijos![1].estados!.encima!.material = 'M_Inventado';
  assert.deepEqual(errores(material).map(e => e.campo), ['raiz.hijos[1].estados.encima.material']);
  const repetido = buena(); repetido.raiz.hijos![1].id = 'Titulo';
  assert.deepEqual(errores(repetido), [{campo: 'raiz.hijos[1].id', motivo: 'id repetido: «Titulo»'}]);
  const tipo = buena(); (tipo.raiz.hijos![0] as {tipo: string}).tipo = 'deslizador';
  assert.match(errores(tipo)[0].motivo, /tipo desconocido «deslizador»/);
  assert.deepEqual(errores({...buena(), base: [0, 1080]}).map(e => e.campo), ['base']);
  assert.deepEqual(errores({...buena(), pantalla: '../fuera'}).map(e => e.campo), ['pantalla']);
  const raro = buena(); (raro.raiz.estilo as Record<string, unknown>).brillo = 3;
  assert.deepEqual(errores(raro)[0], {campo: 'raiz.estilo.brillo', motivo: 'campo de estilo desconocido'});
  const curva = buena(); curva.raiz.hijos![1].transicion = {ms: 100, curva: 'elastica' as 'suave'};
  assert.deepEqual(errores(curva).map(e => e.campo), ['raiz.hijos[1].transicion.curva']);
});

test('guardar y leer: la versión sube, la escritura es atómica y la ruta con espacios funciona', () => {
  const juego = join(mkdtempSync(join(tmpdir(), 'nomos-ficha-')), 'Mi Juego');
  assert.equal(leer(juego, 'Inventario'), null);
  const file = guardar(juego, buena());
  assert.equal(file, join(juego, 'Content', 'UI', 'Fichas', 'Inventario.json'));
  assert.equal(leer(juego, 'Inventario')!.version, 1);
  guardar(juego, {...buena(), version: 0});
  assert.equal(leer(juego, 'Inventario')!.version, 2, 'sube sobre la guardada aunque el editor mande una vieja');
  assert.deepEqual(readdirSync(join(juego, 'Content', 'UI', 'Fichas')), ['Inventario.json'], 'sin temporales sueltos');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).raiz.hijos[0].id, 'Titulo');
  assert.deepEqual(listarFichas(juego), ['Inventario']);
  assert.throws(() => leer(juego, '../x'), /invalid_pantalla/);
});

test('rutas /ui: catálogo del juego, PUT que valida y guarda, GET de la ficha', async () => {
  const f = await servicio(), juego = f.juego, base = f.base;
  try {
    mkdirSync(join(juego, 'Content', 'Fuentes'), {recursive: true});
    mkdirSync(join(juego, 'Content', 'UI', 'Materiales'), {recursive: true});
    mkdirSync(join(juego, 'docs', 'ui', 'muestras'), {recursive: true});
    writeFileSync(join(juego, 'Content', 'Fuentes', 'FF_PatrickHand.uasset'), '');
    writeFileSync(join(juego, 'Content', 'UI', 'Materiales', 'MI_MetalGastado.uasset'), '');
    writeFileSync(join(juego, 'docs', 'ui', 'muestras', 'MI_MetalGastado.png'), '');
    const auth = {Authorization: 'Bearer secret'};
    assert.deepEqual(await (await f.request('/ui/catalogo')).json(),
      {fuentes: ['FF_PatrickHand'], materiales: ['MI_MetalGastado'], muestras: {MI_MetalGastado: 'docs/ui/muestras/MI_MetalGastado.png'}});
    const put = (ficha: unknown, pantalla = 'Inventario') => fetch(`${base}/ui/fichas/${pantalla}`, {method: 'PUT', headers: auth, body: JSON.stringify(ficha)});
    const mala = buena(); mala.raiz.estilo.radio = -1;
    const r = await put(mala);
    assert.equal(r.status, 400);
    assert.deepEqual((await r.json()).errores, [{campo: 'raiz.estilo.radio', motivo: 'tiene que ser un número ≥ 0'}]);
    assert.equal((await f.request('/ui/fichas/Inventario')).status, 404, 'una ficha rota no llega al juego');
    assert.equal((await put(buena(), 'Otra')).status, 400);
    const ok = await put(buena());
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).version, 1);
    assert.equal((await (await f.request('/ui/fichas/Inventario')).json()).raiz.id, 'Raiz');
    assert.deepEqual(await (await f.request('/ui/fichas')).json(), ['Inventario']);
    assert.ok(f.db.prepare("select 1 from events where type='ui.ficha.guardada'").get());
    assert.equal(catalogo(juego).fuentes.length, 1);
  } finally { await f.close(); }
});
