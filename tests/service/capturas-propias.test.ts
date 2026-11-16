import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeDir } from '../remove-dir.ts';

// Máquina y reglas: las funciones puras de ventana_propia.ps1 (rutas y elección de ventana), sin Unreal ni ventanas reales
const repo = join(import.meta.dirname, '..', '..');
const ayudas = join(repo, 'skills', 'ue-oficio', 'scripts', 'ventana_propia.ps1');
const windows = process.platform === 'win32';
const ps = (codigo: string) => {
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    `$ErrorActionPreference='Stop'; . '${ayudas}'; ${codigo}`], {encoding: 'utf8', windowsHide: true, timeout: 60_000});
  return {ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim()};
};

test('capturas: la carpeta es docs/capturas/<id-tarea>; sin tarea, docs/capturas/demo; un id con ruta no vale', {skip: !windows}, () => {
  assert.equal(ps("Get-CarpetaCapturas 'C:\\J' 'R12-hud'").out, 'C:\\J\\docs\\capturas\\R12-hud');
  assert.equal(ps("Get-CarpetaCapturas 'C:\\J' ''").out, 'C:\\J\\docs\\capturas\\demo');
  assert.equal(ps("Get-CarpetaCapturas 'C:\\J' '..\\otra'").ok, false);
  assert.equal(ps("Get-CarpetaCapturas 'C:\\J' '..'").ok, false);
});

test('capturas: limpiar la carpeta propia no toca las de otras tareas ni nada fuera de docs/capturas/<tarea>', {skip: !windows}, () => {
  const raiz = mkdtempSync(join(tmpdir(), 'nomos-capturas-'));
  try {
    const capturas = join(raiz, 'docs', 'capturas');
    for (const [dir, file] of [['T1', 'a.png'], ['T1', 'a.json'], ['T1', 'notas.md'], ['T2', 'b.png'], ['', 'c.png']]) {
      mkdirSync(join(capturas, dir), {recursive: true}); writeFileSync(join(capturas, dir, file), 'x');
    }
    assert.ok(ps(`Clear-CapturasPropias '${join(capturas, 'T1')}' '${raiz}'`).ok);
    assert.ok(!existsSync(join(capturas, 'T1', 'a.png')) && !existsSync(join(capturas, 'T1', 'a.json')));
    assert.ok(existsSync(join(capturas, 'T1', 'notas.md')), 'solo .png y .json');
    assert.ok(existsSync(join(capturas, 'T2', 'b.png')) && existsSync(join(capturas, 'c.png')), 'las de otros quedan');
    const raizCapturas = ps(`Clear-CapturasPropias '${capturas}' '${raiz}'`);
    assert.equal(raizCapturas.ok, false); assert.match(raizCapturas.err, /No se borra nada fuera de docs\/capturas\/<tarea>/);
    assert.equal(ps(`Clear-CapturasPropias '${join(raiz, 'docs')}' '${raiz}'`).ok, false);
    assert.equal(ps(`Clear-CapturasPropias '${join(raiz, 'docs', 'capturas-otra')}' '${raiz}'`).ok, false, 'un prefijo no es la carpeta');
    assert.ok(existsSync(join(capturas, 'c.png')));
  } finally { removeDir(raiz); }
});

test('capturas: la ventana se elige por el pid lanzado y sus hijos, no por el título', {skip: !windows}, () => {
  // dos juegos con el mismo título: el lanzador 10 abre el Shipping 11; el 20 es el juego de otra copia
  const procesos = "@([pscustomobject]@{Id=10;ParentId=1;Ventana=0;Titulo=''}, [pscustomobject]@{Id=20;ParentId=1;Ventana=777;Titulo='Juego'},"
    + " [pscustomobject]@{Id=11;ParentId=10;Ventana=555;Titulo='Juego'}, [pscustomobject]@{Id=12;ParentId=11;Ventana=0;Titulo=''})";
  assert.equal(ps(`(Select-VentanaPropia 10 ${procesos}).Id`).out, '11');
  assert.equal(ps(`(Select-VentanaPropia 20 ${procesos}).Id`).out, '20');
  assert.equal(ps(`(Get-ArbolDeProcesos 10 ${procesos}) -join ','`).out, '10,11,12');
  assert.equal(ps(`$null -eq (Select-VentanaPropia 99 ${procesos})`).out, 'True');
});

test('capturas: ningún script copia la pantalla para el juego ni vacía docs/capturas', () => {
  const empaquetado = readFileSync(join(repo, 'skills', 'ue-oficio', 'scripts', 'captura_empaquetado.ps1'), 'utf8');
  const demo = readFileSync(join(repo, 'plantillas', 'semilla', 'Scripts', 'capturar.ps1'), 'utf8');
  for (const s of [empaquetado, demo]) assert.doesNotMatch(s, /CopyFromScreen/);
  assert.match(empaquetado, /Select-VentanaPropia \$lanzado\.Id/);
  assert.match(empaquetado, /Save-VentanaImpresa/);
  assert.doesNotMatch(demo, /Remove-Item \(Join-Path \$salida/);
  assert.match(demo, /Get-CarpetaCapturas \$raiz \$Tarea/);
  assert.match(demo, /-abslog=/);
  assert.match(demo, /bThrottleCPUWhenNotForeground=False/);
});
