import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { locatedPath } from '../data-paths.ts';
import { nomosSkills } from '../skills-install.ts';
import type { Handler, WorkerContext } from '../runner.ts';
import type { Artifact, JsonValue, Run, Task, TestRun } from '../model.ts';
import type { ReviewSnapshot } from '../review.ts';
import { filtered } from '../repo/rows.ts';
import { requireTask } from '../repo/tasks.ts';
import { finishRun } from '../repo/runs.ts';
import { enqueue } from '../commands.ts';
import { workerSkillsBrief } from '../brief.ts';
import { withEditor } from '../editor/queue.ts';
import { runCheck, type CheckDeps } from '../checks/run.ts';
import { umgAttempt, umgCacheable, umgCapture, umgInputHash, type UmgAttempt, type UmgOptions } from '../checks/umg.ts';
import { recordTestRun, updateTestRun } from '../repo/artifacts.ts';
import { updateRun } from '../repo/worker.ts';
import { listDecisions, openDecision, refreshPendingDecision } from '../repo/decisions.ts';
import { appendEvent } from '../store.ts';
import { limits, readConfig } from '../config.ts';
import { selectChecks } from '../checks/select.ts';
import { advance, checkRun, implementerOf, sendCorrection, treeOf } from './checks.ts';
import { cppEnVerde, createAdjustment } from './continue.ts';

export const uiCycleKey = (run: Run) => `ui.cycle:${run.id}:${run.metadata.pollGeneration ?? 0}`;
export const umgStuckReason = 'QA de UI sin mejora medible';

/** Tras `limits.umgRetries` fallos umg seguidos sin mejora, no hay otra vuelta a ciegas: Decisión con el resumen de esos intentos,
 *  atada a la orden ui.cycle (`commandId`) que la espera. Devuelve si se paró. */
export function umgStuck(ctx: WorkerContext, task: Task, attempt: UmgAttempt, commandId: () => string): boolean {
  if (attempt.stalled < limits(readConfig(ctx.dataDir)).umgRetries) return false;
  const attempts = ctx.db.prepare(`select payload from events where type='umg.attempt' and json_extract(payload,'$.taskId')=? order by seq desc limit ?`)
    .all(task.id, attempt.stalled).map(r => JSON.parse(r.payload as string) as UmgAttempt).reverse();
  openDecision(ctx.db, {taskId: task.id, reason: umgStuckReason,
    evidence: [{kind: 'command', ref: commandId()}, ...attempts.map(a => ({kind: `intento ${a.attempt}`,
      ref: a.findings.slice(0, 3).map(f => `${f.rule} · ${f.where}: ${f.measured}`).join(' · ') + (a.findings.length > 3 ? ` (+${a.findings.length - 3})` : '')}))],
    options: [{id: 'return', label: 'Devolver al responsable', description: 'Enviarle el diagnóstico para otro intento; el contador vuelve a empezar'},
      {id: 'retry', label: 'Reintentar el QA', description: 'Volver a capturar y pasar el QA visual sin cambios (p. ej. tras arreglarlo a mano)'},
      {id: 'aceptar', label: 'Aceptar y seguir', description: 'Dar el QA visual por bueno con los hallazgos anotados y seguir con la revisión de código'}]});
  return true;
}

