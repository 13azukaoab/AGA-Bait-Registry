-- M64 (20261210130000): แก้ชื่อลูกค้าตอนเปิดงาน Renew ที่ผูกสัญญาเก่า
--   * rename_customer_for_renewal: ลูกค้ารายเดิม (ไม่สร้างใหม่) · ชื่อเดิมลง customer_name_history (ค้นได้)
--   * CN001 ไม่ใช่ Renew ที่ผูก · CN002 ชื่อชน (ยืนยันแล้วผ่าน) · CN003 ชื่อว่าง/ยาว · ชื่อเหมือนเดิม = ไม่ลงประวัติ
--   * สิทธิ์: host ทุกสาขา · admin ในขอบเขต · recorder / viewer / anon ไม่ได้ · ประวัติ viewer อ่านไม่ได้ เขียนตรงไม่ได้
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ
-- a1 host · a2 admin (central) · a3 recorder (central) · a5 viewer
BEGIN;
SELECT plan(28);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@rename.test.local'
  FROM unnest(ARRAY['a1','a2','a3','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'โฮสต์ สมมติ',     'rename_a1', 'host',     '{central,province}'),
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',    'rename_a2', 'admin',    '{central}'),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'rename_a3', 'recorder', '{central}'),
  ('00000000-0000-0000-0000-0000000000a5', 'ผู้ชม สมมติ',      'rename_a5', 'viewer',   '{central}');

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE FUNCTION pg_temp.hist() RETURNS int LANGUAGE sql AS
  $$ SELECT count(*)::int FROM public.customer_name_history WHERE customer_id = pg_temp.sid('c1') $$;
GRANT EXECUTE ON FUNCTION pg_temp.hist() TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ชื่อเดิม สมมติ'),
  (pg_temp.sid('c2'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ชื่อชน สมมติ'),
  (pg_temp.sid('c4'), (SELECT id FROM branches WHERE division = 'province' ORDER BY name LIMIT 1), 'ลูกค้าภูมิภาค สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'RENAME-OLD', '2025-01-15', 12, 30000),
  (pg_temp.sid('d3'), pg_temp.sid('c1'), 'RENAME-NEW', '2026-01-15', 12, 30000),   -- ไม่ผูกสัญญาเก่า
  (pg_temp.sid('d5'), pg_temp.sid('c4'), 'RENAME-PV-OLD', '2025-01-15', 12, 30000);
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, sale_type, renewed_from_contract_id) VALUES
  (pg_temp.sid('d2'), pg_temp.sid('c1'), 'RENAME-RENEW', '2026-01-20', 12, 30000, 'renew', pg_temp.sid('d1')),
  (pg_temp.sid('d6'), pg_temp.sid('c4'), 'RENAME-PV-RENEW', '2026-01-20', 12, 30000, 'renew', pg_temp.sid('d5'));

-- ---------------------------------------------------------------- โครงสร้าง
SELECT has_table('public', 'customer_name_history', 'history table exists');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.customer_name_history'::regclass), true, 'RLS enabled');
SELECT is(has_table_privilege('anon', 'public.customer_name_history', 'SELECT'), false, 'anon has no SELECT grant');

-- ---------------------------------------------------------------- admin (a2 · central)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a2');
SELECT lives_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), '  ชื่อใหม่ สมมติ  ')$$,
  'admin renames the customer of a linked Renew');
SELECT results_eq($$SELECT id, name FROM customers WHERE id = pg_temp.sid('c1')$$,
  $$VALUES ('00000000-0000-0000-0000-0000000000c1'::uuid, 'ชื่อใหม่ สมมติ'::text)$$,
  'same customer row, new name (trimmed)');
SELECT results_eq($$SELECT old_name, new_name, contract_id, changed_by FROM customer_name_history
                     WHERE customer_id = pg_temp.sid('c1')$$,
  $$VALUES ('ชื่อเดิม สมมติ'::text, 'ชื่อใหม่ สมมติ'::text, '00000000-0000-0000-0000-0000000000d2'::uuid,
            '00000000-0000-0000-0000-0000000000a2'::uuid)$$,
  'old name kept in history with the Renew contract and who changed it');
SELECT is((SELECT (public.rename_customer_for_renewal(pg_temp.sid('d2'), 'ชื่อใหม่ สมมติ ') ->> 'changed')::boolean),
  false, 'same name after trim → nothing changes');
SELECT is(pg_temp.hist(), 1, 'no history row for an unchanged name');
SELECT is((SELECT (public.rename_customer_for_renewal(pg_temp.sid('d2'), 'ชื่อใหม่  สมมติ') ->> 'changed')::boolean),
  true, 'own name with only inner spaces changed: no clash with itself, recorded');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), '   ')$$,
  'CN003', 'กรุณาใส่ชื่อลูกค้า', 'blank name refused');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), repeat('ก', 201))$$,
  'CN003', NULL, 'name over 200 characters refused');
