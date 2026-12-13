-- S13-04b (20261213200200): clear_must_change_password — service_role เท่านั้น · ธงนี้ไม่ลง audit (การออกแบบเดิม)
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(8);

INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cmcp1@test.local'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cmcp2@test.local');
INSERT INTO profiles (user_id, display_name, username, role, position_code, must_change_password, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'หัวหน้างาน สมมติ', 'cmcp_c1', 'recorder', 'supervisor', true, true),
  ('00000000-0000-0000-0000-0000000000c2', 'ปิดบัญชี สมมติ',   'cmcp_c2', 'recorder', 'supervisor', true, false);

SELECT is(has_function_privilege('authenticated', 'public.clear_must_change_password(uuid)', 'EXECUTE'), false,
  'authenticated cannot call it');
SELECT is(has_function_privilege('anon', 'public.clear_must_change_password(uuid)', 'EXECUTE'), false,
  'anon cannot call it');

SET LOCAL ROLE service_role;
SELECT is(public.clear_must_change_password('00000000-0000-0000-0000-0000000000c1'), true, 'service role clears the flag');
SELECT is(public.clear_must_change_password('00000000-0000-0000-0000-0000000000c1'), false, 'already cleared → false (no change)');
SELECT is(public.clear_must_change_password('00000000-0000-0000-0000-0000000000c2'), false, 'inactive account is not touched');
RESET ROLE;

SELECT is((SELECT must_change_password FROM profiles WHERE username = 'cmcp_c1'), false, 'flag is cleared');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'profiles' AND row_id = '00000000-0000-0000-0000-0000000000c1' AND action = 'update'), 0,
  'flag change is not audited (same as before: must_change_password is outside the audited columns)');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
SELECT throws_ok($$SELECT public.clear_must_change_password('00000000-0000-0000-0000-0000000000c1')$$,
  '42501', NULL, 'a signed-in user cannot call it via the API');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