/** ui.cycle: capturas con y sin UI a cada resolución y, si la UI aparece, revisión de QA visual con Claude. */
export function createUiCycle(deps: CheckDeps = {}): Handler {
  return async (command, ctx) => {
    const payload = command.payload as {taskId?: unknown; runId?: unknown} & UmgOptions;
    if (typeof payload.taskId !== 'string') throw new Error('invalid_command_payload');
    const task = requireTask(ctx.db, payload.taskId), implementer = implementerOf(ctx, task, payload.runId);
    // tope de reintentos (docs/x10/umg-bucles.md): esta orden espera la Decisión; «Devolver» reenvía el diagnóstico y «Reintentar» vuelve a capturar
    const decision = listDecisions(ctx.db).filter(d => d.taskId === task.id && d.evidence.some(e => e.kind === 'command' && e.ref === command.id)).at(-1);
    if (decision?.state === 'stale') refreshPendingDecision(ctx.db, task.id);
    if (decision && decision.state !== 'resolved') return {deferred: true, reason: `Esperando decisión: ${decision.reason}`};
    if (decision && !ctx.db.prepare(`select 1 from events where type='umg.reset' and json_extract(payload,'$.decisionId')=?`).get(decision.id)) {
      appendEvent(ctx.db, 'umg.reset', null, {taskId: task.id, decisionId: decision.id, optionId: decision.chosenOptionId});
      const last = ctx.db.prepare(`select payload from events where type='umg.attempt' and json_extract(payload,'$.taskId')=? order by seq desc limit 1`).get(task.id);
      const attempt = JSON.parse(last!.payload as string) as UmgAttempt;
      if (decision.chosenOptionId === 'aceptar') {
        // como un QA aprobado (las comprobaciones del mismo commit lo dan por bueno), con los hallazgos anotados en su test.passed
        updateTestRun(ctx.db, attempt.testRunId, {result: 'passed'});
        appendEvent(ctx.db, 'test.passed', null, {testRunId: attempt.testRunId, taskId: task.id, check: 'umg', decisionId: decision.id,
          summary: `QA visual aceptado sin mejora medible; hallazgos anotados:\n${[attempt.head, ...attempt.diagnosis].join('\n')}`});
        const current = requireTask(ctx.db, task.id);
        if (!advance(ctx, task.id) && current.state === 'revisando' && !current.reviewApproved)
          enqueue(ctx.db, 'review.start', {taskId: task.id, implementerRunId: implementer.id}, `review.umg-aceptada:${decision.id}`);
        return {accepted: true};
      }
      if (decision.chosenOptionId === 'return') {
        sendCorrection(ctx, task, implementer, filtered<TestRun>(ctx.db, 'test_runs', {id: attempt.testRunId})[0] ?? {checkId: 'umg', reportPath: null} as TestRun,
          [attempt.head, ...attempt.diagnosis, ...attempt.comparison], decision.id);
        return {returned: true};
      }
    }
    const {tree, project} = treeOf(ctx, implementer);
    // una tarea ui que no toca Unreal (la dirección de arte escribe docs/ui-direction.md) no tiene pantalla que capturar
    const files = tree ? await ctx.git.changedFiles!(tree.path, tree.baseCommit) : undefined;
    if (files && !selectChecks(files).length) return {skipped: 'el diff no toca Unreal'};
    const run = checkRun(ctx, command, task, implementer), worktree = tree?.path ?? project.dir;
    const input = {task, run, implementer, project, files: [], worktree};
    const summaryOf = (id: string) => {
      const event = ctx.db.prepare(`select payload from events where type='test.failed' and json_extract(payload,'$.testRunId')=? order by seq desc limit 1`).get(id);
      return event ? JSON.parse(event.payload as string).summary as string : '';
    };
    // caché (docs/x10/umg-bucles.md): mismo contenido del diff, líneas base umg, dirección de UI y encargo que un intento fallido medido
    // → mismo resultado, sin abrir Unreal; «Reintentar» en la Decisión del tope la salta
    const baselines = join(ctx.projectDir, 'docs', 'baseline');
    const umgInput = files ? umgInputHash([...files.map(file => join(worktree, file)), join(ctx.projectDir, 'docs', 'ui-direction.md'),
      ...(existsSync(baselines) ? readdirSync(baselines).filter(n => n.startsWith('umg-')).map(n => join(baselines, n)) : [])],
      {spec: task.spec, acceptance: task.acceptance, resolutions: payload.resolutions, map: payload.map, widgets: payload.widgets}) : undefined;
    if (umgInput) updateRun(ctx.db, run.id, {umgInput});
    const cached = umgInput && !decision ? ctx.db.prepare(`select payload from events where type='umg.attempt' and json_extract(payload,'$.taskId')=?
      and json_extract(payload,'$.inputHash')=? order by seq desc`).all(task.id, umgInput).map(r => JSON.parse(r.payload as string) as UmgAttempt).find(umgCacheable) : undefined;
    let outcome: TestRun;
    if (cached) {
      const previous = filtered<TestRun>(ctx.db, 'test_runs', {id: cached.testRunId})[0];
      outcome = recordTestRun(ctx.db, {taskId: task.id, runId: run.id, checkId: 'umg', result: 'failed', commit: await ctx.git.head(worktree).catch(() => null),
        reportPath: previous?.reportPath ?? null, config: previous?.config ?? null, map: previous?.map ?? null});
      appendEvent(ctx.db, 'test.failed', null, {testRunId: outcome.id, taskId: task.id, runId: run.id, check: 'umg', summary: summaryOf(cached.testRunId),
        cachedFrom: cached.testRunId});
    } else {
      const done = await withEditor(ctx, project, run,
        () => runCheck('umg', umgCapture({resolutions: payload.resolutions, map: payload.map, widgets: payload.widgets}), ctx, input, deps));
      if ('deferred' in done) return done;
      outcome = done;
    }
    if (outcome.result === 'failed') {
      finishRun(ctx.db, run.id, 'failed', cached ? 'Mismo contenido que un intento fallido: no se relanzó Unreal' : 'La comprobación umg falló');
      // al worker, el diagnóstico medido y la comparación con su intento anterior, no el resumen en bruto
      const attempt = umgAttempt(ctx.db, task.id, outcome.id, summaryOf(outcome.id));
      // menos vueltas (66 Decisiones «QA de UI sin mejora medible» en Elsefall): al tope de vueltas, si compila, el QA se da por
      // bueno con los hallazgos anotados, la tarea sigue y lo pendiente nace como «Ajuste: <título>» con sus capturas
      if (attempt.stalled >= limits(readConfig(ctx.dataDir)).umgRetries && cppEnVerde(ctx.db, task.id)) {
        updateTestRun(ctx.db, outcome.id, {result: 'passed'});
        appendEvent(ctx.db, 'test.passed', null, {testRunId: outcome.id, taskId: task.id, check: 'umg', auto: 'rounds',
          summary: `QA visual aceptado al tope de vueltas; hallazgos anotados:\n${[attempt.head, ...attempt.diagnosis].join('\n')}`});
        const shots = filtered<Artifact>(ctx.db, 'artifacts', {taskId: task.id, kind: 'screenshot'})
          .filter(a => (a.provenance as Record<string, JsonValue>)?.testRunId === outcome.id).map(a => a.path);
        const ajuste = createAdjustment(ctx.db, task.id, [attempt.head, ...attempt.diagnosis], shots);
        const current = requireTask(ctx.db, task.id);
        if (!advance(ctx, task.id) && current.state === 'revisando' && !current.reviewApproved)
          enqueue(ctx.db, 'review.start', {taskId: task.id, implementerRunId: implementer.id}, `review.umg-tope:${outcome.id}`);
        return {accepted: true, ...(ajuste ? {adjustmentTaskId: ajuste.id} : {})};
      }
      if (umgStuck(ctx, task, attempt, () => command.id)) return {deferred: true, reason: `Esperando decisión: ${umgStuckReason}`};
      sendCorrection(ctx, task, implementer, outcome, [...(cached ? [`Mismos archivos que el intento ${cached.attempt}: no se relanzó Unreal.`] : []),
        attempt.head, ...attempt.diagnosis, ...attempt.comparison], run.id);
      return {testRunId: outcome.id, passed: false, ...(cached ? {cached: cached.testRunId} : {})};
    }
    finishRun(ctx.db, run.id, 'done', 'Capturas listas para el QA visual');
    const review = enqueue(ctx.db, 'review.start', {taskId: task.id, implementerRunId: implementer.id, provider: 'claude', qa: {testRunId: outcome.id}},
      `review.qa:${outcome.id}`);
    return {testRunId: outcome.id, reviewCommandId: review.id};
  };
}

