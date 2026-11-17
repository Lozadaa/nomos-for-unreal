import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../service/src/db.ts';
import { createTask } from '../../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { appendEvent } from '../../service/src/store.ts';
import { FICHA_MAX, misCerradas, myCard } from '../../service/src/team.ts';
import { teamFixture } from './team-fixture.ts';

// Richard (2026-11-16): «le hizo un montón y en el dashboard solo me sale que hizo pocas». La ficha llevaba 5 cerradas.
const local = (d: number, h: number) => { const x = new Date(2026, 10, 16, h, 0); x.setDate(x.getDate() - d); return x; };
const hoy = local(0, 18);

/** `n` tareas cerradas hace `d` días (por su task.moved a done); su updated_at es de hoy, como tras tocarlas. */
function cerrar(db: ReturnType<typeof openDb>, d: number, n: number, resumen = '') {
  for (let i = 0; i < n; i++) {
    const t = createTask(db, {title: `Hecha ${d}-${i}`, area: 'ui', state: 'done'});
    if (resumen) finishRun(db, startRun(db, {taskId: t.id, role: 'implementacion', provider: 'claude'}).id, 'done', resumen);
    appendEvent(db, 'task.moved', null, {taskId: t.id, from: 'cerrando', state: 'done', reason: null});
    db.prepare("update events set created_at=? where seq=(select max(seq) from events)").run(local(d, 9 + (i % 8)).toISOString());
  }
}

test('ficha: 40 cerradas en 4 días dan cuatro recuentos por la fecha de cierre, el total y las 30 últimas', () => {
  const db = openDb(':memory:');
  try {
    cerrar(db, 0, 12); cerrar(db, 1, 10); cerrar(db, 2, 8); cerrar(db, 5, 10);
    cerrar(db, 20, 3); // fuera de los 14 días
    const r = misCerradas(db, hoy);
    assert.equal(r.cerradasPorDia.length, 14);
    const n = Object.fromEntries(r.cerradasPorDia.filter(d => d.n).map(d => [d.dia, d.n]));
    assert.deepEqual(n, {'2026-11-11': 10, '2026-11-14': 8, '2026-11-15': 10, '2026-11-16': 12});
    assert.equal(r.cerradasPorDia.at(-1)!.dia, '2026-11-16');
    assert.equal(r.cerradasTotal, 43);
    assert.equal(r.cerradas.length, 30);
    assert.match(r.cerradas[0].titulo, /^Hecha 0-/, 'la más reciente primero');
    assert.ok(r.cerradas.every((c, i, a) => i === 0 || a[i - 1].cerrada >= c.cerrada));
  } finally { db.close(); }
});

test('ficha: no pasa de 64 KB aunque los resúmenes sean enormes; se recortan los resúmenes, no las cifras', () => {
  const f = teamFixture();
  try {
    const a = f.clone('German', 'personajes');
    cerrar(a.db, 0, 30, 'x'.repeat(20_000)); cerrar(a.db, 1, 10, 'y'.repeat(20_000));
    const card = myCard(a.db, a.dataDir, hoy);
    assert.ok(Buffer.byteLength(JSON.stringify(card, null, 2)) <= FICHA_MAX, `${Buffer.byteLength(JSON.stringify(card, null, 2))} bytes`);
    assert.equal(card.cerradas!.length, 30);
    assert.equal(card.cerradasTotal, 40);
    assert.equal(card.cerradasPorDia!.at(-1)!.n, 30);
    assert.equal(card.done!.length, 5, 'las 5 de siempre siguen para los Nomos viejos');
  } finally { f.close(); }
});
