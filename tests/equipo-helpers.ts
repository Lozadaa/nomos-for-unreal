import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cliPath } from './cli-helpers.ts';
import { removeDir } from './remove-dir.ts';
import type { FakeSnapshot } from './fakes/gh.ts';

export const ghFake = join(import.meta.dirname, 'fakes', 'gh-cli.ts');

/** Juego con remoto de GitHub (sin red: solo la URL) y equipo encendido; `gh` es el falso de tests/fakes/gh-cli.ts. */
export function equipoFixture(team: object = {}) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-equipo-')), dataDir = join(root, '.nomos');
  execFileSync('git', ['-C', root, 'init', '-q'], {stdio: 'pipe'});
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/estudio/juego.git'], {stdio: 'pipe'});
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({team: {enabled: true, name: 'Richard', frente: 'combate', github: 'richard',
    invitados: [{github: 'german', nombre: 'German', frente: 'ui'}], ...team}}));
  const state = join(root, 'gh-state.json'), log = join(root, 'gh-log.jsonl');
  const env = {...process.env, NOMOS_GH: ghFake, FAKE_GH_STATE: state, FAKE_GH_LOG: log};
  // `--data` antes de `--`: lo que va detrás es texto
  const run = (...args: string[]) => spawnSync(process.execPath, [cliPath, ...(args.includes('--') ? args.toSpliced(args.indexOf('--'), 0, '--data', dataDir) : [...args, '--data', dataDir])], {encoding: 'utf8', timeout: 180_000, windowsHide: true, env});
  const gh = (): FakeSnapshot => existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')) : {issues: [], labels: [], collaborators: [], invited: [], next: 1, commentId: 100};
  const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
  return {root, dataDir, env, run, gh, calls, close: () => removeDir(root)};
}
