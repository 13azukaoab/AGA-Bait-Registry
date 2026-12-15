-- M70 (20261215100000): เปิดงานได้เฉพาะสาขาส่วนกลาง + HUB · ย้ายสาขาลูกค้า (move_customer_branch)
--   * branches.hub seed 7 สาขา · branch_opens_jobs
--   * BR001 (ลูกค้าใหม่ / สัญญาใหม่ ในสาขานอกรายการ · ทุก role ของแอปรวมเจ้าของ) · MV001 แก้ branch_id ตรงไม่ได้
--   * move_customer_branch: สิทธิ์ (เจ้าของ/OM · admin ในขอบเขตทั้ง 2 สาขา) · MV002–MV005 · ประวัติ + audit_log
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ
-- b1 host owner · b2 admin {central,province} (แบบ AG-02017) · b3 admin {central} · b4 host pm
-- b5 recorder · b6 viewer · b7 host om
BEGIN;
SELECT plan(46);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@branchguard.test.local'
  FROM unnest(ARRAY['b1','b2','b3','b4','b5','b6','b7']) s;
INSERT INTO profiles (user_id, display_name, username, role, position_code, division_scope, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'เจ้าของ สมมติ',    'bg_b1', 'host',     'owner', '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000b2', 'แอดมินสองส่วน สมมติ', 'bg_b2', 'admin',    NULL,    '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000b3', 'แอดมินกลาง สมมติ',  'bg_b3', 'admin',    NULL,    '{central}',          true),
  ('00000000-0000-0000-0000-0000000000b4', 'พีเอ็ม สมมติ',      'bg_b4', 'host',     'pm',    '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000b5', 'หัวหน้างาน สมมติ',  'bg_b5', 'recorder', NULL,    '{central}',          true),
  ('00000000-0000-0000-0000-0000000000b6', 'ผู้ชม สมมติ',       'bg_b6', 'viewer',   NULL,    '{central}',          true),
  ('00000000-0000-0000-0000-0000000000b7', 'โอเอ็ม สมมติ',      'bg_b7', 'host',     'om',    '{central,province}', true);

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE FUNCTION pg_temp.br(p text) RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM public.branches WHERE name = p $$;
GRANT EXECUTE ON FUNCTION pg_temp.br(text) TO PUBLIC;

-- ลูกค้าที่มีอยู่แล้ว (สร้างด้วย postgres = แบบงานนำเข้า · ไม่ผ่านด่าน)
INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), pg_temp.br('นครศรีธรรมราช'), 'ลูกค้าเปิดผิดสาขา สมมติ'),
  (pg_temp.sid('c2'), pg_temp.br('พุทธมณฑล'),     'ลูกค้าชื่อชน สมมติ'),
  (pg_temp.sid('c3'), pg_temp.br('นครปฐม'),       'ลูกค้าชื่อชน สมมติ'),
  (pg_temp.sid('c4'), pg_temp.br('นครปฐม'),       'ลูกค้าเดือนปิด สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'BG-WRONG', '2026-12-01', 12, 30000),
  (pg_temp.sid('d4'), pg_temp.sid('c4'), 'BG-CLOSED', '2026-01-15', 12, 30000);
INSERT INTO month_closures (month_key, scope, closed_at) VALUES ('2026-03', 'central', now()), ('2025-07', 'province', now());

-- ---------------------------------------------------------------- โครงสร้าง + seed
SELECT has_column('public', 'branches', 'hub', 'branches.hub exists');
SELECT results_eq($$SELECT hub, count(*)::int FROM branches WHERE hub IS NOT NULL GROUP BY hub ORDER BY hub$$,
  $$VALUES ('HUB.ขอนแก่น'::text, 3), ('HUB.ภูเก็ต'::text, 4)$$, 'HUB seed: ขอนแก่น 3 · ภูเก็ต 4');
SELECT results_eq($$SELECT name FROM branches WHERE hub = 'HUB.ภูเก็ต' ORDER BY name$$,
  $$VALUES ('กระบี่'::text), ('ตรัง'::text), ('พังงา'::text), ('ภูเก็ต'::text)$$, 'HUB.ภูเก็ต includes ตรัง (owner Q1)');
SELECT is(public.branch_opens_jobs(pg_temp.br('นครปฐม')), true, 'central branch opens jobs');
SELECT is(public.branch_opens_jobs(pg_temp.br('ขอนแก่น')), true, 'HUB branch opens jobs');
SELECT is(public.branch_opens_jobs(pg_temp.br('นครศรีธรรมราช')), false, 'province non-HUB branch does not');
SELECT is(public.branch_opens_jobs(NULL), false, 'NULL branch does not');
SELECT is((SELECT count(*)::int FROM branches WHERE division = 'central' OR hub IS NOT NULL), 31,
  '24 central + 7 HUB = 31 branches open jobs');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.customer_branch_history'::regclass), true,
  'history RLS enabled');
