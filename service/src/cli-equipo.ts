import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { areas } from './routes/context.ts';
import { opciones } from './cli-args.ts';
import { listPeers, teamConfig, usuarioGithub } from './team.ts';
import { createGitHub, etiquetasFijas, realGh, repoDe, type Gh, type GitHub, type Issue } from './github.ts';
import { RECADOS } from './github-sync.ts';

/**
 * Fase 1 post-jam: órdenes de equipo que pasan por GitHub. Crearle una tarea a otra persona es asignarle un issue (su
 * Nomos lo recibe al sincronizar y GitHub le avisa); un recado es un comentario que la menciona.
 */
export type Persona = {nombre: string; github?: string; frente: string; estado: 'yo' | 'equipo' | 'invitada'};

/** Yo, las fichas de los demás y mis invitados; sin los que saqué del equipo. */
export function personas(db: DatabaseSync, dataDir: string): Persona[] {
  const team = teamConfig(dataDir);
  if (!team) return [];
  const peers = listPeers(db);
  // invitados y salidas de cualquiera del equipo (van en su ficha), salvo que yo mismo esté en «fuera» de otro
  const fuera = new Set([...team.fuera ?? [], ...peers.flatMap(p => p.fuera ?? [])].map(f => f.toLowerCase()));
  fuera.delete(team.name.toLowerCase()); if (team.github) fuera.delete(team.github.toLowerCase());
  // el usuario de la ficha y, si no lo trae (Nomos antiguo), el de `team.personas`
  const gh = (nombre: string, ficha?: string) => { const u = usuarioGithub(team, nombre, ficha); return u ? {github: u} : {}; };
  const lista: Persona[] = [{nombre: team.name, ...gh(team.name, team.github), frente: team.frente, estado: 'yo'},
    ...peers.map(p => ({nombre: p.name, ...gh(p.name, p.github), frente: p.frente, estado: 'equipo' as const}))];
  for (const i of [...team.invitados ?? [], ...peers.flatMap(p => p.invitados ?? [])])
    if (!lista.some(p => p.github?.toLowerCase() === i.github.toLowerCase()))
      lista.push({nombre: i.nombre ?? i.github, github: i.github, frente: i.frente ?? '', estado: 'invitada'});
  return lista.filter(p => !fuera.has(p.nombre.toLowerCase()) && !(p.github && fuera.has(p.github.toLowerCase())));
}
const quien = (p: Persona) => `${p.nombre}${p.github ? ` (@${p.github})` : ''}`;
/** Por nombre o por usuario de GitHub, sin distinguir mayúsculas. */
export function resolverPersona(lista: Persona[], para: string): Persona & {github: string} {
  const key = para.trim().replace(/^@/, '').toLowerCase();
  const p = lista.find(x => x.nombre.toLowerCase() === key || x.github?.toLowerCase() === key);
  if (!p) throw new Error(`No conozco a ${para}. Están: ${lista.map(quien).join(', ') || 'nadie'}`);
  if (!p.github) throw new Error(`${p.nombre} no tiene usuario de GitHub en su ficha: que ejecute nomos team init --name N --frente F --github USUARIO`);
  return p as Persona & {github: string};
}

export type TareaPara = {title: string; que: string; prioridad?: number; area?: string; minutes?: number};
/** El issue sale asignado, con etiquetas y la marca `nomos:` vacía: la rellena el Nomos que la recibe. */
export async function tareaPara(gh: GitHub, persona: {github: string}, t: TareaPara): Promise<Issue> {
  const prioridad = t.prioridad ?? 2, area = t.area ?? 'gameplay';
  if (!t.title?.trim() || !t.que?.trim()) throw new Error('invalid_team_task: faltan el título o el qué');
  if (![1, 2, 3].includes(prioridad)) throw new Error('invalid_team_task: la prioridad es 1, 2 o 3');
  if (!(areas as readonly string[]).includes(area)) throw new Error(`invalid_team_task: área desconocida (${areas.join(', ')})`);
  if (t.minutes !== undefined && !(Number.isSafeInteger(t.minutes) && t.minutes > 0)) throw new Error('invalid_team_task: minutos enteros positivos');
  const body = `${t.que.trim()}${t.minutes ? `\n\nMinutos previstos: ${t.minutes}` : ''}\n\n<!-- nomos: -->`;
  return gh.crear({title: t.title.trim(), body, assignees: [persona.github], labels: ['nomos', `P${prioridad}`, `area:${area}`]});
}

