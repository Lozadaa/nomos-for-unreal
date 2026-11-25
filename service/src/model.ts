type Entity = { id: string; createdAt: string; updatedAt: string };
export type TaskState = 'pendiente' | 'preparada' | 'implementando' | 'revisando'
  | 'probando' | 'integrando' | 'cerrando' | 'done';
export type TaskArea = 'gameplay' | 'ui' | 'escenarios' | 'assets' | 'animacion' | 'audio' | 'qa' | 'builds';
export type Provider = 'codex' | 'claude' | 'opencode' | 'meshy' | 'blender' | 'unreal' | 'nomos';
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type Task = Entity & {
  title: string; spec: string; acceptance: string[]; state: TaskState;
  blockedReason: string | null; decisionId: string | null; area: TaskArea;
  assigneeRole: string | null; assigneeProvider: string | null; parentTaskId: string | null;
  dependsOn: string[]; worktreeId: string | null; budgetId: string | null; scope: string[];
  leases: string[]; reviewApproved: 0 | 1; waitReason: string | null;
  attribution: Attribution; archivePath: string | null;
  /** hito 13: mayor arranca antes; empate por fecha de creación */ priority: number;
  /** hito 21: espera deliberada del director (`nomos task hold`) */ hold: Hold | null;
  /** hito 29: id de equipo de quien la creó (solo con equipo); nadie más la mueve */ owner?: string | null;
  /** panel de product owner: minutos previstos al crearla (`--minutes`); nula = sin previsión */ plannedMinutes?: number | null;
  /** sin worker de worktree (Unity, o `--directa`): la lleva un turno de tarea (tarea-turno.ts) y se cierra con `nomos task hecha` */ directa?: 0 | 1;
  /** tarea-chat: cuándo se pidió su turno (Empezar o un mensaje a su chat); nula = nadie lo pide */ siguienteAt?: string | null;
};
export type Hold = {reason: string; at: string; sinceSeq: number; until?: string; untilEvent?: string};
/** Quién hizo qué en la tarea (hito 6): implemento, reviso, genero, integro, verifico. */
export type Attribution = Record<string, {runId: string; provider: string; agentName: string; at: string}[]>;
export type RunMetadata = {
  worktreeId?: string; cursor?: string; waiting?: boolean; question?: string;
  phase?: 'preparing' | 'running' | 'waiting' | 'finished'; deadlineAt?: string;
  /** Hito 19: relevo antes del límite de Orca (cuándo se pidió el commit, de qué run viene, a cuál pasó). */
  relayRequestedAt?: string; relayOf?: string; relayedTo?: string;
  /** Hito 22: run cuyo terminal murió en un reinicio y a la que esta continúa en el mismo árbol. */ recoveredFrom?: string;
  /** Jam 2026-11-10: finales de turno sin marca (y el cursor del último reenvío); de qué run viene tras tres; silencio avisado */
  nudges?: number; nudgedCursor?: string; reviewRetries?: number; restartOf?: string; silentWarnedAt?: number; silentKilledAt?: number; silentMinutes?: number; silenceCheckedAt?: number;
  lastOutputAt?: string; correctionCount?: number; pollGeneration?: number; hookRetries?: number;
  lastLines?: string[]; markerBuffer?: string; markerFence?: string; idlePolls?: number;
  uncertain?: boolean; /** hito 16: Orca no responde desde entonces; la run sigue en marcha durante `orca.graceMinutes` */ orcaUnreachableSince?: string; /** hito 12: OpenCode no arrancó y su árbol se quitó; nada que reconciliar */ discarded?: boolean;
  startCommandId?: string;
  /** hito 13: reintentos de cerrar el terminal y de retirar el worktree al reconciliar; la cancelación que ya la paró */
  closeAttempts?: number; removeAttempts?: number; stopCommandId?: string;
  /** hito 13: el barrido ya cerró (o encontró cerrado) su terminal de Orca */ terminalClosed?: boolean;
  /** hito 17: run terminada cuyo terminal sigue vivo y trabajando (no en reposo): ocupa hueco del cupo */ terminalBusy?: boolean;
  review?: import('./review.ts').ReviewSnapshot;
  /** hito 18: HEAD de su árbol al dar NOMOS_DONE; commits posteriores sin otra marca → Nomos pide la revisión */ doneCommit?: string;
  /** hito 18: HEAD al enviar la última corrección; y la última espera avisada (pregunta + última línea) */ correctionHead?: string; lastWaitingKey?: string;
  implementationGeneration?: number;
  screenFingerprint?: string; seenDoneMarkers?: string[]; legacyDoneSummaries?: string[];
  confirmedSkills?: string[]; seenAskMarkers?: string[];
  /** Modelo Claude con el que arrancó (workerModel); el relevo de terminal lo repite. */
  /** `sonnet`… para Claude; `opencode/…` para OpenCode (hito 12). */ model?: string;
  /** hito 24: `--session-id` de Claude Code; su transcripción da los tokens de la run. */ sessionId?: string;
  /** tarea-chat: bytes ya leídos de la transcripción, qué hace ahora, la última herramienta y si la persona pidió parar */
  tByte?: number; ahora?: {tipo: 'hace' | 'pensando'; texto: string; at: string; previo?: string}; parar?: boolean;
  // trabajo de assets (hito 4): orden que lo creó y, en Meshy, el job remoto
  commandId?: string; remoteId?: string; kind?: string; stage?: string; idempotencyKey?: string;
  prompt?: string; params?: JsonValue; budgetId?: string; estimatedCredits?: number; entryId?: string;
  /** jam-meshy: nombre de la cuenta de Meshy que creó el job (nunca la clave); el poll y la descarga la reutilizan */ account?: string;
  // pruebas (hito 5): run implementador cuyo diff se prueba
  implementerRunId?: string; qa?: {testRunId: string}; /** juez de arte (checks/arte.ts) */ arte?: {testRunId: string}; checks?: string[]; checksCommit?: string | null;
  /** docs/x10/umg-bucles.md: clave de entrada del ciclo UMG de esta run (caché de intentos fallidos). */ umgInput?: string;
  // integración (hito 6): merge hecho en el workspace y pendiente de publicar
  integration?: {base: string; commit: string; files: string[]; checked?: boolean; /** hito 29: se publica en origin */ remote?: boolean};
  /** hito 29: conflicto binario abierto en el espacio de integración (aprobación, punta de la rama del worker, si se publica) */
  binaryConflict?: {approvalId: string; tip: string; remote: boolean};
  /** hito 29: me quedé con la versión del peer de estos archivos: tras integrar, la tarea vuelve a implementando */ lostConflict?: string[];
  /** hito 29: pushes de main rechazados en esta integración (3 = bloqueada «No se pudo publicar main») */ pushAttempts?: number;
  // hito 5b: contenido pesado al integrar (Decisión de Git LFS)
  lfs?: 'sin' | 'configurando' | 'listo';
  continuationOf?: string; busyAttempts?: number;
  /** Hito 25: las líneas de `## Lecciones` que guardó el cierre de hito. */
  lessons?: string[];
  /** hito 22: «En qué fijarte» que el worker deja al entregar (NOMOS_DONE `focus`), para «Por aprobar». */ focus?: string[];
};
export type Run = Entity & {
  taskId: string; role: string; provider: Provider; model: string | null;
  sessionRef: string | null; attempt: number; state: 'running' | 'done' | 'failed' | 'cancelled';
  startedAt: string; finishedAt: string | null; summary: string | null; skills: string[]; metadata: RunMetadata;
};
export type Worktree = Entity & {
  taskId: string; path: string; branch: string; baseCommit: string;
  state: 'active' | 'closing' | 'closed'; closedReason: string | null;
};
export type Decision = Entity & {
  taskId: string; reason: string; evidence: { kind: string; ref: string }[];
  options: { id: string; label: string; description: string; recommended?: boolean; thumbnail?: string }[];
  chosenOptionId: string | null; resolvedBy: string | null; resolvedAt: string | null;
  contextHash: string; state: 'open' | 'resolved' | 'stale';
  /** Hito 20: veces que se repitió el mismo problema (una Decisión por problema, no por intento). */
  seenCount: number;
};
export type Budget = Entity & {
  scope: 'workspace' | 'task'; scopeId: string; meshyCredits: number | null;
  elevenlabsCredits: number | null; tokens: number | null; buildMinutes: number | null;
};
export type Spend = Entity & {
  budgetId: string; runId: string | null; kind: string; amount: number; note: string | null;
};
export type Artifact = Entity & {
  taskId: string; runId: string | null;
  kind: 'model' | 'texture' | 'screenshot' | 'video' | 'build' | 'report' | 'diff';
  path: string; previewPath: string | null; provenance: JsonValue; license: string | null;
};
export type TestRun = Entity & {
  taskId: string; runId: string | null; commit: string | null; engineVersion: string | null;
  map: string | null; config: string | null;
  result: 'pending' | 'running' | 'passed' | 'failed' | 'skipped' | 'unavailable';
  reportPath: string | null; checkId: string | null;
};
export type CatalogEntry = Entity & {
  name: string; category: string; description: string;
  source: 'fab' | 'megascans' | 'polyhaven' | 'ambientcg' | 'kenney' | 'quaternius'
    | 'sketchfab' | 'freesound' | 'meshy' | 'blender' | 'engine';
  sourceUrl: string | null; fabUid: string | null; entitlementUid: string | null;
  state: 'owned' | 'downloaded' | 'cached' | 'imported'; projects: string[];
  formats: string[]; engineVersions: string[]; license: string | null; aiForbidden: 0 | 1;
  thumbnailPath: string | null; localPath: string | null; tags: string[]; verifiedEngine?: string | null;
};
export type Command = Entity & {
  type: string; payload: JsonValue; idempotencyKey: string;
  state: 'pending' | 'running' | 'done' | 'failed'; attempts: number;
  error: string | null; claimedBy: string | null; startedAt: string | null; finishedAt: string | null; notBefore: string | null;
  lane?: 'normal' | 'long'; heartbeatAt?: string | null;
};
