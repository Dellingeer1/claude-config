import type { Register } from 'claude-code'

// Clientes de MongoDB que ejecutan código: se bloquean si el comando trae una operación de escritura
const MONGO_SHELL = /\bmongo(?:sh)?(?:\.exe)?\b/i
const MONGO_WRITE =
  /\b(?:insert(?:One|Many)?|update(?:One|Many)?|replaceOne|delete(?:One|Many)?|remove|bulkWrite|findOneAnd(?:Update|Replace|Delete)|findAndModify|drop(?:Database|Indexes|Index|User|Role)?|create(?:Index(?:es)?|Collection|View|User|Role)|renameCollection|grantRolesToUser|revokeRolesFromUser|updateUser|runCommand|adminCommand)\s*\(|["']?\$(?:out|merge)["']?\s*:/
// Un script externo no se puede revisar desde aquí
const SCRIPT_FILE = /\s(?:-f|--file)[=\s]|\s[^\s"'|;&]+\.(?:js|mongodb)\b|<\s*\S/

// Herramientas que siempre escriben
const ALWAYS_WRITE = /\b(?:mongoimport|mongorestore|pg_restore|mysqlimport|sqlldr|redis-server)(?:\.exe)?\b/i
const MONGOFILES_WRITE = /\bmongofiles(?:\.exe)?\b[^\n;&|]*\s(?:put|put_id|delete|delete_id|replace)\b/i
const BCP_IN = /\bbcp(?:\.exe)?\b[^\n;&|]*\s(?:in|format)\s/i

// Clientes SQL: se bloquean con sentencias que modifican datos o estructura
const SQL_CLIENT =
  /\b(?:psql|mysql|mariadb|sqlcmd|osql|isql|sqlplus|sqlite3|duckdb|clickhouse-client|cockroach|Invoke-Sqlcmd)(?:\.exe)?\b/i
const SQL_WRITE =
  /\b(?:insert|update|delete|drop|alter|create|truncate|merge|grant|revoke|upsert|rename|replace\s+into|copy\s+\w+\s+from|vacuum|reindex|comment\s+on)\b/i

const MIGRATIONS: RegExp[] = [
  /\bprisma\s+(?:migrate\s+(?:dev|deploy|reset|resolve)|db\s+(?:push|seed|execute))\b/i,
  /\b(?:manage\.py|django-admin)\s+(?:migrate|flush|loaddata)\b/i,
  /\balembic\s+(?:upgrade|downgrade|stamp)\b/i,
  /\bknex\s+(?:migrate:(?:latest|up|down|rollback|unlock)|seed:run)\b/i,
  /\bsequelize(?:-cli)?\s+db:(?:migrate|seed|drop|create)\b/i,
  /\btypeorm[\w-]*\s+(?:migration:(?:run|revert)|schema:(?:sync|drop)|query)\b/i,
  /\bdotnet\s+ef\s+(?:database\s+(?:update|drop)|migrations\s+remove)\b/i,
  /\b(?:rails|rake)\s+db:(?:migrate|rollback|seed|reset|drop|create|setup|schema:load|prepare|truncate_all)\b/i,
  /\bflyway\b[^\n;&|]*\s(?:migrate|clean|baseline|repair|undo)\b/i,
  /\bliquibase\b[^\n;&|]*\s(?:update|rollback|drop-?all)\b/i,
  /\bmigrate\b[^\n;&|]*\s-database\b[^\n;&|]*\s(?:up|down|drop|force|goto)\b/i,
  /\bgoose\b[^\n;&|]*\s(?:up|up-by-one|up-to|down|down-to|redo|reset)\b/i,
  /\bdiesel\s+(?:migration\s+(?:run|redo|revert)|database\s+(?:reset|setup|drop))\b/i,
  /\bsqlx\s+(?:migrate\s+(?:run|revert)|database\s+(?:create|drop|reset|setup))\b/i,
  /\bmikro-orm\s+(?:migration:(?:up|down|fresh)|schema:(?:update|drop|fresh|create))\b/i,
  /\bdrizzle-kit\s+(?:push|migrate|drop)\b/i,
  /\bsupabase\s+(?:db\s+(?:push|reset)|migration\s+(?:up|repair))\b/i,
  /\batlas\s+(?:schema|migrate)\s+apply\b/i,
  /\bmigrate-mongo\s+(?:up|down)\b/i,
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?[\w:-]*(?:migrat|seed|db:push|db:reset|db:drop|db:setup|schema:sync)[\w:-]*/i,
]

const INLINE_CODE =
  /\b(?:node|bun|deno|tsx|ts-node|python3?|ruby|php|perl)\b[^\n;&|]*?\s(?:-e|-c|-r|-p|--eval|--print|eval)\s|\b(?:node|bun|deno|python3?|ruby|php|perl)\s+-?\s*<</
const DRIVER =
  /\b(?:mongodb|mongoose|MongoClient|pymongo|motor|pg|postgres|psycopg2?|mysql2?|mariadb|sqlite3?|better-sqlite3|sequelize|prisma|PrismaClient|knex|typeorm|drizzle|sqlalchemy|redis|ioredis|neo4j|firebase-admin|firestore|dynamodb|DynamoDB|supabase)\b/
const ORM_WRITE =
  /\.(?:create|createMany|update|updateMany|upsert|delete|deleteMany|save|destroy|bulkCreate|bulkWrite|insert|del|set|hset|flushall|flushdb|executeRaw\w*|\$executeRaw\w*|findByIdAnd(?:Update|Delete|Remove))\s*\(/

const REDIS_CLI = /\bredis-cli(?:\.exe)?\b/i
const REDIS_WRITE =
  /\b(?:set|setex|setnx|mset|msetnx|getset|getdel|del|unlink|expire|pexpire|expireat|persist|rename|renamenx|incr|incrby|incrbyfloat|decr|decrby|append|hset|hmset|hsetnx|hdel|hincrby|lpush|rpush|lpop|rpop|lset|lrem|ltrim|linsert|sadd|srem|spop|smove|zadd|zrem|zincrby|zpopmin|zpopmax|xadd|xdel|xtrim|flushall|flushdb|restore|migrate|move|copy|swapdb|eval|evalsha|fcall|config\s+set|script\s+load|function\s+load)\b/i

// MCP: servidores de bases de datos (no el almacén de páginas de claude-artifacts)
const MCP_DB_SERVER = /mongo|sql|postgres|mysql|maria|redis|supabase|firestore|dynamo|bigquery|sqlite|cosmos|neo4j|database|\bdb\b|_db_|__db/i
const MCP_EXCLUDED = /^mcp__claude-artifacts__/
const MCP_WRITE_TOOL =
  /insert|update|delete|drop|create|alter|truncate|write|upsert|replace|rename|import|restore|migrat|apply|remove|put|set_|_set|exec|execute|run_?sql|run_?command|bulk/i

const deny = (why: string) =>
  `db-guard: comando bloqueado. ${why}\n\n` +
  'Este entorno no puede modificar bases de datos. Si el cambio es necesario, ' +
  'entrega el comando al usuario para que lo ejecute él mismo.'

/** Motivo del bloqueo si el comando puede escribir en una base de datos; undefined si es solo lectura. */
export function checkCommand(command: string): string | undefined {
  if (ALWAYS_WRITE.test(command)) return 'Las herramientas de importación o restauración escriben en la base.'
  if (MONGOFILES_WRITE.test(command)) return 'mongofiles put/delete/replace modifica GridFS.'
  if (BCP_IN.test(command)) return 'bcp in carga datos en una tabla.'
  if (MONGO_SHELL.test(command)) {
    if (MONGO_WRITE.test(command)) return 'El comando de mongosh/mongo contiene una operación de escritura.'
    if (SCRIPT_FILE.test(command)) return 'mongosh/mongo con un script externo no se puede revisar; usa --eval solo con lecturas.'
  }
  if (SQL_CLIENT.test(command)) {
    if (SQL_WRITE.test(command)) return 'El comando SQL contiene una sentencia que modifica datos o estructura.'
    if (/\s(?:-f|--file|-i|-input-file)[=\s]|<\s*\S|@\S+\.sql\b/i.test(command))
      return 'Un cliente SQL con un archivo de entrada no se puede revisar; usa solo SELECT en línea.'
  }
  if (REDIS_CLI.test(command) && REDIS_WRITE.test(command.slice(command.search(REDIS_CLI))))
    return 'El comando de redis-cli contiene una operación de escritura.'
  if (MIGRATIONS.some(m => m.test(command))) return 'Las migraciones y los seeds modifican la estructura o los datos de la base.'
  if (INLINE_CODE.test(command) && DRIVER.test(command) && (MONGO_WRITE.test(command) || SQL_WRITE.test(command) || ORM_WRITE.test(command)))
    return 'Un script en línea con un driver de base de datos hace una escritura.'
  return undefined
}

/** Motivo del bloqueo si una herramienta MCP de base de datos puede escribir. */
export function checkMcp(tool: string, args: unknown): string | undefined {
  if (!tool.startsWith('mcp__') || MCP_EXCLUDED.test(tool)) return undefined
  const [, server = '', name = ''] = tool.split('__')
  if (!MCP_DB_SERVER.test(server) && !MCP_DB_SERVER.test(name)) return undefined
  if (MCP_WRITE_TOOL.test(name)) return `La herramienta MCP ${tool} puede modificar la base de datos.`
  const text = JSON.stringify(args ?? {})
  if (SQL_WRITE.test(text) || MONGO_WRITE.test(text))
    return `La llamada a ${tool} trae una operación de escritura.`
  return undefined
}

export const register: Register = on => {
  on('tool.call', { tool: ['Bash', 'PowerShell', 'Monitor'] }, ($, e, next) => {
    const why = checkCommand(e.command ?? '')
    return why ? { deny: deny(why) } : next(e)
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'db-guard: la validación falló; no se ejecutó el comando.' },
  )

  on('tool.call', ($, e, next) => {
    if (!e.tool.startsWith('mcp__')) return next(e)
    const why = checkMcp(e.tool, e)
    return why ? { deny: deny(why) } : next(e)
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'db-guard: la validación falló; no se ejecutó la herramienta.' },
  )
}
