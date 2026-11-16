import { body, json } from '../http.ts';
import { appendEvent } from '../store.ts';
import { dirname } from 'node:path';
import { behindCounts, listPeers, teamConfig, identity } from '../team.ts';
import { text, type Context } from './context.ts';
import { estado, haciendo, presenciaDe } from '../presencia.ts';

/** Hito 29: `GET /team` (yo y los peers) y `POST /team/ask` (petición a otra persona; viaja en mi tarjeta). */
export async function team({db, req, res, url, dataDir}: Context): Promise<boolean> {
  if (url.pathname === '/team' && req.method === 'GET') {
    const config = dataDir ? teamConfig(dataDir) : null;
    // jam: cuántos commits va cada uno por detrás de origin/main (lo último traído), para «N atrás» junto a su commit
    const peers = listPeers(db), behind = config ? await behindCounts(dataDir!, dirname(dataDir!), peers) : {};
    // fase 1 post-jam: `estado` (trabajando, conectado, ausente) y `haciendo` por persona
    const now = new Date(), mine = haciendo(db);
    json(res, 200, {me: config ? {id: identity(dataDir!).id, name: config.name, frente: config.frente,
      estado: estado(now.toISOString(), now, mine.length > 0), haciendo: mine} : null,
      peers: peers.map(p => ({...p, behind: behind[p.id] ?? null, ...presenciaDe(p, now)}))});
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
