import { execFile } from 'node:child_process';
import { teamGit } from './team.ts';

/**
 * Tablero de equipo en GitHub (fase 1 post-jam): las tareas del equipo son issues del repo del juego. Todo pasa por la
 * CLI `gh` (sesión de la persona, sin tokens propios) por `execFile`, nunca por shell. `Gh` se inyecta en las pruebas.
 */
export type Gh = (args: string[], opts?: {input?: string}) => Promise<string>;
export type Issue = {number: number; title: string; body: string; state: 'open' | 'closed'; assignees: string[]; labels: string[]; updatedAt: string; url: string};
export type Comentario = {id: string; autor: string; texto: string; creado: string};
export type Etiqueta = {name: string; color: string; description: string};
export type GitHub = ReturnType<typeof createGitHub>;

/** `gh` de verdad; `NOMOS_GH` lo sustituye (un `.mjs`/`.js`/`.ts` se ejecuta con este Node). Sin preguntas ni paginador. */
export function realGh(env: NodeJS.ProcessEnv = process.env): Gh {
  const fake = env.NOMOS_GH, script = fake && /\.(m?js|ts)$/i.test(fake);
  return (args, opts = {}) => new Promise((accept, reject) => {
    const child = execFile(script ? process.execPath : fake || 'gh', script ? [fake!, ...args] : args,
      {windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: {...env, GH_PROMPT_DISABLED: '1', GH_PAGER: '', NO_COLOR: '1'}},
      (error, stdout, stderr) => error ? reject(Object.assign(error, {stderr: String(stderr)})) : accept(String(stdout)));
    child.stdin?.end(opts.input ?? '');
  });
}

/** `Error('github: <primera línea de stderr>')`: lo único que sale de aquí cuando `gh` falla. */
export function githubError(error: unknown): Error {
  const raw = error && typeof error === 'object' && 'stderr' in error && String((error as {stderr: unknown}).stderr).trim()
    ? String((error as {stderr: unknown}).stderr) : error instanceof Error ? error.message : String(error);
  const line = raw.trim().split(/\r?\n/)[0] || 'gh falló';
  return new Error(line.startsWith('github: ') ? line : `github: ${line}`);
}

const campos = 'number,title,body,state,assignees,labels,updatedAt,url';
type Crudo = {number: number; title: string; body?: string; state: string; assignees?: {login: string}[]; labels?: {name: string}[]; updatedAt: string; url: string};
const issueDe = (r: Crudo): Issue => ({number: r.number, title: r.title, body: r.body ?? '', state: r.state.toLowerCase() === 'closed' ? 'closed' : 'open',
  assignees: (r.assignees ?? []).map(a => a.login), labels: (r.labels ?? []).map(l => l.name), updatedAt: r.updatedAt, url: r.url});

/** Etiquetas fijas de Nomos: `nomos`, prioridad, `apurar`, `parar` y una `area:<área>` por área de tarea. */
export function etiquetasFijas(areas: readonly string[]): Etiqueta[] {
  return [
    {name: 'nomos', color: '5319e7', description: 'Tarea de Nomos'},
    {name: 'P1', color: 'b60205', description: 'Prioridad alta'},
    {name: 'P2', color: 'fbca04', description: 'Prioridad normal'},
    {name: 'P3', color: 'c2e0c6', description: 'Prioridad baja'},
    {name: 'apurar', color: 'd93f0b', description: 'Nomos la sube a la primera de la cola'},
    {name: 'parar', color: '000000', description: 'Nomos la detiene sin perder el trabajo'},
    ...areas.map(a => ({name: `area:${a}`, color: 'ededed', description: `Área ${a}`})),
  ];
}

