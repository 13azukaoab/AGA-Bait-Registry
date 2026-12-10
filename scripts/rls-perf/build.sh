#!/usr/bin/env bash
# สร้าง migration M65 + pgTAP 82 จาก policy ปัจจุบันของ DB ในเครื่อง (ต้อง db reset ถึง 20261210140000 ก่อน
# และ policy ต้องตรง cloud: md5 544b2d1d4540c0ed96e9553a5ac93cfc / 89 ตัว — สคริปต์หยุดถ้าไม่ตรง)
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=$(docker ps --format '{{.Names}}' | grep -E '^supabase_db_focused-pike' | head -1)
OUT=scripts/rls-perf/out
mkdir -p "$OUT"
docker exec "$DB" psql -U postgres -At -c "select md5(string_agg(tablename||'|'||policyname||'|'||permissive||'|'||array_to_string(roles,',')||'|'||cmd||'|'||coalesce(qual,'~')||'|'||coalesce(with_check,'~'), E'\n' order by tablename, policyname))||' '||count(*) from pg_policies where schemaname='public'" > "$OUT/md5.txt"
echo "local policies: $(cat "$OUT/md5.txt")"
grep -q '^544b2d1d4540c0ed96e9553a5ac93cfc 89$' "$OUT/md5.txt" || { echo "policies differ from cloud — stop"; exit 1; }
docker exec "$DB" psql -U postgres -At -c "select json_agg(json_build_object('t',tablename,'n',policyname,'perm',permissive,'roles',roles,'cmd',cmd,'q',qual,'c',with_check) order by tablename, policyname) from pg_policies where schemaname='public'" > "$OUT/policies.json"
python scripts/rls-perf/generate_policies.py "$OUT/policies.json" "$OUT/policies.sql" "$OUT/cases.sql"
python - "$OUT" <<'EOF'
import sys
out = sys.argv[1]
head = open('scripts/rls-perf/migration_head.sql', encoding='utf-8').read()
body = open(f'{out}/policies.sql', encoding='utf-8').read()
open('supabase/migrations/20261210150000_rls_initplan_merge.sql', 'w', encoding='utf-8').write(head + body)
tpl = open('scripts/rls-perf/test_template.sql', encoding='utf-8').read()
cases = open(f'{out}/cases.sql', encoding='utf-8').read()
assert '-- @@CASES@@\n;' in tpl
open('supabase/tests/82_rls_perf_equivalence.test.sql', 'w', encoding='utf-8').write(tpl.replace('-- @@CASES@@\n;', cases.rstrip() + '\n;'))
print('written migration + test')
EOF
