-- M60 (20261209100000): นัดหมาย เฟส 1 — ตาราง appointments + RLS + audit + RPC
--   * list_month_appointments: สัญญาส่วนกลางที่ถึงรอบ (is_due) · ไม่รวมสัญญาจบแล้ว / ยกเลิก / พัก / ภูมิภาค
--     + นัดอื่นของเดือน (งานพิเศษ is_due = false)
--   * ensure_routine_appointment idempotent · AP001 ไม่ถึงรอบ
--   * record_appointment_call: +1 ครั้ง · เวลาทุก 30 นาที · scheduled ต้องมีวัน (AP009) · AP005
--   * คะแนน = ลูกค้าประเมินบริการเดือนก่อน (เจ้าของ 9 ธ.ค.): กรอกได้ก่อน done · rated_service_month = เดือนก่อน
--     · สัญญาเริ่มเดือนนี้ → AP008 · สัญญาต่ออายุเริ่มเดือนนี้ → ได้ · list ส่ง has_prior_service
--   * ล็อกประตูหลัง (REST ตรง): done ต้องผ่านปุ่ม (AP005) · call_count ระบบนับเอง · routine ต้องถึงรอบ (AP001)
--   * set_appointment_done: done_at/done_by · ยกเลิกกลับ scheduled คะแนนคงอยู่
--   * ด่าน AP002 planner · AP003 ทีมไม่ใช้งาน · AP004 แก้ช่องตั้งต้น
--   * สิทธิ์: host ทุกแถว · admin เขียนเฉพาะขอบเขต · recorder อ่านอย่างเดียว (ตามขอบเขต) · viewer 0 แถว · anon ไม่มีสิทธิ์
--   * audit_log: แถว appointments มี contract_id + month_key ของรอบ
-- ผู้ใช้/ลูกค้า/สัญญา/ทีม ทั้งหมดเป็นข้อมูลสมมติ
-- a1 host · a2 admin (central) · a3 recorder (central) · a4 recorder (province) · a5 viewer
BEGIN;
-- M67 (20261211100000) ถอน EXECUTE set_appointment_done จาก authenticated — เทสนี้ยังตรวจตัวฟังก์ชัน/ด่านตาราง (เก็บไว้เฟส 2)
-- จึงคืนสิทธิ์ชั่วคราวใน transaction ของเทส (ROLLBACK ท้ายไฟล์)
GRANT EXECUTE ON FUNCTION public.set_appointment_done(uuid, boolean) TO authenticated;
SELECT plan(76);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@appt.test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'โฮสต์ สมมติ',     'appt_a1', 'host',     '{central,province}'),
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',    'appt_a2', 'admin',    '{central}'),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'appt_a3', 'recorder', '{central}'),
  ('00000000-0000-0000-0000-0000000000a4', 'หัวหน้างาน ภูมิภาค', 'appt_a4', 'recorder', '{province}'),
  ('00000000-0000-0000-0000-0000000000a5', 'ผู้ชม สมมติ',      'appt_a5', 'viewer',   '{central}');

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
-- รายชื่อเดือน ธ.ค. 2026 เฉพาะสัญญาทดสอบ (ฐานในเครื่องอาจมีข้อมูลสมมติของ session อื่น)
CREATE FUNCTION pg_temp.lst() RETURNS TABLE (contract_no text, kind text, is_due boolean, appointment_id uuid)
  LANGUAGE sql AS
  $$ SELECT l.contract_no, l.kind, l.is_due, l.appointment_id
       FROM public.list_month_appointments('2026-12-15') l
      WHERE l.contract_no LIKE 'APPT-%' ORDER BY 1, 2 $$;
GRANT EXECUTE ON FUNCTION pg_temp.lst() TO PUBLIC;
CREATE FUNCTION pg_temp.appt(p_contract text, p_kind text DEFAULT 'routine') RETURNS uuid LANGUAGE sql AS
  $$ SELECT a.id FROM public.appointments a
      WHERE a.contract_id = pg_temp.id(p_contract) AND a.kind = p_kind AND a.service_month = '2026-12-01'
      ORDER BY a.created_at LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.appt(text, text) TO PUBLIC;
CREATE FUNCTION pg_temp.visible() RETURNS int LANGUAGE sql AS
  $$ SELECT count(*)::int FROM public.appointments a
      WHERE a.contract_id IN (pg_temp.id('d1'), pg_temp.id('d4')) $$;
