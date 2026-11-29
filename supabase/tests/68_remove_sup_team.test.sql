-- M47 (20261115410000 · DECISIONS 2.130): ลบทีมระบบ Sup + ประเภท supervisor
--   แถว Sup หาย (audit เก็บการลบ) · CHECK ประเภทเหลือ service/install · ด่านเฉพาะ supervisor ถูกถอด
--   · team_links_guard ไม่มี TM005 แต่ TM004 ยังทำงาน · is_system + ด่านทีมระบบยังอยู่ (โค้ดเก่าอ่านคอลัมน์นี้)
BEGIN;
SELECT plan(16);

-- 1. ข้อมูล
SELECT is((SELECT count(*)::int FROM teams WHERE code = 'Sup'), 0, 'Sup team row is gone');
SELECT is((SELECT count(*)::int FROM teams WHERE kind NOT IN ('service', 'install')), 0, 'no team of another kind remains');
SELECT is((SELECT count(*)::int FROM teams WHERE is_system), 0, 'no system team remains');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'teams' AND action = 'delete' AND old_data ->> 'code' = 'Sup'
              AND old_data ->> 'kind' = 'supervisor'), 1,
  'the Sup delete is recorded in audit_log by the existing audit trigger');

-- 2. ประเภททีม
SELECT throws_ok($$INSERT INTO teams (code, name, kind) VALUES ('Sup', 'ทีม Sup', 'supervisor')$$,
  '23514', NULL, 'kind supervisor is rejected (CHECK)');
SELECT lives_ok($$INSERT INTO teams (id, code, name, kind) VALUES ('00000000-0000-0000-0000-0000000000b1', 'Y1', 'ทีม Y1', 'service')$$,
  'service team still accepted');
SELECT lives_ok($$UPDATE teams SET kind = 'install' WHERE code = 'Y1'$$, 'service -> install still accepted');
SELECT throws_ok($$UPDATE teams SET kind = 'supervisor' WHERE code = 'Y1'$$, '23514', NULL,
  'changing a team to supervisor is rejected (CHECK)');
SELECT ok(pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'teams_kind_check'))
          NOT LIKE '%supervisor%', 'teams_kind_check no longer lists supervisor');

-- 3. ด่านที่ถอด / คงไว้
SELECT hasnt_trigger('public', 'teams', 'teams_kind_guard', 'TM003 guard trigger removed');
SELECT hasnt_trigger('public', 'teams', 'teams_org_kind_guard', 'OR011 guard trigger removed');
SELECT ok(to_regprocedure('public.teams_kind_guard()') IS NULL AND to_regprocedure('public.teams_org_kind_guard()') IS NULL,
  'their trigger functions are dropped');
SELECT ok((SELECT position('''TM005''' IN prosrc) = 0 AND position('''TM004''' IN prosrc) > 0
             FROM pg_proc WHERE oid = 'public.team_links_guard()'::regprocedure),
  'team_links_guard keeps TM004 and no longer raises TM005');
SELECT has_column('public', 'teams', 'is_system', 'teams.is_system kept for backward compatibility');
SELECT has_trigger('public', 'teams', 'teams_system_guard', 'system team guard kept (generic, no row uses it)');

-- TM004 ยังทำงานผ่าน REST (ด่านเดิมไม่เสีย)
INSERT INTO customers (id, branch_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'C');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'M47-1', '2026-01-15', 12, 50000);
UPDATE teams SET is_active = false WHERE code = 'Y1';
INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'h@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'host', 'user_a1', 'host', '{central,province}');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT throws_ok($$INSERT INTO contract_teams (contract_id, team_id)
                   VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1')$$,
  'TM004', NULL, 'REST link to an inactive team is still refused (TM004)');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
