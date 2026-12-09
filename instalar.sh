#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")" && pwd)"
claude_dir="$HOME/.claude"
destino="$claude_dir/settings.json"
base="$repo/settings/settings.json"

for cmd in claude jq node; do
  command -v "$cmd" >/dev/null || { echo "No se encontró $cmd. Instálalo antes de ejecutar este script." >&2; exit 1; }
done
mkdir -p "$claude_dir/agy"

copiar_con_respaldo() {
  local origen="$1" destino="$2"
  if [ -f "$destino" ] && ! cmp -s "$origen" "$destino"; then
    cp "$destino" "$destino.bak"
    echo "Respaldado $destino en $destino.bak"
  fi
  cp "$origen" "$destino"
}

if [ -f "$destino" ]; then
  cp "$destino" "$destino.bak"
  fusion="$(jq -s '.[0] * .[1]' "$destino" "$base")"
  printf '%s\n' "$fusion" > "$destino"
else
  cp "$base" "$destino"
  chmod 600 "$destino"
fi
echo "Configuración fusionada en $destino"

cp "$repo/settings/statusline-usage.mjs" "$claude_dir/"
copiar_con_respaldo "$repo/settings/CLAUDE.md" "$claude_dir/CLAUDE.md"
copiar_con_respaldo "$repo/settings/agy/gemini-settings.json" "$claude_dir/agy/gemini-settings.json"
echo 'Status line, CLAUDE.md y configuración de agy copiados.'

marketplaces="$(claude plugin marketplace list 2>/dev/null || true)"
if grep -q 'claude-config' <<<"$marketplaces"; then
  claude plugin marketplace update claude-config
else
  claude plugin marketplace add "$repo"
fi
grep -q 'claude-plugins-official' <<<"$marketplaces" || claude plugin marketplace add anthropics/claude-plugins-official

plugins=()
opcionales=' obsidian-guard db-guard '
while IFS= read -r nombre; do
  [[ "$opcionales" == *" $nombre "* ]] || plugins+=("$nombre@claude-config")
done < <(jq -r '.plugins[].name' "$repo/.claude-plugin/marketplace.json")
plugins+=(postman@claude-plugins-official frontend-design@claude-plugins-official)
[ "$(uname -s)" = Darwin ] && plugins+=(swift-lsp@claude-plugins-official)

for plugin in "${plugins[@]}"; do
  claude plugin install "$plugin" --scope user
done
echo "Listo. Abre una sesión nueva de Claude Code para cargar: ${plugins[*]}"
