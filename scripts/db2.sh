#!/usr/bin/env bash
# db2.sh — Supabase local ชุดที่ 2 (DB2) ให้สอง session รัน db reset / pgTAP / เทสต์เบราว์เซอร์ พร้อมกันได้
#
# วิธีใช้ (Git Bash · รันจากรากของ worktree ของตัวเอง):
#   bash scripts/db2.sh start          เปิด DB2 (ชุดเบา)
#   bash scripts/db2.sh db reset       ล้าง+สร้าง DB2 จาก migrations ของ branch ปัจจุบัน
#   bash scripts/db2.sh test db        รัน pgTAP บน DB2
#   bash scripts/db2.sh status         ดู URL / key ของ DB2
#   bash scripts/db2.sh stop           ปิด DB2 (ข้อมูลยังอยู่ · เพิ่ม --no-backup = ลบข้อมูล DB2)
#
# Logic summary
#   - ไม่แก้ supabase/config.toml เดิม (DB1 ใช้พอร์ต 543xx ตามเดิม)
#   - ทุกครั้งที่รัน สร้างโฟลเดอร์ทำงาน .db2/supabase/ ใหม่ (gitignore) = config ที่เปลี่ยน project_id + พอร์ต
#     และคัดลอก migrations / tests / seed.sql ของ worktree นี้ → แต่ละ worktree ได้ฐานข้อมูลตาม branch ตัวเอง
#   - "ชุดเบา": เปิดแค่ db + auth + rest + storage + kong (ปิด studio, realtime, analytics ฯลฯ)
#   - อนุญาตเฉพาะคำสั่งในเครื่อง — ห้ามแตะ cloud (--linked, --db-url, link, db push ถูกปฏิเสธ)
#   - DB2 มีชุดเดียว ใช้ร่วมกันทุก worktree → ต้องได้คิว "DB2" จาก HQ ก่อนใช้
set -euo pipefail

PROJECT_ID="aga-bait-registry-db2"
EXCLUDE="studio,realtime,logflare,vector,edge-runtime,mailpit,postgres-meta,imgproxy,supavisor"

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$REPO/.db2"

die() { echo "db2.sh: $*" >&2; exit 1; }

# ---------- ด่านความปลอดภัย ----------
for arg in "$@"; do
  case "$arg" in
    --linked*|--db-url*|--project-ref*|--all|--workdir*|--project-id*)
      die "ไม่อนุญาต '$arg' (DB2 ใช้ในเครื่องเท่านั้น และห้ามหยุดชุดอื่น)" ;;
  esac
done
case "${1:-} ${2:-}" in
  "start "*|"stop "*|"status "*|"db reset"|"db lint"|"test db"|"migration up"|"migration list") ;;
  *) die "คำสั่งที่ใช้ได้: start | stop | status | db reset | db lint | test db | migration up | migration list" ;;
esac
case "${1:-} ${2:-}" in
  "migration "*) set -- "$@" --local ;;
esac

# ---------- เตรียมโฟลเดอร์ทำงาน ----------
[ -f "$REPO/supabase/config.toml" ] || die "ไม่พบ supabase/config.toml"
rm -rf "$WORK/supabase/migrations" "$WORK/supabase/tests" "$WORK/supabase/seed.sql"
mkdir -p "$WORK/supabase"
cp -R "$REPO/supabase/migrations" "$WORK/supabase/migrations"
[ -d "$REPO/supabase/tests" ] && cp -R "$REPO/supabase/tests" "$WORK/supabase/tests"
[ -f "$REPO/supabase/seed.sql" ] && cp "$REPO/supabase/seed.sql" "$WORK/supabase/seed.sql"

# config: เปลี่ยนเฉพาะ project_id และพอร์ต (543xx → 563xx · edge inspector 8083 → 8183)
sed -E \
  -e "s/^project_id = .*/project_id = \"$PROJECT_ID\"/" \
  -e 's/^(port|shadow_port) = 543([0-9]{2})\b/\1 = 563\2/' \
  -e 's/^inspector_port = 8083\b/inspector_port = 8183/' \
  "$REPO/supabase/config.toml" >"$WORK/supabase/config.toml"

grep -q "^project_id = \"$PROJECT_ID\"" "$WORK/supabase/config.toml" || die "เปลี่ยน project_id ไม่สำเร็จ"
if grep -Eq '^(port|shadow_port) = 543[0-9]{2}' "$WORK/supabase/config.toml"; then
  die "ยังมีพอร์ตของ DB1 เหลือใน config — ไม่รันต่อ"
fi

# ---------- รัน ----------
cmd=("$@")
if [ "$1" = "start" ]; then cmd+=(--exclude "$EXCLUDE"); fi
exec npx supabase "${cmd[@]}" --workdir "$WORK"