GRANT EXECUTE ON FUNCTION pg_temp.visible() TO PUBLIC;

INSERT INTO customers (id, branch_id, name, phone) VALUES
  (pg_temp.id('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1),
   'ลูกค้านัดหมาย สมมติ', '080-000-0000'),
  (pg_temp.id('c2'), (SELECT id FROM branches WHERE division = 'province' ORDER BY name LIMIT 1),
   'ลูกค้าภูมิภาค สมมติ', NULL);
INSERT INTO customer_phones (customer_id, phone, label) VALUES (pg_temp.id('c1'), '081-000-0009', 'สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status, cancelled_at) VALUES
  (pg_temp.id('d1'), pg_temp.id('c1'), 'APPT-1', '2026-01-15', 12, 24000, 'active', NULL),  -- ถึงรอบ ธ.ค. (เดือนสุดท้าย)
  (pg_temp.id('d2'), pg_temp.id('c1'), 'APPT-2', '2025-01-15', 12, 24000, 'active', NULL),  -- จบ ธ.ค. 2025
  (pg_temp.id('d3'), pg_temp.id('c1'), 'APPT-3', '2026-06-01', 12, 24000, 'active', NULL),  -- พักตั้งแต่ พ.ย.
  (pg_temp.id('d4'), pg_temp.id('c2'), 'APPT-4', '2026-06-01', 12, 24000, 'active', NULL),  -- ภูมิภาค
  (pg_temp.id('d5'), pg_temp.id('c1'), 'APPT-5', '2026-03-01', 36, 24000, 'expired_pending_collection', NULL),
  (pg_temp.id('d6'), pg_temp.id('c1'), 'APPT-6', '2026-03-01', 12, 24000, 'cancelled', now()),
  (pg_temp.id('d7'), pg_temp.id('c1'), 'APPT-7', '2026-12-01', 12, 24000, 'active', NULL);   -- เริ่มเดือนนี้ (ไม่มีบริการเดือนก่อน)
-- สัญญาต่ออายุจาก APPT-1 เริ่มเดือนนี้ → บริการเดือนก่อนมาจากสัญญาเดิม (insert ด้วย postgres · ด่าน M28 ใช้กับผู้ใช้ล็อกอิน)
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status, renewed_from_contract_id)
VALUES (pg_temp.id('d8'), pg_temp.id('c1'), 'APPT-8', '2026-12-01', 12, 24000, 'active', pg_temp.id('d1'));
INSERT INTO contract_pauses (contract_id, paused_from, reason) VALUES (pg_temp.id('d3'), '2026-11-10', 'สมมติ');
INSERT INTO teams (id, code, name, kind, is_active) VALUES (pg_temp.id('e9'), 'APPT-T', 'ทีมพัก สมมติ', 'service', false);

-- ---------------------------------------------------------------- โครงสร้าง
SELECT has_table('public', 'appointments', 'appointments table exists');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.appointments'::regclass), true, 'RLS enabled');
SELECT is(has_table_privilege('anon', 'public.appointments', 'SELECT'), false, 'anon has no SELECT grant');
SELECT is(has_function_privilege('anon', 'public.list_month_appointments(date)', 'EXECUTE'), false,
  'anon cannot execute list_month_appointments');
SELECT is((SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.appointments'::regclass
            AND tgname = 'audit_appointments'), 1, 'audit trigger attached');

-- ---------------------------------------------------------------- admin (a2)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a2');

SELECT results_eq('SELECT contract_no, kind, is_due FROM pg_temp.lst()',
  $$VALUES ('APPT-1'::text, 'routine'::text, true), ('APPT-5', 'routine', true),
            ('APPT-7', 'routine', true), ('APPT-8', 'routine', true)$$,
  'due list = central contracts in service month (no ended / paused / cancelled / province)');
SELECT is((SELECT count(*)::int FROM pg_temp.lst() WHERE appointment_id IS NULL), 4,
  'no rows are created in advance');
SELECT results_eq($$SELECT contract_no, has_prior_service, rated_service_month
                      FROM public.list_month_appointments('2026-12-01')
                     WHERE contract_no IN ('APPT-1', 'APPT-7', 'APPT-8') ORDER BY 1$$,
  $$VALUES ('APPT-1'::text, true, '2026-11-01'::date), ('APPT-7', false, '2026-11-01'), ('APPT-8', true, '2026-11-01')$$,
  'list tells which contracts can be rated (started this month = no · renewal = yes) and the rated month');
SELECT is((SELECT phones FROM public.list_month_appointments('2026-12-01') WHERE contract_no = 'APPT-1'),
  ARRAY['081-000-0009'], 'phones come from customer_phones');
SELECT is((SELECT last_service_month FROM public.list_month_appointments('2026-12-01') WHERE contract_no = 'APPT-1'),
  '2026-12-01'::date, 'last_service_month = start month + term - 1');

SELECT lives_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d1'), '2026-12-20')$$, 'admin ensures routine row');
SELECT lives_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d1'), '2026-12-01')$$, 'ensure again is fine');
SELECT is((SELECT count(*)::int FROM appointments WHERE contract_id = pg_temp.id('d1')), 1, 'ensure is idempotent');
SELECT is((SELECT planner_id FROM appointments WHERE id = pg_temp.appt('d1')), pg_temp.id('a2'),
  'planner defaults to the admin who created it');
SELECT is((SELECT appointment_id FROM pg_temp.lst() WHERE contract_no = 'APPT-1'), pg_temp.appt('d1'),
  'list links the saved row');
SELECT throws_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d2'), '2026-12-01')$$,
  'AP001', NULL, 'ended contract is not due');
