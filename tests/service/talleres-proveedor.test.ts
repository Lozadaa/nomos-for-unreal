import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearMeshyProveedor } from '../../service/src/talleres/meshy.ts';
import { proveedorPara, type Proveedor } from '../../service/src/talleres/proveedor.ts';

/** `fetch` falso: anota cada llamada y responde lo que diga `respuesta`. Nunca sale a la red. */
function falso(respuesta: (url: string, init: RequestInit) => unknown = () => ({result: 'trabajo-1'})) {
  const llamadas: {url: string; metodo: string; cuerpo: any}[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    llamadas.push({url, metodo: init.method!, cuerpo: init.body ? JSON.parse(String(init.body)) : undefined});
    return new Response(JSON.stringify(respuesta(url, init)), {status: 200});
  }) as typeof globalThis.fetch;
  return {fetch, llamadas};
}

test('Meshy: cada operación llama a su ruta con el cuerpo esperado', async () => {
  const f = falso(), dir = mkdtempSync(join(tmpdir(), 'nomos-prov-')), png = join(dir, 'a.png');
  writeFileSync(png, Buffer.from([1, 2, 3]));
  const m = crearMeshyProveedor({apiKey: 'falsa', fetch: f.fetch, baseUrl: 'http://falso', config: {talleres: {meshy: {huesos: true}}}});
  const casos: [Parameters<Proveedor['lanzar']>[0], Record<string, unknown>, string, object][] = [
    ['texto-a-imagen', {prompt: 'espada'}, '/openapi/v1/text-to-image', {ai_model: 'nano-banana', prompt: 'espada'}],
    ['imagen-a-imagen', {prompt: 'sin capa', origen: 'img-1', multivista: true}, '/openapi/v1/image-to-image',
      {ai_model: 'nano-banana', prompt: 'sin capa', input_task_id: 'img-1', generate_multi_view: true}],
    ['imagen-a-imagen', {prompt: 'más ancho', archivos: [png]}, '/openapi/v1/image-to-image',
      {ai_model: 'nano-banana', prompt: 'más ancho', reference_image_urls: ['data:image/png;base64,AQID']}],
    ['imagen-a-3d', {origen: 'img-1'}, '/openapi/v1/image-to-3d', {input_task_id: 'img-1', ai_model: 'latest', should_texture: true}],
    ['imagenes-a-3d', {archivos: ['https://x/f.png', 'https://x/l.png']}, '/openapi/v1/multi-image-to-3d',
      {image_urls: ['https://x/f.png', 'https://x/l.png'], ai_model: 'latest', should_texture: true}],
    ['retexturizar', {origen: 'm-1', prompt: 'metal gastado'}, '/openapi/v1/retexture', {input_task_id: 'm-1', text_style_prompt: 'metal gastado'}],
    ['remallar', {origen: 'm-1', poligonos: 5000}, '/openapi/v1/remesh', {input_task_id: 'm-1', target_polycount: 5000, topology: 'triangle'}],
    ['redimensionar', {origen: 'm-1', alto: 1.2}, '/openapi/v1/resize', {input_task_id: 'm-1', resize_height: 1.2, origin_at: 'bottom'}],
    ['huesos', {origen: 'm-1'}, '/openapi/v1/rigging', {input_task_id: 'm-1', height_meters: 1.7}],
    ['animacion', {origen: 'r-1', acciones: [1, 4]}, '/openapi/v1/animations', {rig_task_id: 'r-1', action_ids: [1, 4]}],
  ];
  for (const [op, params, ruta, cuerpo] of casos) {
    assert.deepEqual(await m.lanzar(op, params), {id: 'trabajo-1'});
    const ultima = f.llamadas.at(-1)!;
    assert.equal(ultima.url, 'http://falso' + ruta, op);
    assert.equal(ultima.metodo, 'POST');
    assert.deepEqual(ultima.cuerpo, cuerpo, op);
  }
  assert.equal(m.coste('texto-a-imagen', {}), 3);
  assert.equal(m.coste('imagen-a-3d', {}), 30);
  assert.equal(m.coste('imagen-a-3d', {modelo: 'meshy-6-lite', textura: false}), 5);
  assert.equal(m.coste('retexturizar', {}), 10);
  assert.equal(m.coste('redimensionar', {}), 1);
  assert.equal(m.coste('animacion', {acciones: [1, 2]}), 6);
});

