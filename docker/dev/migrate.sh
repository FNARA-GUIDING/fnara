#!/bin/sh
# Applies supabase/migrations/*.sql once each, then supabase/seed.sql (idempotent).
# Tracks versions in supabase_migrations.schema_migrations, like the Supabase CLI.
set -eu
export PGHOST=db PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres

psql -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);
SQL

for f in /supabase/migrations/*.sql; do
  [ -e "$f" ] || continue
  base=$(basename "$f" .sql)
  version=${base%%_*}
  name=${base#*_}
  done_already=$(psql -tA -c "select 1 from supabase_migrations.schema_migrations where version='$version'")
  if [ -n "$done_already" ]; then echo "skip $base"; continue; fi
  echo "apply $base"
  psql -v ON_ERROR_STOP=1 -q --single-transaction -f "$f" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name')"
done

if [ -f /supabase/seed.sql ]; then
  echo "seed"
  psql -v ON_ERROR_STOP=1 -q -f /supabase/seed.sql
fi
echo "done"