SELECT throws_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d3'), '2026-12-01')$$,
  'AP001', NULL, 'paused contract is not due');

-- ผลการโทร
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'unreachable', '2026-12-03')$$,
  'record unreachable call');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled', NULL, '2026-12-10', '09:30',
                  (SELECT id FROM teams WHERE code = 'A'), '  สมมติ  ',
                  p_rating_skip_code => 'customer_declined')$$, 'record scheduled call (M68: no score → reason)');
SELECT results_eq($$SELECT call_status, call_count, appt_time, note, callback_date IS NULL, last_called_at IS NOT NULL
                      FROM appointments WHERE id = pg_temp.appt('d1')$$,
  $$VALUES ('scheduled'::text, 2, '09:30'::time, 'สมมติ'::text, true, true)$$,
  'call count +1 per call, form values replace, note trimmed');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled', NULL, '2026-12-10', '09:15',
                   p_rating_skip_code => 'customer_declined')$$,
  '23514', NULL, 'time must be on a 30-minute step');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled')$$,
  'AP009', 'กรุณาใส่วันนัด', 'scheduled needs a date (AP code, not raw CHECK)');
SELECT throws_ok($$UPDATE appointments SET call_status = 'scheduled', appt_date = NULL, appt_time = NULL
                    WHERE id = pg_temp.appt('d1')$$, 'AP009', NULL, 'direct update: scheduled needs a date too');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled', NULL, '2026-12-10', '09:30',
                  (SELECT id FROM teams WHERE code = 'A'), 'สมมติ', 4::smallint, '  เดือนก่อนดี สมมติ  ')$$,
  'score is taken while booking (before done)');
SELECT results_eq($$SELECT call_status, call_count, satisfaction_score, satisfaction_comment, rated_service_month,
                           satisfaction_at IS NOT NULL
                      FROM appointments WHERE id = pg_temp.appt('d1')$$,
  $$VALUES ('scheduled'::text, 3, 4::smallint, 'เดือนก่อนดี สมมติ'::text, '2026-11-01'::date, true)$$,
  'score belongs to the previous service month');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'done')$$,
  'AP005', NULL, 'done is not a call result');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'bogus')$$,
  '22023', NULL, 'unknown status');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.id('ff'), 'pending')$$,
  'AP007', NULL, 'unknown appointment');

-- ทำบริการเสร็จแล้ว + คะแนน
SELECT lives_ok($$SELECT public.set_appointment_done(pg_temp.appt('d1'))$$, 'mark done');
SELECT results_eq($$SELECT call_status, done_by, done_at IS NOT NULL FROM appointments WHERE id = pg_temp.appt('d1')$$,
  $$VALUES ('done'::text, '00000000-0000-0000-0000-0000000000a2'::uuid, true)$$, 'done_at / done_by set');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), NULL, NULL, '2026-12-10', '09:30',
                  (SELECT id FROM teams WHERE code = 'A'), 'สมมติ', 5::smallint, 'ดีมาก สมมติ')$$,
  'final call records satisfaction');
