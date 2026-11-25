import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { Command } from './model.ts';
import { createOrca, OrcaError, type Orca } from './adapters/orca.ts';
import { chooseLauncher, createProcessTerminal, launcherMode, type LauncherMode } from './adapters/process-terminal.ts';
import { createGit, type Git } from './adapters/git.ts';
import { beat, claim, complete, defer, fail, type Lane } from './commands.ts';
import { appendEvent } from './store.ts';
import { databaseDirectory } from './routes/index.ts';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { closeRuns, recoverCommands } from './recovery.ts';
import { recoverDeadRuns } from './handlers/worker-recover.ts';
import { cancelDecisionZombies } from './zombies.ts';
import { sweepStalls } from './stall.ts';
import { sweepAutoDecisions, sweepAutoApprovals } from './decisiones-auto.ts';
import { tick as schedule } from './scheduler.ts';
import { readConfig } from './config.ts';
import { jamSweep } from './approvals.ts';
import { directorTick } from './director.ts';
import { tareaTick } from './tarea-turno.ts';
import type { MachineProbe } from './machine.ts';
import { failureKind } from './failure-kind.ts';
import { logEvent } from './log.ts';
import { closeIdleTerminals, refreshBusyTerminals, sweepIntervalMs, sweepTerminals } from './sweep.ts';
/** `probe` (hito 22): RAM libre y editores vivos; `diskFree` (siempre levantado): GB libres o null. Las pruebas los inyectan. */
export type WorkerContext = {db: DatabaseSync; orca: Orca; git: Git; dataDir: string; projectDir: string; probe?: MachineProbe;
  diskFree?: (path: string) => number | null};
