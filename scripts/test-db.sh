#!/usr/bin/env sh
# Runs the database tests (src/**/*.db.test.ts) against a fresh throwaway database in the dev Postgres
# (compose.dev.yaml, port 5442), then drops it. Talks to Postgres over its port, so it needs no Docker access.
#   npm run test:db
set -e
DB="ductmap_test_$$"
BASE="${TEST_DATABASE_BASE:-postgres://ductmap:ductmap@localhost:5442}"
sql() { BASE="$BASE" Q="$1" node --input-type=module -e 'const p=(await import("postgres")).default(process.env.BASE+"/postgres",{onnotice(){}});p.unsafe(process.env.Q).then(()=>p.end(),(e)=>{console.error(e.message);process.exit(1)})'; }
sql "create database $DB"
trap 'sql "drop database if exists $DB with (force)"' EXIT
DATABASE_URL="$BASE/$DB" npx tsx scripts/migrate.mts >/dev/null
# One file at a time: they share the database, and some (sign-up drafts, the jobs) look across every board.
TEST_DATABASE_URL="$BASE/$DB" npx vitest run db.test --no-file-parallelism "$@"
