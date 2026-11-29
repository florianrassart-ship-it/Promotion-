#!/usr/bin/env bash
# Test des migrations et de l'isolation entre sociétés (RLS) sur un PostgreSQL local jetable.
# PostGIS et Supabase Auth sont remplacés par des bouchons (géométries en bytea, auth.uid() lu dans app.uid).
# Usage : PGBIN=/usr/lib/postgresql/16/bin bash tests/sql/run.sh   (à lancer en utilisateur postgres ou non-root)
set -euo pipefail
B=${PGBIN:-/usr/lib/postgresql/16/bin}; D=$(mktemp -d); H=$(cd "$(dirname "$0")" && pwd); R="$H/../.."
"$B/initdb" -D "$D/d" >/dev/null; "$B/pg_ctl" -D "$D/d" -o "-p 5498 -k $D" -l "$D/log" start >/dev/null; trap '"$B/pg_ctl" -D "$D/d" stop >/dev/null' EXIT
sed -e 's/create extension if not exists postgis;//' -e 's/geometry([A-Za-z]*, *31370)/bytea/g' -e '/using gist/d' "$R/supabase/migrations/0001_socle.sql" > "$D/1.sql"
P="psql -h $D -p 5498 -d postgres -v ON_ERROR_STOP=1 -q -At"
$P -f "$H/stub_supabase.sql" -f "$D/1.sql" -f "$R/supabase/migrations/0002_dossiers.sql" -f "$R/supabase/migrations/0003_presentations.sql" -f "$R/supabase/migrations/0004_espace.sql"
OUT=$($P -f "$H/isolation.sql")
echo "$OUT"
grep -q '^A tente B|0$' <<<"$OUT" && grep -q '^B voit|Op B$' <<<"$OUT" && grep -q '^lecture apres update|Op A$' <<<"$OUT" && echo "Isolation RLS : OK"
OUT2=$($P -f "$H/espace.sql" 2>&1)
echo "$OUT2"
grep -q '^v2|2$' <<<"$OUT2" && grep -q 'conflit detecte' <<<"$OUT2" && grep -q '^A lit|2|2$' <<<"$OUT2" && grep -q '^B lit A|0$' <<<"$OUT2" && grep -q 'B refuse' <<<"$OUT2" && grep -q 'lecteur refuse' <<<"$OUT2" && grep -q '^A voit lues de C|0$' <<<"$OUT2" && echo "Espace en ligne : OK"
