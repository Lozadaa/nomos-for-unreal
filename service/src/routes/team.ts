import { body, json } from '../http.ts';
import { appendEvent } from '../store.ts';
import { dirname } from 'node:path';
import { behindCounts, listPeers, teamConfig, identity, usuarioGithub } from '../team.ts';
import { text, type Context } from './context.ts';
import { estado, haciendo, pausado, presenciaDe } from '../presencia.ts';
import { githubDe, personas, recadoPara, resolverPersona, tareaPara } from '../cli-equipo.ts';
import { githubConfig } from '../github-sync.ts';

/** Hito 29: `GET /team` (yo y los peers) y `POST /team/ask` (petición a otra persona; viaja en mi tarjeta). */
export async function team({db, req, res, url, dataDir}: Context): Promise<boolean> {
  if (url.pathname === '/team' && req.method === 'GET') {
    const config = dataDir ? teamConfig(dataDir) : null;
    // jam: cuántos commits va cada uno por detrás de origin/main (lo último traído), para «N atrás» junto a su commit
    const peers = listPeers(db), behind = config ? await behindCounts(dataDir!, dirname(dataDir!), peers) : {};
    // fase 1 post-jam: `estado` (trabajando, conectado, ausente) y `haciendo` por persona
    const now = new Date(), mine = haciendo(db);
    // `github` resuelto (ficha, si no `team.personas`, si no null) y copiado en cada tarea como `ownerGithub`
    // `github`: con la sincronización encendida, el panel crea tareas y recados por GitHub (POST /team/tareas y /team/recados)
    json(res, 200, {github: !!dataDir && githubConfig(dataDir).enabled, me: config ? {id: identity(dataDir!).id, name: config.name, frente: config.frente, github: usuarioGithub(config, config.name, config.github),
      estado: estado(now.toISOString(), now, mine.length > 0), haciendo: mine, pausado: pausado(db)} : null,
      peers: peers.map(p => { const github = usuarioGithub(config, p.name, p.github);
        return {...p, github, tasks: p.tasks.map(t => ({...t, ownerGithub: github})), behind: behind[p.id] ?? null, ...presenciaDe(p, now)}; })});
    return true;
  }
  // fase 1 post-jam: tarea para otra persona (issue asignado) y recado (comentario que la menciona)
  if ((url.pathname === '/team/tareas' || url.pathname === '/team/recados') && req.method === 'POST') {
    const data = await body(req), config = dataDir ? teamConfig(dataDir) : null;
    if (!config) throw new Error('invalid_team_disabled');
    if (!text(data.para)) throw new Error('invalid_team_person');
    let persona;
    try { persona = resolverPersona(personas(db, dataDir!), data.para); } catch (error) { throw new Error(`invalid_team_person: ${(error as Error).message}`); }
    if (url.pathname === '/team/tareas' && (!text(data.title) || !text(data.que))) throw new Error('invalid_team_task');
    if (url.pathname === '/team/recados' && !text(data.texto)) throw new Error('invalid_team_message');
    try {
      const github = await githubDe(dirname(dataDir!));
      if (url.pathname === '/team/recados') json(res, 201, {url: await recadoPara(github, persona, data.texto, config.name)});
      else {
        const issue = await tareaPara(github, persona, {title: data.title, que: data.que, ...(data.prioridad !== undefined ? {prioridad: data.prioridad as number} : {}),
          ...(data.area !== undefined ? {area: data.area as string} : {}), ...(data.minutes !== undefined ? {minutes: data.minutes as number} : {})});
        json(res, 201, {url: issue.url, number: issue.number});
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith('invalid_')) throw error;
      json(res, 502, {error: 'github_unavailable', detalle: message});
    }
    return true;
  }
  if (url.pathname !== '/team/ask' || req.method !== 'POST') return false;
  const data = await body(req);
  if (!dataDir || !teamConfig(dataDir)) throw new Error('invalid_team_disabled');
  if (!text(data.to) || !text(data.text) || data.title !== undefined && !text(data.title) || data.taskId !== undefined && !text(data.taskId))
    throw new Error('invalid_team_request');
  const request = {to: data.to.trim(), title: (data.title as string | undefined)?.trim() ?? data.text.trim().slice(0, 80), text: data.text.trim(),
    at: new Date().toISOString(), ...(data.taskId ? {taskId: data.taskId as string} : {})};
  appendEvent(db, 'team.ask', null, request);
  json(res, 201, request);
  return true;
}
