import { resolve } from 'node:path';
import { opciones } from './cli-args.ts';
import { request, serviceInfo } from './client.ts';

/** `nomos taller …`: lo mismo que la API de talleres, para el director y para probar sin panel. */
const USO = `Uso: nomos taller crear --titulo "TÍTULO" [--plantilla 3d|ui] [--huesos] [--tarea ID] [--decide persona|director]
       nomos taller ver [ID] | pendientes | ejecutar ID TARJETA | rehacer ID TARJETA
       nomos taller decidir ID TARJETA aprobar|ajustar|otra [--version N] [--nota "…"] [--parametros JSON]
Ejemplo: nomos taller crear --plantilla 3d --titulo "Espada de brasas"`;
const conValor = ['--data', '--plantilla', '--tarea', '--decide', '--version', '--nota', '--parametros', '--titulo', '--title'];

export async function tallerCli(argv: string[]): Promise<boolean> {
  const first = argv.find((a, i) => !a.startsWith('--') && !conValor.includes(argv[i - 1] ?? ''));
  if (first !== 'taller') return false;
  const {values, positionals} = opciones({args: argv, allowPositionals: true, options: {data: {type: 'string'}, plantilla: {type: 'string'},
    huesos: {type: 'boolean'}, tarea: {type: 'string'}, decide: {type: 'string'}, version: {type: 'string'}, nota: {type: 'string'}, parametros: {type: 'string'},
    titulo: {type: 'string'}, title: {type: 'string'}}}, USO);
  const [, accion, ...resto] = positionals, info = serviceInfo(resolve(values.data ?? '.nomos'));
  const ruta = (id: string, tarjeta: string, que: string) => `/talleres/${encodeURIComponent(id)}/tarjetas/${encodeURIComponent(tarjeta)}/${que}`;
  let salida: unknown;
  // el título va con --titulo (o --title); también vale suelto, como antes
  const titulo = (values.titulo ?? values.title ?? resto.join(' ')).trim();
  if (accion === 'crear' && titulo) salida = await request(info, '/talleres', {plantilla: values.plantilla ?? '3d', titulo,
    conHuesos: values.huesos === true, ...(values.tarea ? {taskId: values.tarea} : {}), ...(values.decide ? {decide: values.decide} : {})});
  else if (accion === 'ver' && resto.length <= 1) salida = await request(info, resto[0] ? `/talleres/${encodeURIComponent(resto[0])}` : '/talleres');
  else if (accion === 'pendientes' && !resto.length) salida = await request(info, '/talleres/pendientes');
  else if (accion === 'ejecutar' && resto.length === 2) salida = await request(info, ruta(resto[0], resto[1], 'ejecutar'), {});
  else if (accion === 'rehacer' && resto.length === 2) salida = await request(info, ruta(resto[0], resto[1], 'rehacer'), {});
  else if (accion === 'decidir' && resto.length === 3) {
    let parametros: unknown;
    try { parametros = values.parametros === undefined ? undefined : JSON.parse(values.parametros); } catch { throw new Error('--parametros va en JSON: {"operacion":"remallar","poligonos":5000}'); }
    salida = await request(info, ruta(resto[0], resto[1], 'decidir'), {accion: resto[2], ...(values.version ? {version: Number(values.version)} : {}),
      ...(values.nota ? {nota: values.nota} : {}), ...(parametros === undefined ? {} : {parametros})});
  } else throw new Error(USO);
  console.log(JSON.stringify(salida, null, 2));
  return true;
}
