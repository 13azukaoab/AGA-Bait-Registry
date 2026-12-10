-- M50 (20261115440000) + M50c (20261115446000): admin อ่าน audit_log ของ contracts / customers / contract_teams
--   / customer_phones (M50c) ได้ทุกสาขา
--   * admin: 3 ตารางนี้ ทุกสาขา (central + province + branch ว่าง) · ทั้งแถว old_data / new_data
--   * admin: ตารางอื่น = 0 · เขียน (INSERT / UPDATE / DELETE) ไม่ได้
--   * recorder / viewer = 0 · host เห็นทุกแถวเหมือนเดิม · anon ไม่มี GRANT
-- ผู้ใช้ (ชื่อสมมติ): a1 = host · a2 = admin (central) · a3 = recorder · a4 = viewer · ข้อมูลสมมติทั้งหมด
-- แถวทดสอบติดป้ายด้วย contract_id = pg_temp.id('e1'…'ec') เพื่อนับเฉพาะของไฟล์นี้
BEGIN;
SELECT plan(32);

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.login(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', coalesce('00000000-0000-0000-0000-0000000000' || p, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.login(text) TO PUBLIC;
CREATE FUNCTION pg_temp.bc() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.bc() TO PUBLIC;
CREATE FUNCTION pg_temp.bp() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM branches WHERE division = 'province' ORDER BY name LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.bp() TO PUBLIC;
-- จำนวนแถวทดสอบ (ป้าย e1–ec) ที่ผู้ใช้ปัจจุบันมองเห็น
CREATE FUNCTION pg_temp.tagged() RETURNS int LANGUAGE sql STABLE AS
  $$ SELECT count(*)::int FROM public.audit_log
      WHERE contract_id IN (SELECT pg_temp.id('e' || to_hex(n)) FROM generate_series(1, 12) n) $$;
GRANT EXECUTE ON FUNCTION pg_temp.tagged() TO PUBLIC;

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT pg_temp.id(s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', s || '@test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  (pg_temp.id('a1'), 'โฮสต์ ทดสอบ',   'ag-90001', 'host',     '{central,province}'),
  (pg_temp.id('a2'), 'แอดมิน ทดสอบ',  'ag-90002', 'admin',    '{central}'),
  (pg_temp.id('a3'), 'ผู้บันทึก ทดสอบ', 'ag-90003', 'recorder', '{central}'),
  (pg_temp.id('a4'), 'ผู้ชม ทดสอบ',    'ag-90004', 'viewer',   '{central}');

-- แถว audit ทดสอบ (ใส่ตรงในฐานะ postgres · ข้อมูลสมมติ)
INSERT INTO audit_log (table_name, row_id, action, old_data, new_data, branch_id, contract_id) VALUES
  ('contracts',      pg_temp.id('d1'), 'update', '{"value_total":1000}', '{"value_total":2000}', pg_temp.bc(), pg_temp.id('e1')),
  ('customers',      pg_temp.id('d2'), 'update', '{"address":"ที่อยู่เก่าสมมติ"}', '{"address":"ที่อยู่ใหม่สมมติ"}', pg_temp.bp(), pg_temp.id('e2')),
  ('contract_teams', NULL,              'insert', NULL, '{"team":"สมมติ"}', NULL, pg_temp.id('e3')),
  ('visits',         pg_temp.id('d4'), 'update', '{}', '{}', pg_temp.bc(), pg_temp.id('e4')),
  ('stations',       pg_temp.id('d5'), 'update', '{}', '{}', pg_temp.bc(), pg_temp.id('e5')),
  ('station_checks', pg_temp.id('d6'), 'update', '{}', '{}', pg_temp.bc(), pg_temp.id('e6')),
  ('month_closures', NULL,              'insert', NULL, '{}', NULL,         pg_temp.id('e7')),
  ('sellers',        pg_temp.id('d8'), 'insert', NULL, '{}', NULL,         pg_temp.id('e8')),
  ('customer_phones',pg_temp.id('d9'), 'delete', '{"phone":"0800000000"}', NULL, pg_temp.bc(), pg_temp.id('e9')),
  ('monthly_branch_snapshots', NULL,    'update', '{}', '{}', pg_temp.bc(), pg_temp.id('ea')),
  ('profiles',       pg_temp.id('db'), 'update', '{}', '{}', NULL,         pg_temp.id('eb')),
  ('contract_pauses',pg_temp.id('dc'), 'insert', NULL, '{}', pg_temp.bc(), pg_temp.id('ec'));

-- แถวจาก audit_trigger จริง (ลูกค้าสาขาภูมิภาค)
INSERT INTO customers (id, branch_id, name) VALUES (pg_temp.id('c9'), pg_temp.bp(), 'ลูกค้าสมมติ ประวัติ');

-- =====================================================================
-- 1. โครงสร้าง policy
-- =====================================================================
SELECT policies_are('public', 'audit_log', ARRAY['audit_log_select'],
  'audit_log has exactly host + admin select policies (M65: merged into one SELECT policy host OR admin)');
SELECT is((SELECT cmd FROM pg_policies WHERE tablename = 'audit_log' AND policyname = 'audit_log_select'),
  'SELECT', 'admin policy is SELECT only');
SELECT is((SELECT permissive FROM pg_policies WHERE tablename = 'audit_log' AND policyname = 'audit_log_select'),
  'PERMISSIVE', 'admin policy is permissive');
SELECT is((SELECT roles FROM pg_policies WHERE tablename = 'audit_log' AND policyname = 'audit_log_select'),
  ARRAY['authenticated']::name[], 'admin policy applies to authenticated only');
SELECT is(has_table_privilege('anon', 'public.audit_log', 'SELECT'), false, 'anon has no SELECT grant on audit_log');
SELECT is(has_table_privilege('authenticated', 'public.audit_log', 'INSERT'), false, 'authenticated has no INSERT grant');
SELECT is(has_table_privilege('authenticated', 'public.audit_log', 'UPDATE'), false, 'authenticated has no UPDATE grant');
SELECT is(has_table_privilege('authenticated', 'public.audit_log', 'DELETE'), false, 'authenticated has no DELETE grant');

SET LOCAL ROLE authenticated;

-- =====================================================================
-- 2. admin: 3 ตาราง ทุกสาขา · ตารางอื่น 0
-- =====================================================================
SELECT pg_temp.login('a2');
SELECT is(pg_temp.tagged(), 4, 'admin sees 4 of 12 tagged rows (contracts / customers / contract_teams / customer_phones since M50c)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE contract_id = pg_temp.id('e1')), 1,
  'admin sees contracts row (central branch)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE contract_id = pg_temp.id('e2')), 1,
  'admin sees customers row in a province branch (not limited by division_scope central)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE contract_id = pg_temp.id('e3')), 1,
  'admin sees contract_teams row with NULL branch_id');
SELECT is((SELECT new_data ->> 'address' FROM audit_log WHERE contract_id = pg_temp.id('e2')), 'ที่อยู่ใหม่สมมติ',
  'admin reads full new_data');
SELECT is((SELECT old_data ->> 'address' FROM audit_log WHERE contract_id = pg_temp.id('e2')), 'ที่อยู่เก่าสมมติ',
  'admin reads full old_data');
SELECT is((SELECT count(*)::int FROM audit_log WHERE contract_id = pg_temp.id('e9')), 1,
  'admin sees customer_phones rows (opened by M50c)');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE contract_id IN (pg_temp.id('e4'), pg_temp.id('e5'), pg_temp.id('e6'))), 0,
  'admin cannot see visits / stations / station_checks rows');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE contract_id IN (pg_temp.id('e7'), pg_temp.id('e8'), pg_temp.id('ea'),
                                  pg_temp.id('eb'), pg_temp.id('ec'))), 0,
  'admin cannot see month_closures / sellers / snapshots / profiles / contract_pauses rows');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name NOT IN ('contracts', 'customers', 'contract_teams', 'customer_phones', 'contract_files')), 0,
  'admin sees no row of any other table in the whole audit_log');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'customers' AND row_id = pg_temp.id('c9') AND action = 'insert'), 1,
  'admin sees the real audit_trigger row of a new province customer');
