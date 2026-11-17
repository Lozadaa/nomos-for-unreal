import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { isAlive } from '../service/src/service-info.ts';

// Elsefall 2026-11-16: un servicio vivo que tarda más de 2 s no está caído mientras su proceso exista.
test('un servicio lento con su proceso vivo sigue vivo; sin proceso, no', async () => {
  const server = createServer((req, res) => setTimeout(() => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/health' ? {ok: true} : {service: true}));
  }, 2500)).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  const port = (server.address() as {port: number}).port, base = {port, token: 'x', startedAt: ''};
  try {
    assert.equal(await isAlive({...base, pid: process.pid}), true);
    assert.equal(await isAlive({...base, pid: 2 ** 22 + 12345}), false);
  } finally { server.closeAllConnections(); server.close(); }
});
