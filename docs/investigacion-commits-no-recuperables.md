# Por qué fallaban 46 integraciones con «Commits no recuperables en main»

Fecha: 2026-11-16. Rama `menos-vueltas`. Prueba: `tests/service/commits-no-recuperables.test.ts`.

## Dónde sale el texto

No sale de la integración, sale del **cierre**: `service/src/handlers/finalize.ts`, función `verify`. El run de cierre
tiene `role: 'integrador'`, igual que el de integración, y por eso en las cifras de Elsefall cuenta como «integración
fallida». El cierre lanza `Commits no recuperables en <rama>` si falla cualquiera de estas tres condiciones:

1. la rama del worktree de la tarea no existe en el checkout del juego (`branchExists(projectDir, tree.branch)`);
2. no hay evento `integration.completed` de la tarea;
3. la rama objetivo **local** del checkout del juego (`refs/heads/main`) no contiene el commit integrado
   (`contains(projectDir, branch, commit)`).

La 2 no puede darse en el camino normal: la única vía a `cerrando` (fuera de los assets, que no tienen worktree) es
`integrate.ts`, justo después de emitir `integration.completed`. La 1 exige que alguien borre o renombre la rama a mano
mientras la tarea está en `cerrando`; no la he reproducido. La que se reproduce es la 3.

## La causa

En equipo (`team.enabled`, como Elsefall con Richard y German, cada uno con su Nomos), la integración se fusiona sobre
`origin/main` recién traído y se **publica en origin** (`git push origin <commit>:refs/heads/main`). Después intenta
avanzar el `main` local con `advanceLocal` (`handlers/integrate.ts`), que se negaba si `main` estaba activo en el
checkout del usuario y `git status` no estaba limpio. Ese `status` es el del adaptador, con `--untracked-files=all`:
**un solo archivo sin seguir** bastaba para no avanzar.

El checkout de un juego casi nunca está limpio de archivos sin seguir: capturas, `.blend`, logs, PNG de tuits, notas
(el `git status` de Elsefall al empezar este trabajo tiene decenas de líneas `??`). Así que, en Elsefall:

1. la integración publica en origin y devuelve `integrated: true`;
2. `main` local no avanza, en silencio (`advanceLocal` devuelve `false` y nadie lo mira);
3. la tarea pasa a `cerrando` y el cierre comprueba `refs/heads/main` **local**: no contiene el commit →
   «Commits no recuperables en main»;
4. la tarea se queda así hasta que la persona trae origin a mano (`git merge origin/main`; el historial de Elsefall
   está lleno de «Merge origin/main») y alguien repite el cierre. O el director la cierra por fuera.

Lo mismo le pasaba al pase de equipo (`team.ts`, `followMain`): tampoco avanzaba `main` local con algo sin seguir.

De las tres hipótesis del plan: la tercera («se compara contra `main` local sin `fetch`») es la buena, con el matiz de
que el `fetch` sí se hace; lo que falla es que `main` local no se avanza tras publicar. La primera (main avanzó por una
integración hecha fuera de Nomos) no produce este texto: ese caso lo ataja `advanceBranch` en la integración
(`integration.retry`). La segunda (copia de integración en `detached HEAD` sobre un commit viejo) tampoco: la copia
está siempre en HEAD separada a propósito y cada integración la pone en la punta (`integrationWorkspace(ctx, true)`).

**Lo que no está comprobado:** que los 46 casos de Elsefall sean todos este. No pude leer la base de datos de Elsefall
(lectura denegada en esta sesión) y no sé si su `config.json` tiene `team.enabled`. La conclusión sale del código y
de la reproducción, más el historial de «Merge origin/main» y el checkout siempre con archivos sin seguir.

## Reproducción

`tests/service/commits-no-recuperables.test.ts`, primera prueba: remoto bare local, clon con equipo encendido, un
archivo sin seguir en el checkout (`captura-suelta.png`), una tarea integrada. Antes del arreglo:

```
✖ … main local avanza: lo sin seguir no lo impide
  + actual   774e621…  (main local, sin la integración)
  - expected 19a2eef…  (el commit integrado, que sí está en origin)
```

## El arreglo

1. `advanceLocal` deja de contar lo sin seguir: solo se niega si el usuario tiene cambios en archivos **seguidos**
   (`git status --porcelain --untracked-files=no`). Lo sin seguir que chocaría con lo que llega ya lo protege
   `advanceBranch` (`merge --ff-only`, y solo registra lo que es byte a byte igual). Sigue sin tocarse nada del usuario.
2. Si aun así `main` local no avanza (cambios suyos en lo que llega, o commits suyos sin publicar), la integración lo
   deja dicho con `integration.local_behind {taskId, runId, branch, commit}` en vez de callarlo.
3. Queda fuera de esta rama, porque `finalize.ts` es de la rama `siempre-levantado`: que `verify` acepte el commit
   cuando está en `refs/remotes/origin/<rama>` si la integración fue en equipo (`integration.completed` ya lleva
   `remote: true` en ese caso). Con eso, el caso del punto 2 tampoco bloquearía el cierre.
