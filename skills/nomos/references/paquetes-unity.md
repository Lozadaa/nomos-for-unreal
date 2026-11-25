# Paquetes de Unity que usa Richard

Catálogo curado de paquetes gratis (GitHub / OpenUPM) que Nomos conoce. Lo lee `nomos unity paquetes`, que marca los que
ya están en `Packages/manifest.json`; `nomos unity paquete "<nombre>" --si` añade al manifest solo las filas en estado
`instalable`. Instalar código de terceros siempre se pregunta antes a la persona con un bloque `opciones`.

Una fila puede llevar una octava columna, `Requiere`, con nombres de otras filas separados por comas: se instalan con ella.
Las filas cuyo «Para qué» acaba en «; propia» son bibliotecas de la casa y salen nombradas en el brief del director.

Licencia y último cambio: API de GitHub, 2026-11-24. El paquete y la URL (con su `?path=`) salen del `package.json` de cada
repositorio, comprobado ese mismo día. Por defecto: VContainer para inyección de dependencias y R3 para programación
reactiva (decisión de Richard, 2026-11-24).

| Nombre | Para qué | Paquete | URL de git (UPM) | Licencia | Último cambio | Estado | Requiere |
|---|---|---|---|---|---|---|---|
| Loro Kit · Trazo | Formas vectoriales nítidas en el mundo, en Canvas (TrazoImage) y en UI Toolkit; la usa Loro Kit · UI | com.loro.kit.trazo | https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.trazo#trazo/v1.0.0 | propia | 2026-11-25 | instalable | — |
| Loro Kit · Fuentes | Fuentes libres para juegos, por papel y tono, con Font Assets ya generados (UI Toolkit y Canvas) e iconos Lucide; propia | com.loro.kit.fuentes | https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.fuentes#fuentes/v0.2.0 | OFL-1.1 y otras (ver `fuentes.json`) | 2026-11-25 | instalable | — |
| Loro Kit · UI | Elementos de UI para Canvas con sistemas de diseño por tokens (sobrio, fantasía, ciencia ficción); propia | com.loro.kit.ui | https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.ui#ui/v0.4.3 | propia | 2026-11-25 | instalable | Loro Kit · Trazo, Loro Kit · Fuentes |
| Loro Kit · Base | Menú principal, pausa, opciones (sonido, vídeo, controles reasignables), pantalla de carga, guardado de partidas, créditos, confirmaciones al salir y paso entre escenas ya hechos, con teclado, ratón y mando; propia | com.loro.kit.base | https://github.com/Lozadaa/loro-kit.git?path=paquetes/com.loro.kit.base#base/v0.4.0 | propia | 2026-11-25 | instalable | Loro Kit · UI, Loro Kit · Trazo, Loro Kit · Fuentes |
| ScriptableObjectCollection | Colecciones de ScriptableObjects con acceso por código generado, en vez de cadenas | com.brunomikoski.scriptableobjectcollection | https://github.com/brunomikoski/ScriptableObjectCollection.git | MIT | 2026-11-21 | instalable |
| LitMotion | Tweens rápidos y sin basura (Burst y Collections) para mover, escalar o fundir lo que sea | com.annulusgames.lit-motion | https://github.com/annulusgames/LitMotion.git?path=src/LitMotion/Assets/LitMotion | MIT | 2026-11-22 | instalable |
| VContainer | Inyección de dependencias ligera; la de por defecto | jp.hadashikick.vcontainer | https://github.com/hadashiA/VContainer.git?path=VContainer/Assets/VContainer | MIT | 2026-10-06 | instalable |
| Reflex | Inyección de dependencias mínima y rápida, alternativa a VContainer | com.gustavopsantos.reflex | https://github.com/gustavopsantos/Reflex.git?path=Assets/Reflex | MIT | 2026-10-10 | instalable |
| LiteNetLib | Red UDP fiable y ligera para multijugador propio | com.revenantx.litenetlib | https://github.com/RevenantX/LiteNetLib.git?path=LiteNetLib | MIT | 2026-11-22 | instalable |
| My-Hierarchy | Jerarquía de la escena más legible: iconos, colores y separadores | com.inf.my-hierarchy | https://github.com/INFGameDev/My-Hierarchy.git | MPL-2.0 | 2023-09-03 | instalable |
| R3 | Programación reactiva (eventos como flujos); sustituye a UniRx | com.cysharp.r3 | https://github.com/Cysharp/R3.git?path=src/R3.Unity/Assets/R3.Unity | MIT | 2026-10-08 | manual: el núcleo va por NuGet (NuGetForUnity) antes que este paquete |
| MemoryPack | Serialización binaria muy rápida para guardar partidas o red | com.cysharp.memorypack | https://github.com/Cysharp/MemoryPack.git?path=src/MemoryPack.Unity/Assets/MemoryPack.Unity | MIT | 2026-11-11 | manual: el núcleo va por NuGet (NuGetForUnity) antes que este paquete |
| Animation-Sequencer | Secuencias de animación editables en el inspector, sin recompilar | com.brunomikoski.animationsequencer | https://github.com/brunomikoski/Animation-Sequencer.git | MIT | 2026-03-04 | manual: necesita DOTween (Asset Store) con sus asmdef |
| YamlDotNet | Leer y escribir YAML | — | — | MIT | 2026-11-01 | manual: sin package.json (DLL o NuGet) |
| Facepunch.Steamworks | Steamworks en C# (logros, amigos, salas) | — | — | MIT | 2026-10-13 | manual: sin package.json (DLL) |
| Zenject | Inyección de dependencias | com.svermeulen.extenject | — | MIT | 2024-01-26 | no usar: sin mantenimiento → VContainer |
| UniRx | Programación reactiva | com.neuecc.unirx | — | MIT | archivado | no usar: archivado → R3 |

## De la Asset Store (solo si la persona lo tiene)

No se instalan desde aquí: si están descargados, salen en `nomos unity assets` y se importan con `nomos unity importar`.

| Nombre | Para qué | Enlace | Precio |
|---|---|---|---|
| Init(args) Lite | Pasar argumentos a los componentes al crearlos (inyección sin contenedor) | https://assetstore.unity.com/packages/tools/utilities/init-args-lite-280938 | gratis, ya en su cuenta |
| Animancer | Animación por código sin Animator Controller | por comprobar | de pago, si lo tiene |
| Hot Reload | Cambiar código sin recompilar ni salir de Play | por comprobar | de pago, si lo tiene |
| Amplify Impostors | Impostores (billboards 3D) para objetos lejanos | por comprobar | de pago, si lo tiene |
| The Visual Engine | por comprobar | por comprobar | de pago, si lo tiene |
| OneJS | Interfaz con JavaScript/TypeScript sobre UI Toolkit | por comprobar | de pago, si lo tiene |
| Atmospheric Height Fog | Niebla de altura estilizada | por comprobar | de pago, si lo tiene |
| Bakery | Horneado de luz por GPU | por comprobar | de pago, si lo tiene |
