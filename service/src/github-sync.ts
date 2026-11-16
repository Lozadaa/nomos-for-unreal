import type { DatabaseSync } from 'node:sqlite';
import { readConfig } from './config.ts';
import { enqueue } from './commands.ts';
import { holdTask } from './hold.ts';
import { openDecision } from './repo/decisions.ts';
import { createTask, getTask } from './repo/tasks.ts';
import { transaction } from './repo/rows.ts';
import { areas } from './routes/context.ts';
import { appendEvent, createMessage } from './store.ts';
import { listPeers, teamConfig } from './team.ts';
import { createGitHub, realGh, repoDe, type Gh, type GitHub, type Issue } from './github.ts';
import type { Task } from './model.ts';

/**
 * Fase 1 post-jam: tareas ↔ issues en los dos sentidos, por sondeo y sin modelo. La clave de idempotencia es el id de la
 * tarea en el cuerpo del issue (`<!-- nomos:<id> -->`); los comentarios que escribe Nomos llevan `<!-- nomos -->` y no
 * vuelven como correcciones. Lo que sale de una tarea solo lo escribe su dueño; las ajenas (`owner = github:<usuario>`) son
 * de solo lectura.
 */
export const marca = (id: string) => `<!-- nomos:${id} -->`;
const marcaRe = /<!--\s*nomos:([\w-]*)\s*-->/;
const firma = '<!-- nomos -->';
export const RECADOS = 'Recados del equipo';
/** Retraso que se solapa al listar «desde»: relojes distintos entre GitHub y este PC. */
const SOLAPE_MS = 60_000;

export function migrateGithub(db: DatabaseSync): void {
  transaction(db, () => {
    const columns = db.prepare('pragma table_info(tasks)').all();
    for (const [column, definition] of [['issue_number', 'integer'], ['issue_synced_at', 'text']])
      if (!columns.some(row => row.name === column)) db.exec(`alter table tasks add column ${column} ${definition}`);
    // lo último que se vio en los dos lados de cada tarea: título y estado comunicados, para saber quién cambió qué
    db.exec(`create table if not exists github_sync(task_id text primary key, title text not null, state text not null,
      closed_asked integer not null default 0);
      create table if not exists github_meta(key text primary key, value text not null)`);
  });
}

export type GithubConfig = {enabled: boolean; pollSeconds: number};
/** `config.json: github`; apagado por defecto, sondeo cada 15 s. */
export function githubConfig(dataDir: string): GithubConfig {
  let github: Partial<GithubConfig> | undefined;
  try { github = (readConfig(dataDir) as {github?: Partial<GithubConfig>}).github; } catch { /* config ilegible: apagado */ }
  return {enabled: github?.enabled === true, pollSeconds: github?.pollSeconds ?? 15};
}

const meta = (db: DatabaseSync, key: string) => db.prepare('select value from github_meta where key=?').get(key)?.value as string | undefined;
const setMeta = (db: DatabaseSync, key: string, value: string) =>
  db.prepare('insert into github_meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value').run(key, value);
type Fila = {title: string; state: string; closedAsked: number};
const fila = (db: DatabaseSync, taskId: string) =>
  db.prepare('select title,state,closed_asked closedAsked from github_sync where task_id=?').get(taskId) as Fila | undefined;
function guardar(db: DatabaseSync, taskId: string, number: number, f: Fila, now: string) {
  db.prepare(`insert into github_sync(task_id,title,state,closed_asked) values(?,?,?,?) on conflict(task_id) do update set
    title=excluded.title,state=excluded.state,closed_asked=excluded.closed_asked`).run(taskId, f.title, f.state, f.closedAsked);
  db.prepare('update tasks set issue_number=?,issue_synced_at=? where id=?').run(number, now, taskId);
}