/** Comentario `@usuario …` en el issue «Recados del equipo» (se crea si no existe); devuelve la URL del issue. */
export async function recadoPara(gh: GitHub, persona: {github: string}, texto: string, de: string): Promise<string> {
  if (!texto.trim()) throw new Error('invalid_team_message: falta el texto');
  let issue = (await gh.listar()).filter(i => i.title === RECADOS && i.labels.includes('nomos')).sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || a.number - b.number)[0];
  if (!issue) issue = await gh.crear({title: RECADOS, body: 'Recados entre las personas del equipo: cada comentario menciona a quien va dirigido y GitHub le avisa.',
    assignees: [], labels: ['nomos']});
  else if (issue.state === 'closed') await gh.editar(issue.number, {state: 'open'});
  await gh.comentar(issue.number, `@${persona.github} ${texto.trim()}\n\n— ${de}`);
  return issue.url;
}

/** Cliente de GitHub del repo del juego (remoto `origin`). */
export async function githubDe(projectDir: string, gh: Gh = realGh()): Promise<GitHub> {
  const repo = await repoDe(projectDir);
  if (!repo) throw new Error('El remoto origin no es un repo de GitHub');
  return createGitHub(gh, repo);
}

/** Comillas para pegar la línea en PowerShell ('…' con '' dentro) o en sh ('…' con '\'' dentro). */
const ps = (v: string) => `'${v.replaceAll("'", "''")}'`, sh = (v: string) => `'${v.replaceAll("'", "'\\''")}'`;
/** La línea que se le manda a quien entra: clonar, entrar y ejecutar el script de alta del juego. */
export function lineaUnirse(repo: string, nombre: string, frente: string): {windows: string; unix: string} {
  const dir = repo.split('/')[1];
  // como los demás scripts de Nomos: PowerShell con ExecutionPolicy Bypass solo para este proceso; sh por bash (el bit de ejecución no viaja)
  return {windows: `gh repo clone ${repo}; cd ${dir}; powershell -ExecutionPolicy Bypass -File Tools/Nomos/scripts/unirse.ps1 -Nombre ${ps(nombre)} -Frente ${ps(frente)}`,
    unix: `gh repo clone ${repo} && cd ${dir} && bash Tools/Nomos/scripts/unirse.sh --nombre ${sh(nombre)} --frente ${sh(frente)}`};
}
/** Mezcla `cambios` en `config.json: <clave>` sin tocar lo demás. */
function guardarConfig(dataDir: string, clave: 'team' | 'github', cambios: object) {
  const file = join(dataDir, 'config.json'), config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(file, JSON.stringify({...config, [clave]: {...config[clave], ...cambios}}, null, 2) + '\n');
}
const linea = (v: string | undefined) => v?.trim() && !/[\r\n]/.test(v) ? v.trim() : undefined;

const usage = "Uso: nomos team tarea --para PERSONA --title 'TÍTULO' --file QUE.md [--prioridad 1|2|3] [--area ÁREA] [--minutes N]"
  + "|recado --para PERSONA -- 'TEXTO'|invitar USUARIO --frente FRENTE [--nombre NOMBRE]|quitar PERSONA|github on|off|github [NOMBRE USUARIO]";
