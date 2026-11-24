import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb } from '../service/src/db.ts';
import { ackEvent, createMessage } from '../service/src/store.ts';
import { claim, complete, fail } from '../service/src/commands.ts';
import { listMessages } from '../service/src/chat.ts';
import { startRun, finishRun } from '../service/src/repo/runs.ts';
import { directorPoll, directorTick, directorWake, ESPERA_PERSONA_MS, REINTENTOS_PERSONA_MS, SIN_SESION } from '../service/src/director.ts';
import { chooseLauncher, createProcessTerminal } from '../service/src/adapters/process-terminal.ts';
import { OrcaError } from '../service/src/adapters/orca.ts';
import { removeDir } from './remove-dir.ts';

/**
 * Garantía en vivo del director (docs/vivo-protocolo.md): tras un mensaje de una persona hay un director en marcha en 15 s
 * y el mensaje queda acusado en 90 s; si no, el servicio lo reintenta solo y al final dice por qué, en llano.
 * El reloj es el del planificador (`directorTick(ctx, now)`); las órdenes se ejecutan a mano como el runner.
 */
function juego(t: TestContext, config: object = {}, orca?: any) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-garantia-')), project = join(root, 'Juego'), dataDir = join(project, '.nomos');
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({director: {mode: 'sesion'}, ...config}));
  const db = openDb(join(dataDir, 'nomos.db'));
  const terms: {command: string; out: string[]; idle: boolean}[] = [];
  const falso: any = orca ?? {
    async terminalCreate(_p: string, _t: string, command: string) { terms.push({command, out: [], idle: false}); return `t${terms.length}`; },
    async terminalRead(h: string) { const x = terms[Number(h.slice(1)) - 1]; if (!x) throw new OrcaError('cli_error', 'desconocido'); return {text: x.out.join('\n'), cursor: String(x.out.length)}; },
    async terminalIsIdle(h: string) { return terms[Number(h.slice(1)) - 1].idle; },
    async terminalAlive(h: string) { return !!terms[Number(h.slice(1)) - 1]; },
    async terminalClose() {},
  };
  const ctx: any = {db, orca: falso, dataDir, projectDir: project};
  t.after(() => { db.close(); removeDir(root); });
  let reloj = Date.now() + 1000;   // por delante del reloj real: los mensajes de la prueba se crean después
  const tick = (ms = 0) => { reloj += ms; directorTick(ctx, reloj); };
  // ejecuta las órdenes de director como el runner (sin reintentos internos) y fecha el fin con el reloj de la prueba
  async function correr() {
    db.prepare("update commands set not_before=null where type like 'director.%'").run();
    const inicio = new Date(Date.now() - 1).toISOString();
    for (let c = claim(db, 'test'); c; c = claim(db, 'test')) {
      const handler = c.type === 'director.wake' ? directorWake : c.type === 'director.poll' ? directorPoll : null;
      try { complete(db, c.id, handler ? (await handler(c, ctx)) || undefined : undefined); }
      catch (error) { fail(db, c.id, (error as Error).message, {retry: false}); }
    }
    const fin = new Date(reloj).toISOString();
    const hasta = new Date(Date.now() + 1).toISOString();   // solo lo que terminó en esta pasada (con la hora real)
    for (const tabla of ['commands', 'runs']) db.prepare(`update ${tabla} set finished_at=? where finished_at>=? and finished_at<=?`).run(fin, inicio, hasta);
  }
  const wakes = () => Number(db.prepare("select count(*) n from commands where type='director.wake'").get()!.n);
  const vivas = () => Number(db.prepare("select count(*) n from runs where role='director' and state='running'").get()!.n);
  const mensaje = (id: string) => listMessages(db).find(m => m.id === id)!;
  const cerrar = (i: number, linea = 'Hecho.') => { terms[i].out.push(linea); terms[i].idle = true; };
  return {db, ctx, tick, correr, wakes, vivas, mensaje, terms, cerrar, dataDir, project, get reloj() { return reloj; }};
}

/** El director de mentira terminó su run: dos sondeos ociosos la cierran. */
async function terminar(f: ReturnType<typeof juego>) { for (let i = 0; i < 3; i++) { f.tick(); await f.correr(); } }

test('garantía: un mensaje tiene un director en marcha en menos de 15 s y pasa a «entregado»', async t => {
  const f = juego(t);
  const {messageId} = createMessage(f.db, 'baja la cámara', 'unity');
  assert.equal(f.mensaje(messageId).entregado, false, 'recién llegado: «Enviado»');
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  assert.equal(f.vivas(), 1, 'a los 5 s hay director (el planificador pasa cada 5 s: menos de 15 s)');
  assert.equal(f.mensaje(messageId).entregado, true);
});

