import { parseArgs } from 'node:util';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { request, serviceInfo } from './client.ts';
import { parseTaskSpec } from './task-spec.ts';
import { areas } from './routes/context.ts';
import { buildSummary } from './build-info.ts';
import { findUproject, pedirTurno, stopWarm } from './editor/caliente.ts';
import { operacionCli, preguntarOperacion } from './operacion.ts';
import { parecida } from './directa.ts';
import { existeCli } from './existe.ts';

const groups=['task','worker','run','decision','approval'];
function commandIndex(argv: string[]): number {
  for (let i=0;i<argv.length;i++) {
    if (['--data','--port','--session'].includes(argv[i])) {i++;continue;}
    if (argv[i].startsWith('--')) continue;
    return i;
  }
  return -1;
}
function required(value: unknown,name: string): string {
  if (typeof value!=='string' || !value.trim()) throw new Error(`Uso: falta ${name}`);return value;
}
function integer(value: string): number {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Uso: entero no negativo requerido');
  return Number(value);
}
/** Hito 13: prioridad entera (mayor arranca antes), también negativa. */
function priorityValue(value: string | undefined): number {
  if (value===undefined || !/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Uso: prioridad entera requerida');
  return Number(value);
}
export async function directorCli(argv: string[]): Promise<boolean> {
  const index=commandIndex(argv),group=argv[index];
  if (group==='play') {
    // hito 14: la última build del juego; el servicio elige el ejecutable, nunca la orden
    const {values,positionals}=parseArgs({args:argv,allowPositionals:true,options:{data:{type:'string'},stop:{type:'boolean'},status:{type:'boolean'}}});
    if (positionals.length!==1 || (values.stop && values.status)) throw new Error('Uso: nomos play [--stop|--status]');
    const info=serviceInfo(resolve(values.data ?? '.nomos'));
    // hito 17: la línea humana («Build de abc1234, 12 min, anterior a main») va con el JSON de siempre
    if (values.status) {const now=await request(info,'/play');console.log(JSON.stringify({...now,...(now.build ? {text:buildSummary(now.build)} : {})}));return true;}
    if (values.stop) {console.log(JSON.stringify(await request(info,'/play/stop',{})));return true;}
    try {console.log(JSON.stringify(await request(info,'/play',{})));}
    catch (error) {
      const now=await request(info,'/play');
      if (now.running) throw new Error(`Ya hay una partida abierta (pid ${now.running.pid})`);
      if (!now.build) throw new Error(now.reason);
      throw error;
    }
    return true;
  }
  if (group==='pausar' || group==='reanudar') {
    // hito 6: el planificador deja de arrancar workers; integraciones y cierres en curso terminan
    const {values}=parseArgs({args:argv,allowPositionals:true,options:{data:{type:'string'}}});
    const status=await request(serviceInfo(resolve(values.data ?? '.nomos')),'/director/'+(group==='pausar' ? 'pause' : 'resume'),{});
    console.log(JSON.stringify(status));return true;
  }
  if (group==='jam') {
    // hito 25: alcance de jam, un hito jugable por día; el plan vive en el juego y la marca en config.json
    const {values,positionals}=parseArgs({args:argv,allowPositionals:true,options:{data:{type:'string'},tema:{type:'string'},dias:{type:'string'},force:{type:'boolean'}}});
    const days=Number(values.dias);
    if (positionals.length!==2 || positionals[1]!=='init' || !values.tema?.trim() || !Number.isInteger(days) || days<1 || days>30)
      throw new Error('Uso: nomos jam init --tema "<tema>" --dias <n> [--force]');
    const dataDir=resolve(values.data ?? '.nomos'),file=join(dirname(dataDir),'docs','plan-jam.md'),config=join(dataDir,'config.json');
    if (existsSync(file) && !values.force) throw new Error(`Ya hay ${file}; usa --force para sobrescribirlo`);
    const start=new Date().toISOString().slice(0,10),mid=Math.ceil(days/2);
    mkdirSync(dirname(file),{recursive:true});mkdirSync(dataDir,{recursive:true});
    writeFileSync(file,[`# Plan de jam: ${values.tema.trim()}`,'',`${days} días desde ${start}. Nada fuera de este plan sin una Decisión del usuario.`,'',
      '## Idea en una frase','',`(Una frase sobre «${values.tema.trim()}»: quién eres, qué haces y por qué divierte.)`,'',
      '## Una mecánica','','(La única acción que el jugador repite.)','','## Una arena','','(Un solo mapa pequeño donde se juega todo.)','',
      '## Qué se ve el día 1 / mitad / último día','','| Momento | Qué se ve y se juega |','|---|---|',
      '| Día 1 | (La mecánica en bruto con cubos en la arena.) |',`| Mitad | (Día ${mid}: el bucle completo, se gana o se pierde.) |`,'| Último día | (Arte, sonido y menú mínimos; build subida.) |','',
      '## Recortes si falta tiempo','','1. Menú: arranca directo en la arena.','2. Sonido: solo dos efectos.','3. Arte: formas básicas con color.',
      '4. Enemigos: uno solo.','5. Puntuación: sin tabla, solo el número.','',
      '## Hitos','',...Array.from({length:days},(_,i)=>`- Día ${i+1}: Cierre J${i+1}: build jugable aprobada por el usuario.`),''].join('\n'));
    const current=existsSync(config) ? JSON.parse(readFileSync(config,'utf8')) : {};
    writeFileSync(config,JSON.stringify({...current,jam:{enabled:true,days,start},
      // hito 27: en jam el director es por evento (sesiones cortas al pasar algo)
      director:{...current.director,mode:'evento'}},null,2)+'\n');
    // máquina y reglas: al empezar la jam se preguntan las reglas de operación (solo en una terminal)
    await preguntarOperacion(dataDir).catch(()=>null);
    console.log(file);return true;
  }
  // máquina y reglas: las reglas de operación en frases, o cambiarlas
  if (group==='operacion') return operacionCli(argv);
  // mirar antes de crear: archivos, objetos de la escena, tareas y pasos con ese nombre
  if (group==='existe') return existeCli(argv);
  if (group==='rapido') {
    // modo rápido: lo lee el servicio en cada decisión (sin reiniciar); el director por evento, sin nadie que esperar
    const {values,positionals}=parseArgs({args:argv,allowPositionals:true,options:{data:{type:'string'}}});
    if (positionals.length!==2 || !['on','off'].includes(positionals[1])) throw new Error('Uso: nomos rapido on|off');
    const dataDir=resolve(values.data ?? '.nomos'),config=join(dataDir,'config.json'),on=positionals[1]==='on';
    const current=existsSync(config) ? JSON.parse(readFileSync(config,'utf8')) : {};
    mkdirSync(dataDir,{recursive:true});
    writeFileSync(config,JSON.stringify({...current,rapido:on,...(on ? {director:{...current.director,mode:'evento'}} : {})},null,2)+'\n');
    console.log(JSON.stringify({rapido:on}));return true;
  }
  if (!groups.includes(group)) return false;
  const action=argv[index+1];
  if (group==='approval') {
    // hito 22: «Por aprobar»; changes y comment llevan el texto del usuario tal cual. Hito 28: reject, solo para una línea base
    const {values,positionals}=parseArgs({args:argv,allowPositionals:true,options:{data:{type:'string'},text:{type:'string'},file:{type:'string'}}});
    const [, ,rawId,...rest]=positionals,call=(path:string,data?:unknown)=>request(serviceInfo(resolve(values.data ?? '.nomos')),path,data);
    const text=values.file!==undefined ? readFileSync(values.file,'utf8') : values.text;
    if (rest.length || !['list','request','approve','reject','changes','comment'].includes(action) || (action==='list')!==!rawId && action!=='comment'
      || ['changes','comment'].includes(action) && !text?.trim()) throw new Error('Uso: nomos approval list|request ID|approve ID|reject ID|changes ID --text T|comment [ID] --text T');
    const id=rawId ? encodeURIComponent(rawId) : '';
    console.log(JSON.stringify(action==='list' ? await call('/approvals') : action==='request' ? await call(`/tasks/${id}/approval`,{}) : action==='approve' ? await call(`/approvals/${id}/approve`,{})
      : await call(id ? `/approvals/${id}/${action}` : '/approvals/comment',{text})));
    return true;
  }
  if (group==='worker' && action==='turn') {
    // hito 22: el worker pide Unreal; --wait pregunta cada 5 s hasta que el planificador se lo concede
    const {values,positionals}=parseArgs({args:argv,allowPositionals:true,options:{data:{type:'string'},wait:{type:'boolean'},release:{type:'boolean'}}});
    if (positionals.length!==3 || !values.wait===!values.release) throw new Error('Uso: nomos worker turn TAREA --wait|--release');
    const info=serviceInfo(resolve(values.data ?? '.nomos')),path='/tasks/'+encodeURIComponent(positionals[2])+'/turn';
    if (values.release) {
      // x10: devolver Unreal también cierra el editor caliente de este worktree
      try {await stopWarm(findUproject(process.cwd()));} catch { /* sin .uproject o sin editor caliente */ }
      console.log(JSON.stringify(await request(info,path+'/release',{})));return true;
    }
    await pedirTurno(info,positionals[2]);console.log(JSON.stringify({granted:true}));return true;
  }
  const flags: Record<string,string[]>={
    'task.create':['title','area','spec-file','leases','depends','role','provider','message','priority','minutes','directa','aunque-exista'],'task.hecha':['resumen','message'],'task.empezar':[],'task.parar':[],'task.escribir':['text','file'],'task.priority':[],'task.spec':['spec-file'],'task.show':[],'task.review':[],'task.check':['run','acepta-nueva-base'],
    'task.integrate':[],'task.integrar-a-mano':[],'task.hold':['motivo','hasta'],'task.finalize':[],'task.reconcile':[],'task.continue':['file','text'],
    'worker.start':['provider','role','skills','attempt'],'worker.send':['file','text','idempotency-key','message'],'worker.stop':[],
    'run.diff':[],'run.output':['since'],'decision.open':['file','message'],'decision.list':['state'],'decision.resolve':['option','by']};
  const allowed=flags[group+'.'+action];if (!allowed) throw new Error('Uso: subcomando desconocido');
  const options=Object.fromEntries(['data',...allowed].map(key=>[key,{type:['acepta-nueva-base','directa','aunque-exista'].includes(key) ? 'boolean' as const : 'string' as const}]));
  // `task priority TAREA -1`: un entero negativo es un valor, no una opción
  const args=group+'.'+action==='task.priority' ? argv.map(a=>/^-\d+$/.test(a) ? 'n'+a : a) : argv;
  const {values,positionals}=parseArgs({args,allowPositionals:true,options});
  const [, ,rawId,...rest]=positionals;
  const level=group+'.'+action==='task.priority' ? rest.shift() : undefined;
  const extra=rest,needsId=!(group==='task' && action==='create' || group==='decision' && action==='list');
  if (extra.length || needsId && !rawId || !needsId && rawId) throw new Error('Uso: argumentos incorrectos');
  const dataDir=resolve(values.data ?? '.nomos');
  const call=(path: string,data?: unknown,timeoutMs?: number)=>request(serviceInfo(dataDir),path,data,timeoutMs);
  // el brief del director y el panel muestran 8 caracteres: `task show 0e05d115` busca la tarea que empieza así
  const full=(group==='task' || group==='worker' && action==='start') && rawId && /^[0-9a-f]{8}$/i.test(rawId)
    ? (await call('/tasks') as {id:string}[]).filter(t=>t.id.startsWith(rawId.toLowerCase())) : [];
  const id=encodeURIComponent(full.length===1 ? full[0].id : rawId ?? '');
  // hito 10: lo que el director crea por un mensaje del chat se enlaza a él (sin --message, el servicio lo infiere)
  const message=values.message===undefined ? {} : {messageId:required(values.message,'--message')};
  let result: unknown;
  if (group==='task') {
    if (action==='show') result=await call('/tasks/'+id);
    else if(action==='priority') result=await call('/tasks/'+id+'/priority',{priority:priorityValue(level?.replace(/^n/,''))});
    // la revisión calcula el diff antes de responder: con 1,5 GB de contenido tarda más de los 10 s por defecto
    else if(action==='review') result=await call('/tasks/'+id+'/review',{},120_000);
    else if(action==='check') result=await call('/tasks/'+id+'/checks',{...(values.run===undefined ? {} : {runId:required(values.run,'--run')}),
      ...(values['acepta-nueva-base'] ? {acceptNewBase:true} : {})});
    // hito 21: --hasta N (minutos) o un tipo de evento (integration.completed); pedir la integración la levanta
    else if(action==='hold') result=await call('/tasks/'+id+'/hold',{reason:required(values.motivo,'--motivo'),
      ...(values.hasta===undefined ? {} : {until:/^\d+$/.test(values.hasta) ? integer(values.hasta) : values.hasta})});
    else if(action==='integrate' || action==='finalize' || action==='reconcile' || action==='integrar-a-mano') result=await call('/tasks/'+id+'/'+action,{});
    // tarea directa (la lleva el director): se cierra sin revisión ni integración, con lo que quedó y lo que no se probó
    else if(action==='hecha') {
      result=await call('/tasks/'+id+'/hecha',{resumen:required(values.resumen,'--resumen'),por:'director'});
      if (result?.aviso==='sin_probar') console.error('Sin probar: no hay ninguna prueba después del último cambio');
    }
    // tarea-chat: el orquestador arranca, para y le escribe al turno de una tarea (docs/vivo-protocolo.md)
    else if(action==='empezar' || action==='parar') result=await call('/tasks/'+id+'/'+action,{por:'director'});
    else if(action==='escribir') {
      if ((values.file===undefined)===(values.text===undefined)) throw new Error('Uso: elige --file o --text');
      result=await call('/tasks/'+id+'/mensajes',{text:required(values.file===undefined ? values.text : readFileSync(values.file,'utf8'),'texto'),origin:'director'});
    }
    else if(action==='continue') {
      if ((values.file===undefined)===(values.text===undefined)) throw new Error('Uso: elige --file o --text');
      result=await call('/tasks/'+id+'/continue',{text:required(values.file===undefined ? values.text : readFileSync(values.file,'utf8'),'texto')});
    }
    else {
      const parsed=values['spec-file']===undefined ? undefined : parseTaskSpec(readFileSync(values['spec-file'],'utf8'));
      if (action==='spec') {
        if (!parsed) throw new Error('Uso: falta --spec-file');
        const current=await call('/tasks/'+id);
        result=await call('/tasks/'+id+'/spec',{...parsed,area:current.task.area});
      } else {
        const title=required(values.title,'--title'),area=required(values.area,'--area');
        if (!(areas as readonly string[]).includes(area)) throw new Error(`Uso: área inválida «${area}»; válidas: ${areas.join(', ')}`);
        const list=(value?:string)=>value===undefined ? undefined : value.split(',').map(s=>s.trim()).filter(Boolean);
        for(const dep of list(values.depends) ?? []) await call('/tasks/'+encodeURIComponent(dep));
        // mirar antes de crear: una abierta con título parecido no se duplica (salvo --aunque-exista); una hecha, se avisa
        const igual=values['aunque-exista'] ? undefined : parecida(title,await call('/tasks') as {id:string;title:string;state:string}[]);
        if (igual && igual.state!=='done') {
          console.error(`Ya hay una tarea parecida: «${igual.title}» (${igual.id.slice(0,8)}, ${igual.state}). Sigue en esa o, si de verdad es otra, añade --aunque-exista.`);
          console.log(JSON.stringify({ok:false,error:'tarea_parecida',tarea:{id:igual.id,title:igual.title,state:igual.state}}));
          process.exitCode=1;return true;
        }
        const aviso=igual ? {aviso:`Ya hubo una tarea parecida terminada: «${igual.title}» (${igual.id.slice(0,8)})`} : {};
        const task=await call('/tasks',{title,area,...(parsed ?? {spec:'',acceptance:[]}),leases:list(values.leases),
          ...(values.priority===undefined ? {} : {priority:priorityValue(values.priority)}),
          // panel de product owner: cuánto está previsto que dure (minutos enteros, mayor que cero)
          ...(values.minutes===undefined ? {} : {plannedMinutes:integer(values.minutes)}),
          assigneeRole:values.role,assigneeProvider:values.provider,...message,...(values.directa ? {directa:true} : {})});
        if(values.depends!==undefined) await call('/tasks/'+encodeURIComponent(task.id)+'/depends',{dependsOn:list(values.depends)});
        result={...(parsed ? await call('/tasks/'+encodeURIComponent(task.id)+'/spec',{...parsed,area}) : task),...aviso};
      }
    }
  }
  if (group==='worker') {
    if (action==='start') {
      const provider=values.provider ?? 'claude',role=required(values.role ?? 'implementacion','--role');
      // hito 21: sin --attempt decide el servicio (el intento vivo o el siguiente al último cerrado)
      const attempt=values.attempt===undefined ? undefined : integer(values.attempt);
      const skills=values.skills===undefined || values.skills==='' ? [] : values.skills.split(',').map(s=>s.trim());
      if (!['codex','claude','opencode'].includes(provider) || (attempt ?? 1)<1 || skills.some(s=>!s)) throw new Error('Uso: worker inválido');
      result=await call('/tasks/'+id+'/worker',{provider,role,skills,...(attempt===undefined ? {} : {attempt})});
    }
    if (action==='send') {
      if ((values.file===undefined)===(values.text===undefined)) throw new Error('Uso: elige --file o --text');
      const text=required(values.file===undefined ? values.text : readFileSync(values.file,'utf8'),'texto');
      result=await call('/runs/'+id+'/message',{text,...message,...(values['idempotency-key']===undefined ? {} : {idempotencyKey:required(values['idempotency-key'],'clave')})});
    }
    if (action==='stop') result=await call('/runs/'+id+'/stop',{});
  }
  if (group==='run') result=await call('/runs/'+id+'/'+action+(action==='output' ? '?since='+integer(values.since ?? '0') : ''));
  if (group==='decision') {
    if (action==='open') {
      const data=JSON.parse(readFileSync(required(values.file,'--file'),'utf8'));
      if (!data || typeof data!=='object' || Array.isArray(data)) throw new Error('Uso: JSON de Decisión inválido');
      result=await call('/decisions',{...data,taskId:rawId,...message});
    }
    if (action==='list') {
      if (values.state!==undefined && !['open','resolved','stale'].includes(values.state)) throw new Error('Uso: estado inválido');
      result=await call('/decisions'+(values.state===undefined ? '' : '?state='+values.state));
    }
    if (action==='resolve') result=await call('/decisions/'+id+'/resolve',{
      optionId:required(values.option,'--option'),by:required(values.by,'--by')});
  }
  console.log(JSON.stringify(result));return true;
}
