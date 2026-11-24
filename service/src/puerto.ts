import { createServer } from 'node:net';

const libre = (port: number) => new Promise<boolean>(resolve => {
  const s = createServer();
  s.once('error', () => resolve(false));
  s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
});

/**
 * Nomos en vivo: con el Nomos de otro juego ya en el 8780, «Iniciar» desde el editor no arrancaba («No se pudo arrancar
 * el servicio en treinta segundos»). El primer puerto libre desde `desde`; si los `intentos` están ocupados, `desde`
 * (y el arranque falla con su error de siempre).
 */
export async function puertoLibre(desde: number, intentos = 20): Promise<number> {
  for (let p = desde; p < desde + intentos; p++) if (await libre(p)) return p;
  return desde;
}