test('caso 1: Orca falla al abrir el terminal (tiempo, sin responder, CLI): en auto se lanza como proceso; con orca explícito no', async () => {
  for (const error of [new OrcaError('timeout', 'tiempo agotado'), new OrcaError('not_running', 'no responde'), new OrcaError('cli_error', 'selector_not_found'), new Error('boom')]) {
    const orca: any = {isRunning: async () => true, terminalCreate: async () => { throw error; }};
    const proc: any = {terminalCreate: async () => 'proc:1'};
    assert.equal(await chooseLauncher(orca, proc, 'auto', '/d').terminalCreate!('/juego', 'nomos-director', 'claude'), 'proc:1', error.message);
    await assert.rejects(chooseLauncher(orca, proc, 'orca', '/d').terminalCreate!('/juego', 'nomos-director', 'claude'));
  }
  const colgado: any = {isRunning: async () => { throw new OrcaError('timeout', 'x'); }, terminalCreate: async () => 'orca'};
  assert.equal(await chooseLauncher(colgado, {terminalCreate: async () => 'proc:2'} as any, 'auto', '/d').terminalCreate!('/j', 't', 'c'), 'proc:2',
    'Orca que ni contesta si está abierto: proceso');
});

test('caso 2: el despertar falla: reintentos a los 10, 30 y 60 s y luego el motivo en llano', async t => {
  const roto: any = {async terminalCreate() { throw new Error("spawn claude ENOENT"); }, async terminalClose() {}};
  const f = juego(t, {}, roto);
  const {messageId} = createMessage(f.db, 'hola', 'web');
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  assert.equal(f.wakes(), 1);
  for (const [i, espera] of REINTENTOS_PERSONA_MS.entries()) {
    f.tick(espera - 1000); await f.correr();
    assert.equal(f.wakes(), i + 1, `antes de ${espera / 1000} s no se reintenta`);
    f.tick(1000); await f.correr();
    assert.equal(f.wakes(), i + 2, `reintento a los ${espera / 1000} s`);
  }
  f.tick(120_000); await f.correr();
  assert.equal(f.wakes(), 4, 'un despertar y tres reintentos, ni uno más');
  const m = f.mensaje(messageId);
  assert.equal(m.fallo, 'No encuentro Claude Code en esta máquina: instálalo y vuelve a escribir.');
  assert.doesNotMatch(m.fallo!, /ENOENT/, 'nunca el error crudo');
  f.tick(600_000); await f.correr();
  assert.equal(f.wakes(), 4, 'sin bucle');
});

test('caso 3: el director arranca pero muere sin acusar: cuenta como fallido; vivo sin acusar a los 90 s: «tarda más de lo normal»', async t => {
  const f = juego(t);
  const {messageId} = createMessage(f.db, 'hola', 'unity');
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  // vivo y sin acusar
  const hace91 = new Date(Date.now() - 91_000).toISOString();
  f.db.prepare("update runs set started_at=? where role='director'").run(hace91);
  f.db.prepare('update messages set created_at=?').run(hace91);
  assert.equal(f.mensaje(messageId).demora, true);
  // muere sin acusar
  f.cerrar(0); await terminar(f);
  assert.equal(f.vivas(), 0);
  f.tick(REINTENTOS_PERSONA_MS[0]); await f.correr();
  assert.equal(f.wakes(), 2, 'una run que terminó sin acusar es un despertar fallido');
});

test('caso 4: en pausa avisa al momento y no despierta; al seguir, lo atiende; el disco no lo frena', async t => {
  const f = juego(t, {disk: {minFreeGb: 10_000}});
  f.db.prepare('update director set paused=1 where id=1').run();
  const {messageId} = createMessage(f.db, 'hola', 'unreal');
  f.tick(ESPERA_PERSONA_MS); f.tick(1000); await f.correr();
  assert.equal(f.wakes(), 0);
  assert.deepEqual(f.mensaje(messageId).avisos.map(a => a.text), ['Nomos está en pausa. Pulsa Seguir y te atiendo.'], 'un solo aviso');
  f.db.prepare('update director set paused=0 where id=1').run();
  f.tick(); await f.correr();
  assert.equal(f.vivas(), 1, 'al seguir se atiende, aunque el disco esté por debajo del mínimo');
});

