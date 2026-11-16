import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../service/src/db.ts';
import { createTask } from '../../service/src/repo/tasks.ts';
import { startRun } from '../../service/src/repo/runs.ts';
import { renderBrief } from '../../service/src/brief.ts';
test('brief entrega criterios numerados, límites, rol y contexto sin evaluar la especificación',()=>{
  const db=openDb(':memory:');
  try {
    const task=createTask(db,{title:'Título',area:'qa',spec:'$(touch owned)',acceptance:['A','B'],scope:['Docs']});
    const run=startRun(db,{taskId:task.id,role:'programmer',provider:'codex',skills:['tdd']});
    const brief=renderBrief(task,run,{projectContext:'UE 5.6'});
    for (const pattern of [/Título/,/\$\(touch owned\)/,/1\. A\n2\. B/,/Docs/,/TDD/,/push/,/NOMOS_DONE/,/NOMOS_ASK/,/programmer/,/tdd/,/UE 5.6/]) assert.match(brief,pattern);
  } finally {db.close();}
});
test('hito 22: el brief da la orden de turno de Unreal (--wait y --release) solo si el servicio la pasa',()=>{
  const db=openDb(':memory:');
  try {
    const task=createTask(db,{title:'J2.2',area:'escenarios',spec:'x',acceptance:['A'],scope:['Docs']});
    const run=startRun(db,{taskId:task.id,role:'implementacion',provider:'claude'});
    const brief=renderBrief(task,run,{turn:'node "cli.ts" worker turn '+task.id+' --data ".nomos"'});
    assert.match(brief,new RegExp(`worker turn ${task.id} --data "\.nomos" --wait`));
    assert.match(brief,/--release/);
    assert.ok(brief.includes(`\`node "cli.ts" ue py --tarea ${task.id} --data ".nomos" <script.py> [--env K=V]\``), 'x10: el Python del editor va al editor caliente');
    assert.ok(brief.includes(`\`node "cli.ts" ue test --tarea ${task.id} --data ".nomos" <filtro>\``), 'los tests de automatización también');
    assert.match(brief, /lo suelta al acabar/, 'acelera: el turno es por orden');
    assert.ok(brief.includes(`ue receta --tarea ${task.id} --data ".nomos" <receta.json>`), 'acelera: recetas en vez de scripts');
    assert.doesNotMatch(renderBrief(task,run),/worker turn/);
  } finally {db.close();}
});
test('modo rápido: el brief lo explica, los valores por defecto cambian y lo explícito manda',async()=>{
  const {heavyMax,minFreeRamGb,heavyRequiresNoEditor,limits}=await import('../../service/src/config.ts');
  const db=openDb(':memory:');
  try {
    const task=createTask(db,{title:'T',area:'qa',spec:'x',acceptance:['A'],scope:['Docs']});
    const run=startRun(db,{taskId:task.id,role:'implementacion',provider:'claude'});
    assert.match(renderBrief(task,run,{rapido:true}),/Modo rápido/);
    assert.doesNotMatch(renderBrief(task,run),/Modo rápido/);
  } finally {db.close();}
  assert.deepEqual([heavyMax({rapido:true}),minFreeRamGb({rapido:true}),heavyRequiresNoEditor({rapido:true}),limits({rapido:true}).corrections],[2,1.5,false,1]);
  assert.deepEqual([heavyMax({}),minFreeRamGb({}),heavyRequiresNoEditor({}),limits({}).corrections],[1,6,true,3]);
  assert.equal(heavyMax({rapido:true,scheduler:{heavy:{maxConcurrent:3}}}),3);
});
test('ue59: con el motor 5.9 el brief manda leer el mapa de features y pide NOMOS_UE59; con 5.8 o sin versión, no',()=>{
  const db=openDb(':memory:');
  try {
    const task=createTask(db,{title:'Vidrio',area:'assets',spec:'x',acceptance:['A'],scope:['Content']});
    const run=startRun(db,{taskId:task.id,role:'implementacion',provider:'claude',skills:['ue-oficio']});
    const brief=renderBrief(task,run,{engine:'5.9.0',projectContext:'Juego de metras'});
    assert.match(brief,/Unreal 5\.9/);
    assert.match(brief,/ue-oficio\/references\/ue59-juego\.md/);
    assert.match(brief,/NOMOS_UE59/);
    assert.match(brief,/Juego de metras/,'el contexto del proyecto se mantiene');
    for (const engine of ['5.8.3',undefined]) assert.doesNotMatch(renderBrief(task,run,{engine}),/NOMOS_UE59/);
  } finally {db.close();}
});
test('jam: el brief de quien implementa trae el camino corto y las dos reglas de entrega; el del revisor, no',()=>{
  const db=openDb(':memory:');
  try {
    const task=createTask(db,{title:'Brasa',area:'gameplay',spec:'x',acceptance:['A'],scope:['Source']});
    const brief=renderBrief(task,startRun(db,{taskId:task.id,role:'implementacion',provider:'claude'}));
    assert.match(brief,/## Camino corto[\s\S]*\| Poner cosas en el nivel \|[\s\S]*## Contexto del proyecto/);
    assert.match(brief,/Antes de `NOMOS_DONE`: `git status --short` vacío y `revisar_acabado\.py` sin fallos/);
    assert.match(brief,/docs\/aprendido\.md/);
    for(const role of ['revisor','qa','director']) assert.doesNotMatch(renderBrief(task,startRun(db,{taskId:task.id,role,provider:'claude'})),/Camino corto/);
  } finally {db.close();}
});

test('jam: lo aprendido en el juego (docs/aprendido.md del worktree) entra en el contexto del brief, solo las 30 últimas líneas',async()=>{
  const {mkdirSync,mkdtempSync,writeFileSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const {briefContext}=await import('../../service/src/handlers/worker-start.ts'),{removeDir}=await import('../remove-dir.ts');
  const project=mkdtempSync(join(tmpdir(),'nomos-aprendido-')),tree=join(project,'arbol');
  try {
    mkdirSync(join(tree,'docs'),{recursive:true});
    assert.doesNotMatch(briefContext(project,tree,'gameplay'),/Aprendido/,'sin archivo no hay encabezado');
    writeFileSync(join(tree,'docs','aprendido.md'),Array.from({length:50},(_,i)=>`- línea ${i+1}`).join('\n')+'\n');
    const context=briefContext(project,tree,'gameplay');
    assert.match(context,/## Aprendido en este juego/);
    for (let i=21;i<=50;i++) assert.match(context,new RegExp(`- línea ${i}\n`));
    for (let i=1;i<=20;i++) assert.doesNotMatch(context,new RegExp(`- línea ${i}\n`));
  } finally {removeDir(project);}
});

test('jam vista: el worker mira tres capturas del modo demo; el revisor recibe sus rutas y rechaza si no se lee',async()=>{
  const {mkdirSync,mkdtempSync,writeFileSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const {capturasBrief}=await import('../../service/src/brief.ts'),{removeDir}=await import('../remove-dir.ts');
  const db=openDb(':memory:'),tree=mkdtempSync(join(tmpdir(),'nomos-capturas-'));
  try {
    const task=createTask(db,{title:'Brasa',area:'gameplay',spec:'x',acceptance:['A'],scope:['Source']});
    const brief=renderBrief(task,startRun(db,{taskId:task.id,role:'implementacion',provider:'claude'}));
    assert.match(brief,/## Mira lo que hiciste[\s\S]*capturar\.ps1 -Demo[\s\S]*VISTO:/);
    assert.equal(capturasBrief(tree),'','sin capturas no hay sección');
    mkdirSync(join(tree,'docs','capturas'),{recursive:true});
    for(const n of ['inicio','mitad','final']) writeFileSync(join(tree,'docs','capturas',`${n}.png`),'');
    const review=capturasBrief(tree);
    for(const n of ['inicio','mitad','final']) assert.ok(review.includes(join(tree,'docs','capturas',`${n}.png`)),n);
    assert.match(review,/Rechaza si no se lee/);
    // máquina y reglas: capturar.ps1 -Demo -Tarea <id> las deja en docs/capturas/<id>/, y esas mandan
    mkdirSync(join(tree,'docs','capturas',task.id),{recursive:true});
    for(const n of ['inicio','mitad','final']) writeFileSync(join(tree,'docs','capturas',task.id,`${n}.png`),'');
    const propias=capturasBrief(tree,task.id);
    for(const n of ['inicio','mitad','final']) assert.ok(propias.includes(join(tree,'docs','capturas',task.id,`${n}.png`)),n);
    assert.ok(!propias.includes(join(tree,'docs','capturas','inicio.png')));
    assert.match(brief,new RegExp(`capturar\.ps1 -Demo -Tarea ${task.id}`),'el worker sabe en qué carpeta');
  } finally {db.close();removeDir(tree);}
});
test('2026-11-11: el brief trae el arsenal visual con solo lo disponible en la máquina, el plan de arte y las capturas de detalle',()=>{
  const db=openDb(':memory:');
  try {
    const task=createTask(db,{title:'Trompo',area:'gameplay',spec:'x',acceptance:['A'],scope:['Source/']});
    const run=startRun(db,{taskId:task.id,role:'implementacion',provider:'claude'});
    const sin=renderBrief(task,run,{capacidades:['unreal']}),con=renderBrief(task,run,{capacidades:['unreal','meshy','fab_plugin']});
    assert.match(sin,/## Arsenal visual/);
    assert.match(sin,/Malla procedural con normales suaves/);
    assert.match(sin,/Geometry Script/);
    assert.doesNotMatch(sin,/Meshy|nomos asset download/,'sin cuentas de Meshy ni Fab no se ofrecen');
    assert.match(con,/\*\*Meshy\*\*/); assert.match(con,/nomos asset download/);
    assert.doesNotMatch(con,/\{\w+\}/,'sin las etiquetas de capacidad');
    assert.match(sin,/Plan de arte/); assert.match(sin,/detalle-\*\.png/);
    const revisor=startRun(db,{taskId:task.id,role:'revisor',provider:'claude'});
    assert.doesNotMatch(renderBrief(task,revisor,{capacidades:['unreal']}),/## Arsenal visual/);
  } finally {db.close();}
});
