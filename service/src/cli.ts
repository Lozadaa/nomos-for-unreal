import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { isAbsolute, join, resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { guardianPid, stopFile } from "./guardian.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { readServiceInfo, isAlive, serviceUrl } from "./service-info.ts";
import { request, serviceInfo, ServiceError } from "./client.ts";
import { watch } from "./watcher.ts";
import { openDb } from "./db.ts";
import { puertoLibre } from "./puerto.ts";
import { seed } from "./seed.ts";
import { directorCli } from './cli-director.ts';
import { renderDirectorBrief } from './director.ts';
import { assetCli } from './cli-asset.ts';
import { fastvfxCli } from './fastvfx/cli.ts';
import { nuevoCli } from './nuevo.ts';
import { skillsCli } from './skills-install.ts';
import { embedCli } from './embed.ts';
import { buildCli } from './build-info.ts';
import { cleanCli } from './clean.ts';
import { autostartCli } from './autostart.ts';
import { alive, killTree, listGuardians, listServers } from './orphans.ts';
import { doctor, necessary, optional, renderDoctor, renderRequirements } from './doctor.ts';
import { dataDirFor, dbFile, legacyEnv } from './legacy.ts';
import { writeResume } from './resume.ts';
import { teamCli } from './team.ts';
import { equipoCli } from './cli-equipo.ts';
import { tableroCli } from './cli-tablero.ts';
import { ueCli } from './editor/caliente.ts';
import { unityCli } from './unity/vivo.ts';
import { metricasCli } from './metricas.ts';
import { sonidoCli } from './sonido.ts';
import { imagenCli } from './fal.ts';
import { pedidoCli } from './pedidos.ts';
import { preguntarOperacion } from './operacion.ts';
import { galeriaCli } from './cli-galeria.ts';
import { tallerCli } from './cli-taller.ts';
import { reglaCli } from './reglas.ts';

function openBrowser(url: string) {
  const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => console.error("Abre la URL en tu navegador")); child.unref();
}

/** `--data` ya resuelto (y migrado desde la carpeta del nombre anterior si toca, ver legacy.ts) para todas las órdenes; sin `--data`, `.nomos`. */
async function withData(argv: string[]): Promise<string[]> {
  // lo que va tras `--` es texto (reply), nunca una opción
  const end = argv.includes('--') ? argv.indexOf('--') : argv.length;
  const at = argv.slice(0, end).findIndex(arg => arg === '--data' || arg.startsWith('--data='));
  const option = at < 0 ? undefined : argv[at] === '--data' ? argv[at + 1] : argv[at].slice(7);
  const dir = await dataDirFor(option);
  if (at >= 0) return argv.toSpliced(at, argv[at] === '--data' ? 2 : 1, '--data', dir);
  return argv.toSpliced(end, 0, '--data', dir);
}

