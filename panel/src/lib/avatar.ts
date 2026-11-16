/** Foto de GitHub del usuario (64 px); sin usuario, null y el panel pone las iniciales. */
export function avatarUrl(github?: string | null): string | null {
  const user = github?.trim()
  return user && /^[a-z\d](?:[a-z\d-]{0,38})$/i.test(user) ? `https://github.com/${user}.png?size=64` : null
}

/** «Richard» → «R»; «Ana María» → «AM». */
export const iniciales = (nombre: string) => nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'
