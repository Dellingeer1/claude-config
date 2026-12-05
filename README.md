# claude-config

Configuración estándar de Claude Code para usar la misma en todos los equipos.

## Contenido

| Carpeta | Qué es |
|---|---|
| `plugins/commit-guard` | Hook que valida los `git commit` sin imponer identidad: título `<tipo>(<alcance opcional>): <descripción>`; bloquea `Co-authored-by`, atribución a IA, `--no-verify`, cambios de autor, push forzado y `filter-branch`/`filter-repo`. Permite corregir commits locales con `--amend` y `rebase` |
| `plugins/db-guard` | Hook que bloquea comandos y herramientas MCP que pueden modificar una base de datos (MongoDB, SQL, Redis); deja pasar las lecturas |
| `plugins/credentials-guard` | Hook que bloquea comandos que leen o muestran credenciales: tokens de GitHub, Llavero de macOS, administradores de credenciales de git, credenciales de Windows y volcado de variables de entorno |
| `plugins/no-comments-guard` | Hook que rechaza ediciones (`Write`, `Edit`, `NotebookEdit`) que agregan comentarios al código |
| `plugins/obsidian-guard` | Hook opcional para bóvedas de Obsidian: los agentes solo entran a las carpetas que lista el `AGENTS.md` de la bóveda, y nunca al diario. No lo instala el instalador; ver más abajo |
| `plugins/agentes` | Agentes `claude-dev`, `claude-docs`, `claude-qa` y sus equivalentes `gemini-dev`, `gemini-docs`, `gemini-qa`, que delegan en Gemini vía `agy` |
| `settings/` | `settings.json` base, `CLAUDE.md` global, la status line y `agy/gemini-settings.json` (permisos de Gemini para los agentes `gemini-*`) |
| `.claude-plugin/marketplace.json` | Hace del repositorio un marketplace de plugins llamado `claude-config` |

Los plugins de hooks siguen la nomenclatura `<termino>-guard`. Los agentes de un plugin quedan con el prefijo del plugin: `agentes:claude-dev`.

Además de los plugins propios, el instalador instala `postman` y `frontend-design` del marketplace oficial, y `swift-lsp` solo en macOS.

## Instalar en un equipo

Copia o clona la carpeta en cualquier ruta y ejecuta el instalador desde ahí.

macOS o Linux (requiere Claude Code, `jq` y Node.js):

```bash
<ruta>/claude-config/instalar.sh
```

Windows (requiere Claude Code, PowerShell 7 y Node.js):

```powershell
pwsh <ruta>\claude-config\instalar.ps1
```

Luego abre una sesión nueva de Claude Code. Si mueves la carpeta, ejecuta de nuevo el instalador: el marketplace queda registrado en la ruta desde donde se instaló.

El instalador fusiona `settings/settings.json` sobre `~/.claude/settings.json`: lo del repositorio gana y las claves propias del equipo (por ejemplo `env`) se conservan. Antes respalda `settings.json` en `settings.json.bak`, y `CLAUDE.md` y `agy/gemini-settings.json` en `.bak` si son distintos.

## Proteger una bóveda de Obsidian

`obsidian-guard` se instala solo en la bóveda que lo necesita, desde su carpeta:

```bash
cd <bóveda> && claude plugin install obsidian-guard@claude-config --scope project
```

La guardia toma como bóveda la primera carpeta con `.obsidian` desde la raíz del proyecto hacia arriba (o la ruta de la opción `boveda`). Los agentes solo pueden entrar a:

- `AGENTS.md` y `CLAUDE.md` de la raíz;
- las carpetas listadas en `AGENTS.md`, con viñetas indentadas justo debajo de una línea que contenga «Estas son las carpetas a las que tienes acceso»:

  ```markdown
  Estas son las carpetas a las que tienes acceso:

    - 10_publico
    - 30_proyectos/abierto
  ```

El diario (opción `diario`, por defecto `50_journal`) es privado siempre, aunque aparezca en la lista. Fuera de una bóveda la guardia no hace nada.

## Actualizar

Trae la versión nueva de la carpeta (`git pull` o copia) y ejecuta de nuevo el instalador. Cambia las instrucciones en `settings/CLAUDE.md`, no en `~/.claude/CLAUDE.md`: el instalador lo sobrescribe.

## Agregar un plugin

1. Crea la carpeta en `plugins/<nombre>` con su `.claude-plugin/plugin.json`.
2. Agrégalo a `.claude-plugin/marketplace.json` y a `enabledPlugins` en `settings/settings.json`.
3. Valídalo con `claude plugin validate plugins/<nombre>` y, si tiene tests, `claude plugin test plugins/<nombre>`.
