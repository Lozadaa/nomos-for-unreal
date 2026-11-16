# Aceptación del panel de product owner

Rama `panel-po`. Plan: `docs/superpowers/plans/2026-11-16-panel-product-owner.md`. Capturas en `docs/design/hecho/`
(`<pantalla>-<ancho>-<tema>.png`, 1440 y 375, oscuro y claro), hechas con `panel/scripts/capturas-po.ts`: datos falsos
equivalentes a los de la maqueta, sin ningún servicio de Nomos. Las fotos de GitHub y las imágenes salen de la maqueta.

## Fase 2 · Panel de product owner

| Punto de la spec | Estado | Respaldo |
|---|---|---|
| 1. Lista en texto por prioridad, avatar, descripción corta, chips de categoría y prioridad | Hecho | `views/Tareas.test.tsx`; `tareas-1440-*.png` |
| 2. Filtro por persona con avatar, conectada y última vez | Hecho | `Tareas.test.tsx` (filtro); presencia en `lib/filas.ts`; `equipo-*.png` |
| 3. Cuánto lleva y cuánto estaba previsto; se marca si se pasa | Hecho | `Tareas.test.tsx` («130 de 90 min» con aviso); `inicio-1440-*.png` |
| 4. Modal: qué se pidió, cómo va, capturas, lo técnico plegado | Hecho (una captura, no galería de vídeos) | `Tareas.test.tsx` (modal); `modal-*.png` |
| 5. Apurar, parar, mover antes de otra, corrección, elegir quién | Parcial: «Cambiar quién la hace» desactivado (no hay ruta en el servicio) | `Tareas.test.tsx` (menú) |
| 6. Buscador de abiertas y cerradas; aviso de tarea parecida al crear | Parcial: buscador hecho; el aviso al crear queda fuera (las crea el director) | `Tareas.test.tsx` (buscador) |
| 7. «Lo último hecho» con captura | Hecho (captura; vídeo no) | `Inicio.test.tsx`; `inicio-*.png` |
| 8. Gasto de todos los proveedores con barra y renovación | Hecho (lo no declarado en `config.json → providers` sale «sin dato») | `tests/service/proveedores.test.ts`, `Inicio.test.tsx` |
| 9. Hora de fin y dos gráficos por persona | Hecho | `lib/cifras.test.ts`, `Inicio.test.tsx` |
| 10. Botón de empaquetar con hora de la última build y si está al día | Parcial: la build y «al día con main» salen en la franja de salud; Jugar sigue en Builds; empaquetar no está | `shell/Layout.test.tsx` (salud) |
| 11. Sin franjas fijas de ayuda ni filas fijas de botones | Hecho en las vistas nuevas (clic derecho y «⋯») | `Tareas.test.tsx`, `tableros.test.tsx` |
| Barra lateral de cuatro entradas, plegable, iconos abajo, juego arriba | Hecho | `shell/Layout.test.tsx`; todas las capturas |
| 12. Se actualiza solo | Hecho (canal en vivo de siempre; píldora «En vivo») | `shell/Layout.test.tsx` |
| 13. Qué hace ahora cada tarea en una frase | Hecho | `tests/service/panel-po.test.ts` (tabla de `ahora`) |
| 14. Franja de salud siempre visible, en rojo si algo va mal | Hecho; «quién tiene Unreal» se deduce de la frase `ahora`; «última caída» no | `shell/Layout.test.tsx` |
| 15. Atascos (15 min sin movimiento) | Fuera de este plan | — |
| 16. Línea de tiempo del día | Fuera de este plan (Actividad sigue en Ajustes) | — |
| Móvil: barra abajo, nada desborda en horizontal | Hecho | `*-375-*.png` |

## Tableros del juego

| Punto | Estado | Respaldo |
|---|---|---|
| 1. Catálogo de vistas que la IA conoce | Hecho con 5 vistas (fichas, calor, red, galería, lienzo); árbol, mapa y línea de tiempo no | `tests/service/tableros.test.ts`; `nomos tablero vistas` |
| 2. La IA elige la vista | Hecho en la skill (`skills/nomos/references/tableros.md`); el pedido llega por chat | `tableros.test.tsx` (Pedir tablero) |
| 3. Leen los datos del juego, no los copian | Hecho | `tableros.test.ts` (CSV con comillas y líneas vacías, avisos) |
| 4. Una tarea dice qué tablero cambió | Parcial: regla escrita en la skill; el antes/después automático no | `references/tableros.md` |
| 5. Avisa de lo que se ve al juntarlo | Parcial: «lo tienen N objetos» en la red; la nota de conclusión no se genera | `tableros.test.tsx` (Red) |
| 6. Pedir el cambio desde una ficha o celda («Cambiar esto») | Parcial: solo en la galería (reportar error); fichas y calor no | — |
| 7. Tableros de partida para cualquier juego | Fuera de este plan | — |

## Galería

| Punto | Estado | Respaldo |
|---|---|---|
| 1. Una tabla por tipo de combinación | Parcial: filas por personaje con sus casillas; se rellenan con un JSON | `tableros.test.tsx` |
| 2. Vídeo corto en bucle grabado en Unreal | Fuera (la grabación); el panel reproduce vídeo o tira de cuadros | `galeria-*.png` |
| 3. Clic la abre grande | Hecho; pausar, cuadro a cuadro y huesos no | `tableros.test.tsx` |
| 4. Clic derecho → Reportar error | Hecho; el pin sobre el cuadro no | `tableros.test.tsx` |
| 5. Los reportes se juntan en una sola tarea | Hecho | `tableros.test.ts` (reportes) |
| 6. Estado de cada casilla | Hecho; volver sola a «sin revisar» al llegar el arreglo, no | `tableros.test.ts` (celdas) |
| 7. Cuánto falta por revisar | Hecho («9 de 13 revisadas, 2 con errores») | `galeria-*.png` |
| 8. Regenerar solo lo que cambia | Fuera de este plan | — |

## Diferencias con la maqueta que quedan

- Las tarjetas del Estudio llevan el icono de su vista en vez de una imagen (la lista de tableros no trae datos).
- El lienzo coloca las tarjetas por columnas de paso (la definición no trae posiciones); arrastrándolas se recuerdan.
- Las filas de otra persona no traen prioridad ni minutos (su tarjeta de equipo no los publica): salen «–» y «0 min».
- La galería de German en «Cerradas por día» solo ve sus 5 últimas cerradas (lo que publica su tarjeta).
- Las vistas que ya existían (Producción, Entregas, Catálogo, Presupuesto, Capacidades, Actividad, Estilo) siguen en
  inglés y con su aspecto de antes, ahora con los colores nuevos; solo la carcasa y las vistas nuevas están en español.
