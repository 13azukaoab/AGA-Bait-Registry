-- M66 (20261210160000): จัดการผู้ใช้ / ตำแหน่ง / เกณฑ์ Tier = เจ้าของ (owner) หรือ OM เท่านั้น
--   * is_owner_or_om() · profiles / positions / tier_rules เขียนได้เฉพาะ owner/om · อ่านเหมือนเดิม
--   * pm (host ตำแหน่งอื่น) แก้ผู้ใช้อื่นไม่ได้ · ยกระดับตัวเองเป็น om ไม่ได้ · บันทึกเกณฑ์ Tier ไม่ได้ (รวมผ่าน RPC DEFINER)
--   * สิทธิ์อื่นของ pm คงเดิม (ตัวอย่าง: แก้ลูกค้า/สาขาได้)
-- ผู้ใช้ทั้งหมดเป็นข้อมูลสมมติ
BEGIN;
SELECT plan(24);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@ownerom.test.local'
  FROM unnest(ARRAY['a0','a1','a2','a3','a4','a5','a9']) s;
INSERT INTO profiles (user_id, display_name, username, role, position_code, division_scope, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000a0', 'เจ้าของ สมมติ',   'ownerom_a0', 'host',     'owner',      '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000a1', 'OM สมมติ',        'ownerom_a1', 'host',     'om',         '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000a2', 'PM สมมติ',        'ownerom_a2', 'host',     'pm',         '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000a3', 'แอดมิน สมมติ',    'ownerom_a3', 'admin',    'job_admin',  '{central}',          true),
  ('00000000-0000-0000-0000-0000000000a4', 'หัวหน้างาน สมมติ', 'ownerom_a4', 'recorder', 'supervisor', '{central}',          true),
  ('00000000-0000-0000-0000-0000000000a5', 'ผู้ชม สมมติ',      'ownerom_a5', 'viewer',   NULL,         '{central}',          true),
  ('00000000-0000-0000-0000-0000000000a9', 'OM ปิด สมมติ',    'ownerom_a9', 'host',     'om',         '{central,province}', false);

CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE FUNCTION pg_temp.name_of(p text) RETURNS text LANGUAGE sql AS
  $$ SELECT display_name FROM public.profiles WHERE user_id = ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.name_of(text) TO PUBLIC;
CREATE FUNCTION pg_temp.tier_payload() RETURNS text LANGUAGE sql AS
  $$ SELECT 'SELECT public.save_tier_rule_set(''{"effective_month":"2099-01","min_m":30000,"min_l":100000,"min_xl":150000,"reason":"ทดสอบ สมมติ"}''::jsonb)' $$;
GRANT EXECUTE ON FUNCTION pg_temp.tier_payload() TO PUBLIC;

SELECT is(has_function_privilege('anon', 'public.is_owner_or_om()', 'EXECUTE'), false, 'anon cannot call is_owner_or_om');

SET LOCAL ROLE authenticated;
-- ---------------------------------------------------------------- ใครเป็น owner/om
SELECT pg_temp.as_user('a0');
SELECT is(public.is_owner_or_om(), true, 'owner → true');
SELECT pg_temp.as_user('a1');
SELECT is(public.is_owner_or_om(), true, 'om → true');
SELECT pg_temp.as_user('a2');
SELECT is(public.is_owner_or_om(), false, 'pm → false');
SELECT pg_temp.as_user('a3');
SELECT is(public.is_owner_or_om(), false, 'admin → false');
SELECT pg_temp.as_user('a9');
SELECT is(public.is_owner_or_om(), false, 'inactive om → false');

-- ---------------------------------------------------------------- pm: จัดการผู้ใช้ไม่ได้
SELECT pg_temp.as_user('a2');
SELECT throws_ok($$UPDATE profiles SET display_name = 'PM แก้ สมมติ' WHERE username = 'ownerom_a3'$$,
  '42501', NULL, 'pm cannot rename another user (error, not a silent 0-row update)');
SELECT throws_ok($$UPDATE profiles SET is_active = false WHERE username = 'ownerom_a3'$$,
  '42501', NULL, 'pm cannot disable an account');
SELECT throws_ok($$UPDATE profiles SET must_change_password = true WHERE username = 'ownerom_a1'$$,
  '42501', NULL, 'pm cannot flag an OM for password reset (reset flow stops before GoTrue)');
SELECT throws_ok($$UPDATE profiles SET position_code = 'om' WHERE username = 'ownerom_a2'$$,
  '42501', NULL, 'pm cannot promote itself to om');
SELECT is((SELECT position_code FROM profiles WHERE username = 'ownerom_a2'), 'pm', 'pm position unchanged');
SELECT throws_ok($$INSERT INTO profiles (user_id, display_name, username, role) VALUES
                   ('00000000-0000-0000-0000-0000000000a5', 'x', 'ownerom_x', 'host')$$,
  '42501', NULL, 'pm cannot create profiles');
SELECT throws_ok($$UPDATE positions SET sort_order = sort_order + 100 WHERE code = 'job_admin'$$,
  '42501', NULL, 'pm cannot change positions');
SELECT is((SELECT count(*)::int FROM profiles WHERE username LIKE 'ownerom_%'), 7, 'pm still reads all profiles (unchanged)');
SELECT throws_ok(pg_temp.tier_payload(), '42501', NULL, 'pm cannot save tier rules through the RPC');
SELECT throws_ok($$UPDATE tier_rules SET change_reason = change_reason$$, '42501', NULL, 'pm cannot change tier rules directly');
SELECT ok((SELECT count(*) FROM tier_rules) > 0, 'pm still reads tier rules');
SELECT lives_ok($$UPDATE branches SET name = name WHERE false$$, 'pm keeps other host rights (branches write path unchanged)');

-- ---------------------------------------------------------------- om / owner: ทำได้
SELECT pg_temp.as_user('a1');
UPDATE profiles SET display_name = 'แอดมิน แก้ชื่อ สมมติ' WHERE username = 'ownerom_a3';
SELECT is(pg_temp.name_of('a3'), 'แอดมิน แก้ชื่อ สมมติ', 'om renames a user');
UPDATE positions SET sort_order = sort_order + 100 WHERE code = 'job_admin';
SELECT is((SELECT sort_order >= 100 FROM positions WHERE code = 'job_admin'), true, 'om changes positions');
SELECT lives_ok(pg_temp.tier_payload(), 'om saves tier rules');
SELECT pg_temp.as_user('a0');
UPDATE profiles SET is_active = false WHERE username = 'ownerom_a4';
SELECT is((SELECT is_active FROM profiles WHERE username = 'ownerom_a4'), false, 'owner disables an account');

-- ---------------------------------------------------------------- admin / recorder / viewer
SELECT pg_temp.as_user('a3');
SELECT throws_ok($$UPDATE tier_rules SET change_reason = change_reason$$, '42501', NULL, 'admin cannot change tier rules');
SELECT pg_temp.as_user('a5');
UPDATE profiles SET display_name = 'viewer แก้ สมมติ' WHERE username = 'ownerom_a5';
SELECT is(pg_temp.name_of('a5'), 'ผู้ชม สมมติ', 'viewer cannot edit profiles');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
