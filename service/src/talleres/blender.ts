import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * Ajustes locales de la tarjeta «Ajustes» con Blender sin ventana: importa el GLB, aplica una operación y exporta otro GLB.
 * Nunca se lanza en las pruebas (se inyecta `correr`). Sin comprobar contra un Blender real.
 */
export const scripts = ['escalar', 'cortar-por-plano', 'alisar-normales', 'centrar-pivote', 'unir-mallas'] as const;
export type Script = typeof scripts[number];

const PY = String.raw`
import bpy, bmesh, json, sys, math
a = json.loads(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a['entrada'])
mallas = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not mallas: raise SystemExit('el modelo no tiene mallas')
n = a.get('numeros', {})
def solo(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
op = a['script']
if op == 'escalar':
    f = float(n.get('factor', 1))
    for o in bpy.context.scene.objects:
        if o.parent is None: o.scale = [s * f for s in o.scale]
    solo(mallas); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
elif op == 'cortar-por-plano':
    for o in mallas:
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n.get('punto', [0, 0, 0]),
            plane_no=n.get('normal', [0, 0, 1]), clear_outer=True)
        bm.to_mesh(o.data); bm.free()
elif op == 'alisar-normales':
    solo(mallas); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(float(n.get('angulo', 30))))
elif op == 'centrar-pivote':
    solo(mallas); bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
elif op == 'unir-mallas':
    solo(mallas); bpy.ops.object.join()
bpy.ops.export_scene.gltf(filepath=a['salida'], export_format='GLB')
`;

export type Correr = (bin: string, args: string[]) => Promise<void>;
const correrDeVerdad: Correr = async (bin, args) => { await promisify(execFile)(bin, args, {windowsHide: true, timeout: 10 * 60_000}); };

export async function ejecutarBlender(p: {script: unknown; numeros?: Record<string, unknown>; entrada: string; salida: string; blender?: string; correr?: Correr}): Promise<void> {
  if (!scripts.includes(p.script as Script)) throw new Error(`Ajuste de Blender desconocido: elige ${scripts.join(', ')}`);
  for (const [k, v] of Object.entries(p.numeros ?? {}))
    if (!(typeof v === 'number' && Number.isFinite(v)) && !(Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number' && Number.isFinite(x))))
      throw new Error(`El valor «${k}» del ajuste tiene que ser un número o tres`);
  const args = ['--background', '--factory-startup', '--python-exit-code', '1', '--python-expr', PY, '--',
    JSON.stringify({script: p.script, numeros: p.numeros ?? {}, entrada: p.entrada, salida: p.salida})];
  try { await (p.correr ?? correrDeVerdad)(p.blender ?? 'blender', args); }
  catch (error) { throw new Error(`Blender falló: ${(error as Error).message.split(/\r?\n/)[0]}`); }
}
