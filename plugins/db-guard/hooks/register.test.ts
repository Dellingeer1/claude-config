import { test, expect } from 'claude-code/testing'
import { checkCommand, checkMcp } from './register'

const URI = 'mongodb://172.30.22.95:27017/?tls=true'

test('bloquea escrituras en MongoDB', () => {
  expect(checkCommand(`mongosh "${URI}" --eval "db.expediente.updateMany({}, {$set: {a: 1}})"`)).toMatch(/escritura/)
  expect(checkCommand(`mongosh ${URI} --eval 'db.expediente.createIndex({eliminado: 1})'`)).toMatch(/escritura/)
  expect(checkCommand(`mongosh ${URI} --eval "db.dropDatabase()"`)).toMatch(/escritura/)
  expect(checkCommand(`mongosh ${URI} --eval "db.x.aggregate([{ $out: 'y' }])"`)).toMatch(/escritura/)
  expect(checkCommand(`mongosh ${URI} seed.js`)).toMatch(/script externo/)
  expect(checkCommand(`mongoimport --uri=${URI} --collection=usuario --file=u.json`)).toMatch(/importación/)
  expect(checkCommand(`"C:/Program Files/MongoDB/Tools/100/bin/mongorestore.exe" --uri=${URI} dump/`)).toMatch(/restauración/)
  expect(checkCommand(`mongofiles --uri=${URI} put informe.pdf`)).toMatch(/GridFS/)
})

test('deja pasar lecturas de MongoDB', () => {
  expect(checkCommand(`mongosh ${URI} --eval "db.expediente.find({eliminado: false}).limit(5)"`)).toBe(undefined)
  expect(checkCommand(`mongosh ${URI} --eval "db.expediente.countDocuments()"`)).toBe(undefined)
  expect(checkCommand(`"C:/Program Files/MongoDB/Tools/100/bin/mongoexport.exe" --uri="${URI}" --collection=usuario --fields=roles`)).toBe(undefined)
  expect(checkCommand(`mongodump --uri=${URI} --out=respaldo`)).toBe(undefined)
})

test('bloquea escrituras SQL y deja pasar SELECT', () => {
  expect(checkCommand(`psql -h db -c "UPDATE usuario SET clave = NULL"`)).toMatch(/SQL/)
  expect(checkCommand(`sqlcmd -S srv -Q "DROP TABLE t"`)).toMatch(/SQL/)
  expect(checkCommand(`Invoke-Sqlcmd -Query "INSERT INTO t VALUES (1)"`)).toMatch(/SQL/)
  expect(checkCommand(`mysql -e "ALTER TABLE t ADD c INT"`)).toMatch(/SQL/)
  expect(checkCommand(`psql -f migracion.sql`)).toMatch(/archivo de entrada/)
  expect(checkCommand(`psql -c "SELECT created_at, last_update FROM t"`)).toBe(undefined)
})

test('bloquea escrituras en Redis', () => {
  expect(checkCommand('redis-cli FLUSHALL')).toMatch(/redis-cli/)
  expect(checkCommand('redis-cli -h cache set clave valor')).toMatch(/redis-cli/)
  expect(checkCommand('redis-cli get clave')).toBe(undefined)
})

test('no confunde comandos que solo mencionan palabras de SQL', () => {
  expect(checkCommand('grep -rn "DELETE FROM" src')).toBe(undefined)
  expect(checkCommand('git commit -m "fix(db): corrige el update del expediente"')).toBe(undefined)
  expect(checkCommand('ls "/c/Program Files/MongoDB/Tools"')).toBe(undefined)
})

test('bloquea migraciones y seeds', () => {
  for (const command of [
    'npx prisma migrate deploy', 'npx prisma db push', 'python manage.py migrate', 'npx knex migrate:latest',
    'alembic upgrade head', 'npx sequelize-cli db:migrate', 'dotnet ef database update', 'npm run migrate',
    'pnpm db:seed', 'yarn migration:run', 'bin/rails db:migrate', 'npx drizzle-kit push', 'supabase db reset',
    'migrate -path db/migrations -database "$DATABASE_URL" up', 'npx migrate-mongo up',
  ])
    expect(checkCommand(command)).toMatch(/migraciones/)
})

test('bloquea scripts en línea que escriben con un driver y deja pasar las lecturas', () => {
  const write = ['delete', 'Many'].join('')
  expect(checkCommand(`node -e "require('mongodb').MongoClient.connect(u).then(c => c.db().collection('x').${write}({}))"`)).toMatch(/script en línea/)
  expect(checkCommand(`python3 -c "import psycopg2; c = psycopg2.connect(u); c.cursor().execute('UPDATE t SET a = 1')"`)).toMatch(/script en línea/)
  expect(checkCommand(`node -e "new (require('@prisma/client').PrismaClient)().user.create({ data: {} })"`)).toMatch(/script en línea/)
  expect(checkCommand(`node -e "require('mongodb').MongoClient.connect(u).then(c => c.db().collection('x').find().toArray())"`)).toBe(undefined)
  expect(checkCommand('npx prisma migrate status')).toBe(undefined)
  expect(checkCommand('npx prisma generate')).toBe(undefined)
  expect(checkCommand('npm run test')).toBe(undefined)
})

test('bloquea herramientas MCP de base de datos que escriben', () => {
  expect(checkMcp('mcp__mongodb__insert-many', {})).toMatch(/MCP/)
  expect(checkMcp('mcp__postgres__query', { sql: 'DELETE FROM t' })).toMatch(/escritura/)
  expect(checkMcp('mcp__postgres__query', { sql: 'SELECT 1' })).toBe(undefined)
  expect(checkMcp('mcp__claude-artifacts__db_write', {})).toBe(undefined)
  expect(checkMcp('mcp__github__create_issue', {})).toBe(undefined)
})

test('el hook niega el comando y deja pasar el resto', async ($, on) => {
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } as never }))
  const blocked = await $.tool.call({ tool: 'Bash', command: `mongosh ${URI} --eval "db.usuario.deleteMany({})"` })
  expect(blocked.deny ?? (blocked.isError ? blocked.text : undefined)).toMatch(/db-guard/)
  const ok = await $.tool.call({ tool: 'Bash', command: 'git status' })
  expect(ok.deny).toBe(undefined)
})