export function createGitHub(gh: Gh, repo: string) {
  const call = (args: string[], input?: string) => gh(args, input === undefined ? undefined : {input}).catch(error => { throw githubError(error); });
  const json = async <T>(args: string[]) => { const out = await call(args); try { return JSON.parse(out || 'null') as T; } catch { throw new Error(`github: respuesta ilegible de gh ${args[0]}`); } };
  return {
    repo,
    /** Issues abiertos y cerrados; con `desde`, solo los actualizados desde esa fecha (ISO). */
    async listar(desde?: string): Promise<Issue[]> {
      const rows = await json<Crudo[]>(['issue', 'list', '--repo', repo, '--state', 'all', '--limit', '500', '--json', campos,
        ...(desde ? ['--search', `updated:>=${desde.replace(/\.\d+Z$/, 'Z')}`] : [])]);
      return (rows ?? []).map(issueDe);
    },
    /** El cuerpo va por la entrada estándar: ningún texto del usuario viaja como argumento. */
    async crear(i: {title: string; body: string; assignees: string[]; labels: string[]}): Promise<Issue> {
      const url = (await call(['issue', 'create', '--repo', repo, '--title', i.title, '--body-file', '-',
        ...(i.assignees.length ? ['--assignee', i.assignees.join(',')] : []), ...(i.labels.length ? ['--label', i.labels.join(',')] : [])], i.body)).trim().split(/\r?\n/).at(-1)!;
      const number = Number(/\/issues\/(\d+)/.exec(url)?.[1]);
      if (!Number.isSafeInteger(number)) throw new Error(`github: gh issue create no devolvió la URL del issue`);
      return {number, title: i.title, body: i.body, state: 'open', assignees: i.assignees, labels: i.labels, updatedAt: new Date().toISOString(), url};
    },
    /** PATCH de la API: lo que se pasa queda tal cual (asignados y etiquetas se sustituyen enteros). */
    async editar(n: number, cambios: Partial<Pick<Issue, 'title' | 'body' | 'state' | 'assignees' | 'labels'>>): Promise<void> {
      if (!Object.keys(cambios).length) return;
      await call(['api', '-X', 'PATCH', `repos/${repo}/issues/${n}`, '--input', '-'], JSON.stringify(cambios));
    },
    async comentar(n: number, texto: string): Promise<void> {
      await call(['issue', 'comment', String(n), '--repo', repo, '--body-file', '-'], texto);
    },
    async comentarios(n: number, desde?: string): Promise<Comentario[]> {
      const rows = await json<{id: number; user?: {login: string}; body?: string; created_at: string}[]>(
        ['api', `repos/${repo}/issues/${n}/comments?per_page=100${desde ? `&since=${encodeURIComponent(desde)}` : ''}`]);
      return (rows ?? []).map(c => ({id: String(c.id), autor: c.user?.login ?? '', texto: c.body ?? '', creado: c.created_at}));
    },
    /** `--force` actualiza la que ya existe: repetirlo no duplica nada. */
    async asegurarEtiquetas(etiquetas: Etiqueta[]): Promise<void> {
      for (const e of etiquetas) await call(['label', 'create', e.name, '--repo', repo, '--color', e.color, '--description', e.description, '--force']);
    },
    /** Colaborador con permiso de escritura. La API responde 204 sin cuerpo si ya lo era. */
    async invitar(usuario: string): Promise<'invitado' | 'ya estaba'> {
      if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(usuario)) throw new Error(`github: usuario de GitHub no válido: ${usuario}`);
      try {
        const out = await call(['api', '-X', 'PUT', `repos/${repo}/collaborators/${usuario}`, '-f', 'permission=push']);
        return out.trim() ? 'invitado' : 'ya estaba';
      } catch (error) {
        if (/already a collaborator/i.test(String(error))) return 'ya estaba';
        throw error;
      }
    },
    repoDe,
  };
}

/** `owner/name` del remoto `origin` si es de GitHub; sin red (lee la URL del remoto). */
export async function repoDe(projectDir: string): Promise<string | null> {
  const url = await teamGit(projectDir, ['remote', 'get-url', 'origin']).then(s => s.trim(), () => '');
  return /github\.com[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.slice(1, 3).join('/') ?? null;
}