SELECT results_eq($$SELECT call_status, call_count, satisfaction_score, satisfaction_at IS NOT NULL
                      FROM appointments WHERE id = pg_temp.appt('d1')$$,
  $$VALUES ('done'::text, 4, 5::smallint, true)$$, 'status stays done, score saved');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'pending')$$,
  'AP005', NULL, 'cannot change status of a done job by call');
SELECT throws_ok($$UPDATE appointments SET satisfaction_score = 6 WHERE id = pg_temp.appt('d1')$$,
  '23514', NULL, 'score is 1-5');
SELECT lives_ok($$SELECT public.set_appointment_done(pg_temp.appt('d1'), false)$$, 'undo done');
SELECT results_eq($$SELECT call_status, done_at IS NULL, satisfaction_score FROM appointments WHERE id = pg_temp.appt('d1')$$,
  $$VALUES ('scheduled'::text, true, 5::smallint)$$, 'undo → scheduled, score kept');

-- ล็อกประตูหลัง: admin เขียน REST ตรงเลี่ยงกติกาไม่ได้
SELECT throws_ok($$UPDATE appointments SET call_status = 'done' WHERE id = pg_temp.appt('d1')$$,
  'AP005', NULL, 'direct update cannot set done');
SELECT lives_ok($$SELECT public.set_appointment_done(pg_temp.appt('d1'))$$, 'mark done again by the button');
SELECT throws_ok($$UPDATE appointments SET call_status = 'pending' WHERE id = pg_temp.appt('d1')$$,
  'AP005', NULL, 'direct update cannot undo done');
SELECT lives_ok($$SELECT public.set_appointment_done(pg_temp.appt('d1'), false)$$, 'undo by the button');
UPDATE appointments SET call_count = 99, last_called_at = '2020-01-01' WHERE id = pg_temp.appt('d1');
SELECT results_eq($$SELECT call_count, last_called_at > '2020-01-02' FROM appointments WHERE id = pg_temp.appt('d1')$$,
  $$VALUES (4, true)$$, 'direct update cannot change call count / last called time');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month, call_status)
                   VALUES (pg_temp.id('d1'), 'follow_up', '2026-12-01', 'done')$$,
  'AP005', NULL, 'direct insert cannot start as done');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                   VALUES (pg_temp.id('d2'), 'routine', '2026-12-01')$$,
  'AP001', NULL, 'direct insert of routine for a contract not in service is refused');

-- คะแนนเดือนก่อน: สัญญาเริ่มเดือนนี้ไม่มีให้ประเมิน · สัญญาต่ออายุมี
SELECT lives_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d7'), '2026-12-01')$$, 'new contract is due');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d7'), 'pending', NULL, NULL, NULL, NULL, NULL,
                   5::smallint)$$, 'AP008', 'ยังไม่มีบริการเดือนก่อน — ให้คะแนนความพึงพอใจไม่ได้',
  'no previous service month → no score');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d7'), 'pending', NULL, NULL, NULL, NULL, NULL,
                   NULL, 'ความเห็น สมมติ')$$, 'AP008', NULL, 'no previous service month → no comment either');
SELECT throws_ok($$UPDATE appointments SET satisfaction_score = 5 WHERE id = pg_temp.appt('d7')$$,
  'AP008', NULL, 'direct update cannot rate either');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d7'), 'pending', '2026-12-05')$$,
  'call without a score is fine');
SELECT is((SELECT call_count FROM appointments WHERE id = pg_temp.appt('d7')), 1, 'failed calls are not counted');
SELECT lives_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d8'), '2026-12-01')$$, 'renewal is due');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d8'), 'pending', NULL, NULL, NULL, NULL, NULL,
                  3::smallint)$$, 'renewal starting this month can rate (service came from the old contract)');
SELECT is((SELECT rated_service_month FROM appointments WHERE id = pg_temp.appt('d8')), '2026-11-01'::date,
  'renewal score is for the previous month');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d8'), 'pending')$$, 'clearing the score');
