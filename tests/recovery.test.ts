import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cli, cliPath, cliFixture, api, watcher, until } from "./cli-helpers.ts";
import { readServiceInfo } from "../service/src/service-info.ts";

test("vigilante mantiene latidos, retoma tras rotar token y no repite lo ya impreso", { timeout: 20_000 }, async t => {
  const { dataDir, port } = await cliFixture(t);
  assert.equal(cli(dataDir, "start", "--port", String(port), "--no-open").status, 0);
  const first = await api(dataDir, "/messages", { text: "antes" });
  const child = watcher(t, dataDir); let output = "";
  child.stdout!.on("data", data => { output += data.toString(); });
  await until(async () => output.includes(first.messageId));
  let age = (await api(dataDir, "/status")).listenerAgeSec;
  await until(async () => {
    const next = (await api(dataDir, "/status")).listenerAgeSec;
    const refreshed = next < age; age = next; return refreshed;
  }, 4000);
  const previous = readServiceInfo(dataDir)!;
  assert.equal(cli(dataDir, "stop").status, 0);
  // hito 16: reiniciar conserva el token; solo --new-token lo rota
  assert.equal(cli(dataDir, "start", "--port", String(port), "--no-open", "--new-token").status, 0);
  assert.notEqual(readServiceInfo(dataDir)!.token, previous.token);
  const second = await api(dataDir, "/messages", { text: "después 🎾" });
  await until(async () => output.includes(second.messageId));
  assert.equal(output.split(first.messageId).length - 1, 1);
  assert.equal((await api(dataDir, "/status")).pending, 2);
});

test("stop cierra SSE y dos arranques simultáneos comparten servicio", { timeout: 12_000 }, async t => {
  const { dataDir, port } = await cliFixture(t);
  const run = () => new Promise<{ code: number | null; output: string; error: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, "start", "--data", dataDir, "--port", String(port), "--no-open", "--no-guardian"], { windowsHide: true });
    let output = "", error = ""; child.stdout.on("data", data => { output += data.toString(); });
    child.stderr.on("data", data => { error += data.toString(); });
    child.on("error", reject); child.on("exit", code => resolve({ code, output, error }));
  });
  const [a, b] = await Promise.all([run(), run()]);
  assert.equal(a.code, 0, JSON.stringify({ a, b })); assert.equal(b.code, 0, JSON.stringify({ a, b }));
  assert.equal(a.output.split("\n")[0], b.output.split("\n")[0]);
  const info = readServiceInfo(dataDir)!;
  const stream = await fetch(`http://127.0.0.1:${port}/events?token=${info.token}`);
  const reader = stream.body!.getReader();
  assert.equal(cli(dataDir, "stop").status, 0);
  while (!(await reader.read()).done) { /* consumir director.stopped antes del EOF */ }
  assert.equal(readServiceInfo(dataDir), null);
});

// ── siempre levantado: reparación al arrancar ─────────────────────────────────────────────────────────────────────────
import { openDb } from "../service/src/db.ts";
import { enqueue, claim, fail } from "../service/src/commands.ts";
import { createTask, getTask } from "../service/src/repo/tasks.ts";
import { startRun, finishRun } from "../service/src/repo/runs.ts";
import { acquire, listLeases } from "../service/src/leases.ts";
import { dependencyReason } from "../service/src/scheduler-state.ts";
import { repararAlArrancar } from "../service/src/recovery.ts";
import { appendEvent, listEvents } from "../service/src/store.ts";
import { cierres, conAhora } from "../service/src/ahora.ts";

