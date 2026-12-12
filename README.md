# claude-config

Configuración estándar de Claude Code para usar la misma en todos los equipos.

## Contenido

| Carpeta | Qué es |
|---|---|
| `plugins/commit-guard` | Hook que valida los `git commit` con un formato estricto (ver más abajo) y sin imponer identidad; bloquea `Co-authored-by`, atribuciones a IA en inglés o español, `--no-verify` y cambios de autor. Deja gestionar el historial: `--amend`, `rebase`, `reset`, push forzado, borrar ramas remotas y `filter-repo` |
| `plugins/credentials-guard` | Hook que bloquea leer, imprimir o copiar credenciales: archivos `.env` (salvo `.env.example` y similares), llaves SSH, `~/.aws/credentials`, `~/.npmrc`, `~/.netrc`, `~/.pgpass`, tokens de GitHub, Llavero de macOS, administradores de credenciales, volcado de variables de entorno e impresión de variables con secretos. Usar una variable sin imprimirla (`psql "$DATABASE_URL"`) está permitido. Además oculta las credenciales que aparezcan en la salida de Bash |
| `plugins/no-comments-guard` | Hook que rechaza cambios que agregan comentarios al código: `Write`, `Edit`, `NotebookEdit`, archivos escritos con Bash (heredoc, `echo >`, `sed -i`, `cp`) y lo que deje Gemini vía `agy`. Si no puede revisar un cambio, lo bloquea |
| `plugins/subagent-guard` | Hook que impide a los subagentes hacer commits, push, cambios de historial o de ramas, instalaciones, despliegues, publicaciones, `sudo` y `rm -rf`. La sesión principal no tiene esa restricción |
| `plugins/db-guard` | Hook opcional por proyecto que bloquea comandos, migraciones, scripts en línea y herramientas MCP que pueden modificar una base de datos (MongoDB, SQL, Redis); deja pasar las lecturas. No lo instala el instalador; ver más abajo |
| `plugins/obsidian-guard` | Hook opcional para bóvedas de Obsidian: los agentes y subagentes solo entran a las carpetas que lista el `AGENTS.md` de la bóveda, y nunca al diario. No lo instala el instalador; ver más abajo |
| `plugins/agentes` | Suite principal: `gemini-dev`, `gemini-docs`, `gemini-qa` (delegan en Gemini vía `agy`) y `claude-dev` como dev de respaldo. Fuera de la suite, de reserva: `reserva-claude-docs` y `reserva-claude-qa` |
| `settings/` | `settings.json` base, `CLAUDE.md` global, la status line y `agy/gemini-settings.json` (permisos de Gemini para los agentes `gemini-*`) |
| `.claude-plugin/marketplace.json` | Hace del repositorio un marketplace de plugins llamado `claude-config` |

Los plugins de hooks siguen la nomenclatura `<termino>-guard`. Los agentes de un plugin quedan con el prefijo del plugin: `agentes:claude-dev`.

Además de los plugins propios, el instalador instala `postman` y `frontend-design` del marketplace oficial, y `swift-lsp` solo en macOS. `db-guard` y `obsidian-guard` son opcionales y se instalan por proyecto.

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

## Formato de los commits

`commit-guard` exige este formato y rechaza el commit con el motivo si no se cumple:

```text
<tipo>(<alcance opcional>): <descripción>

<cuerpo opcional>
```

- Tipos: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `style`, `revert`. Tipo y alcance en minúsculas; `!` antes de los dos puntos marca un cambio incompatible.
- Descripción concreta (al menos dos palabras y no genérica, como «cambios varios» o «corrige errores»), en imperativo o presente («agrega», «corrige», «add», «fix»; no «agregado», «added» ni «adds»), en minúscula salvo siglas, sin comillas ni punto final.
- Título de máximo 72 caracteres y sin emojis; cuerpo separado por una línea en blanco, con líneas de máximo 100 caracteres (salvo URLs).
- Sin `Co-authored-by` ni atribuciones a Claude, Anthropic u otra IA.

Ejemplo: `feat: show MCP Apps of tools called from Code Mode`. Los commits que reutilizan un mensaje (`--no-edit`, `-C`, `--fixup`, `--squash`) solo se revisan por atribuciones.

## Activar db-guard en un proyecto

`db-guard` no se activa de forma global: el instalador lo deja deshabilitado a nivel de usuario. Para usarlo en un proyecto, desde su carpeta:

```bash
cd <proyecto> && claude plugin install db-guard@claude-config --scope project
```

En ese proyecto bloquea las escrituras con mongosh, clientes SQL y redis-cli, las importaciones y restauraciones, las migraciones y seeds (Prisma, Django, Alembic, Knex, Sequelize, TypeORM, EF Core, Rails, Flyway, Liquibase, Drizzle, Supabase y los scripts `npm run migrate`/`seed`), los scripts en línea que escriben con un driver y las herramientas MCP de bases de datos que escriben. Si quieres que Claude tampoco proponga cambios en la base, agrega la regla al `CLAUDE.md` del proyecto.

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

La guardia revisa a la sesión principal y a los subagentes por igual, en `Read`, `Write`, `Edit`, `Glob`, `Grep`, Bash, PowerShell, `Monitor` y las herramientas MCP. Además, dentro de la bóveda:

- deja trabajar a Gemini (`agy`) con la bóveda solo si se lanza con `-p`, `--sandbox`, `--mode accept-edits` (o `plan`) y `--settings ~/.claude/agy/obsidian-guard.json`. La guardia genera ese archivo antes de cada lanzamiento: copia las reglas de `gemini-settings.json` y agrega `read_file` y `write_file` negados para cada carpeta privada, el diario y los archivos privados de `.obsidian`, y `write_file` negado para `AGENTS.md` y `CLAUDE.md`. El sandbox de agy aplica esas reglas también a los comandos de su terminal;
- bloquea los demás agentes externos (`gemini`, `codex`, `aider`, `claude -p` y otros), porque no pasan por la guardia;
- bloquea los subagentes aislados (`worktree` o remoto) y `EnterWorktree`;
- bloquea los comandos de git que muestran contenido de todo el repositorio (`git diff`, `git show`, `git log -p`, `git grep`…) salvo que se limiten a carpetas permitidas con `-- <carpeta>` o usen `--stat`/`--name-only`;
- si no puede revisar una acción, la bloquea.

## Actualizar

Trae la versión nueva de la carpeta (`git pull` o copia) y ejecuta de nuevo el instalador. Cambia las instrucciones en `settings/CLAUDE.md`, no en `~/.claude/CLAUDE.md`: el instalador lo sobrescribe.

## Agregar un plugin

1. Crea la carpeta en `plugins/<nombre>` con su `.claude-plugin/plugin.json`.
2. Agrégalo a `.claude-plugin/marketplace.json` y a `enabledPlugins` en `settings/settings.json`. Si es opcional por proyecto, déjalo en `false` en `enabledPlugins` y agrégalo a `opcionales` en `instalar.sh` e `instalar.ps1`.
3. Valídalo con `claude plugin validate plugins/<nombre>` y, si tiene tests, `claude plugin test plugins/<nombre>`.
