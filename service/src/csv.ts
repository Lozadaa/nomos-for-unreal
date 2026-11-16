/**
 * CSV de los datos del juego (`Objetos.csv`, `Rareza.csv`…): primera línea de cabecera, comas dentro de comillas,
 * comillas dobladas («""») y saltos de línea dentro de comillas; las líneas en blanco no son filas. Sin dependencias.
 */
export function parseCsv(text: string): Record<string, string>[] { return leerCsv(text).filas; }

/**
 * Cabecera y filas (la cabecera sale aunque no haya filas). `cabecera` a mano manda sobre la primera línea. Una línea
 * con el primer campo vacío justo debajo de la cabecera la completa (nombra columnas) y no es un dato. `campos` es el
 * mayor número de campos de una fila: si pasa de la cabecera, las columnas sobrantes no tienen nombre.
 */
export function leerCsv(text: string, cabeceraManual?: string[]): {cabecera: string[]; filas: Record<string, string>[]; campos: number} {
  const filas: string[][] = [];
  let campo = '', fila: string[] = [], comillas = false;
  const src = text.replace(/^﻿/, '');
  const cierraFila = () => { fila.push(campo); campo = ''; if (fila.some(c => c.trim() !== '')) filas.push(fila); fila = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (comillas) {
      if (c === '"' && src[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; cierraFila(); }
    else campo += c;
  }
  if (campo !== '' || fila.length) cierraFila();
  const [cabecera, ...resto] = filas;
  if (!cabecera) return {cabecera: cabeceraManual ?? [], filas: [], campos: 0};
  if (resto[0] && resto[0][0].trim() === '') resto.shift();
  const nombres = (cabeceraManual ?? cabecera).map(h => h.trim());
  return {cabecera: nombres, filas: resto.map(f => Object.fromEntries(nombres.map((h, i) => [h, (f[i] ?? '').trim()]))),
    campos: Math.max(0, ...resto.map(f => f.length))};
}