/** La sección «Qué» de la spec (o la spec entera si no la hay, o el título). */
export function seccionQue(spec: string, title: string): string {
  const que = /^## Qué[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(spec.replace(/\r\n?/g, '\n'))?.[1].trim();
  return que || spec.trim() || title;
}
export const cuerpoDe = (task: Pick<Task, 'id' | 'spec' | 'title'>) => `${seccionQue(task.spec, task.title)}\n\n${marca(task.id)}`;
/** P1 = la primera de la cola (prioridad ≥ 1); P2 = normal (0); P3 = después (< 0). */
export const etiquetaP = (priority: number) => priority >= 1 ? 'P1' : priority < 0 ? 'P3' : 'P2';
const prioridadDe = (labels: string[]) => labels.includes('P1') ? 1 : labels.includes('P3') ? -1 : 0;
const areaDe = (labels: string[]): Task['area'] => {
  const area = labels.find(l => l.startsWith('area:'))?.slice(5);
  return (areas as readonly string[]).includes(area ?? '') ? area as Task['area'] : 'gameplay';
};
export const etiquetasDe = (task: Pick<Task, 'priority' | 'area'>) => ['nomos', etiquetaP(task.priority ?? 0), `area:${task.area}`];
const ajena = (task: Pick<Task, 'owner'>) => !!task.owner?.startsWith('github:');
const frase: Partial<Record<Task['state'], string>> = {preparada: 'En cola', implementando: 'En marcha', revisando: 'En revisión',
  probando: 'En pruebas', integrando: 'Integrándose en main', cerrando: 'Integrada en main'};
/** Resumen de la última run de implementación hecha (el NOMOS_DONE del worker). */
const resumen = (db: DatabaseSync, taskId: string) => (db.prepare(`select summary from runs where task_id=? and state='done'
  and role not in ('revisor','qa') and provider not in ('unreal','nomos') order by rowid desc limit 1`).get(taskId)?.summary as string | null) ?? '';
const implementador = (db: DatabaseSync, taskId: string) => db.prepare(`select id from runs where task_id=? and state='running'
  and role not in ('revisor','qa') and provider in ('claude','codex','opencode') order by rowid desc limit 1`).get(taskId)?.id as string | undefined;
const visto = (db: DatabaseSync, commentId: string) =>
  !!db.prepare("select 1 from events where type in ('github.comment','github.recado') and json_extract(payload,'$.commentId')=?").get(commentId);

export type Resultado = {creados: number; actualizados: number; entrantes: number; correcciones: number};
/**
 * Un pase: lista los issues cambiados desde el último pase (todos la primera vez), trae lo de GitHub y después lleva lo
 * local. `equipo`: usuarios de GitHub del equipo; un issue asignado a alguien de fuera se ignora con una nota.
 */
export async function sincronizar(db: DatabaseSync, gh: GitHub, yo: {github: string}, opts: {now?: Date; equipo?: string[]} = {}): Promise<Resultado> {
  const now = opts.now ?? new Date(), iso = now.toISOString(), r: Resultado = {creados: 0, actualizados: 0, entrantes: 0, correcciones: 0};
  const me = yo.github.toLowerCase(), equipo = new Set([me, ...(opts.equipo ?? []).map(u => u.toLowerCase())]);
  const desde = meta(db, 'cursor');
  const issues = await gh.listar(desde ? new Date(Date.parse(desde) - SOLAPE_MS).toISOString() : undefined);
  for (const issue of issues.sort((a, b) => a.number - b.number)) await entrante(db, gh, issue, me, equipo, iso, r);
  for (const task of db.prepare("select id from tasks where issue_number is null and state!='done' and (owner is null or owner not like 'github:%') order by rowid").all()) {
    const t = getTask(db, task.id as string)!;
    const issue = await gh.crear({title: t.title, body: cuerpoDe(t), assignees: [yo.github], labels: etiquetasDe(t)});
    guardar(db, t.id, issue.number, {title: t.title, state: t.state, closedAsked: 0}, iso);
    appendEvent(db, 'github.issue_created', null, {taskId: t.id, issue: issue.number, url: issue.url});
    r.creados++;
  }
  for (const row of db.prepare("select id from tasks where issue_number is not null and (owner is null or owner not like 'github:%') order by rowid").all()) {
    const t = getTask(db, row.id as string)! as Task & {issueNumber: number}, f = fila(db, t.id);
    if (!f || f.state === 'done' && t.state === 'done') continue;
    const n = t.issueNumber, next = {...f};
    if (t.title !== f.title) { await gh.editar(n, {title: t.title}); next.title = t.title; }
    if (t.state !== f.state) {
      if (t.state === 'done') {
        const hecho = resumen(db, t.id);
        await gh.comentar(n, `Hecha${hecho ? `: ${hecho}` : '.'}\n\n${firma}`);
        await gh.editar(n, {state: 'closed'});
      } else if (frase[t.state]) await gh.comentar(n, `${frase[t.state]}\n\n${firma}`);
      next.state = t.state;
    }
    if (next.title !== f.title || next.state !== f.state) { guardar(db, t.id, n, next, iso); r.actualizados++; }
  }
  setMeta(db, 'cursor', iso);
  return r;
}

