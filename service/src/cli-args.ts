import { parseArgs, type ParseArgsConfig } from 'node:util';

/**
 * `parseArgs` de Node, pero una opción desconocida o sin valor da el uso de la orden en español en vez del error en
 * inglés de Node («Unknown option '--x'…»).
 */
export function opciones<T extends ParseArgsConfig>(config: T, uso: string): ReturnType<typeof parseArgs<T>> {
  try { return parseArgs(config); }
  catch (error) {
    const code = (error as {code?: string}).code ?? '';
    if (!code.startsWith('ERR_PARSE_ARGS')) throw error;
    const opcion = /'(-[^']*)'/.exec((error as Error).message)?.[1];
    const motivo = code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? `No conozco la opción ${opcion ?? ''}`.trim()
      : code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' ? `La opción ${opcion ?? ''} necesita un valor`.replace('  ', ' ')
      : 'Sobra un argumento';
    throw new Error(`${motivo}.\n${uso}`);
  }
}