SELECT is(has_table_privilege('anon', 'public.customer_branch_history', 'SELECT'), false, 'anon has no SELECT grant');
SELECT is(has_function_privilege('anon', 'public.move_customer_branch(uuid, uuid, text, boolean)', 'EXECUTE'), false,
  'anon cannot execute move_customer_branch');

-- ---------------------------------------------------------------- BR001 (admin แบบ AG-02017)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('b2');
SELECT throws_ok($$INSERT INTO customers (branch_id, name) VALUES (pg_temp.br('นครศรีธรรมราช'), 'ใหม่ สมมติ')$$,
  'BR001', NULL, 'admin cannot create a customer in a province non-HUB branch');
SELECT lives_ok($$INSERT INTO customers (id, branch_id, name) VALUES (pg_temp.sid('c5'), pg_temp.br('ขอนแก่น'), 'ฮับ สมมติ')$$,
  'admin can create a customer in a HUB branch');
SELECT lives_ok($$INSERT INTO customers (branch_id, name) VALUES (pg_temp.br('พุทธมณฑล'), 'กลาง สมมติ')$$,
  'admin can create a customer in a central branch');
SELECT throws_ok($$INSERT INTO contracts (customer_id, contract_no, start_date, term_months, value_total)
                   VALUES (pg_temp.sid('c1'), 'BG-NEW', '2026-12-10', 12, 10000)$$,
  'BR001', NULL, 'a new contract for a customer in a non-HUB province branch is refused');
SELECT lives_ok($$INSERT INTO contracts (customer_id, contract_no, start_date, term_months, value_total)
                  VALUES (pg_temp.sid('c5'), 'BG-HUB', '2025-06-10', 12, 10000)$$,
  'a new contract for a HUB customer is fine');
SELECT throws_ok($$UPDATE contracts SET customer_id = pg_temp.sid('c1') WHERE contract_no = 'BG-HUB'$$,
  'BR001', NULL, 'moving a contract onto a non-HUB province customer is refused');
SELECT lives_ok($$UPDATE contracts SET value_total = 30001 WHERE id = pg_temp.sid('d1')$$,
  'existing contract in a non-HUB branch can still be edited (rows untouched)');
SELECT throws_ok($$UPDATE customers SET branch_id = pg_temp.br('นครปฐม') WHERE id = pg_temp.sid('c1')$$,
  'MV001', NULL, 'direct branch change blocked (MV001) — the old REST hole');
SELECT lives_ok($$UPDATE customers SET address = 'ที่อยู่ สมมติ' WHERE id = pg_temp.sid('c1')$$,
  'other customer columns still editable');

-- เจ้าของก็ติดกฎ (Q2 a)
SELECT pg_temp.as_user('b1');
SELECT throws_ok($$INSERT INTO customers (branch_id, name) VALUES (pg_temp.br('นครศรีธรรมราช'), 'เจ้าของ สมมติ')$$,
  'BR001', NULL, 'owner is bound by the rule too');
SELECT throws_ok($$UPDATE customers SET branch_id = pg_temp.br('นครปฐม') WHERE id = pg_temp.sid('c1')$$,
  'MV001', NULL, 'owner cannot change branch directly either');

-- ---------------------------------------------------------------- move_customer_branch: สิทธิ์
SELECT pg_temp.as_user('b5');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), 'เหตุผล')$$,
  '42501', NULL, 'recorder cannot move');
SELECT pg_temp.as_user('b6');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), 'เหตุผล')$$,
  '42501', NULL, 'viewer cannot move');
SELECT pg_temp.as_user('b4');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), 'เหตุผล')$$,
  '42501', NULL, 'host pm (not owner/OM) cannot move');
SELECT pg_temp.as_user('b3');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), 'เหตุผล')$$,
  '42501', NULL, 'central-only admin cannot move a customer out of a province branch');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c2'), pg_temp.br('ขอนแก่น'), 'เหตุผล')$$,
  '42501', NULL, 'central-only admin cannot move a customer into a HUB (province) branch');