SELECT is((SELECT (public.rename_customer_for_renewal(pg_temp.sid('d3'), 'ชื่อใหม่  สมมติ') ->> 'changed')::boolean),
  false, 'M64b: a non-linked contract is accepted too (CN001 retired) — same name, no change');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), 'ชื่อชน  สมมติ')$$,
  'CN002', NULL, 'name clashing with another customer in the branch needs confirmation');
SELECT lives_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), 'ชื่อชน สมมติ', true)$$,
  'confirmed duplicate name is allowed');
SELECT is(pg_temp.hist(), 3, 'second rename recorded');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('ff'), 'ชื่อ สมมติ')$$,
  'AG004', NULL, 'unknown contract → AG004');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d6'), 'ชื่อใหม่ภูมิภาค สมมติ')$$,
  '42501', NULL, 'admin cannot rename out of scope');
SELECT is((SELECT customer_id FROM customer_name_history
            WHERE old_name_key = customer_name_key('ชื่อเดิม  สมมติ')), pg_temp.sid('c1'),
  'old name is searchable (name key)');
SELECT is((SELECT count(*)::int FROM contracts WHERE customer_id = pg_temp.sid('c1') AND id IN (pg_temp.sid('d1'), pg_temp.sid('d2'))), 2,
  'old and Renew contracts stay on the same customer');

-- ---------------------------------------------------------------- recorder / viewer
SELECT pg_temp.as_user('a3');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), 'ชื่อหัวหน้างาน สมมติ')$$,
  '42501', NULL, 'recorder cannot rename');
SELECT is(pg_temp.hist(), 3, 'recorder can read the history');
SELECT pg_temp.as_user('a5');
SELECT is((SELECT count(*)::int FROM customer_name_history), 0, 'viewer reads no history');
SELECT throws_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d2'), 'ชื่อผู้ชม สมมติ')$$,
  '42501', NULL, 'viewer cannot rename');

-- ---------------------------------------------------------------- host
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.rename_customer_for_renewal(pg_temp.sid('d6'), 'ชื่อเดิม สมมติ')$$,
  'same name as a customer of another branch is not a clash (host renames in any branch)');
UPDATE customers SET name = 'แก้ตรง สมมติ' WHERE id = pg_temp.sid('c4');
SELECT results_eq($$SELECT old_name, contract_id FROM customer_name_history
                     WHERE customer_id = pg_temp.sid('c4') ORDER BY changed_at DESC, new_name LIMIT 1$$,
  $$VALUES ('ชื่อเดิม สมมติ'::text, NULL::uuid)$$, 'direct rename still keeps the old name (no contract)');
SELECT throws_ok($$INSERT INTO customer_name_history (customer_id, old_name, new_name)
                   VALUES (pg_temp.sid('c1'), 'ปลอม', 'ปลอม')$$, '42501', NULL, 'history cannot be written directly');

RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.customer_name_history$$, '42501', NULL, 'anon has no access');
RESET ROLE;

-- ---------------------------------------------------------------- audit (postgres)
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'customers' AND row_id = pg_temp.sid('c1')
            AND action = 'update' AND new_data ->> 'name' = 'ชื่อใหม่ สมมติ') >= 1,
  'rename is in audit_log');

SELECT * FROM finish();
ROLLBACK;
