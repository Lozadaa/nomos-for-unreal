import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { insert } from '../../service/src/repo/rows.ts';
import { listarProveedores, olvidarProveedores, proveedores } from '../../service/src/routes/proveedores.ts';
import { fixture } from './route-fixture.ts';

test('proveedores: Meshy sale del saldo de sus cuentas; uno con total declarado resta lo gastado; uno apagado no da cifra', async () => {
  const f = await fixture();
  try {
    writeFileSync(join(f.dir, 'config.json'), JSON.stringify({providers: {
      meshy: {total: 3000, renueva: 'el 1 de diciembre'},
      elevenlabs: {total: 100000, renueva: 'el 28 de noviembre'},
      claude: {queda: 62, total: 100, renueva: 'el lunes'},
      fal: {apagado: true},
      raro: {nombre: 'Otro', para: 'Pruebas'},
    }}));
    insert(f.db, 'spends', {budgetId: 'b', runId: null, kind: 'elevenlabs_credits', amount: 39000, note: null});
    const lista = listarProveedores(f.db, f.dir, [{nombre: 'a', creditos: 1000}, {nombre: 'b', creditos: 240}, {nombre: 'c', creditos: null}]);
    assert.deepEqual(lista.map(p => p.id), ['meshy', 'elevenlabs', 'claude', 'fal', 'raro']);
    assert.deepEqual(lista[0], {id: 'meshy', nombre: 'Meshy', para: 'Modelos 3D', queda: 1240, total: 3000, unidad: 'créditos', renueva: 'el 1 de diciembre'});
    assert.equal(lista[1].queda, 61000, 'total declarado menos lo gastado que consta');
    assert.equal(lista[2].queda, 62);
    assert.deepEqual(lista[3], {id: 'fal', nombre: 'fal.ai', para: 'Imágenes', queda: null, total: null, unidad: 'imágenes', renueva: null, apagado: true});
    assert.deepEqual([lista[4].queda, lista[4].total, lista[4].renueva], [null, null, null], 'lo que no se sabe va null');
    // sin cuentas de Meshy y sin nada declarado: apagado; sin config: solo Meshy
    const db = openDb(':memory:');
    try { assert.deepEqual(listarProveedores(db, undefined, []), [{id: 'meshy', nombre: 'Meshy', para: 'Modelos 3D', queda: null, total: null, unidad: 'créditos', renueva: null, apagado: true}]); }
    finally { db.close(); }
  } finally { await f.close(); }
});

test('proveedores: sin saldo consultado de verdad ni total declarado, queda y total van null (nunca una cifra por defecto)', async () => {
  const f = await fixture();
  try {
    writeFileSync(join(f.dir, 'config.json'), JSON.stringify({providers: {meshy: {queda: 100}, elevenlabs: {queda: 100}}}));
    insert(f.db, 'budgets', {scope: 'workspace', scopeId: 'workspace', meshyCredits: 100, elevenlabsCredits: null, tokens: null, buildMinutes: null});
    const [meshy, eleven] = listarProveedores(f.db, f.dir, [{nombre: 'a', creditos: null}]);
    assert.deepEqual([meshy.queda, meshy.total, meshy.apagado], [null, null, undefined], 'la cuenta no respondió: sin dato, no apagado');
    assert.deepEqual([eleven.queda, eleven.total], [null, null]);
    assert.equal(listarProveedores(f.db, f.dir, [{nombre: 'a', creditos: 100}])[0].queda, 100, 'el saldo que sí respondió cuenta');
  } finally { await f.close(); }
});

test('proveedores: GET /proveedores responde la lista y guarda el saldo de Meshy 5 minutos', async () => {
  const f = await fixture(true);
  try {
    olvidarProveedores();
    let llamadas = 0;
    const meshy = async () => { llamadas++; return [{nombre: 'a', creditos: 10}]; };
    const res = {statusCode: 0, body: '', writeHead(code: number) { this.statusCode = code; return this; }, setHeader() {}, end(b: string) { this.body = b; }} as any;
    const ctx = (path: string) => ({db: f.db, req: {method: 'GET'} as any, res, url: new URL('http://x' + path), dataDir: f.dir});
    assert.equal(await proveedores(ctx('/otra'), meshy), false);
    assert.equal(await proveedores(ctx('/proveedores'), meshy, 1000), true);
    assert.equal(JSON.parse(res.body)[0].queda, 10);
    await proveedores(ctx('/proveedores'), meshy, 1000 + 60_000);
    assert.equal(llamadas, 1, 'dentro de los 5 minutos no se vuelve a pedir');
    await proveedores(ctx('/proveedores'), meshy, 1000 + 6 * 60_000);
    assert.equal(llamadas, 2);
  } finally { olvidarProveedores(); await f.close(); }
});
