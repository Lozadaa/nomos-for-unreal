import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = join(import.meta.dirname, '..')
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(n) ? [p] : []
  })
const prohibido = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|oklch\(|box-shadow\s*:/

describe('tokens', () => {
  it('ningún archivo de panel/src salvo theme.css lleva colores o sombras a mano', () => {
    const malos = files(src)
      .filter((f) => !f.endsWith('theme.css') && !f.endsWith('theme.test.ts'))
      // única sombra del panel: el brillo de «Jugar» (hito 14, petición literal del usuario), solo en play.css y con tokens
      .filter((f) => prohibido.test(readFileSync(f, 'utf8').replace(f.endsWith('play.css') ? /box-shadow:[^;]*;/g : /$^/, '')))
    expect(malos).toEqual([])
  })
  it('play.css solo estiliza .k-play', () => {
    const css = readFileSync(join(src, 'styles/play.css'), 'utf8')
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '').match(/^[^\s@}{][^{]*\{/gm)!.every((rule) => rule.includes('.k-play'))).toBe(true)
  })
  it('theme.css lleva los tokens de la maqueta aprobada (negro real y claro completo) y mapea shadcn a ellos', () => {
    const css = readFileSync(join(src, 'styles/theme.css'), 'utf8')
    for (const l of ['color-scheme: light;', 'color-scheme: dark;', '.dark {',
      '--bg: #0a0a0a; --s1: #111111; --s2: #171717; --s3: #212121; --line: #242424; --line2: #333333;',
      '--attn: #f5a524; --run: #5aa2ff; --rev: #a78bfa; --ok: #3ecf8e; --bad: #ff6166;',
      '--bg: #fafafa; --s1: #ffffff; --s2: #f5f5f5; --s3: #ebebeb; --line: #e6e6e6; --line2: #d4d4d4;',
      '--attn: #b45f06; --run: #0b63ce; --rev: #6d4fd6; --ok: #12805c; --bad: #c62828;',
      '--r1: 6px; --r2: 10px; --r3: 14px; --side: 228px;', '"Geist Variable"', '"Geist Mono Variable"',
      '--background: var(--vbg-surface-primary);', '--card: var(--vbg-surface-secondary);',
      '--foreground: var(--vbg-text-primary);', '--muted-foreground: var(--vbg-text-secondary);', '--border: var(--vbg-border-default);',
      '--ring: var(--vbg-focus);', '--radius: var(--vbg-radius);', '--k-font-mono:']) expect(css).toContain(l)
    // la acción principal es clara sobre oscuro: primary = texto, no un color de marca
    expect(css).toContain('--vbg-color-primary: var(--fg);')
    // sin mayúsculas sostenidas en títulos ni rótulos
    expect(css).not.toMatch(/text-transform:\s*uppercase/)
  })
})

describe('ancho (hito 10)', () => {
  it('el contenido ocupa todo el ancho y solo el texto corrido tiene máximo', () => {
    const css = readFileSync(join(src, 'styles/theme.css'), 'utf8')
    expect(css).toContain('--k-content: 100%;')
    expect(css).toContain('--k-prose: 72ch;')
    const layout = readFileSync(join(src, 'shell/Layout.tsx'), 'utf8')
    expect(layout).toMatch(/<main[^>]*px-4[^>]*sm:px-6/)
    for (const view of ['Chat', 'Decisiones', 'Estilo']) expect(readFileSync(join(src, `views/${view}.tsx`), 'utf8')).toContain('--k-prose')
  })
})
