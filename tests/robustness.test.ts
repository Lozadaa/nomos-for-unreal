import test from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { acquireLock } from "../service/src/lock.ts";
import { fixture, token } from "./helpers.ts";
import { createMessage } from "../service/src/store.ts";
import { cli, cliFixture, watcher, until } from "./cli-helpers.ts";
import { removeDir } from "./remove-dir.ts";

test("lector transitorio de SQLite no impide reservar un vigilante sin dueño", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "nomos-lock-reader-"));
  const reader = new DatabaseSync(join(dataDir, "watcher.lock.db"));
  reader.exec("create table probe(id integer); insert into probe values(1); begin; select * from probe");
  try {
    // Abrir SQLite en otro proceso necesita leer la cabecera antes de competir.
    const release = acquireLock(dataDir, "watcher"); release();
  } finally {
    reader.exec("rollback"); reader.close(); removeDir(dataDir);
  }
});

test("request-target malformado devuelve 400 y el servicio sigue vivo", { timeout: 4000 }, async t => {
  const { server } = await fixture(t);
  const socket = connect((server.address() as { port: number }).port, "127.0.0.1");
  t.after(() => socket.destroy()); let output = "";
  socket.setEncoding("utf8"); socket.on("data", data => { output += data; });
  socket.setTimeout(1500, () => socket.destroy());
  await once(socket, "connect");
  socket.write("GET //[ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
  await once(socket, "close");
  assert.match(output, /^HTTP\/1.1 400/);
  const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/health`);
  assert.equal(response.status, 200);
});

test("corte abrupto de SSE no repite mensajes ya impresos por ese vigilante", { timeout: 8000 }, async t => {
  const { server, db } = await fixture(t);
  const dataDir = mkdtempSync(join(tmpdir(), "nomos-corte-"));
  writeFileSync(join(dataDir, "service.json"), JSON.stringify({ pid: process.pid, token,
    port: (server.address() as { port: number }).port, startedAt: new Date().toISOString() }));
  const message = createMessage(db, "entrega única durante el corte", "web");
  let streams = 0; let secondClosed = false;
  server.on("request", (req, res) => {
    if (!req.url?.startsWith("/events?")) return;
    streams++;
    if (streams === 1) setTimeout(() => res.destroy(), 100);
    if (streams === 2) res.once("close", () => { secondClosed = true; });
  });
  const child = watcher(t, dataDir); let output = "";
  child.stdout!.on("data", chunk => { output += chunk.toString(); });
  t.after(() => removeDir(dataDir));
  await until(async () => secondClosed);
  const deliveries = output.trim().split("\n").map(line => JSON.parse(line))
    .filter(event => event.messageId === message.messageId);
  assert.equal(deliveries.length, 1);
});

test("lock dañado previo no bloquea; dos vigilantes compiten y matar al dueño libera la reserva", { timeout: 12_000 }, async t => {
  const { dataDir, port } = await cliFixture(t);
  assert.equal(cli(dataDir, "start", "--port", String(port), "--no-open").status, 0);
  // Un proceso antiguo pudo morir entre crear su lock JSON y terminar de escribirlo.
  writeFileSync(join(dataDir, "watcher.lock"), "{");
  const info = JSON.parse(await import("node:fs").then(fs => fs.readFileSync(join(dataDir, "service.json"), "utf8")));
  await fetch(`http://127.0.0.1:${port}/messages`, { method: "POST",
    headers: { Authorization: `Bearer ${info.token}` }, body: JSON.stringify({ text: "pendiente" }) });
  const a = watcher(t, dataDir, "a"); const b = watcher(t, dataDir, "b");
  let outA = "", outB = "", errA = "", errB = "";
  a.stdout!.on("data", chunk => { outA += chunk.toString(); });
  b.stdout!.on("data", chunk => { outB += chunk.toString(); });
  a.stderr!.on("data", chunk => { errA += chunk.toString(); });
  b.stderr!.on("data", chunk => { errB += chunk.toString(); });
  await until(async () => Boolean((outA || a.exitCode !== null) && (outB || b.exitCode !== null)));
  assert.equal(Number(outA.includes("messageId")) + Number(outB.includes("messageId")), 1,
    JSON.stringify({ outA, outB, errA, errB, exitA: a.exitCode, exitB: b.exitCode }));
  const owner = outA ? a : b;
  const exited = once(owner, "exit"); owner.kill("SIGKILL"); await exited;
  const rearmed = watcher(t, dataDir, "c"); let replay = "";
  rearmed.stdout!.on("data", chunk => { replay += chunk.toString(); });
  await until(async () => replay.includes("messageId"));
});

