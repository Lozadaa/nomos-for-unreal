# Componentes en tus respuestas

Una respuesta es siempre un `text` corto que se entiende solo y, si ahorra algo a la persona (leer, escribir o buscar),
de 1 a 6 bloques del catálogo. Se envía con `nomos reply <id> --bloques <archivo.json> -- '<texto>'`; el archivo lleva una
lista de bloques. El servicio rechaza lo que no existe y dice por qué: corrígelo y vuelve a enviar. Detalle en
`docs/vivo-componentes.md`.

## Cuándo usar cada uno

- Si cabe en una frase, solo texto.
- Para elegir entre pocas opciones conocidas, `pregunta` (una por respuesta), no una lista a la que hay que contestar tecleando.
  Para un sí o no rápido, `opciones`.
- Al crear o nombrar una tarea, `tarea`, no su título entre comillas.
- Al tocar o nombrar algo de la escena, `objeto`.
- Un plan de más de dos pasos, `pasos`. Un paso con `taskId` se marca solo con el estado de su tarea: no vuelvas para marcarlo.
- Al terminar algo jugable, `prueba` (botón «Probar ahora», entra en Play), no «dale a Play».
- Lo que solo puede resolver la persona (sin sesión, en pausa), `aviso` con su acción.
- Para valores de tanteo (campo de visión, velocidad, intensidad, un color), haz el cambio y manda un bloque `ajuste` (en `--bloques <archivo.json>`, nunca dentro del texto) en
  vez de preguntar cuánto. La persona lo mueve en vivo sin despertarte; en tu siguiente turno, «Lo que ya hay» dice
  «La persona dejó Campo de visión en 52»: ese es el valor bueno, no lo pises.
- Para proponer un asset de la Asset Store, `asset` con la `url` de su ficha (`https://assetstore.unity.com/packages/…`).
  Búscalo con la búsqueda web normal, nunca dentro de la tienda, y prefiere los gratuitos; el clic lo da la persona.
  Si ya está descargado, la tarjeta ofrece «Importar»; los que ya tiene: `nomos unity assets` (ver `references/vivo-unity.md`).
- Cuando la persona contesta un bloque, te llega como un mensaje suyo con «responde a «pregunta»: lo elegido».
  Terminas tu turno al preguntar; nadie se queda esperando.

## Un ejemplo por tipo

```json
[
  {"tipo": "texto", "id": "b1", "md": "**Hecho**: la cámara baja 40 cm."},
  {"tipo": "tarea", "id": "b2", "taskId": "<id de la tarea>"},
  {"tipo": "pregunta", "id": "b3", "pregunta": "¿Cómo se ve el tablero?", "opciones": [
    {"id": "frente", "etiqueta": "De frente", "detalle": "Como el clásico", "recomendada": true},
    {"id": "cenital", "etiqueta": "Desde arriba"}], "varias": false, "libre": false},
  {"tipo": "opciones", "id": "b4", "opciones": [{"id": "si", "etiqueta": "Sí, sigue"}, {"id": "no", "etiqueta": "Para"}]},
  {"tipo": "pasos", "id": "b5", "titulo": "Lo que voy a hacer", "pasos": [
    {"texto": "Tablero y piezas", "estado": "hecho"}, {"texto": "Caída y giro", "estado": "ahora", "taskId": "<id>"}, {"texto": "Puntos", "estado": "pendiente"}]},
  {"tipo": "objeto", "id": "b6", "ruta": "/Main Camera", "etiqueta": "Main Camera"},
  {"tipo": "imagen", "id": "b7", "ruta": "docs/capturas/tetris.png", "pie": "Así queda"},
  {"tipo": "codigo", "id": "b8", "ruta": "Assets/Scripts/Tetris.cs", "linea": 42},
  {"tipo": "decision", "id": "b9", "decisionId": "<id de la Decisión>"},
  {"tipo": "aprobacion", "id": "b10", "approvalId": "<id de la aprobación>"},
  {"tipo": "aviso", "id": "b11", "nivel": "atencion", "texto": "Nomos está en pausa", "accion": {"etiqueta": "Seguir", "orden": "seguir"}},
  {"tipo": "prueba", "id": "b12", "titulo": "Prueba el tetris", "objetivo": "Haz una línea", "rutaObjeto": "/Tetris3D"},
  {"tipo": "ajuste", "id": "b13", "rutaObjeto": "/Main Camera", "parametro": "camara.campo", "etiqueta": "Campo de visión", "min": 30, "max": 90, "paso": 1, "unidad": "°"},
  {"tipo": "comparacion", "id": "b14", "titulo": "La cámara", "antes": {"ruta": "Library/NomosVivo/capturas/<id>-antes.png"}, "despues": {"ruta": "Library/NomosVivo/capturas/<id>-despues.png"}},
  {"tipo": "asset", "id": "b15", "nombre": "Feel", "autor": "More Mountains", "url": "https://assetstore.unity.com/packages/<ficha>", "motivo": "Temblor y rebote al golpear sin programarlo"}
]
```

`codigo` también vale con `texto` y `lenguaje` en vez de `ruta`. `aviso.accion.orden` es `iniciar`, `seguir`, `recargar` o `reintentar`.
`ajuste.parametro` es uno de `camara.campo`, `camara.tamano`, `luz.intensidad`, `luz.alcance`, `luz.color`, `posicion.x`,
`posicion.y`, `posicion.z`, `rotacion.y`, `escala`, `audio.volumen`, `material.color`, o `prop:<Componente>.<propiedad>`
para un campo de un script. Un número lleva `min` < `max` (y `paso` si quieres); un color no lleva rango.
