-- M64b (20261210140000): แก้ชื่อลูกค้าได้ทุกสัญญา
--   * rename_customer_for_contract: New · Renew ผูก · Renew ไม่ผูก · ชื่อเดิมลงประวัติพร้อมสัญญา
--   * สัญญาปิด/ยกเลิก: admin → AG007 · host ได้
--   * ตัวเดิม rename_customer_for_renewal เรียกตัวกลางต่อ (ใช้กับ New ได้แล้ว)
--   * recorder / viewer → 42501 · anon ไม่มีสิทธิ์เรียก
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ
BEGIN;
SELECT plan(16);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@renameany.test.local'
  FROM unnest(ARRAY['a1','a2','a3','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'โฮสต์ สมมติ',     'renameany_a1', 'host',     '{central,province}'),
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',    'renameany_a2', 'admin',    '{central}'),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'renameany_a3', 'recorder', '{central}'),
  ('00000000-0000-0000-0000-0000000000a5', 'ผู้ชม สมมติ',      'renameany_a5', 'viewer',   '{central}');

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE FUNCTION pg_temp.cname(p text) RETURNS text LANGUAGE sql AS
  $$ SELECT name FROM public.customers WHERE id = pg_temp.sid(p) $$;
GRANT EXECUTE ON FUNCTION pg_temp.cname(text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าใหม่ สมมติ'),
  (pg_temp.sid('c2'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าต่อไม่ผูก สมมติ'),
  (pg_temp.sid('c3'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าปิดสัญญา สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, sale_type, status) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'ANY-NEW',      '2026-01-15', 12, 30000, 'new',   'active'),
  (pg_temp.sid('d2'), pg_temp.sid('c2'), 'ANY-RENEW-NL', '2026-01-15', 12, 30000, 'renew', 'active'),
  (pg_temp.sid('d3'), pg_temp.sid('c3'), 'ANY-CLOSED',   '2024-01-15', 12, 30000, 'new',   'closed');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, sale_type, status, cancelled_at) VALUES
  (pg_temp.sid('d4'), pg_temp.sid('c3'), 'ANY-CANCELLED', '2025-01-15', 12, 30000, 'new', 'cancelled', now());

SELECT is(has_function_privilege('anon', 'public.rename_customer_for_contract(uuid, text, boolean)', 'EXECUTE'), false,
  'anon cannot call the new RPC');
SELECT is(has_function_privilege('anon', 'public.rename_customer_for_renewal(uuid, text, boolean)', 'EXECUTE'), false,
  'anon still cannot call the old RPC name');

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a2');
SELECT lives_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d1'), 'ลูกค้าใหม่ชื่อใหม่ สมมติ')$$,
  'admin renames through a New contract');
SELECT is(pg_temp.cname('c1'), 'ลูกค้าใหม่ชื่อใหม่ สมมติ', 'name changed');
SELECT lives_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d2'), 'ลูกค้าต่อชื่อใหม่ สมมติ')$$,
  'admin renames through an unlinked Renew contract');
SELECT results_eq($$SELECT old_name, contract_id FROM customer_name_history WHERE customer_id = pg_temp.sid('c2')$$,
  $$VALUES ('ลูกค้าต่อไม่ผูก สมมติ'::text, '00000000-0000-0000-0000-0000000000d2'::uuid)$$,
  'old name kept with the contract used');
SELECT lives_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d1'), 'ลูกค้าใหม่ชื่อสาม สมมติ')$$,
  'old RPC name (screen 0.14.6) now works for any contract');
SELECT is(pg_temp.cname('c1'), 'ลูกค้าใหม่ชื่อสาม สมมติ', 'old RPC name renamed through the new logic');
SELECT throws_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d3'), 'ปิดแล้วชื่อใหม่ สมมติ')$$,
  'AG007', NULL, 'admin cannot rename through a closed contract');
SELECT throws_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d4'), 'ยกเลิกแล้วชื่อใหม่ สมมติ')$$,
  'AG007', NULL, 'admin cannot rename through a cancelled contract');
SELECT throws_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d1'), 'ลูกค้าต่อชื่อใหม่ สมมติ')$$,
  'CN002', NULL, 'name clash still needs confirmation');
SELECT throws_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d1'), '  ')$$,
  'CN003', NULL, 'blank name still refused');

SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d3'), 'ปิดแล้วชื่อใหม่ สมมติ')$$,
  'host renames through a closed contract');

SELECT pg_temp.as_user('a3');
SELECT throws_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d1'), 'หัวหน้างาน สมมติ')$$,
  '42501', NULL, 'recorder cannot rename');
SELECT pg_temp.as_user('a5');
SELECT throws_ok($$SELECT public.rename_customer_for_contract(pg_temp.sid('d1'), 'ผู้ชม สมมติ')$$,
  '42501', NULL, 'viewer cannot rename');
RESET ROLE;

SELECT is(pg_temp.cname('c3'), 'ปิดแล้วชื่อใหม่ สมมติ', 'closed contract customer renamed by host only');

SELECT * FROM finish();
ROLLBACK;