SELECT throws_ok($$INSERT INTO audit_log (table_name, action) VALUES ('contracts', 'insert')$$,
  '42501', NULL, 'admin cannot INSERT into audit_log');
SELECT throws_ok($$UPDATE audit_log SET new_data = '{}' WHERE contract_id = pg_temp.id('e1')$$,
  '42501', NULL, 'admin cannot UPDATE audit_log');
SELECT throws_ok($$DELETE FROM audit_log WHERE contract_id = pg_temp.id('e1')$$,
  '42501', NULL, 'admin cannot DELETE audit_log');

-- =====================================================================
-- 3. recorder / viewer = 0 (ไม่เปลี่ยน)
-- =====================================================================
SELECT pg_temp.login('a3');
SELECT is(pg_temp.tagged(), 0, 'recorder sees 0 tagged rows');
SELECT is((SELECT count(*)::int FROM audit_log), 0, 'recorder sees 0 rows in audit_log');
SELECT throws_ok($$INSERT INTO audit_log (table_name, action) VALUES ('contracts', 'insert')$$,
  '42501', NULL, 'recorder cannot INSERT into audit_log');

SELECT pg_temp.login('a4');
SELECT is(pg_temp.tagged(), 0, 'viewer sees 0 tagged rows');
SELECT is((SELECT count(*)::int FROM audit_log), 0, 'viewer sees 0 rows in audit_log');

-- ไม่ล็อกอิน (authenticated แต่ไม่มี profile) = 0
SELECT pg_temp.login(NULL);
SELECT is((SELECT count(*)::int FROM audit_log), 0, 'authenticated without profile sees 0 rows');

-- =====================================================================
-- 4. host เห็นทุกแถวเหมือนเดิม
-- =====================================================================
SELECT pg_temp.login('a1');
SELECT is(pg_temp.tagged(), 12, 'host sees all 12 tagged rows');
SELECT is((SELECT count(*)::int FROM audit_log WHERE contract_id = pg_temp.id('e9')), 1,
  'host still sees customer_phones rows');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'customers' AND row_id = pg_temp.id('c9')), 1,
  'host sees the real audit_trigger row');
SELECT throws_ok($$DELETE FROM audit_log WHERE contract_id = pg_temp.id('e1')$$,
  '42501', NULL, 'host cannot DELETE audit_log either');

SELECT * FROM finish();
ROLLBACK;