const acciones = ['tarea', 'recado', 'invitar', 'quitar', 'github'];
/** `nomos team tarea|recado|invitar|quitar|github …`; `false` si la orden no es suya (la atiende teamCli). */
export async function equipoCli(argv: string[], open: (dataDir: string) => DatabaseSync, gh: Gh = realGh()): Promise<boolean> {
  const at = argv.findIndex((a, i) => !a.startsWith('--') && !['--data', '--port', '--session'].includes(argv[i - 1]));
  if (argv[at] !== 'team' || !acciones.includes(argv[at + 1])) return false;
  const {values, positionals} = opciones({args: argv, allowPositionals: true, options: {data: {type: 'string', default: '.nomos'},
    para: {type: 'string'}, title: {type: 'string'}, file: {type: 'string'}, prioridad: {type: 'string'}, area: {type: 'string'}, minutes: {type: 'string'},
    frente: {type: 'string'}, nombre: {type: 'string'}}}, usage);
  const [, action, ...rest] = positionals, dataDir = resolve(values.data!), projectDir = dirname(dataDir);
  if (action === 'github' && rest.length === 1) {
    if (!['on', 'off'].includes(rest[0])) throw new Error(usage);
    guardarConfig(dataDir, 'github', {enabled: rest[0] === 'on'});
    console.log(JSON.stringify({github: {enabled: rest[0] === 'on'}}));
    return true;
  }
  const team = teamConfig(dataDir);
  if (!team) throw new Error('El equipo está apagado. Para unirte: nomos team init --name <nombre> --frente <frente> --github <usuario>');
  // `github NOMBRE USUARIO`: la foto (y los issues) de quien no lo trae en su ficha; sin argumentos, quién tiene y quién no
  if (action === 'github') {
    if (rest.length === 2) {
      const [nombre, usuario] = [rest[0].trim(), rest[1].replace(/^@/, '')];
      if (!nombre || !/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(usuario)) throw new Error(usage);
      const resto = Object.fromEntries(Object.entries(team.personas ?? {}).filter(([n]) => n.toLowerCase() !== nombre.toLowerCase()));
      guardarConfig(dataDir, 'team', {personas: {...resto, [nombre]: usuario}});
      console.log(`${nombre}: @${usuario}`);
      return true;
    }
    if (rest.length) throw new Error(usage);
    const db = open(dataDir);
    try {
      for (const p of personas(db, dataDir)) console.log(p.github ? `${p.nombre}: @${p.github}` : `${p.nombre}: sin usuario (nomos team github ${p.nombre} <usuario>)`);
    } finally { db.close(); }
    return true;
  }
  if (action === 'invitar') {
    const usuario = rest[0]?.replace(/^@/, ''), frente = linea(values.frente), nombre = linea(values.nombre) ?? usuario;
    if (rest.length !== 1 || !usuario || !frente) throw new Error(usage);
    const github = await githubDe(projectDir, gh), estado = await github.invitar(usuario);
    await github.asegurarEtiquetas(etiquetasFijas(areas));
    const invitados = (team.invitados ?? []).filter(i => i.github.toLowerCase() !== usuario.toLowerCase());
    guardarConfig(dataDir, 'team', {invitados: [...invitados, {github: usuario, nombre, frente, at: new Date().toISOString()}],
      fuera: (team.fuera ?? []).filter(f => ![usuario.toLowerCase(), nombre!.toLowerCase()].includes(f.toLowerCase()))});
    const {windows, unix} = lineaUnirse(github.repo, nombre!, frente);
    console.log(`${estado === 'invitado' ? 'Invitación enviada a' : 'Ya era colaborador'} @${usuario} en ${github.repo}. Mándale esta línea:`);
    console.log(windows);
    console.log(`(en Mac o Linux: ${unix})`);
    return true;
  }
  if (action === 'quitar') {
    if (rest.length < 1) throw new Error(usage);
    const db = open(dataDir);
    let lista: Persona[];
    try { lista = personas(db, dataDir); } finally { db.close(); }
    const key = rest.join(' ').replace(/^@/, '').toLowerCase(), p = lista.find(x => x.nombre.toLowerCase() === key || x.github?.toLowerCase() === key);
    if (!p) throw new Error(`No conozco a ${rest.join(' ')}. Están: ${lista.map(quien).join(', ') || 'nadie'}`);
    if (p.estado === 'yo') throw new Error('Para salir tú del equipo: nomos team leave');
    guardarConfig(dataDir, 'team', {fuera: [...new Set([...team.fuera ?? [], p.nombre, ...(p.github ? [p.github] : [])])],
      invitados: (team.invitados ?? []).filter(i => i.github.toLowerCase() !== p.github?.toLowerCase())});
    const repo = await repoDe(projectDir);
    console.log(`${p.nombre} queda fuera del equipo en tu ficha. No le quito el acceso a GitHub${p.github
      ? `; para hacerlo: gh api -X DELETE repos/${repo ?? '<owner>/<repo>'}/collaborators/${p.github}` : ''}`);
    return true;
  }
  if (!values.para?.trim()) throw new Error(usage);
  const db = open(dataDir);
  let persona: Persona & {github: string};
  try { persona = resolverPersona(personas(db, dataDir), values.para); } finally { db.close(); }
  const github = await githubDe(projectDir, gh);
  if (action === 'tarea') {
    if (!values.title?.trim() || !values.file || rest.length) throw new Error(usage);
    if (!existsSync(values.file)) throw new Error(`No existe ${values.file}`);
    const issue = await tareaPara(github, persona, {title: values.title, que: readFileSync(values.file, 'utf8'),
      ...(values.prioridad !== undefined ? {prioridad: Number(values.prioridad)} : {}), ...(values.area ? {area: values.area} : {}),
      ...(values.minutes !== undefined ? {minutes: Number(values.minutes)} : {})});
    console.log(issue.url);
    return true;
  }
  const texto = rest.join(' ').trim();
  if (!texto) throw new Error(usage);
  console.log(await recadoPara(github, persona, texto, team.name));
  return true;
}