async function entrante(db: DatabaseSync, gh: GitHub, issue: Issue, me: string, equipo: Set<string>, now: string, r: Resultado): Promise<void> {
  if (issue.title === RECADOS) return recados(db, gh, issue, me);
  const marcado = marcaRe.exec(issue.body)?.[1];
  let task = db.prepare('select id from tasks where issue_number=?').get(issue.number)?.id as string | undefined;
  // el issue ya existía con la marca de una tarea mía sin número (se cortó el pase entre crear y guardar): se enlaza, no se duplica
  if (!task && marcado && getTask(db, marcado) && !(getTask(db, marcado) as Task & {issueNumber?: number}).issueNumber) {
    const t = getTask(db, marcado)!;
    guardar(db, t.id, issue.number, {title: issue.title, state: t.state, closedAsked: 0}, now);
    appendEvent(db, 'github.linked', null, {taskId: t.id, issue: issue.number, url: issue.url});
    task = t.id;
  }
  const asignados = issue.assignees.map(a => a.toLowerCase());
  if (!task) {
    if (issue.state === 'closed' || !(issue.labels.includes('nomos') || asignados.includes(me))) return;
    if (asignados.includes(me)) return recibir(db, gh, issue, now, r);
    const otro = issue.assignees.find(a => equipo.has(a.toLowerCase()));
    if (!otro) {
      if (asignados.length && !db.prepare("select 1 from events where type='github.ignored' and json_extract(payload,'$.issue')=?").get(issue.number))
        appendEvent(db, 'github.ignored', null, {issue: issue.number, url: issue.url, assignees: issue.assignees,
          reason: `Asignado a ${issue.assignees.join(', ')}, que no está en el equipo`});
      return;
    }
    const t = createTask(db, {title: issue.title, area: areaDe(issue.labels), spec: issue.body.replace(marcaRe, '').trim(), priority: prioridadDe(issue.labels),
      owner: `github:${otro}`, blockedReason: `De ${otro} en GitHub (solo lectura)`});
    guardar(db, t.id, issue.number, {title: issue.title, state: 'pendiente', closedAsked: 0}, now);
    return;
  }
  const t = getTask(db, task)!, f = fila(db, t.id) ?? {title: t.title, state: t.state, closedAsked: 0};
  if (ajena(t)) {
    // espejo de la tarea de otra persona: lo que diga GitHub, sin pasar por la máquina de estados
    db.prepare('update tasks set title=?,state=?,updated_at=? where id=?').run(issue.title, issue.state === 'closed' ? 'done' : t.state, now, t.id);
    guardar(db, t.id, issue.number, {...f, title: issue.title}, now);
    return;
  }
  const next = {...f};
  // título: si solo cambió en GitHub, gana GitHub; si cambió en los dos lados, el cambio más reciente
  if (issue.title !== f.title && (t.title === f.title || Date.parse(issue.updatedAt) > Date.parse(t.updatedAt))) {
    db.prepare('update tasks set title=?,updated_at=? where id=?').run(issue.title, now, t.id);
    appendEvent(db, 'github.task_updated', null, {taskId: t.id, issue: issue.number, title: issue.title});
    next.title = issue.title; r.actualizados++;
  }
  const quitar = issue.labels.filter(l => l === 'apurar' || l === 'parar');
  if (quitar.includes('apurar')) {
    const others = Number(db.prepare("select coalesce(max(priority),0) p from tasks where state!='done' and id!=?").get(t.id)!.p);
    const priority = Math.max(1, others + 1);
    db.prepare('update tasks set priority=?,updated_at=? where id=?').run(priority, now, t.id);
    appendEvent(db, 'task.priority', null, {taskId: t.id, priority, by: 'github'});
  }
  if (quitar.includes('parar') && t.state !== 'done') holdTask(db, t.id, 'Parada desde GitHub (etiqueta parar)');
  if (quitar.length) await gh.editar(issue.number, {labels: issue.labels.filter(l => !quitar.includes(l))});
  if (issue.state === 'closed' && t.state !== 'done' && !f.closedAsked) {
    openDecision(db, {taskId: t.id, reason: 'La cerraron en GitHub: ¿la doy por hecha?', evidence: [{kind: 'issue', ref: issue.url}], options: [
      {id: 'seguir', label: 'Seguir con ella', description: 'La tarea sigue su curso; el issue se puede reabrir en GitHub', recommended: true},
      {id: 'hecha', label: 'Darla por hecha', description: 'El director la cierra sin integrar nada más'}]});
    next.closedAsked = 1;
  }
  if (issue.state === 'open') next.closedAsked = 0;
  // comentarios de personas (no los de Nomos): correcciones para el worker, o mensaje al director si no hay worker en marcha
  for (const c of (await gh.comentarios(issue.number, comentariosDesde(db, t.id))).sort((a, b) => a.creado.localeCompare(b.creado))) {
    if (c.texto.includes(firma) || visto(db, c.id)) continue;
    const texto = `Corrección de @${c.autor} en GitHub (#${issue.number}):\n\n${c.texto.trim()}`, run = implementador(db, t.id);
    if (run) enqueue(db, 'worker.send', {runId: run, text: texto}, `github.comment:${c.id}`);
    else createMessage(db, `«${t.title}» (#${issue.number}) · ${texto}`, 'equipo');
    appendEvent(db, 'github.comment', null, {taskId: t.id, issue: issue.number, commentId: c.id, autor: c.autor, ...(run ? {runId: run} : {})});
    r.correcciones++;
  }
  guardar(db, t.id, issue.number, next, now);
}
/** Los comentarios se piden desde que la tarea se enlazó con su issue (los anteriores no son correcciones). */
const comentariosDesde = (db: DatabaseSync, taskId: string) => {
  const at = db.prepare("select min(created_at) at from events where type in ('github.issue_created','github.linked','team.task_received') and json_extract(payload,'$.taskId')=?").get(taskId)?.at as string | null;
  return at ? new Date(Date.parse(at) - SOLAPE_MS).toISOString() : undefined;
};

