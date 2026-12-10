-- profiles.nickname (20261115405000 · DECISIONS 2.131): trim/ว่าง→NULL · ≤ 30 (PF002) · สิทธิ์เหมือน display_name
--   · audit_profiles_update เก็บ nickname · org_chart_nodes / org_orphans มีคอลัมน์ nickname
-- ผู้ใช้: a1 = PM (host) · a2 = แอดมิน (admin) · a3 = หัวหน้างาน (recorder) · a4 = viewer
-- หมายเหตุ: admin / recorder / viewer แก้ profiles ไม่ได้ (RLS profiles_host_all) → UPDATE ได้ 0 แถว ไม่ error
--          จึงตรวจว่า "ค่าไม่เปลี่ยน" แทน
BEGIN;
SELECT plan(27);

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;

INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  (pg_temp.id('a1'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a1@test.local'),
  (pg_temp.id('a2'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a2@test.local'),
  (pg_temp.id('a3'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a3@test.local'),
  (pg_temp.id('a4'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a4@test.local'),
  (pg_temp.id('a5'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a5@test.local');

INSERT INTO profiles (user_id, display_name, username, role, position_code, nickname) VALUES
  (pg_temp.id('a1'), 'PM',     'ag-00001', 'host',     'pm',         '  ต้น  '),
  (pg_temp.id('a2'), 'Admin',  'ag-00002', 'admin',    'job_admin',  '   '),
  (pg_temp.id('a3'), 'Rec',    'ag-00003', 'recorder', 'supervisor', NULL),
  (pg_temp.id('a4'), 'Viewer', 'ag-00004', 'viewer',   NULL,         'วิว'),
  (pg_temp.id('a5'), 'OM',     'ag-00005', 'host',     'om',         NULL);   -- M66: ผู้จัดการผู้ใช้ (owner/om)

-- =====================================================================
-- 1. โครงสร้าง + normalize
-- =====================================================================
SELECT has_column('public', 'profiles', 'nickname', 'profiles.nickname exists');
SELECT col_type_is('public', 'profiles', 'nickname', 'text', 'nickname is text');
SELECT col_is_null('public', 'profiles', 'nickname', 'nickname is nullable');
SELECT has_trigger('public', 'profiles', 'profiles_nickname_normalize', 'normalize trigger exists');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a1')), 'ต้น', 'insert trims nickname');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a2')), NULL, 'insert blank nickname -> NULL');

SELECT lives_ok($$UPDATE profiles SET nickname = repeat('ก', 30) WHERE user_id = pg_temp.id('a3')$$,
  '30 Thai characters accepted');
SELECT throws_ok($$UPDATE profiles SET nickname = repeat('ก', 31) WHERE user_id = pg_temp.id('a3')$$,
  'PF002', NULL, '31 characters rejected (PF002)');
SELECT lives_ok($$UPDATE profiles SET nickname = '  ' || repeat('x', 30) || '  ' WHERE user_id = pg_temp.id('a3')$$,
  'length is counted after trim');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a3')), repeat('x', 30), 'stored trimmed');
SELECT throws_ok($$INSERT INTO profiles (user_id, display_name, username, role, nickname)
                   VALUES (pg_temp.id('a4'), 'x', 'ag-09999', 'viewer', repeat('y', 31))$$,
  'PF002', NULL, 'insert >30 rejected (PF002)');
UPDATE profiles SET nickname = NULL WHERE user_id = pg_temp.id('a3');

-- =====================================================================
-- 2. host ตั้งได้ (คนอื่น + ตัวเอง) · audit เก็บ
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a5', true);   -- M66: om จัดการผู้ใช้

SELECT lives_ok($$UPDATE profiles SET nickname = ' หมู ' WHERE user_id = pg_temp.id('a3')$$, 'host sets another user''s nickname');
SELECT lives_ok($$UPDATE profiles SET nickname = 'ต้นข้าว' WHERE user_id = pg_temp.id('a1')$$, 'host sets own nickname');
SELECT lives_ok($$UPDATE profiles SET nickname = '' WHERE user_id = pg_temp.id('a4')$$, 'host clears a nickname with empty string');
RESET ROLE;
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a3')), 'หมู', 'host value stored trimmed');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a4')), NULL, 'empty string stored as NULL');
SELECT results_eq(
  $$SELECT old_data ->> 'nickname', new_data ->> 'nickname' FROM audit_log
     WHERE table_name = 'profiles' AND action = 'update' AND row_id = pg_temp.id('a3')
       AND new_data ->> 'nickname' = 'หมู'$$,
  $$VALUES (NULL::text, 'หมู'::text)$$,
  'audit_log records nickname change (old -> new)');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'profiles' AND action = 'update' AND row_id = pg_temp.id('a4')
              AND old_data ->> 'nickname' = 'วิว' AND new_data ->> 'nickname' IS NULL),
  1, 'audit_log records nickname cleared');

-- =====================================================================
-- 3. คนที่ไม่ใช่ host แก้ไม่ได้ (ทั้งของตัวเองและคนอื่น)
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', true);  -- admin
UPDATE profiles SET nickname = 'แอบ' WHERE user_id = pg_temp.id('a2');
UPDATE profiles SET nickname = 'แอบ' WHERE user_id = pg_temp.id('a3');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);  -- recorder
UPDATE profiles SET nickname = 'แอบ' WHERE user_id = pg_temp.id('a3');
UPDATE profiles SET nickname = 'แอบ' WHERE user_id = pg_temp.id('a1');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a4', true);  -- viewer
UPDATE profiles SET nickname = 'แอบ' WHERE user_id = pg_temp.id('a4');
UPDATE profiles SET nickname = 'แอบ' WHERE user_id = pg_temp.id('a1');
RESET ROLE;
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a2')), NULL, 'admin cannot set own nickname');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a3')), 'หมู', 'admin/recorder cannot set recorder nickname');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a1')), 'ต้นข้าว', 'recorder/viewer cannot set host nickname');
SELECT is((SELECT nickname FROM profiles WHERE user_id = pg_temp.id('a4')), NULL, 'viewer cannot set own nickname');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'profiles' AND new_data ->> 'nickname' = 'แอบ'), 0, 'no audit rows from denied attempts');

-- =====================================================================
-- 4. ผังองค์กร
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT is((SELECT nickname FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('a3')), 'หมู',
  'org_chart_nodes exposes nickname for people');
SELECT is((SELECT count(*)::int FROM public.org_chart_nodes() WHERE node_type = 'team' AND nickname IS NOT NULL), 0,
  'team rows have NULL nickname');
SELECT is((SELECT nickname FROM public.org_orphans() WHERE node_id = pg_temp.id('a1')), 'ต้นข้าว',
  'org_orphans exposes nickname');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon', 'public.org_chart_nodes()', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.org_orphans()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.org_chart_nodes()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.org_orphans()', 'EXECUTE'),
  'org chart function grants unchanged');

SELECT * FROM finish();
ROLLBACK;
