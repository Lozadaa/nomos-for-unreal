# En vivo: trabajar en el editor de la persona

El plugin `NomosLive` (en `Plugins/NomosLive` del juego) da a la persona una ventana nativa de Nomos dentro de
Unreal y le enseña a cada agente como un cursor con su nombre sobre lo que toca. Lo que escribe en esa ventana
llega como `message.received` con origen `unreal` y una última línea:

```
[Unreal] nivel: L_Ring · selección: BP_Trompo, Camara
```

## Cuándo usar `--vivo`

- El mensaje trae `[Unreal]` y el cambio es al nivel abierto o a valores (mover, crear, borrar actores, cambiar
  propiedades, luces, cámara): hazlo en su editor con `nomos ue py <script> --vivo --texto '<qué hace>'`.
- Lo que no es del nivel (C++, Blueprints nuevos, assets importados, un sistema) sigue siendo una tarea con worker.
- La selección de la línea `[Unreal]` es lo que la persona tenía marcado: «bájala 40 cm» habla de eso.

## Cada llamada es un paso

- Un `nomos ue py --vivo` abre un paso: una transacción del editor y un cursor con tu nombre sobre lo que tocas.
  Al terminar, un solo Ctrl+Z lo deshace entero. Junta en un script lo que va seguido; parte en pasos lo que la
  persona querría deshacer por separado.
- `--texto` es obligatorio y la persona lo lee bajo tu cursor: una frase corta, en español, de lo que hace el paso
  («baja la cámara 40 cm», «pone las cinco cajas en fila»). 120 caracteres como mucho.
- El script es el de siempre (`unreal.*`, `__name__ == '__main__'`); llama a `modify()` en lo que cambies para
  que el Ctrl+Z lo recoja.

## Si responde `editor_cerrado`

El editor de la persona no está abierto (no hay latido en `Saved/NomosVivo`). No abras otro editor ni reintentes:
responde «Abre el editor y te lo hago» con `nomos reply` y termina el turno. Cuando vuelva a escribir desde Unreal,
el mensaje te despierta otra vez.

## Nadie se queda esperando

Ninguna sesión espera a que la persona abra el editor, a que mire el cursor ni a que conteste: haz el paso,
responde y termina. El servicio y el plugin esperan por ti, sin gastar tokens; el siguiente mensaje te lanza.

## Correcciones que se repiten

Si el mensaje corrige cómo quedó algo (no es un pedido nuevo), anótalo: si se parece a una de «Correcciones anotadas» del
brief, `nomos regla anotar --id <id> --cita "…"`; si no, `nomos regla anotar "<regla en una frase, general, sin nombrar
este objeto>" --cita "…"`. No preguntes tú si la guarda: lo hace Nomos solo a la segunda. Las que la persona guarda
salen en «Reglas de esta persona» y en `docs/nomos-reglas.md`: síguelas siempre.
