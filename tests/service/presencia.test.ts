import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estado, haciendo, intervaloLatido, presenciaDe } from '../../service/src/presencia.ts';
import { myCard, teamTick, type TeamTick } from '../../service/src/team.ts';
import { createTask } from '../../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { teamFixture } from './team-fixture.ts';

const now = new Date('2026-11-16T12:00:00Z'), hace = (ms: number) => new Date(now.getTime() - ms).toISOString();

test('presencia: trabajando con latido de menos de 90 s y tareas en marcha; conectado hasta 10 min; ausente después', () => {
  assert.equal(estado(hace(30_000), now), 'trabajando');
  assert.equal(estado(hace(89_000), now, true), 'trabajando');
  assert.equal(estado(hace(30_000), now, false), 'conectado', 'sin tareas en marcha no está trabajando');
  assert.equal(estado(hace(91_000), now), 'conectado');
  assert.equal(estado(hace(9 * 60_000), now), 'conectado');
  assert.equal(estado(hace(10 * 60_000), now), 'ausente');
  assert.equal(estado('ilegible', now), 'ausente');
  // ficha de una versión anterior: sin latido vale updatedAt
  assert.deepEqual(presenciaDe({updatedAt: hace(60_000)}, now), {estado: 'conectado', haciendo: []});
  assert.equal(intervaloLatido([]), 300_000); assert.equal(intervaloLatido([{taskId: 'a', titulo: 'b', ahora: 'c'}]), 30_000);
});

test('presencia: la ficha lleva latido y haciendo (solo las propias con algo ejecutándose, con su frase, nunca una fecha)', () => {
  const f = teamFixture();
  try {
    const a = f.clone('Richard', 'combate');
    const t = createTask(a.db, {title: 'Barra de vida', area: 'ui', state: 'implementando'});
    startRun(a.db, {taskId: t.id, role: 'implementacion', provider: 'claude'});
    createTask(a.db, {title: 'En cola', area: 'ui', state: 'preparada'});
    const ana = createTask(a.db, {title: 'De Ana', area: 'ui', state: 'implementando', owner: 'github:ana'});
    startRun(a.db, {taskId: ana.id, role: 'implementacion', provider: 'claude'});
    // Elsefall: en etapa «implementando» pero sin nada corriendo (planificador en pausa) no es «haciendo»
    const parada = createTask(a.db, {title: 'Parada', area: 'ui', state: 'implementando'});
    finishRun(a.db, startRun(a.db, {taskId: parada.id, role: 'implementacion', provider: 'claude'}).id, 'failed', 'x');
    a.db.prepare('update director set paused=1 where id=1').run();
    const card = myCard(a.db, a.dataDir, now);
    assert.equal(card.latido, now.toISOString());
    assert.equal(card.pausado, true);
    assert.deepEqual(card.haciendo, [{taskId: t.id, titulo: 'Barra de vida', ahora: 'Implementando'}]);
    assert.deepEqual(haciendo(a.db).map(h => h.titulo), ['Barra de vida']);
    assert.deepEqual(card.tasks.map(x => x.title), ['Barra de vida', 'En cola', 'Parada'], 'la ajena no va en mi ficha');
  } finally { f.close(); }
});

test('presencia: sin cambios no publica antes de 30 s; con algo en marcha publica a los 30 s, en reposo a los 5 min', async () => {
  const f = teamFixture();
  try {
    const a = f.clone('Richard', 'combate'), s: TeamTick = {pushedAt: 0, fetchedAt: 0, warned: false}, t0 = Date.now();
    const commits = () => Number(f.git(f.bare, 'rev-list', '--count', 'nomos/equipo'));
    await teamTick(a.db, a.dataDir, a.dir, s, t0);
    assert.equal(commits(), 1);
    // reposo: ni a los 10 s ni a los 31 s
    await teamTick(a.db, a.dataDir, a.dir, s, t0 + 10_000);
    await teamTick(a.db, a.dataDir, a.dir, s, t0 + 31_000);
    assert.equal(commits(), 1);
    // algo en marcha: la ficha cambia y sale ya; después, solo cada 30 s
    startRun(a.db, {taskId: createTask(a.db, {title: 'Barra', area: 'ui', state: 'implementando'}).id, role: 'implementacion', provider: 'claude'});
    await teamTick(a.db, a.dataDir, a.dir, s, t0 + 32_000);
    assert.equal(commits(), 2);
    await teamTick(a.db, a.dataDir, a.dir, s, t0 + 52_000);
    assert.equal(commits(), 2, 'sin cambios y antes de 30 s no publica');
    await teamTick(a.db, a.dataDir, a.dir, s, t0 + 63_000);
    assert.equal(commits(), 3, 'latido a los 30 s con algo en marcha');
  } finally { f.close(); }
});
