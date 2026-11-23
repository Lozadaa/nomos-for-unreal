# Prueba de humo de NomosLive (tarea 0)

Estado: **sin correr**. La máquina no tuvo 6 GB de RAM libres en 20 minutos de espera (2,5–3,8 GB), así que el
plugin no se compiló ni se abrió el editor. Esta hoja dice qué decidió el código sin la prueba y cómo correrla.

## Ventana

API elegida: **pestaña nómada** (`FGlobalTabManager::RegisterNomadTabSpawner` + `TryInvokeTab`), que se abre
flotando y se puede acoplar. El tamaño y la posición no se fían del layout del editor: al cerrar la pestaña (y en
`OnEnginePreExit`) se guardan en `EditorPerProjectUserSettings.ini`, sección `[NomosLive]`, y al abrirla otra vez se
aplican a su ventana si quedó flotando y la esquina cae dentro de alguna pantalla.

Falta comprobar: que `TryInvokeTab` abre la nómada flotando en 5.9 y que vuelve al mismo sitio tras reiniciar.

## Delegados

Sin la tabla script × delegado, `FNomosPaso` usa los cinco delegados **y** la comparación antes/después (foto de la
transformación de cada actor al abrir el paso y en cada recogida de 250 ms). Así un `set_actor_location` sin
`modify()`, que puede no hacer saltar ningún delegado, también se publica.

Cómo rellenar la tabla: abrir `PruebaVivo` con `-LogCmds="LogNomosPaso Verbose"`, y con
`nomos ue py` lanzar tres scripts que abran y cierren un paso (`unreal.NomosPasoLibrary.begin_paso/end_paso`): mover
un actor, crear uno, cambiar una propiedad de un componente. Cada delegado escribe una línea
`OnObjectPropertyChanged|OnObjectTransacted|OnLevelActorAdded|OnLevelActorDeleted|OnActorMoved <ruta>`.

| Script | OnObjectPropertyChanged | OnObjectTransacted | OnLevelActorAdded | OnLevelActorDeleted | OnActorMoved |
|---|---|---|---|---|---|
| mover un actor | ? | ? | ? | ? | ? |
| crear uno | ? | ? | ? | ? | ? |
| cambiar una propiedad de un componente | ? | ? | ? | ? | ? |