// ── Caídas de Elsefall (11–16 nov 2026): el servicio murió al menos seis veces ──────────────────────────────────────────
// Un proceso de prueba que se cae arrastra el archivo entero: la prueba falla igual que fallaba el servicio.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { openDb } from "../service/src/db.ts";
import { createServer } from "../service/src/server.ts";
import { startRunner } from "../service/src/runner.ts";
import { enqueue } from "../service/src/commands.ts";
import { createTask } from "../service/src/repo/tasks.ts";
import { startRun } from "../service/src/repo/runs.ts";
import { insert } from "../service/src/repo/rows.ts";
import { createProcessTerminal } from "../service/src/adapters/process-terminal.ts";
import { recoverDeadRuns } from "../service/src/handlers/worker-recover.ts";
import type { DatabaseSync as Db } from "node:sqlite";
import type { TestContext } from "node:test";

async function served(t: TestContext, db: Db) {
  const web = mkdtempSync(join(tmpdir(), "nomos-web-")); writeFileSync(join(web, "index.html"), "<!doctype html>");
  const server = createServer(db, token, web); server.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); removeDir(web); });
  return async () => (await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/health`)).status;
}
const state = (db: Db, id: string) => ({ ...db.prepare("select state,failure_kind kind from commands where id=?").get(id) }) as { state: string; kind: string | null };
/** Con plazo: un bucle sin él seguía vivo tras el tiempo de la prueba y colgaba el archivo entero en la suite. */
async function waitFor(check: () => boolean, ms = 30_000) {
  for (const end = Date.now() + ms; !check();) { if (Date.now() > end) throw new Error("No se cumplió a tiempo"); await delay(20); }
}
async function settled(db: Db, id: string, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end && ["pending", "running"].includes(state(db, id).state);) await delay(20);
  return state(db, id);
}

test("el servicio sigue vivo si desaparece el worktree de un run en marcha", { timeout: 30_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "nomos-sin-arbol-")), project = join(root, "Mi Juego"), data = join(project, ".nomos");
  mkdirSync(data, { recursive: true });
  const git = (...args: string[]) => spawnSync("git", ["-C", project, ...args], { windowsHide: true });
  git("init", "-q"); git("config", "user.email", "t@t"); git("config", "user.name", "t");
  writeFileSync(join(project, ".gitignore"), ".nomos/\n"); git("add", "-A"); git("commit", "-qm", "base");
  const db = openDb(":memory:");
  const health = await served(t, db);
  const orca = createProcessTerminal(data, project, `"${process.execPath}" "${join(import.meta.dirname, "fakes", "claude.mjs")}"`);
  const created = await orca.worktreeCreate((await orca.repoAdd(project)).repoId, "nomos-qa", "claude");
  const task = createTask(db, { title: "QA del HUD", area: "ui", state: "probando" });
  const tree = insert<{ id: string }>(db, "worktrees", { taskId: task.id, path: created.path, branch: created.branch, baseCommit: "base", state: "active", closedReason: null });
  const run = startRun(db, { taskId: task.id, role: "qa", provider: "claude", sessionRef: created.terminalHandle, metadata: { worktreeId: tree.id } });
  // lo que hizo la persona en Elsefall: borrar la copia con el QA dentro
  git("worktree", "remove", "--force", created.path); removeDir(created.path);
  assert.equal(existsSync(created.path), false);
  // el siguiente envío al terminal del QA (corrección, relevo o recuperación) se lanza con cwd en la copia borrada
  const command = enqueue(db, "qa.send", { runId: run.id }, "qa.send");
  const stop = startRunner(db, { "qa.send": async (_c, ctx) => { await ctx.orca.terminalSend(created.terminalHandle, "sigue"); await delay(300); } },
    { intervalMs: 5, context: { dataDir: data, projectDir: project, orca } });
  t.after(async () => { stop(); await stop.drained; db.close(); removeDir(root); });
  await settled(db, command.id); await delay(200);
  assert.equal(await health(), 200);
  assert.equal(await orca.terminalAlive(created.terminalHandle), false, "la terminal sin carpeta cuenta como cerrada");
  await recoverDeadRuns({ db, orca, dataDir: data, projectDir: project } as never);
  assert.equal((db.prepare("select state from runs where id=?").get(run.id) as { state: string }).state, "failed");
});

test("el servicio sigue vivo si la tarea pasa a done por fuera", { timeout: 90_000 }, async t => {
  // la integración a mano de Elsefall (cadena.sh) marcaba `done` en nomos.db con su propio sqlite mientras el servicio comprobaba
  const dir = mkdtempSync(join(tmpdir(), "nomos-por-fuera-"));
  const db = openDb(join(dir, "nomos.db"));
  const health = await served(t, db);
  const task = createTask(db, { title: "R87", area: "ui", state: "probando" });
  let release!: () => void; const gate = new Promise<void>(r => { release = r; });
  const command = enqueue(db, "checks.run", { taskId: task.id }, "checks.run");
  const stop = startRunner(db, { "checks.run": async () => { await gate; return { passed: true }; } },
    { intervalMs: 5, heartbeatMs: 50, context: { dataDir: dir } });
  t.after(async () => { release(); stop(); await stop.drained; db.close(); removeDir(dir); });
  await waitFor(() => state(db, command.id).state === "running");
  const other = new DatabaseSync(join(dir, "nomos.db"));
  other.exec("pragma busy_timeout=5000; begin immediate");
  other.prepare("update tasks set state='done',blocked_reason=null where id=?").run(task.id);
  release();                                              // la comprobación termina mientras la base está tomada por fuera
  let freed = false;
  setTimeout(() => { other.exec("commit"); other.close(); freed = true; }, 5_500);
  await waitFor(() => freed);
  assert.equal(await health(), 200);
  assert.notEqual((await settled(db, command.id)).state, "running");
});

test("el servicio sigue vivo si un adaptador lanza ENOSPC", { timeout: 30_000 }, async t => {
  const db = openDb(":memory:");
  const health = await served(t, db);
  const command = enqueue(db, "integrate.run", {}, "integrate.run");
  let full = true;
  const stop = startRunner(db, { "integrate.run": async (_c, ctx) => {
    // disco lleno: ni git ni SQLite pueden escribir
    ctx.db.exec("pragma query_only=1"); setTimeout(() => { full = false; if (db.isOpen) db.exec("pragma query_only=0"); }, 1500);
    throw Object.assign(new Error("write"), { code: "ENOSPC" });
  } }, { intervalMs: 5, context: { dataDir: tmpdir() } });
  t.after(async () => { stop(); await stop.drained; db.close(); });
  await waitFor(() => !full);
  await delay(300);
  assert.equal(await health(), 200);
  assert.deepEqual(await settled(db, command.id), { state: "failed", kind: "environment" });
});

test("un fallo que escapa a todo try se anota en el log del día y cuenta en /health; el proceso sigue", { timeout: 30_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "nomos-sobrevive-")); t.after(() => removeDir(dir));
  const server = join(import.meta.dirname, "..", "service", "src", "server.ts").replaceAll("\\", "/");
  const script = `import { survive, createServer } from "file:///${server}"; import { openDb } from "file:///${server.replace(/server\.ts$/, "db.ts")}";
    survive(${JSON.stringify(dir)}); const db = openDb(":memory:"); const s = createServer(db, "${token}", ${JSON.stringify(dir)});
    s.listen(0, "127.0.0.1", async () => { Promise.reject(new Error("rechazo suelto")); setTimeout(() => { throw new Error("excepción suelta"); }, 10);
      setTimeout(async () => { const h = await (await fetch("http://127.0.0.1:" + s.address().port + "/health")).json(); console.log(JSON.stringify(h)); process.exit(0); }, 300); });`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", windowsHide: true, timeout: 20_000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout.trim()).errores, 2);
  const { readdirSync, readFileSync } = await import("node:fs");
  const log = readdirSync(join(dir, "logs")).map(f => readFileSync(join(dir, "logs", f), "utf8")).join("");
  assert.match(log, /unhandledRejection.*rechazo suelto/); assert.match(log, /uncaughtException.*excepción suelta/);
});
