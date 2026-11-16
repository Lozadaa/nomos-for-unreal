// `git`, `nomos` y `node` (viejo) falsos para probar los scripts de alta (scripts/unirse.*). Uso: node herramienta.ts <nombre> args…
//   FAKE_TOOLS_LOG     una línea JSON por llamada ({tool, args})
//   FAKE_NOMOS_STATE   estado del Nomos falso (equipo, github encendido, arranques)
//   FAKE_FALTA         lista separada por comas de lo que `nomos doctor` da por ausente (claude, unreal) o `lfs` para Git sin LFS
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const [tool, ...args] = process.argv.slice(2), env = process.env, falta = (env.FAKE_FALTA ?? '').split(',').filter(Boolean);
if (env.FAKE_TOOLS_LOG) appendFileSync(env.FAKE_TOOLS_LOG, JSON.stringify({tool, args}) + '\n');
const out = (s: string, code = 0) => { process.stdout.write(s); process.exit(code); };
const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };

if (tool === 'node') out('v24.11.0\n');
if (tool === 'git') {
  if (args[0] === 'lfs' && args[1] === 'version') falta.includes('lfs') ? out('git: \'lfs\' is not a git command.\n', 1) : out('git-lfs/3.5.1\n');
  out('');
}
if (tool === 'nomos') {
  const file = env.FAKE_NOMOS_STATE!;
  type State = {team: {name: string; frente: string; github?: string} | null; github: boolean; starts: number; peers: {name: string; frente: string}[]};
  const state: State = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {team: null, github: false, starts: 0, peers: [{name: 'Richard', frente: 'combate'}]};
  const save = () => writeFileSync(file, JSON.stringify(state));
  const pos = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  if (pos[0] === 'doctor') {
    const rows: [string, boolean][] = [['Git', true], ['Node ≥ 25', true], ['Claude Code', !falta.includes('claude')], ['Unreal', !falta.includes('unreal')]];
    out(['Necesario    Estado    Detalle (si falta, qué se pierde)', ...rows.map(([n, ok]) => `${n.padEnd(11)}  ${ok ? 'presente' : 'ausente '}  x`), '',
      'Opcional     Estado    Detalle', 'Orca         ausente   cerrado', '', 'Unreal editor ausente (comprobación de la tabla de abajo)'].join('\n') + '\n',
    rows.some(([, ok]) => !ok) ? 1 : 0);
  }
  if (pos[0] === 'team' && pos[1] === 'status')
    out(JSON.stringify({enabled: !!state.team, me: state.team ? {id: 'x', name: state.team.name, frente: state.team.frente} : null, peers: state.peers}) + '\n');
  if (pos[0] === 'team' && pos[1] === 'init') {
    state.team = {name: flag('--name')!, frente: flag('--frente')!, ...(flag('--github') ? {github: flag('--github')} : {})}; save();
    out(JSON.stringify({enabled: true}) + '\n');
  }
  if (pos[0] === 'team' && pos[1] === 'github') { state.github = pos[2] === 'on'; save(); out(JSON.stringify({github: {enabled: state.github}}) + '\n'); }
  if (pos[0] === 'start') { state.starts++; save(); out(`URL http://127.0.0.1:8780/#token=prueba\n${state.starts > 1 ? 'YA_ACTIVO' : 'ARRANCADO'}\n`); }
  out(`nomos falso: orden desconocida ${args.join(' ')}\n`, 1);
}
out(`herramienta falsa desconocida: ${tool}\n`, 1);
