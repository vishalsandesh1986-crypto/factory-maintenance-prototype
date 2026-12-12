#!/bin/bash
export PGOPTIONS="-c client_min_messages=warning"
# Runs the schema against a local Postgres with a Supabase stand-in and checks the security rules.
set -e
H=${PGHOST:-/tmp}; P=${PGPORT:-5499}; D=fm_test
DIR=$(cd "$(dirname "$0")" && pwd)
psql -h $H -p $P -U postgres -qc "drop database if exists $D" >/dev/null
psql -h $H -p $P -U postgres -qc "drop role if exists anon" -c "drop role if exists authenticated" >/dev/null 2>&1 || true
psql -h $H -p $P -U postgres -qc "create database $D"
psql -h $H -p $P -U postgres -d $D -q -v ON_ERROR_STOP=1 -f "$DIR/supabase_stub.sql"
psql -h $H -p $P -U postgres -d $D -q -v ON_ERROR_STOP=1 -f "$DIR/../../supabase/schema.sql"
psql -h $H -p $P -U postgres -d $D -q -v ON_ERROR_STOP=1 -f "$DIR/../../supabase/schema.sql"  # re-run must be safe
psql -h $H -p $P -U postgres -d $D -q -v ON_ERROR_STOP=1 -o /dev/null -f "$DIR/tests.sql" && echo "ALL SQL TESTS PASSED"