SELECT results_eq($$SELECT satisfaction_score, rated_service_month, satisfaction_at FROM appointments
                     WHERE id = pg_temp.appt('d8')$$,
  $$VALUES (NULL::smallint, NULL::date, NULL::timestamptz)$$, 'cleared score clears the rated month');

-- งานพิเศษ + ด่าน
SELECT lives_ok($$INSERT INTO appointments (contract_id, kind, service_month, note)
                  VALUES (pg_temp.id('d1'), 'complain', '2026-12-01', 'สมมติ')$$, 'admin adds a special job');
SELECT results_eq('SELECT contract_no, kind, is_due FROM pg_temp.lst()',
  $$VALUES ('APPT-1'::text, 'complain'::text, false), ('APPT-1', 'routine', true), ('APPT-5', 'routine', true),
            ('APPT-7', 'routine', true), ('APPT-8', 'routine', true)$$,
  'special job appears in the month list');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                   VALUES (pg_temp.id('d1'), 'routine', '2026-12-01')$$, '23505', NULL, 'routine is unique per month');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                   VALUES (pg_temp.id('d1'), 'complain', '2026-12-05')$$, '23514', NULL, 'month must be day 1');
SELECT throws_ok($$UPDATE appointments SET service_month = '2027-01-01' WHERE id = pg_temp.appt('d1')$$,
  'AP004', NULL, 'month cannot change');
SELECT throws_ok($$UPDATE appointments SET planner_id = pg_temp.id('a3') WHERE id = pg_temp.appt('d1')$$,
  'AP002', NULL, 'planner must be admin/host');
SELECT throws_ok($$UPDATE appointments SET team_id = pg_temp.id('e9') WHERE id = pg_temp.appt('d1')$$,
  'AP003', NULL, 'inactive team is refused');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                   VALUES (pg_temp.id('d4'), 'complain', '2026-12-01')$$, '42501', NULL,
  'admin cannot write out-of-scope (province) contract');

-- ---------------------------------------------------------------- host (a1)
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                  VALUES (pg_temp.id('d4'), 'follow_up', '2026-12-01')$$, 'host writes any branch');
SELECT is(pg_temp.visible(), 3, 'host sees all rows');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                   VALUES (pg_temp.id('d4'), 'routine', '2026-12-01')$$,
  'AP001', NULL, 'direct insert of routine for a province contract is refused, even for host');
SELECT throws_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d4'), '2026-12-01')$$,
  'AP001', NULL, 'province contract is not due (central only), even for host');

-- ---------------------------------------------------------------- recorder (a3 central · a4 province)
SELECT pg_temp.as_user('a3');
SELECT is(pg_temp.visible(), 2, 'central recorder sees central rows only');
SELECT is((SELECT count(*)::int FROM pg_temp.lst()), 5, 'recorder can read the month list');
SELECT throws_ok($$INSERT INTO appointments (contract_id, kind, service_month)
                   VALUES (pg_temp.id('d1'), 'complain', '2026-12-01')$$, '42501', NULL, 'recorder cannot insert');
UPDATE appointments SET note = 'แก้โดย recorder' WHERE id = pg_temp.appt('d1');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'pending')$$,
  '42501', NULL, 'recorder cannot record calls');
SELECT pg_temp.as_user('a4');
SELECT is(pg_temp.visible(), 1, 'province recorder sees only its scope');

-- ---------------------------------------------------------------- viewer (a5)
SELECT pg_temp.as_user('a5');
SELECT is(pg_temp.visible(), 0, 'viewer reads no appointments');
SELECT throws_ok($$SELECT * FROM public.list_month_appointments('2026-12-01')$$, '42501', NULL,
  'viewer cannot call the month list');

-- ---------------------------------------------------------------- anon
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.appointments$$, '42501', NULL, 'anon has no access');
RESET ROLE;

-- ---------------------------------------------------------------- ผลหลังจบ (postgres)
SELECT is((SELECT note FROM appointments WHERE id = pg_temp.appt('d1')), 'สมมติ',
  'recorder update changed nothing (RLS)');
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'appointments' AND contract_id = pg_temp.id('d1')
            AND month_key = '2026-12' AND branch_id = (SELECT branch_id FROM customers WHERE id = pg_temp.id('c1'))) >= 6,
  'audit rows carry contract, month and branch');

SELECT * FROM finish();
ROLLBACK;