/** Issue nuevo asignado a mí: entra como `pendiente` para que el director escriba su spec; la marca del issue se rellena. */
async function recibir(db: DatabaseSync, gh: GitHub, issue: Issue, now: string, r: Resultado): Promise<void> {
  const que = issue.body.replace(marcaRe, '').trim();
  const t = createTask(db, {title: issue.title, area: areaDe(issue.labels), spec: que, priority: prioridadDe(issue.labels)});
  guardar(db, t.id, issue.number, {title: issue.title, state: t.state, closedAsked: 0}, now);
  const body = marcaRe.test(issue.body) ? issue.body.replace(marcaRe, marca(t.id)) : `${issue.body.trim()}\n\n${marca(t.id)}`;
  await gh.editar(issue.number, {body, ...(issue.labels.includes('nomos') ? {} : {labels: [...issue.labels, 'nomos']})});
  const {messageId} = createMessage(db, `Tarea nueva desde GitHub (#${issue.number}): ${issue.title}. Escribe su spec y ponla en cola.${que ? `\n\n${que}` : ''}`, 'equipo');
  appendEvent(db, 'team.task_received', messageId, {taskId: t.id, issue: issue.number, url: issue.url, title: issue.title});
  r.entrantes++;
}

/** Issue «Recados del equipo»: un comentario que me menciona llega a mi director como mensaje. */
async function recados(db: DatabaseSync, gh: GitHub, issue: Issue, me: string): Promise<void> {
  const desde = meta(db, 'recados') ?? new Date(Date.now() - 86_400_000).toISOString();
  let ultimo = desde;
  for (const c of await gh.comentarios(issue.number, desde)) {
    if (c.creado > ultimo) ultimo = c.creado;
    if (visto(db, c.id) || c.autor.toLowerCase() === me || !new RegExp(`@${me}\\b`, 'i').test(c.texto)) continue;
    const {messageId} = createMessage(db, `Recado de @${c.autor}: ${c.texto.replace(new RegExp(`@${me}\\b\\s*`, 'ig'), '').trim()}`, 'equipo');
    appendEvent(db, 'github.recado', messageId, {issue: issue.number, commentId: c.id, autor: c.autor});
  }
  setMeta(db, 'recados', ultimo);
}

