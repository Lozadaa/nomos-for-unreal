"""NomosLive: enciende la cola en vivo de Nomos en el editor de la persona.

Si el editor es el de la persona (sin -unattended, -RenderOffscreen ni -NullRHI) y el plugin está cargado
(`unreal.NomosPasoLibrary`), ejecuta `Tools/Nomos/service/unreal/nomos_caliente.py` con
NOMOS_CALIENTE=<Proyecto>/Saved/NomosVivo y NOMOS_CALIENTE_PERSONA=1: los `nomos ue py --vivo` del director
corren aquí, cada uno como un paso que se deshace con un Ctrl+Z. En cualquier otro caso no hace nada.
"""
import os
import runpy

import unreal

_DESATENDIDO = ('-unattended', '-renderoffscreen', '-nullrhi')


def _de_persona():
    linea = unreal.SystemLibrary.get_command_line().lower().split()
    return not any(opcion in linea for opcion in _DESATENDIDO)


def _encender():
    if not hasattr(unreal, 'NomosPasoLibrary') or not _de_persona():
        return
    proyecto = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())
    script = os.path.join(proyecto, 'Tools', 'Nomos', 'service', 'unreal', 'nomos_caliente.py')
    if not os.path.isfile(script):
        return
    with open(script, encoding='utf-8') as f:
        # un nomos_caliente.py sin modo persona cerraría el editor por inactividad: ese no se arranca
        if 'NOMOS_CALIENTE_PERSONA' not in f.read():
            unreal.log_warning('NomosLive: Tools/Nomos es antiguo; renuévalo con nomos embed --update para trabajar en vivo')
            return
    os.environ['NOMOS_CALIENTE'] = os.path.join(proyecto, 'Saved', 'NomosVivo')
    os.environ['NOMOS_CALIENTE_PERSONA'] = '1'
    runpy.run_path(script, run_name='nomos_caliente')


def _primer_tick(_dt):
    # el módulo del plugin puede cargarse después de este archivo: se mira en el primer tick
    unreal.unregister_slate_post_tick_callback(_manejador)
    try:
        _encender()
    except Exception as error:  # nunca rompe el arranque del editor
        unreal.log_error(f'NomosLive: no se pudo encender la cola en vivo: {error}')


_manejador = unreal.register_slate_post_tick_callback(_primer_tick)