test('caso 5: mensajes que llegan mientras el director trabaja lanzan otro al terminar, sin esperar a un evento nuevo', async t => {
  const f = juego(t);
  const uno = createMessage(f.db, 'uno', 'web');
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  createMessage(f.db, 'dos', 'web'); createMessage(f.db, 'tres', 'web');
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  assert.equal(f.vivas(), 1, 'uno a la vez');
  ackEvent(f.db, uno.seq, 'director'); f.cerrar(0); await terminar(f);
  f.tick(); await f.correr();
  assert.equal(f.vivas(), 1, 'quedan dos sin acusar: otro director enseguida');
  assert.equal(f.terms.length, 2);
});

test('caso 6: el servicio se reinicia con un mensaje sin atender y una run de director huérfana: despierta', async t => {
  const f = juego(t);
  const {messageId} = createMessage(f.db, 'hola', 'unity');
  // antes del reinicio: el cursor wake_seq ya pasó el mensaje y quedó una run «en marcha» cuyo terminal ya no existe
  f.db.prepare('update director set wake_seq=999').run();
  startRun(f.db, {taskId: 'director', role: 'director', provider: 'claude', metadata: {deadlineAt: new Date(Date.now() + 3_600_000).toISOString()}});
  f.db.prepare("update runs set session_ref='t99' where role='director'").run();
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  assert.equal(f.vivas(), 0, 'la run huérfana se sondea al arrancar y se cierra');
  f.tick(); await f.correr();
  assert.equal(f.vivas(), 1, 'y el mensaje despierta al director');
  assert.equal(f.mensaje(messageId).entregado, true);
});

test('caso 7: una run «done» que no acusó y dice que Claude Code no tiene sesión: aviso a la primera, sin reintentos', async t => {
  const f = juego(t);
  const {messageId} = createMessage(f.db, 'hola', 'unity');
  f.tick(ESPERA_PERSONA_MS); await f.correr();
  f.cerrar(0, 'Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again');
  await terminar(f);
  f.tick(1000); await f.correr();
  assert.equal(f.mensaje(messageId).fallo, SIN_SESION);
  f.tick(600_000); await f.correr();
  assert.equal(f.wakes(), 1, 'reintentar no arregla una sesión caída');
});

test('de punta a punta con lanzador de mentira: Orca roto → proceso; todo roto → tres reintentos y motivo; reinicio → despierta', async t => {
  const claude = `node ${JSON.stringify(resolve('tests/fakes/claude.mjs'))}`;
  // Orca roto, proceso sano: el director corre como proceso
  {
    const orcaRota: any = {isRunning: async () => true, terminalCreate: async () => { throw new OrcaError('timeout', 'tiempo agotado'); }};
    const f = juego(t, {}, {});
    f.ctx.orca = chooseLauncher(orcaRota, createProcessTerminal(f.dataDir, f.project, claude), 'auto', f.dataDir);
    createMessage(f.db, 'baja la cámara', 'unity');
    f.tick(ESPERA_PERSONA_MS); await f.correr();
    const run = f.db.prepare("select state, session_ref s from runs where role='director'").get()!;
    assert.equal(run.state, 'running');
    assert.match(String(run.s), /^proc:/, 'el director corre como proceso');
    await f.ctx.orca.terminalClose(run.s);
  }
  // todo roto: Orca y proceso fallan al abrir
  {
    const nada: any = {isRunning: async () => false, terminalCreate: async () => { throw new Error('spawn claude ENOENT'); }};
    const f = juego(t, {}, chooseLauncher(nada, nada, 'auto', '/d'));
    const {messageId} = createMessage(f.db, 'hola', 'web');
    f.tick(ESPERA_PERSONA_MS); await f.correr();
    for (const espera of REINTENTOS_PERSONA_MS) { f.tick(espera); await f.correr(); }
    f.tick(1000); await f.correr();
    assert.equal(f.wakes(), 4);
    assert.match(f.mensaje(messageId).fallo!, /No encuentro Claude Code/);
  }
  // reinicio: el mensaje quedó sin atender y una run de antes sigue «en marcha»
  {
    const f = juego(t);
    createMessage(f.db, 'hola', 'unity');
    const vieja = startRun(f.db, {taskId: 'director', role: 'director', provider: 'claude', metadata: {deadlineAt: new Date(Date.now() + 3_600_000).toISOString()}});
    f.db.prepare("update runs set session_ref='t42' where id=?").run(vieja.id);
    f.tick(ESPERA_PERSONA_MS); await f.correr(); f.tick(); await f.correr();
    assert.equal(f.terms.length, 1, 'tras el reinicio hay director nuevo');
  }
  void finishRun;
});
