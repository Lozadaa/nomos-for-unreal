import type { Gh } from '../../service/src/github.ts';

/**
 * GitHub de mentira para las pruebas: interpreta las mismas órdenes de `gh` que usa `github.ts` sobre issues, comentarios,
 * etiquetas y colaboradores en memoria. Nada sale a la red.
 */
export type FakeIssue = {number: number; title: string; body: string; state: 'open' | 'closed'; assignees: string[]; labels: string[];
  updatedAt: string; createdAt: string; comments: {id: number; autor: string; texto: string; creado: string}[]};
export type FakeSnapshot = {issues: FakeIssue[]; labels: [string, {color: string; description: string}][]; collaborators: string[]; invited: string[]; next: number; commentId: number};
export function fakeGh(opts: {user?: string; repo?: string; now?: () => string; from?: FakeSnapshot} = {}) {
  const repo = opts.repo ?? 'estudio/juego', issues = new Map<number, FakeIssue>(), labels = new Map<string, {color: string; description: string}>();
  const collaborators = new Set<string>(), invited = new Set<string>(), calls: {args: string[]; input?: string}[] = [];
  let next = 1, commentId = 100, user = opts.user ?? 'richard', failure: string | null = null;
  if (opts.from) {
    for (const i of opts.from.issues) issues.set(i.number, i);
    for (const [k, v] of opts.from.labels) labels.set(k, v);
    for (const c of opts.from.collaborators) collaborators.add(c);
    for (const c of opts.from.invited) invited.add(c);
    next = opts.from.next; commentId = opts.from.commentId;
  }
  const state = {
    repo, issues, labels, collaborators, invited, calls,
    now: opts.now ?? (() => new Date().toISOString()),
    get user() { return user; }, set user(u: string) { user = u; },
    /** Con texto, cada llamada falla con ese stderr (sin red, sin sesión…). */
    fail(stderr: string | null) { failure = stderr; },
    /** Issue creado «a mano» en GitHub. */
    issue(i: Partial<FakeIssue> & {title: string}): FakeIssue {
      const at = i.updatedAt ?? state.now();
      const issue: FakeIssue = {number: next++, body: '', state: 'open', assignees: [], labels: [], createdAt: at, comments: [], ...i, updatedAt: at};
      issues.set(issue.number, issue); return issue;
    },
    /** Comentario escrito en GitHub por `autor`. */
    comment(n: number, autor: string, texto: string, at = state.now()) {
      const issue = issues.get(n)!;
      issue.comments.push({id: commentId++, autor, texto, creado: at}); issue.updatedAt = at;
    },
    edit(n: number, cambios: Partial<FakeIssue>, at = state.now()) { Object.assign(issues.get(n)!, cambios, {updatedAt: at}); },
    /** Para guardar el estado entre procesos (tests/fakes/gh-cli.ts). */
    snapshot: (): FakeSnapshot => ({issues: [...issues.values()], labels: [...labels], collaborators: [...collaborators], invited: [...invited], next, commentId}),
    /** Las llamadas que escriben (no listan ni leen). */
    writes: () => calls.filter(c => !(c.args[0] === 'issue' && c.args[1] === 'list') && !(c.args[0] === 'api' && c.args.length === 2)),
  };
  const flag = (args: string[], name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const out = (i: FakeIssue) => ({number: i.number, title: i.title, body: i.body, state: i.state.toUpperCase(),
    assignees: i.assignees.map(login => ({login})), labels: i.labels.map(name => ({name})), updatedAt: i.updatedAt,
    url: `https://github.com/${repo}/issues/${i.number}`});
  const gh: Gh = async (args, o = {}) => {
    calls.push({args, ...(o.input !== undefined ? {input: o.input} : {})});
    if (failure) throw Object.assign(new Error('Command failed: gh'), {stderr: failure});
    const [a, b] = args;
    if (a === 'issue' && b === 'list') {
      const since = /updated:>=(\S+)/.exec(flag(args, '--search') ?? '')?.[1];
      return JSON.stringify([...issues.values()].filter(i => !since || i.updatedAt >= since).sort((x, y) => y.number - x.number).map(out));
    }
    if (a === 'issue' && b === 'create') {
      const issue = state.issue({title: flag(args, '--title')!, body: o.input ?? '', assignees: flag(args, '--assignee')?.split(',') ?? [],
        labels: flag(args, '--label')?.split(',') ?? []});
      return `https://github.com/${repo}/issues/${issue.number}\n`;
    }
    if (a === 'issue' && b === 'comment') { state.comment(Number(args[2]), user, o.input ?? ''); return ''; }
    if (a === 'label' && b === 'create') { labels.set(args[2], {color: flag(args, '--color')!, description: flag(args, '--description')!}); return ''; }
    if (a === 'api') {
      const method = flag(args, '-X') ?? 'GET', path = args.find(x => x.startsWith('repos/'))!;
      const patch = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)$/.exec(path);
      if (method === 'PATCH' && patch) { state.edit(Number(patch[1]), JSON.parse(o.input ?? '{}')); return '{}'; }
      const comments = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments(?:\?(.*))?$/.exec(path);
      if (method === 'GET' && comments) {
        const since = new URLSearchParams(comments[2] ?? '').get('since');
        return JSON.stringify(issues.get(Number(comments[1]))!.comments.filter(c => !since || c.creado >= since)
          .map(c => ({id: c.id, user: {login: c.autor}, body: c.texto, created_at: c.creado})));
      }
      const collab = /^repos\/[^/]+\/[^/]+\/collaborators\/(.+)$/.exec(path);
      if (method === 'PUT' && collab) {
        if (collaborators.has(collab[1])) return '';
        invited.add(collab[1]); return JSON.stringify({id: invited.size, invitee: {login: collab[1]}});
      }
    }
    throw Object.assign(new Error('Command failed: gh'), {stderr: `unknown command for fake gh: ${args.join(' ')}`});
  };
  return {gh, state};
}