-- ---------------------------------------------------------------- move_customer_branch: ตรวจค่า (admin b2)
SELECT pg_temp.as_user('b2');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), '   ')$$,
  'MV005', NULL, 'blank reason refused');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), repeat('ก', 501))$$,
  'MV005', NULL, 'reason over 500 characters refused');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('ff'), pg_temp.br('นครปฐม'), 'เหตุผล')$$,
  'MV004', NULL, 'unknown customer → MV004');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c5'), pg_temp.br('นครศรีธรรมราช'), 'เหตุผล')$$,
  'BR001', NULL, 'cannot move into a non-HUB province branch');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c2'), pg_temp.br('นครปฐม'), 'เหตุผล')$$,
  'MV003', NULL, 'same name already in the target branch → MV003');

-- ---------------------------------------------------------------- ย้ายจริง (เคส CT26-0031146)
SELECT is((public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), '  เปิดผิดสาขา  ') ->> 'changed')::boolean,
  true, 'admin (both scopes) moves the customer');
SELECT is((SELECT branch_id FROM customers WHERE id = pg_temp.sid('c1')), pg_temp.br('นครปฐม'), 'branch changed');
SELECT results_eq($$SELECT from_branch_id, to_branch_id, reason, forced_closed, moved_by
                     FROM customer_branch_history WHERE customer_id = pg_temp.sid('c1')$$,
  $$SELECT pg_temp.br('นครศรีธรรมราช'), pg_temp.br('นครปฐม'), 'เปิดผิดสาขา'::text, false,
           '00000000-0000-0000-0000-0000000000b2'::uuid$$,
  'history: from → to, trimmed reason, who');
SELECT is((public.move_customer_branch(pg_temp.sid('c1'), pg_temp.br('นครปฐม'), 'ซ้ำ') ->> 'changed')::boolean,
  false, 'same branch → nothing changes');
SELECT is((SELECT count(*)::int FROM customer_branch_history WHERE customer_id = pg_temp.sid('c1')), 1,
  'no history row for a no-op');
SELECT lives_ok($$INSERT INTO contracts (customer_id, contract_no, start_date, term_months, value_total)
                  VALUES (pg_temp.sid('c1'), 'BG-AFTER', '2026-12-10', 12, 10000)$$,
  'after the move, new contracts for the customer are allowed');
SELECT throws_ok($$INSERT INTO customer_branch_history (customer_id, from_branch_id, to_branch_id, reason)
                   VALUES (pg_temp.sid('c1'), pg_temp.br('นครปฐม'), pg_temp.br('พุทธมณฑล'), 'ปลอม')$$,
  '42501', NULL, 'history cannot be written directly');

-- ---------------------------------------------------------------- MV002 เดือนที่ปิดแล้ว
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c4'), pg_temp.br('พุทธมณฑล'), 'เหตุผล')$$,
  'MV002', NULL, 'service month 2026-03 is closed → MV002');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c4'), pg_temp.br('พุทธมณฑล'), 'เหตุผล', true)$$,
  'MV002', NULL, 'admin force has no effect');
SELECT throws_ok($$SELECT public.move_customer_branch(pg_temp.sid('c5'), pg_temp.br('พุทธมณฑล'), 'เหตุผล')$$,
  'MV002', NULL, 'province (HUB) closed month 2025-07 of the old branch → MV002');
SELECT pg_temp.as_user('b7');
SELECT is(public.move_customer_branch(pg_temp.sid('c4'), pg_temp.br('พุทธมณฑล'), 'เจ้าของสั่ง', true) -> 'forced_closed_months',
  '["2026-03"]'::jsonb, 'OM force moves and reports the closed months');
SELECT is((SELECT forced_closed FROM customer_branch_history WHERE customer_id = pg_temp.sid('c4')), true,
  'history marks the forced move');

-- ---------------------------------------------------------------- อ่านประวัติ + audit
SELECT pg_temp.as_user('b6');
SELECT is((SELECT count(*)::int FROM customer_branch_history), 0, 'viewer reads no history (PDPA)');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'customers' AND row_id = pg_temp.sid('c1') AND action = 'update'
              AND old_data ->> 'branch_id' = pg_temp.br('นครศรีธรรมราช')::text
              AND new_data ->> 'branch_id' = pg_temp.br('นครปฐม')::text
              AND changed_by = '00000000-0000-0000-0000-0000000000b2'),
  1, 'audit_log has the move (old → new branch, who)');

SELECT * FROM finish();
ROLLBACK;
