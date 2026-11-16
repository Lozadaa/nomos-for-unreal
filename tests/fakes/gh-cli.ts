// `gh` falso como proceso, para la CLI, las rutas y los scripts de alta: el estado vive en FAKE_GH_STATE (JSON) y cada
// llamada se apunta en FAKE_GH_LOG (una línea JSON por llamada). Nada sale a la red.
//   FAKE_GH_USER     usuario con sesión (por defecto «richard»); FAKE_GH_AUTH=off simula `gh` sin sesión
//   FAKE_GH_INVITE   repo con una invitación pendiente para el usuario (acepta con PATCH)
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fakeGh } from './gh.ts';

const args = process.argv.slice(2), env = process.env, file = env.FAKE_GH_STATE, user = env.FAKE_GH_USER ?? 'richard';
let input = '';
if (!process.stdin.isTTY) for await (const chunk of process.stdin) input += chunk;
if (env.FAKE_GH_LOG) appendFileSync(env.FAKE_GH_LOG, JSON.stringify({args, ...(input ? {input} : {})}) + '\n');
const out = (s: string) => { process.stdout.write(s); process.exit(0); };
const fail = (s: string, code = 1) => { process.stderr.write(s + '\n'); process.exit(code); };
if (args[0] === 'auth' && args[1] === 'status') env.FAKE_GH_AUTH === 'off' ? fail('You are not logged into any GitHub hosts. To log in, run: gh auth login') : out(`Logged in to github.com account ${user}\n`);
if (env.FAKE_GH_AUTH === 'off') fail('To get started with GitHub CLI, please run:  gh auth login', 4);
if (args[0] === 'api' && args[1] === 'user') out(`${user}\n`);
if (args[0] === 'repo' && args[1] === 'view') out(`${env.FAKE_GH_REPO ?? 'estudio/juego'}\n`);
if (args[0] === 'api' && args.some(a => /^\/?user\/repository_invitations$/.test(a)) && !args.includes('-X')) {
  const done = file && existsSync(file + '.aceptada');
  // como `--jq '.[] | [.id, .repository.full_name] | @tsv'`
  out(env.FAKE_GH_INVITE && !done ? `77\t${env.FAKE_GH_INVITE}\n12\totro/repo\n` : '');
}
if (args[0] === 'api' && args.includes('-X') && args.some(a => /^\/?user\/repository_invitations\/\d+$/.test(a))) { if (file) writeFileSync(file + '.aceptada', ''); out(''); }
const state = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
const f = fakeGh({user, repo: env.FAKE_GH_REPO ?? 'estudio/juego', from: state});
try {
  const result = await f.gh(args, {input});
  if (file) writeFileSync(file, JSON.stringify(f.state.snapshot()));
  out(result);
} catch (error) { fail(String((error as {stderr?: string}).stderr ?? error)); }