test('Meshy: consultar traduce estados, archivos y créditos', async () => {
  const respuestas: Record<string, unknown> = {
    'img-1': {status: 'SUCCEEDED', progress: 100, image_urls: ['https://m/1.png'], consumed_credits: 3},
    'm-1': {status: 'SUCCEEDED', progress: 100, model_urls: {glb: 'https://m/a.glb', fbx: 'https://m/a.fbx'},
      texture_urls: [{base_color: 'https://m/bc.png'}], consumed_credits: 30},
    'r-1': {status: 'SUCCEEDED', progress: 100, result: {rigged_character_glb_url: 'https://m/r.glb'}},
    'cola': {status: 'PENDING', progress: 0}, 'va': {status: 'IN_PROGRESS', progress: 40},
    'mal': {status: 'FAILED', progress: 10, task_error: {message: 'imagen no válida'}}, 'parada': {status: 'CANCELED'},
  };
  const f = falso(url => respuestas[decodeURIComponent(url.split('/').at(-1)!)]);
  const m = crearMeshyProveedor({apiKey: 'falsa', fetch: f.fetch, baseUrl: 'http://falso'});
  assert.deepEqual(await m.consultar('texto-a-imagen', 'img-1'),
    {id: 'img-1', estado: 'hecho', avance: 100, archivos: [{tipo: 'imagen', url: 'https://m/1.png'}], creditos: 3});
  assert.equal(f.llamadas[0].url, 'http://falso/openapi/v1/text-to-image/img-1');
  assert.equal(f.llamadas[0].metodo, 'GET');
  assert.deepEqual((await m.consultar('imagen-a-3d', 'm-1')).archivos,
    [{tipo: 'glb', url: 'https://m/a.glb'}, {tipo: 'textura', url: 'https://m/bc.png#base_color'}]);
  assert.deepEqual((await m.consultar('huesos', 'r-1')).archivos, [{tipo: 'glb', url: 'https://m/r.glb'}]);
  assert.equal((await m.consultar('imagen-a-3d', 'cola')).estado, 'en cola');
  assert.equal((await m.consultar('imagen-a-3d', 'va')).avance, 40);
  assert.deepEqual(await m.consultar('imagen-a-3d', 'mal'), {id: 'mal', estado: 'falló', avance: 10, archivos: [], creditos: null, error: 'imagen no válida'});
  assert.equal((await m.consultar('imagen-a-3d', 'parada')).estado, 'falló');
});

test('Meshy: sin clave no llama; huesos y animación apagados fallan con la frase', async () => {
  const f = falso();
  const sin = crearMeshyProveedor({apiKey: '', fetch: f.fetch});
  await assert.rejects(sin.lanzar('texto-a-imagen', {prompt: 'x'}), /Falta la clave de Meshy/);
  await assert.rejects(sin.saldo(), /Falta la clave de Meshy/);
  const apagado = crearMeshyProveedor({apiKey: 'falsa', fetch: f.fetch});
  await assert.rejects(apagado.lanzar('huesos', {origen: 'm-1'}), /Este proyecto no usa Meshy para huesos ni animación/);
  await assert.rejects(apagado.lanzar('animacion', {origen: 'r-1', acciones: [1]}), /Este proyecto no usa Meshy para huesos ni animación/);
  assert.equal(f.llamadas.length, 0, 'nada salió hacia Meshy');
});

test('proveedorPara: respeta talleres.proveedores y si no, el primero que sepa', () => {
  const p = (id: string, sabe: Proveedor['sabe']) => ({id, nombre: id, sabe, coste: () => 0, lanzar: async () => ({id: ''}),
    consultar: async () => { throw new Error(); }, saldo: async () => null}) as Proveedor;
  const otro = p('otro', ['texto-a-imagen', 'imagen-a-3d']), meshy = p('meshy', ['texto-a-imagen', 'remallar']);
  assert.equal(proveedorPara('texto-a-imagen', {}, [otro, meshy]).id, 'otro');
  assert.equal(proveedorPara('texto-a-imagen', {talleres: {proveedores: {'texto-a-imagen': 'meshy'}}}, [otro, meshy]).id, 'meshy');
  assert.equal(proveedorPara('remallar', {}, [otro, meshy]).id, 'meshy');
  assert.throws(() => proveedorPara('huesos', {}, [otro, meshy]), /Ningún proveedor sabe hacer «huesos»/);
  assert.throws(() => proveedorPara('remallar', {talleres: {proveedores: {remallar: 'otro'}}}, [otro, meshy]), /otro no sabe hacer/);
  assert.equal(proveedorPara('huesos', {}).id, 'meshy', 'por defecto, Meshy');
});