test("reparar al arrancar: runs de órdenes muertas, bloqueos de terminal caída y de tareas hechas, reservas sueltas; un solo evento", () => {
  const db = openDb(":memory:");
  try {
    const task = createTask(db, { title: "R87", area: "ui", state: "probando" });
    // run de una orden que ya no existe y otra de una orden fallida
    const lost = startRun(db, { taskId: task.id, role: "qa", provider: "unreal", metadata: { commandId: "no-existe" } });
    const command = enqueue(db, "checks.run", { taskId: task.id }, "c1"); claim(db, "runner:1:x"); fail(db, command.id, "x", { retry: false });
    const failed = startRun(db, { taskId: task.id, role: "qa", provider: "unreal", metadata: { commandId: command.id } });
    const live = enqueue(db, "integrate.run", { taskId: task.id }, "c2");
    const kept = startRun(db, { taskId: task.id, role: "integrador", provider: "nomos", metadata: { commandId: live.id } });
    // tarea con «Terminal proc … cerrado» y sin runs vivas de esa tarea
    const orphan = createTask(db, { title: "R92", area: "ui", state: "implementando" });
    db.prepare("update tasks set blocked_reason=? where id=?").run("orca: cli_error: Terminal proc:abc cerrado o desconocido", orphan.id);
    // tarea hecha con bloqueo y una dependiente
    const done = createTask(db, { title: "R98", area: "ui", state: "done" });
    db.prepare("update tasks set blocked_reason='Algo viejo' where id=?").run(done.id);
    const child = createTask(db, { title: "R99", area: "ui", dependsOn: [done.id] });
    assert.equal(dependencyReason(db, getTask(db, child.id)!), "Depende de R98 (bloqueada)");
    // reserva de una run terminada (finishRun suelta; se simula la que dejó la caída)
    const old = startRun(db, { taskId: orphan.id, role: "implementacion", provider: "claude" });
    finishRun(db, old.id, "failed", "caída");
    acquire(db, old.id, orphan.id, ["Content/HUD"]);
    acquire(db, kept.id, task.id, ["integration/Juego"]);

    assert.deepEqual(repararAlArrancar(db), { runs: 2, bloqueos: 2, reservas: 1 });
    const state = (id: string) => (db.prepare("select state,summary from runs where id=?").get(id) as { state: string; summary: string });
    assert.deepEqual({ ...state(lost.id) }, { state: "failed", summary: "El servicio se reinició" });
    assert.equal(state(failed.id).state, "failed");
    assert.equal(state(kept.id).state, "running", "la orden sigue pendiente: su run no se toca");
    assert.equal(getTask(db, orphan.id)!.blockedReason, null, "vuelve a ser elegible para worker.recover");
    assert.equal(getTask(db, done.id)!.blockedReason, null);
    assert.equal(dependencyReason(db, getTask(db, child.id)!), null);
    assert.deepEqual(listLeases(db).map(l => l.path), ["integration/Juego"]);
    assert.equal(listEvents(db, 0).filter(e => e.type === "service.repaired").length, 1);
    assert.deepEqual(repararAlArrancar(db), { runs: 0, bloqueos: 0, reservas: 0 });
    assert.equal(listEvents(db, 0).filter(e => e.type === "service.repaired").length, 1, "sin nada que reparar no hay evento");
  } finally { db.close(); }
});

test("reparar al arrancar no mueve la fecha de una tarea hecha (Elsefall: «7 cerradas hoy» falso) y closedAt sale del cierre", () => {
  const db = openDb(":memory:");
  try {
    const hace3 = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const done = createTask(db, { title: "Vieja", area: "ui", state: "done" });
    db.prepare("update tasks set blocked_reason='Algo viejo',updated_at=? where id=?").run(hace3, done.id);
    appendEvent(db, "task.moved", null, { taskId: done.id, from: "cerrando", state: "done", reason: null });
    db.prepare("update events set created_at=? where type='task.moved'").run(hace3);
    assert.equal(repararAlArrancar(db).bloqueos, 1);
    assert.equal(getTask(db, done.id)!.updatedAt, hace3, "la reparación limpia el bloqueo sin tocar updated_at");
    // aunque otra escritura la mueva, la fecha de cierre es la del task.moved a done
    db.prepare("update tasks set updated_at=? where id=?").run(new Date().toISOString(), done.id);
    assert.equal(conAhora(getTask(db, done.id)!, new Map(), new Map(), cierres(db)).closedAt, hace3);
    assert.equal(conAhora(createTask(db, { title: "Abierta", area: "ui" }), new Map(), new Map(), cierres(db)).closedAt, null);
  } finally { db.close(); }
});

test("reparar al arrancar: un bloqueo de terminal con un worker vivo en la tarea se queda", () => {
  const db = openDb(":memory:");
  try {
    const task = createTask(db, { title: "Viva", area: "ui", state: "implementando" });
    db.prepare("update tasks set blocked_reason=? where id=?").run("orca: cli_error: Terminal proc:abc cerrado", task.id);
    startRun(db, { taskId: task.id, role: "implementacion", provider: "claude" });
    assert.equal(repararAlArrancar(db).bloqueos, 0);
    assert.match(getTask(db, task.id)!.blockedReason!, /Terminal proc/);
  } finally { db.close(); }
});