export type Handler = (command: Command, context: WorkerContext) => Promise<object | void>;
export type RunnerStop = (() => void) & {drained: Promise<void>};
const lanes: Lane[] = ['normal', 'long'];
/** Dos carriles (hito 7): un comando a la vez en cada uno; el largo (editor, empaquetado) no frena al normal. */
export function startRunner(db: DatabaseSync, handlers: Record<string, Handler>, opts: {
  intervalMs?: number; schedulerIntervalMs?: number; heartbeatMs?: number;
  context?: Partial<WorkerContext>; orcaOptions?: Parameters<typeof createOrca>[0];
} = {}): RunnerStop {
  // galería: graba en Unreal lo que declara docs/galerias (y lo regraba al integrar, ver más abajo)
  // (import perezoso: el runner no carga el editor caliente ni ffmpeg si el juego no tiene galerías)
  handlers={'galeria.grabar':async(command,context)=>(await import('./handlers/galeria.ts')).createGaleriaGrabar()(command,context),...handlers};
  const dataDir=resolve(opts.context?.dataDir ?? databaseDirectory(db) ?? '.nomos');
  const owner=`runner:${process.pid}:${randomUUID().slice(0,8)}`;
  /** Al log del día, no a la base: si falló, lo normal es que la base tampoco pueda escribir. */
  const trouble=(event: string,error: unknown)=>logEvent(db,{event,reason:error instanceof Error ? error.message : String(error)});
  try {recoverCommands(db,{owner});} catch(error) {trouble('recovery.error',error);}
  let stopped=false;
  const active: Partial<Record<Lane,Command>>={}, inFlight: Record<Lane,boolean>={normal:false,long:false};
  const timers: Partial<Record<Lane,NodeJS.Timeout>>={};
  let drained!: () => void;
  const promise = new Promise<void>(accept => {drained=accept;});
  const settle=()=>{if(stopped && !inFlight.normal && !inFlight.long) drained();};
  const projectDir=resolve(opts.context?.projectDir ?? dirname(dataDir));
  const orcaCli=createOrca({...opts.orcaOptions,onCompleted:async event=>{
    const current=active.normal ?? active.long;
    const payload=current?.payload as Record<string, any> | undefined;
    const run=payload?.runId ? db.prepare('select id,task_id from runs where id=?').get(payload.runId)
      : payload?.taskId ? db.prepare('select id,task_id from runs where task_id=? order by rowid desc limit 1').get(payload.taskId) : undefined;
    appendEvent(db,'tool.completed',null,{...event,commandId:current?.id,
      taskId:payload?.taskId ?? run?.task_id,runId:payload?.runId ?? run?.id});
    await opts.orcaOptions?.onCompleted?.(event);
  }});
  // hito 30: sin Orca, los workers son procesos `claude` hijos (`launcher`/NOMOS_LAUNCHER)
  let mode:LauncherMode='auto';
  try {mode=launcherMode(readConfig(dataDir));} catch {/* config inválida: la rechaza quien la use */}
  const orca=chooseLauncher(orcaCli,createProcessTerminal(dataDir,projectDir),mode,dataDir);
  const context: WorkerContext={...opts.context,db,dataDir,projectDir,
    git:opts.context?.git ?? createGit(),orca:opts.context?.orca ?? orca};
  let nextSchedule=Date.now()+(opts.schedulerIntervalMs ?? 5000),nextSweep=0,recovered=false;
  // siempre levantado: lo que no se pudo anotar en la base (llena o tomada por fuera) se reintenta en cada vuelta
  const unrecorded: (() => void)[] = [];
  const record=(outcome: () => void, fallback?: (error: unknown) => void): void => {
    try {outcome();}
    catch(error) {
      // otro cambió la orden mientras corría (cerrada a mano, recuperada por otro proceso): ya no es nuestra
      if(error instanceof Error && error.message==='invalid_command_transition') return;
      if((error as {code?: unknown}).code==='ERR_SQLITE_ERROR') {unrecorded.push(outcome);trouble('runner.unrecorded',error);return;}
      if(fallback) return record(()=>fallback(error));
      trouble('runner.unrecorded',error);
    }
  };
  async function execute(command: Command) {
    const handler=handlers[command.type];
    const pulse=setInterval(()=>{try {beat(db,command.id);} catch {/* la base puede estar cerrándose */}},opts.heartbeatMs ?? 5000);
    const failed=(error: unknown) => {
      const message=error instanceof Error ? error.message : String(error);
      const kind=failureKind(error);
      const retry=!!handler && kind!=='environment' && !command.type.startsWith('worker.') && !command.type.startsWith('review.') && !(error instanceof OrcaError)
        && !message.startsWith('invalid_') && !message.startsWith('orca:')
        // decisiones de política (presupuesto, prohibido para IA, Meshy hard surface): reintentar no cambia nada
        && !['budget_exceeded','asset_ai_forbidden','meshy_kind_not_allowed','meshy_missing_key','cascadeur_not_justified'].includes(message);
      fail(db,command.id,message,{retry,kind});
      // hito 5b: fallo definitivo → sus runs propios (integración, pruebas) no quedan «en curso» reteniendo reservas
      if(db.prepare('select state from commands where id=?').get(command.id)?.state==='failed') closeRuns(db,command.id,message.split(/\r?\n/)[0]);
    };
    try {
      if (!handler) throw new Error('unknown_command_type');
      const result=await handler(command,context);
      record(result && 'deferred' in result
        && result.deferred===true && 'reason' in result && typeof result.reason==='string'
        ? ()=>defer(db,command.id,result.reason as string,'delayMs' in result && typeof result.delayMs==='number' ? result.delayMs : undefined)
        : ()=>complete(db,command.id,result || undefined), failed);
    } catch (error) {record(()=>failed(error));}
    finally {clearInterval(pulse);}
  }
  async function tick(lane: Lane) {
    if (stopped) return;
    inFlight[lane]=true;
    try {
      for(const outcome of unrecorded.splice(0)) record(outcome);
      // hito 13: terminales de workers sin uso se cierran a ritmo del planificador; cada 10 min (y al arrancar) se cuentan los vivos
      if(lane==='normal' && (Date.now()>=nextSweep || Date.now()>=nextSchedule)) try {
        if(Date.now()>=nextSweep) {nextSweep=Date.now()+sweepIntervalMs;await sweepTerminals(db,context.orca);jamSweep(db,readConfig(dataDir));}
        else await closeIdleTerminals(db,context.orca);
        // hito 17: el cupo cuenta los workers terminados que siguen trabajando en su terminal
        if(Date.now()>=nextSchedule) await refreshBusyTerminals(db,context.orca);
      } catch(error) {appendEvent(db,'sweep.error',null,{reason:error instanceof Error ? error.message : String(error)});}
      if(lane==='normal' && Date.now()>=nextSchedule) {
        nextSchedule=Date.now()+(opts.schedulerIntervalMs ?? 5000);
        // hito 22: tras un reinicio, las runs con el terminal muerto se cierran y se relanzan en la primera pasada
        if(!recovered && handlers['worker.recover']) try {await recoverDeadRuns(context);recovered=true;} catch(error) {
          appendEvent(db,'recovery.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        // dueños muertos sin latido (otro proceso que cayó): una pasada por ciclo del planificador
        try {recoverCommands(db,{owner});} catch(error) {
          appendEvent(db,'recovery.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        try {cancelDecisionZombies(db);} catch(error) {appendEvent(db,'recovery.error',null,{reason:error instanceof Error ? error.message : String(error)});}
        // hito 7: estado activo sin nada que lo mueva → Decisión; hito 18: o la revisión pedida sola si hubo commits tras DONE
        try {await sweepStalls(context);} catch(error) {
          appendEvent(db,'stall.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        // tiempo muerto: las Decisiones con respuesta obvia no esperan a nadie más de `decisiones.autoMinutos`
        try {sweepAutoApprovals(db,readConfig(dataDir));} catch(error) {
          appendEvent(db,'approval.auto_error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        try {sweepAutoDecisions(db,readConfig(dataDir));} catch(error) {
          appendEvent(db,'decision.auto_error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        if(handlers['worker.start']) try {schedule(db,readConfig(dataDir),context);} catch(error) {
          appendEvent(db,'scheduler.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        // galería: una integración que toca una malla, un clip o un material de una galería encola su regrabado
        if(existsSync(join(projectDir,'docs','galerias'))) try {(await import('./handlers/galeria.ts')).regrabarTrasIntegrar(db,dataDir,projectDir);} catch(error) {
          appendEvent(db,'galeria.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        // hito 27: con director.mode «evento», los eventos agrupados lanzan una sesión corta de director
        if(handlers['director.wake']) try {directorTick(context);} catch(error) {
          appendEvent(db,'director.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
        // tarea-chat: el turno de tarea en marcha se vigila y el siguiente pedido arranca (uno a la vez)
        if(handlers['tarea.wake']) try {tareaTick(db);} catch(error) {
          appendEvent(db,'tarea.error',null,{reason:error instanceof Error ? error.message : String(error)});
        }
      }
      active[lane]=claim(db,owner,lane);
      if (active[lane]) await execute(active[lane]);
    } catch(error) {
      // base tomada o llena al reclamar: esta vuelta se pierde, el servicio no
      trouble('runner.error',error);
    } finally {
      active[lane]=undefined;inFlight[lane]=false;
      if (stopped) settle(); else timers[lane]=setTimeout(()=>tick(lane),opts.intervalMs ?? 1000);
    }
  }
  const stop=Object.assign(()=>{stopped=true;for(const lane of lanes) clearTimeout(timers[lane]);settle();},{drained:promise});
  for(const lane of lanes) timers[lane]=setTimeout(()=>tick(lane),0);
  return stop;
}