async function main() {
  for (const name of legacyEnv()) console.warn(`Aviso: ${name} ahora se llama NOMOS_${name.slice(7)}`);
  const argv = await withData(process.argv.slice(2));
  if (await nuevoCli(argv) || skillsCli(argv) || embedCli(argv) || buildCli(argv) || await cleanCli(argv) || await autostartCli(argv) || await directorCli(argv) || await assetCli(argv) || await fastvfxCli(argv)
    || await equipoCli(argv, dir => openDb(dbFile(dir))) || await teamCli(argv, dir => openDb(dbFile(dir))) || await ueCli(argv) || await unityCli(argv) || await metricasCli(argv) || await sonidoCli(argv) || await imagenCli(argv) || pedidoCli(argv)
    || await galeriaCli(argv) || await tallerCli(argv) || await tableroCli(argv) || await reglaCli(argv)) return;
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    data: { type: "string", default: ".nomos" }, port: { type: "string", default: "8780" },
    force: { type: "boolean", default: false }, session: { type: "string" }, types: { type: "string" }, "no-open": { type: "boolean", default: false },
    "new-token": { type: "boolean", default: false }, "no-guardian": { type: "boolean", default: false }, bloques: { type: "string" } } });
  const [command, ...args] = positionals; const dataDir = resolve(values.data!);
  const session = values.session?.trim(); let port = Number(values.port);
  const commands = ["start", "status", "vigila", "ack", "typing", "reply", "reaccionar", "stop", "seed", "doctor", "reanudacion", "brief"];
  if (!commands.includes(command) || !Number.isInteger(port) || port < 1 || port > 65535
    || (["ack", "vigila"].includes(command) && !session) || (values.types!==undefined && command!=='vigila') || (values["new-token"] && command!=='start')
    || (command === "ack" && (args.length !== 1 || !Number.isSafeInteger(Number(args[0])) || Number(args[0]) < 1))
    || (command === "reply" && (args.length < 2 || !args.slice(1).join(" ").trim())) || (command === "reaccionar" && args.length !== 2) || (command === "typing" && args.length !== 1) || (command === "brief" && (args.length !== 1 || args[0] !== "director"))
    || (["start", "status", "vigila", "stop", "seed", "doctor", "reanudacion"].includes(command) && args.length)) {
    throw new Error("Uso: nomos start [--new-token]|status|vigila --session ID|ack SEQ --session ID|typing ID|reply ID [--bloques ARCHIVO.json] TEXTO|reaccionar ID EMOJI|stop|seed [--force]|doctor|nuevo Nombre [--destino CARPETA] [--motor 5.9]|embed JUEGO [--update]|clean [--dry-run]|autostart on|off|status|play [--stop|--status]|reanudacion [--data CARPETA]|metricas [--desde FECHA] [--json]|sonido login|buscar|bajar|importar|imagen crear \"PROMPT\" --salida RUTA.png|pedido crear|lista|galeria crear|grabar|listar|brief director|jam init --tema T --dias N [--force]|rapido on|off");
  }
  if (command === "doctor") {
    mkdirSync(dataDir, { recursive: true });
    const db = openDb(dbFile(dataDir));
    try {
      const [needed, extra, rows] = await Promise.all([necessary(dataDir), optional(dataDir), doctor(dataDir, db)]);
      console.log([renderRequirements("Necesario", needed), renderRequirements("Opcional", extra), renderDoctor(rows)].join("\n\n"));
      if (rows.some(row => row.state === "falla") || needed.some(r => !r.present)) process.exitCode = 1;
    } finally { db.close(); }
    return;
  }
  if (command === "brief") {
    // hito 27: lo que recibe una sesión de director por evento
    mkdirSync(dataDir, { recursive: true });
    const db = openDb(dbFile(dataDir));
    try { console.log(renderDirectorBrief(db, dataDir)); } finally { db.close(); }
    return;
  }
  if (command === "reanudacion") {
    const info = readServiceInfo(dataDir), up = info ? await isAlive(info) : false;
    const db = openDb(dbFile(dataDir));
    try { writeResume(db, dataDir, up ? `en marcha (puerto ${info!.port})` : 'parado'); console.log(join(dataDir, 'reanudacion.md')); }
    finally { db.close(); }
    return;
  }
  if (command === "seed") {
    mkdirSync(dataDir, { recursive: true });
    const db = openDb(dbFile(dataDir));
    try { console.log(JSON.stringify(seed(db, { force: values.force }))); }
    finally { db.close(); }
    return;
  }
  if (command === "start") {
    let info = readServiceInfo(dataDir); const active = info ? await isAlive(info) : false;
    if (!active) {
      // hito 30: sin lo necesario no arranca; lo opcional solo lo dice doctor
      const missing = (await necessary(dataDir)).filter(r => !r.present);
      if (missing.length) throw new Error(`Falta lo necesario para Nomos: ${missing.map(r => `${r.name} (${r.lost})`).join('; ')}. Detalle: nomos doctor`);
      // máquina y reglas: en un juego sin config.json, el primer start en una terminal pregunta las reglas de operación
      if (!existsSync(join(dataDir, 'config.json'))) await preguntarOperacion(dataDir).catch(() => null);
      // Nomos en vivo: sin --port explícito, el Nomos de otro juego en el 8780 no impide arrancar este
      if (!process.argv.some(a => a === "--port" || a.startsWith("--port="))) port = await puertoLibre(port);
      const child = spawn(process.execPath, [join(import.meta.dirname, "server.ts"), "--serve", "--data", dataDir, "--port", String(port),
        ...(values["new-token"] ? ["--new-token"] : [])],
        { detached: true, stdio: "ignore", windowsHide: true });
      let failed = false; child.on("error", () => { failed = true; }); child.unref();
      // con el equipo cargado (compilaciones, otros agentes, otra suite) cargar el servicio pasa de 15 s
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline && !failed) {
        info = readServiceInfo(dataDir);
        if (info && await isAlive(info)) break;
        await sleep(100);
      }
      if (!info || !await isAlive(info)) throw new ServiceError("No se pudo arrancar el servicio en treinta segundos");
    }
    // siempre levantado: el guardián relanza el servicio si deja de responder; uno por carpeta (el segundo sale solo)
    if (!values["no-guardian"]) {
      rmSync(stopFile(dataDir), { force: true });
      spawn(process.execPath, [join(import.meta.dirname, "guardian.ts"), "--data", dataDir, "--port", String(port)],
        { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
    }
    const url = serviceUrl(info!); console.log(`URL ${url}`);
    console.log(active ? "YA_ACTIVO" : "ARRANCADO");
    if (!values["no-open"]) openBrowser(url);
    return;
  }
  if (command === "vigila") return watch(dataDir, session!,{types:values.types?.split(',')});
  // antes que nada: si el servicio ya no responde, el guardián no debe relanzarlo
  if (command === "stop") try { writeFileSync(stopFile(dataDir), new Date().toISOString()); } catch { /* carpeta sin crear: no hay guardián */ }
  const info = serviceInfo(dataDir);
  if (command === "status") console.log(JSON.stringify({ ...await request(info, "/status") as object, guardian: guardianPid(dataDir) ? "vigilando" : "no está" }));
  if (command === "ack") console.log(JSON.stringify(await request(info, `/events/${args[0]}/ack`, { session })));
  if (command === "typing") console.log(JSON.stringify(await request(info, `/messages/${encodeURIComponent(args[0])}/typing`, {})));
  if (command === "reaccionar") console.log(JSON.stringify(await request(info, `/messages/${encodeURIComponent(args[0])}/reaccion`, { emoji: args[1] })));
  // componentes: `--bloques archivo.json` con una lista de bloques o {"bloques": [...]} (docs/vivo-componentes.md)
  const bloques = command === "reply" && values.bloques ? (raw => Array.isArray(raw) ? raw : raw?.bloques)(JSON.parse(readFileSync(resolve(values.bloques), "utf8"))) : undefined;
  if (command === "reply") console.log(JSON.stringify(await request(info, `/messages/${encodeURIComponent(args[0])}/reply`, { text: args.slice(1).join(" "), ...(bloques ? { bloques } : {}) })));
  if (command === "stop") {
    await request(info, "/admin/stop", {});
    const deadline = Date.now() + 10 * 60_000;
    while (await isAlive(info) || readServiceInfo(dataDir)?.token === info.token) {
      if (Date.now() > deadline) throw new ServiceError("Drenaje pendiente: el servidor aún no confirmó cierre y retirada de su token");
      await sleep(50);
    }
    // hito 20: un `server.ts --serve` de esta carpeta tiene que salir; si algo lo retiene, su árbol no se queda vivo
    // (si el servicio vive dentro de otro proceso, como en las pruebas, ese proceso no se toca)
    const exited = async (ms: number) => { for (const end = Date.now() + ms; alive(info.pid) && Date.now() < end;) await sleep(50); return !alive(info.pid); };
    const ours = () => listServers().some(s => s.pid === info.pid && isAbsolute(s.data) && resolve(s.data).toLowerCase() === resolve(dataDir).toLowerCase());
    if (!await exited(500) && ours() && !await exited(10_000)) killTree(info.pid);
    // el guardián vería guardian.stop en su siguiente vuelta; se cierra ya si es de verdad el de esta carpeta
    const guardian = guardianPid(dataDir);
    if (guardian && listGuardians().some(g => g.pid === guardian)) killTree(guardian);
    console.log("DETENIDO");
  }
}

await main().catch(error => {
  console.error(error instanceof Error ? error.message : "Error de Nomos");
  process.exitCode = error instanceof ServiceError ? 2 : 1;
});
