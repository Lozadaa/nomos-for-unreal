# En vivo en Unity: pasos en el editor de la persona

Cuando un mensaje trae una línea `[Unity] nivel: … · selección: …`, la persona lo escribió desde la ventana Nomos de su
editor de Unity y lo está mirando. Lo que cambie la escena o valores de objetos va con un paso en vivo:

```
nomos unity paso <archivo.cs> --texto "<qué hace, 120 caracteres como mucho>"
```

El `--texto` es lo que la persona lee en tu cursor sobre la vista de escena: escríbelo para ella («bajo la cámara 40 cm»),
no para ti. Lo que no es la escena (código del juego, tareas, assets nuevos) sigue el camino de siempre.

## El script de un paso

Un script de editor con esta forma y nada más, **sin `namespace`**:

```csharp
using UnityEditor;
using UnityEngine;

public static class Paso
{
    public static void Ejecutar()
    {
        var cam = GameObject.Find("Main Camera");
        Undo.RecordObject(cam.transform, "bajar cámara");
        cam.transform.position += Vector3.down * 0.4f;
    }
}
```

- Nomos lo copia a `Assets/Editor/NomosPasos/Paso_<id>.cs` (renombrando la clase), Unity lo compila, el paquete llama a
  `Ejecutar()` dentro de un grupo de Undo `Nomos · <texto>` y luego borra el script.
- Cambia la escena **con las APIs de Undo** (`Undo.RecordObject`, `Undo.RegisterCreatedObjectUndo`,
  `Undo.DestroyObjectImmediate`, `Undo.SetTransformParent`, `Undo.AddComponent`): así un solo Ctrl+Z deshace el paso
  entero y el cursor ve lo que tocas. Un cambio sin Undo ni se deshace ni se ve.
- Unidades de Unity: metros.
- No guardes la escena salvo que te lo pidan: la persona decide cuándo.
- `Debug.Log` sale en la salida del comando. Una excepción da `ok: false` con la pila; un script que no compila da
  `ok: false` con los errores del compilador, y el script se borra para no dejar el proyecto roto.

## Mira antes, no repitas

- Antes de crear un script, un objeto o una tarea: `nomos existe <nombre>` (archivos, objetos de la escena, tareas y pasos de hoy).
- Cada paso termina con una línea JSON: `{"ok":true,"paso":…,"ms":…,"cambios":{"creados":[…],"modificados":[…],"borrados":[…]}}`
  o `{"ok":false,"error":…}`. Sin `ok`, no lo repitas a ciegas: lee el error o mira con `nomos existe`.
- El mismo script hecho hace menos de 10 min se rechaza con `paso_repetido` y lo que cambió. Solo si de verdad hay que
  hacerlo otra vez, `--repetir`.
- Si el resultado de un paso trae `capturas` y el cambio se ve, cierra tu respuesta con un bloque `comparacion` con esas rutas (en `--bloques <archivo.json>`, nunca dentro del texto).

## Tareas: cada una es un chat con su agente

En Unity no hay workers. El director orquesta: `nomos task create` crea la tarea **en cola** (si ya hay una parecida
abierta, responde `tarea_parecida`: sigue en esa) y `nomos task empezar <id>` lanza su **turno de tarea**, una sesión de
Claude Code solo para ella, con su encargo en `.nomos/tareas/<id>.md` (`references/brief-tarea.md`). Uno a la vez: con otra
en marcha, la nueva queda «siguiente» y arranca sola al terminar aquella. `nomos task escribir <id> --text "…"` le reenvía
algo a su agente; `nomos task parar <id>` lo para y la tarea vuelve a la cola con por dónde iba.

El agente de la tarea es quien hace los pasos (`--tarea <id>`), prueba y cierra:
`nomos task hecha <id> --resumen "<qué quedó hecho y qué no se probó>"`. Si necesita a la persona, termina su turno con
una pregunta: la tarea queda en «Te esperan» y su respuesta, escrita en el chat de la tarea, la relanza.

Antes de `nomos task hecha` en una tarea que cambia algo jugable, corre `nomos unity probar --objeto <lo que creaste>`
(`--segundos N`, de 2 a 30; 5 por defecto). Unity entra en Play, recoge los errores de consola, mira los objetos y sale:
`{"ok":true,"prueba":true,"ms":…,"errores":[],"objetos":{"Tablero":true},"captura":"…"}`, o `{"ok":false,"error":"ya_en_play"}`
(la persona ya está jugando: no la saques), `no_compila` o `editor_cerrado`. Si sale con errores, arréglalos o dilo en tu
respuesta; no cierres la tarea callando un error. `nomos task hecha` avisa «Sin probar» si no hay prueba tras el último cambio.

## Los assets que ya tiene

`nomos unity assets` lista lo que la persona descargó de la Asset Store (la caché de Unity, no la tienda), con si está
importado y su nota de uso (`references/assets/<nombre>.md`, léela antes de usarlo). Úsalos antes de escribir a mano lo que
ya hacen. `nomos unity importar "<nombre>"` lo importa como un paso (sale en la actividad y «Deshacer» lo quita); si pasa
de 50 MB devuelve `pide_permiso`: pregúntalo antes con un bloque `opciones` y repite con `--si`. Si falta algo, búscalo con
la búsqueda web normal (nunca dentro de la tienda) y propónlo con un bloque `asset`: el clic lo da la persona.

Paquetes gratis de GitHub: `nomos unity paquetes` lista el catálogo de `references/paquetes-unity.md` y marca los
instalados. Para inyección de dependencias, VContainer; para programación reactiva, R3 (nunca Zenject ni UniRx).
Instalar es `nomos unity paquete "<nombre>" --si`, solo después de preguntar a la persona con un bloque `opciones`;
sin `--si` devuelve `pide_permiso`. Se deshace con `--quitar`. Las filas `manual` se explican a la persona, no se instalan.

Bibliotecas propias: si el catálogo trae «Loro Kit · Fuentes» y «Loro Kit · UI», el brief dice si están instaladas. Antes de elegir una
fuente o escribir UI, instálalas (preguntando) y lee `references/biblioteca-loro-kit-fuentes.md` y `references/biblioteca-loro-kit-ui.md`. Si el juego necesita menú, pausa, opciones o
cambiar de escena, está «Loro Kit · Base»: `references/biblioteca-loro-kit-base.md`.
Una fila con `Requiere` instala también lo que nombra.

## Cada paso recompila

Unity no tiene Python: cada paso es una compilación y una recarga de scripts, varios segundos. Junta en un solo paso los
cambios que van seguidos («pon las cinco cajas en fila» es un paso, no cinco). Divide solo cuando la persona deba ver
cada parte por separado o cuando un paso dependa del resultado del anterior.

## Si el editor está cerrado

`editor_cerrado` (sin latido en `Library/NomosVivo/latido.json`) significa que la persona no tiene Unity abierto en este
proyecto. No lo abras ni esperes: responde «Abre Unity y te lo hago» y termina el turno. Su próximo mensaje te despertará.
Un editor en modo batch no consume la cola.

## Nadie se queda esperando

Ninguna sesión se queda escuchando ni sondeando: ni `nomos vigila`, ni Monitor, ni bucles de espera. Haces el paso,
respondes y terminas el turno. Lo que la persona escriba después llega como evento y lanza otro turno.
