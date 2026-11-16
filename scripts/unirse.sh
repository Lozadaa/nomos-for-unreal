#!/usr/bin/env bash
# Alta en el equipo de Nomos (Mac y Linux; en Windows, unirse.ps1). Se ejecuta desde el clon del juego:
#   ./Tools/Nomos/scripts/unirse.sh --nombre 'Ana' --frente 'UI'
# Comprueba lo necesario, acepta la invitación al repo, trae Git LFS, se une al equipo con tu usuario de GitHub, enciende
# la sincronización con GitHub y arranca Nomos. No instala nada: si falta algo, dice qué y para. Repetirlo no pisa nada.
set -u

uso() { echo "Uso: unirse.sh --nombre NOMBRE --frente FRENTE" >&2; exit 2; }
nombre=""; frente=""
while [ $# -gt 0 ]; do
  case "$1" in
    --nombre) [ $# -ge 2 ] || uso; nombre="$2"; shift 2 ;;
    --frente) [ $# -ge 2 ] || uso; frente="$2"; shift 2 ;;
    *) uso ;;
  esac
done
[ -n "$nombre" ] && [ -n "$frente" ] || uso

script="${0//\\//}"; aqui="${script%/*}"; [ "$aqui" = "$script" ] && aqui="."
raiz="$(cd "$aqui/../../.." && pwd)" || exit 1
cd "$raiz" || exit 1
nomos() { "$raiz/nomos.sh" "$@"; }

falta=()
if ! command -v git >/dev/null 2>&1; then falta+=("instala Git: https://git-scm.com/downloads")
elif ! git lfs version >/dev/null 2>&1; then falta+=("instala Git LFS: https://git-lfs.com (y después: git lfs install)"); fi
node_ok=0
if command -v node >/dev/null 2>&1; then
  version="$(node --version 2>/dev/null)"; mayor="${version#v}"; mayor="${mayor%%.*}"
  case "$mayor" in ''|*[!0-9]*) mayor=0 ;; esac
  if [ "$mayor" -ge 25 ]; then node_ok=1; else falta+=("instala Node 25 o más reciente (tienes ${version:-uno sin versión}): https://nodejs.org"); fi
else falta+=("instala Node 25 o más reciente: https://nodejs.org"); fi
if ! command -v gh >/dev/null 2>&1; then falta+=("instala GitHub CLI: https://cli.github.com (y después: gh auth login)")
elif ! gh auth status >/dev/null 2>&1; then falta+=("inicia sesión en GitHub: gh auth login"); fi
# lo demás (Claude Code, Unreal) lo dice `nomos doctor`; necesita Node
if [ "$node_ok" = 1 ]; then
  seccion=0
  while IFS= read -r linea; do
    case "$linea" in Necesario*) seccion=1; continue ;; "") seccion=0; continue ;; esac
    [ "$seccion" = 1 ] || continue
    case "$linea" in
      *ausente*) case "$linea" in
        "Claude Code"*) falta+=("instala Claude Code: https://claude.com/claude-code") ;;
        Unreal*) falta+=("instala el Unreal Engine que pide el juego (Epic Games Launcher): https://www.unrealengine.com/download") ;;
        Git*|Node*) ;;
        *) falta+=("falta ${linea%%  *}: mira nomos doctor") ;;
      esac ;;
    esac
  done <<< "$(nomos doctor --data .nomos 2>&1)"
fi
if [ "${#falta[@]}" -gt 0 ]; then
  echo "Falta lo necesario para unirte:"
  for f in "${falta[@]}"; do echo "  - $f"; done
  echo "Cuando lo tengas, vuelve a ejecutar este mismo script."
  exit 1
fi

usuario="$(gh api user --jq .login)" || { echo "No pude leer tu usuario de GitHub (gh api user)"; exit 1; }
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)" || { echo "Este clon no apunta a un repo de GitHub"; exit 1; }
# la invitación pendiente a este repo, si la hay
while IFS="$(printf '\t')" read -r id nombre_repo; do
  [ -n "$id" ] && [ "$nombre_repo" = "$repo" ] || continue
  gh api -X PATCH "user/repository_invitations/$id" >/dev/null && echo "Invitación a $repo aceptada"
done <<< "$(gh api user/repository_invitations --jq '.[] | [.id, .repository.full_name] | @tsv' 2>/dev/null)"
git lfs pull || echo "Aviso: git lfs pull falló; reinténtalo luego con: git lfs pull"

# si ya estabas en el equipo, se conservan tu nombre y tu frente
leer() { node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{let j={};try{j=JSON.parse(s)}catch{}
  const k=process.argv[1];if(k==="otros")console.log((j.peers||[]).map(p=>p.name+" ("+p.frente+")").join(", "));else console.log((j.me||{})[k]||"")})' "$1"; }
estado="$(nomos team status --data .nomos 2>/dev/null)"
antes_nombre="$(printf '%s' "$estado" | leer name)"; antes_frente="$(printf '%s' "$estado" | leer frente)"
if [ -n "$antes_nombre" ] && [ -n "$antes_frente" ]; then
  nombre="$antes_nombre"; frente="$antes_frente"
  echo "Ya estabas en el equipo como $nombre ($frente); lo dejo así."
fi
nomos team init --name "$nombre" --frente "$frente" --github "$usuario" --data .nomos >/dev/null || exit 1
nomos team github on --data .nomos >/dev/null || exit 1
arranque="$(nomos start --data .nomos)" || { echo "$arranque"; exit 1; }
url=""
while IFS= read -r linea; do case "$linea" in "URL "*) url="${linea#URL }"; break ;; esac; done <<< "$arranque"
otros="$(nomos team status --data .nomos 2>/dev/null | leer otros)"

echo "En el equipo contigo: ${otros:-nadie más todavía}"
echo "Panel: $url"
echo "Ya puedes pedir tu primera tarea"