/** Usuarios de GitHub del equipo: yo, las fichas de los demás y mis invitados. */
export function equipoGithub(db: DatabaseSync, dataDir: string): string[] {
  const team = teamConfig(dataDir) as (ReturnType<typeof teamConfig> & {github?: string; invitados?: {github: string}[]; fuera?: string[]}) | null;
  const fuera = new Set((team?.fuera ?? []).map(f => f.toLowerCase()));
  return [...new Set([team?.github, ...listPeers(db).map(p => (p as {github?: string}).github), ...(team?.invitados ?? []).map(i => i.github)]
    .filter((u): u is string => !!u && !fuera.has(u.toLowerCase())))];
}

/** Estado del sondeo de GitHub de un servicio: espera creciente tras un fallo y aviso una sola vez. */
export type GithubTick = {nextAt: number; failures: number; warned: boolean};
export const MAX_ESPERA_MS = 10 * 60_000;
const aviso = (db: DatabaseSync, s: GithubTick, reason: string) => { if (!s.warned) appendEvent(db, 'github.unavailable', null, {reason}); s.warned = true; };
/** Un pase si toca: solo con `github.enabled`, cada `pollSeconds`; sin red o sin sesión, lo local sigue y se reintenta con espera creciente. */
export async function githubTick(db: DatabaseSync, dataDir: string, projectDir: string, s: GithubTick, now = Date.now(), gh: Gh = realGh()): Promise<Resultado | null> {
  const config = githubConfig(dataDir);
  if (!config.enabled || now < s.nextAt) return null;
  const poll = config.pollSeconds * 1000, login = (teamConfig(dataDir) as {github?: string} | null)?.github;
  const fallo = (reason: string) => { s.failures++; aviso(db, s, reason); s.nextAt = now + Math.min(poll * 2 ** s.failures, MAX_ESPERA_MS); return null; };
  if (!login) return fallo('Falta tu usuario de GitHub: nomos team init --name N --frente F --github USUARIO');
  const repo = await repoDe(projectDir);
  if (!repo) return fallo('El remoto origin no es un repo de GitHub');
  try {
    const result = await sincronizar(db, createGitHub(gh, repo), {github: login}, {now: new Date(now), equipo: equipoGithub(db, dataDir)});
    if (s.warned) appendEvent(db, 'github.available', null, {});
    s.failures = 0; s.warned = false; s.nextAt = now + poll;
    return result;
  } catch (error) { return fallo(error instanceof Error ? error.message : String(error)); }
}
const ticks = new Map<string, GithubTick>();
let chain = Promise.resolve();
/** El pase del servicio (uno a la vez por proceso). */
export function syncGithub(db: DatabaseSync, dataDir: string, projectDir: string): Promise<unknown> {
  const s = ticks.get(dataDir) ?? ticks.set(dataDir, {nextAt: 0, failures: 0, warned: false}).get(dataDir)!;
  const next = chain.then(() => githubTick(db, dataDir, projectDir, s));
  chain = next.then(() => {}, () => {});
  return next;
}
