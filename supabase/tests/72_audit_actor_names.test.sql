-- M50b (20261115445000): audit_actor_names(uuid[]) — ชื่อที่แสดง + ตำแหน่งของคนแก้ สำหรับ host / admin
--   * คืน 4 คอลัมน์ (user_id, display_name, position_code, position_name) ไม่มี username / สถานะบัญชี
--   * admin / host เรียกได้ · recorder / viewer / บัญชีปิด / ไม่มี profile → 42501 · anon ไม่มี EXECUTE
--   * admin ยังอ่าน profiles คนอื่นตรงๆ ไม่ได้ (policy เดิม)
-- ผู้ใช้ (ชื่อสมมติ): a1 = host (pm) · a2 = admin (job_admin) · a3 = recorder (supervisor) · a4 = viewer
--   · a5 = admin ปิดบัญชี · a6 = host ไม่มีตำแหน่ง · ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(22);

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.login(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', coalesce('00000000-0000-0000-0000-0000000000' || p, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.login(text) TO PUBLIC;

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT pg_temp.id(s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', s || '@test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4','a5','a6']) s;
INSERT INTO profiles (user_id, display_name, username, role, position_code, division_scope, is_active) VALUES
  (pg_temp.id('a1'), 'โฮสต์ ทดสอบ',    'ag-90001', 'host',     'pm',         '{central,province}', true),
  (pg_temp.id('a2'), 'แอดมิน ทดสอบ',   'ag-90002', 'admin',    'job_admin',  '{central}',          true),
  (pg_temp.id('a3'), 'ผู้บันทึก ทดสอบ',  'ag-90003', 'recorder', 'supervisor', '{central}',          true),
  (pg_temp.id('a4'), 'ผู้ชม ทดสอบ',     'ag-90004', 'viewer',   NULL,         '{central}',          true),
  (pg_temp.id('a5'), 'แอดมิน ปิดบัญชี', 'ag-90005', 'admin',    'job_admin',  '{central}',          false),
  (pg_temp.id('a6'), 'โฮสต์ ไม่มีตำแหน่ง', 'ag-90006', 'host',  NULL,         '{central}',          true);

-- =====================================================================
-- 1. โครงสร้าง + สิทธิ์ EXECUTE
-- =====================================================================
SELECT has_function('public', 'audit_actor_names', ARRAY['uuid[]'], 'audit_actor_names(uuid[]) exists');
SELECT is((SELECT prosecdef FROM pg_proc WHERE oid = 'public.audit_actor_names(uuid[])'::regprocedure), true,
  'audit_actor_names is SECURITY DEFINER');
SELECT is(pg_get_function_result('public.audit_actor_names(uuid[])'::regprocedure),
  'TABLE(user_id uuid, display_name text, position_code text, position_name text)',
  'returns only user_id / display_name / position_code / position_name (no username / account status)');
SELECT is(has_function_privilege('anon', 'public.audit_actor_names(uuid[])', 'EXECUTE'), false, 'anon cannot execute');
SELECT is(has_function_privilege('authenticated', 'public.audit_actor_names(uuid[])', 'EXECUTE'), true,
  'authenticated can execute (role checked inside)');

SET LOCAL ROLE authenticated;

-- =====================================================================
-- 2. admin
-- =====================================================================
SELECT pg_temp.login('a2');
SELECT is((SELECT display_name FROM audit_actor_names(ARRAY[pg_temp.id('a1')])), 'โฮสต์ ทดสอบ',
  'admin reads display_name of another user (host)');
SELECT is((SELECT display_name FROM audit_actor_names(ARRAY[pg_temp.id('a3')])), 'ผู้บันทึก ทดสอบ',
  'admin reads display_name of a recorder');
SELECT is((SELECT position_code FROM audit_actor_names(ARRAY[pg_temp.id('a1')])), 'pm', 'position_code returned');
SELECT is((SELECT position_name FROM audit_actor_names(ARRAY[pg_temp.id('a1')])),
  (SELECT coalesce(short_name_th, name_th) FROM positions WHERE code = 'pm'),
  'position_name = positions.short_name_th (fallback name_th)');
SELECT is((SELECT position_name FROM audit_actor_names(ARRAY[pg_temp.id('a6')])), NULL,
  'user without position → position_name NULL');
SELECT is((SELECT count(*)::int FROM audit_actor_names(
            ARRAY[pg_temp.id('a1'), pg_temp.id('a1'), pg_temp.id('a3'), NULL, pg_temp.id('ff')])), 2,
  'duplicate / NULL / unknown ids dropped → one row per existing user');
SELECT is((SELECT count(*)::int FROM audit_actor_names(ARRAY[]::uuid[])), 0, 'empty array → 0 rows');
SELECT is((SELECT count(*)::int FROM audit_actor_names(NULL)), 0, 'NULL → 0 rows');
SELECT is((SELECT count(*)::int FROM audit_actor_names(ARRAY[pg_temp.id('a5')])), 1,
  'admin can see the name of a disabled account (old edits keep a name)');
SELECT is((SELECT count(*)::int FROM profiles), 1, 'admin still reads only own profiles row directly');
SELECT is((SELECT count(*)::int FROM profiles WHERE user_id = pg_temp.id('a1')), 0,
  'admin cannot SELECT another user''s profiles row (username / is_active stay hidden)');

-- =====================================================================
-- 3. host เหมือนเดิม + เรียก RPC ได้
-- =====================================================================
SELECT pg_temp.login('a1');
SELECT is((SELECT display_name FROM audit_actor_names(ARRAY[pg_temp.id('a2')])), 'แอดมิน ทดสอบ', 'host can call it');

-- =====================================================================
-- 4. role อื่น → 42501
-- =====================================================================
SELECT pg_temp.login('a3');
SELECT throws_ok($$SELECT * FROM audit_actor_names(ARRAY[pg_temp.id('a1')])$$, '42501', NULL,
  'recorder → 42501');
SELECT pg_temp.login('a4');
SELECT throws_ok($$SELECT * FROM audit_actor_names(ARRAY[pg_temp.id('a1')])$$, '42501', NULL,
  'viewer → 42501');
SELECT pg_temp.login('a5');
SELECT throws_ok($$SELECT * FROM audit_actor_names(ARRAY[pg_temp.id('a1')])$$, '42501', NULL,
  'disabled admin account → 42501');
SELECT pg_temp.login(NULL);
SELECT throws_ok($$SELECT * FROM audit_actor_names(ARRAY[pg_temp.id('a1')])$$, '42501', NULL,
  'authenticated without profile → 42501');
SELECT pg_temp.login('a3');
SELECT throws_ok($$SELECT * FROM audit_actor_names(NULL)$$, '42501', NULL,
  'recorder blocked even with NULL input (role check first)');

SELECT * FROM finish();
ROLLBACK;