/** Brief del run revisor de QA visual: copia las capturas al árbol de revisión y rellena references/brief-qa-visual.md. */
export function qaBrief(ctx: WorkerContext, task: Task, run: Run, snapshot: ReviewSnapshot, testRunId: string, path: string): string {
  const dir = join(path, '.nomos-review');
  mkdirSync(dir, {recursive: true});
  const shots = filtered<Artifact>(ctx.db, 'artifacts', {taskId: task.id, kind: 'screenshot'})
    .filter(a => (a.provenance as Record<string, JsonValue>)?.testRunId === testRunId);
  const lines = shots.map(shot => {
    const p = shot.provenance as Record<string, string>;
    const source = locatedPath(join(ctx.dataDir, 'artifacts'), shot.path);
    copyFileSync(source, join(dir, basename(shot.path)));
    if (p.control && existsSync(p.control)) copyFileSync(p.control, join(dir, basename(p.control)));
    // la escena de la captura (cámara y actores visibles, nomos_escena.py) viaja con ella si existe
    const scene = existsSync(source + '.json') ? (copyFileSync(source + '.json', join(dir, basename(shot.path) + '.json')), ` · escena \`.nomos-review/${basename(shot.path)}.json\``) : '';
    return `- \`.nomos-review/${basename(shot.path)}\` · estado **${p.estado ?? 'arranque'}** · ${p.resolution} · mapa ${p.map ?? 'por defecto'} · control \`.nomos-review/${basename(p.control ?? '')}\`${scene}`;
  });
  const test = filtered<TestRun>(ctx.db, 'test_runs', {id: testRunId})[0];
  const direction = join(ctx.projectDir, 'docs', 'ui-direction.md');
  const values: Record<string, string> = {title: task.title, spec: task.spec, skills: workerSkillsBrief(run),
    acceptance: task.acceptance.map((s, i) => `${i + 1}. ${s}`).join('\n'), captures: lines.join('\n') || '(sin capturas)',
    commit: test?.commit ?? snapshot.commit, generation: snapshot.generation,
    direction: existsSync(direction) ? readFileSync(direction, 'utf8') : 'El juego no tiene docs/ui-direction.md: revisa contra los criterios mínimos.'};
  const template = readFileSync(join(nomosSkills, 'nomos', 'references', 'brief-qa-visual.md'), 'utf8');
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');
}
