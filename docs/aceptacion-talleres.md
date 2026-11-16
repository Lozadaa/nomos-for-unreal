# Aceptación: talleres (lado del servicio)

Rama `talleres-servicio`, plan `docs/superpowers/plans/2026-11-16-talleres-servicio.md`, spec
`docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`. Cada punto: **hecho**, **parcial** o **del panel**
(fuera de este plan), con la prueba que lo cubre.

> **Nada se probó contra Meshy, Blender ni Unreal reales.** Todas las pruebas usan `fetch` falso, un proveedor falso,
> un Blender falso y órdenes falsas. El C++ de la ficha de UI no se ha compilado.

## Taller 3D

| Punto | Estado | Prueba |
|---|---|---|
| Tarjetas Encargo → … → Aprobar, con dependencias | hecho | `talleres-modelo.test.ts` «plantilla 3d» |
| Objeto sin huesos salta de Ajustes a En el juego | hecho | `talleres-modelo.test.ts` «camino de un objeto sin huesos» |
| Cada tarjeta guarda versiones y se ejecuta sola; las que dependen quedan «por rehacer» sin rehacerse | hecho | `talleres-modelo.test.ts` «rehacer…», `talleres-ejecutar.test.ts` «ajustar la imagen…» |
| Encargo: el director propone el prompt con `docs/direccion.md` y `docs/gdd.md` | hecho (mensaje al director y espera de su `reply`) | `talleres-ejecutar.test.ts` «objeto sin huesos…» |
| Imagen: cuatro opciones; retoque con imagen a imagen sobre la elegida | hecho | `talleres-ejecutar.test.ts` |
| Vistas frente, lado y espalda | hecho con una sola llamada `generate_multi_view` de Meshy (más barata que tres) | `talleres-proveedor.test.ts` |
| Modelo 3D: imagen a 3D o varias imágenes a 3D, reutilizando el trabajo remoto de la imagen | hecho | `talleres-ejecutar.test.ts` |
| Ajustes: retexturizar, remallar, redimensionar (Meshy) y Blender sin ventana | hecho; Blender solo con un ejecutor falso | `talleres-ejecutar.test.ts`, `talleres-proveedor.test.ts` |
| Huesos y Animación con Meshy, apagable por proyecto (`talleres.meshy.huesos`) | hecho | `talleres-proveedor.test.ts`, `talleres-ejecutar.test.ts` «personaje con huesos» |
| Huesos/Animación por el retarget de Nomos cuando Meshy está apagado | **no hecho**: la tarjeta falla con «Este proyecto no usa Meshy para huesos ni animación»; el camino `asset character` sigue a mano | — |
| Poses de prueba | hecho (lista de `talleres.poses`; el visor es del panel) | `talleres-ejecutar.test.ts` |
| En el juego: importación con la orden `asset.prepare` y la captura de esa tarea | parcial: encola la importación y espera a que su tarea cierre; la cámara del juego y el render de icono dependen de que esa tarea los haga (no hay orden propia de giro ni de icono) | `talleres-ejecutar.test.ts` |
| Aprobar: entra en `Content` y pide la fila de botín | parcial: el modelo ya entró por la importación; Aprobar registra el modelo final y deja al director el aviso «falta su fila de botín en docs/loot.md» (mensaje, no un `pedido`: los pedidos esperan una imagen) | `talleres-ejecutar.test.ts` |
| Coste antes de ejecutar; no se ejecuta si no llega | hecho | `talleres-ejecutar.test.ts` «coste mayor…», `talleres-rutas.test.ts` |
| Fallo a medias: «falló» con una frase y reintento sin pagar dos veces | hecho | `talleres-ejecutar.test.ts` «proveedor que falla a mitad» |
| Lienzo, visor giratorio, esqueleto, poses en el visor | del panel | — |

## Talleres: la base común

| Punto | Estado | Prueba |
|---|---|---|
| Tres acciones: Aprobar, Ajustar, Otra opción | hecho | `talleres-modelo.test.ts` «decidir…» |
| Ajustar señalando (pines) | del panel; la nota viaja a la tarjeta (`nota`) | — |
| Antes y después | del panel; las versiones quedan guardadas con sus URLs | `talleres-rutas.test.ts` |
| Bandeja «Te toca a ti» | hecho (`GET /talleres/pendientes`, `nomos taller pendientes`) | `talleres-rutas.test.ts` |
| Una tarjeta que espera no frena otras tareas ni otros talleres | hecho | `talleres-ejecutar.test.ts` «dos talleres a la vez» |
| Quién decide por taller (persona o director) | hecho; con director, el aviso pide abrir la imagen | `talleres-ejecutar.test.ts` «personaje con huesos» |
| Nomos avisa cuando te toca | parcial: evento `taller.espera` con miniatura; el aviso de Windows y del móvil son de otra rama | — |
| Chat dentro de la tarjeta | del panel | — |

## Taller de UI

| Punto | Estado | Prueba |
|---|---|---|
| Tarjetas Encargo → … → Aprobar | hecho (modelo); solo Encargo se ejecuta desde el servicio, las demás dicen que se hacen desde el editor del panel | `talleres-modelo.test.ts` «plantilla ui» |
| Ficha de pantalla con piezas conocidas y valores exactos | hecho | `ficha-ui.test.ts` |
| Ficha imposible rechazada al guardar con campo y motivo | hecho | `ficha-ui.test.ts` |
| Catálogo de fuentes y materiales con muestra | hecho | `ficha-ui.test.ts` «rutas /ui» |
| Unreal lee la ficha sin recompilar y la vuelve a aplicar al cambiar | parcial: `SemillaFichaUI` escrito y **sin compilar**; no aplica aún `peso`, `foco` fuera de botones, sombra de cajas ni transiciones | — |
| Editor en vivo, comparar maqueta y real | del panel | — |

## Para probarlo de verdad

1. **Meshy** (gasta créditos; precios de `docs.meshy.ai/api/pricing.md` del 2026-11-16): un objeto sin huesos de
   punta a punta con un único intento por tarjeta: Imagen 4 × 3 = 12, Modelo 3D con textura 30, Remallar 5,
   Redimensionar 1 → **48 créditos**. Un personaje añade Huesos 5 y dos animaciones 6 → **59**. Con Vistas, +3.
   Con `nano-banana-pro` las imágenes cuestan 9 cada una.
2. **Blender**: tener `blender` en el PATH (o `talleres.blender` en `config.json`) y ejecutar la tarjeta Ajustes con
   cada uno de los cinco scripts sobre un GLB real.
3. **Unreal**: compilar la semilla (`nomos nuevo Prueba`, Build.bat), llamar a `UPruebaFichaUI::Aplicar` desde un
   widget, guardar una ficha con `PUT /ui/fichas/<pantalla>` y mirar que la captura cambia sin recompilar.
