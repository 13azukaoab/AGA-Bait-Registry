-- M67 (20261211100000): "ทำบริการแล้ว" มาจากผลบริการ (list_month_appointments.service_done_on)
--   * routine: ผลบริการ routine ครั้งแรกของสัญญาในรอบเดือน · การเข้าชดเชยนับเดือนที่ชดเชยให้ · เดือนอื่น/งานแก้ปัญหาไม่นับ
--   * งานพิเศษ: การเข้าครั้งแรกตั้งแต่วันนัด (ไม่มีวันนัด = ต้นรอบเดือน) ภายใน 2 เดือน
--   * viewer / anon เรียกไม่ได้ · set_appointment_done ถูกถอนสิทธิ์ (42501)
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(14);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@apptdone.test.local'
  FROM unnest(ARRAY['a2','a3','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',    'apptdone_a2', 'admin',    '{central}'),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'apptdone_a3', 'recorder', '{central}'),
  ('00000000-0000-0000-0000-0000000000a5', 'ผู้ชม สมมติ',      'apptdone_a5', 'viewer',   '{central}');

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE FUNCTION pg_temp.done(p_month date, p_no text, p_kind text DEFAULT 'routine') RETURNS date LANGUAGE sql AS
  $$ SELECT l.service_done_on FROM public.list_month_appointments(p_month) l
      WHERE l.contract_no = p_no AND l.kind = p_kind $$;
GRANT EXECUTE ON FUNCTION pg_temp.done(date, text, text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.id('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้านัด สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  (pg_temp.id('d1'), pg_temp.id('c1'), 'DONE-1', '2026-01-15', 12, 30000),   -- มีผลบริการ ธ.ค.
  (pg_temp.id('d2'), pg_temp.id('c1'), 'DONE-2', '2026-01-15', 12, 30000),   -- ไม่มีผลบริการ
  (pg_temp.id('d3'), pg_temp.id('c1'), 'DONE-3', '2026-01-15', 24, 30000);   -- ชดเชย ธ.ค. ทำ ม.ค. (ถึงรอบ ม.ค. ด้วย)
INSERT INTO visits (contract_id, visit_date, visit_type, start_time, end_time, makeup_for_month) VALUES
  (pg_temp.id('d1'), '2026-11-10', 'routine', '09:00', '10:00', NULL),        -- เดือนอื่น
  (pg_temp.id('d1'), '2026-12-03', 'problem', '09:00', '10:00', NULL),        -- ไม่ใช่ routine
  (pg_temp.id('d1'), '2026-12-08', 'routine', '09:00', '10:00', NULL),
  (pg_temp.id('d1'), '2026-12-20', 'routine', '09:00', '10:00', NULL),
  (pg_temp.id('d2'), '2026-12-03', 'problem', '09:00', '10:00', NULL);
-- การเข้าชดเชย: ข้ามด่านตรวจเดือนชดเชย (ข้อมูลสมมติของเทสนี้ ไม่ได้ตั้งรายการตกบริการ)
SET LOCAL session_replication_role = replica;
INSERT INTO visits (contract_id, visit_date, visit_type, start_time, end_time, makeup_for_month) VALUES
  (pg_temp.id('d3'), '2027-01-05', 'routine', '09:00', '10:00', '2026-12-01');
SET LOCAL session_replication_role = origin;
INSERT INTO appointments (contract_id, kind, service_month, appt_date) VALUES
  (pg_temp.id('d1'), 'complain', '2026-12-01', '2026-12-15'),
  (pg_temp.id('d2'), 'follow_up', '2026-12-01', NULL),
  (pg_temp.id('d2'), 'renew', '2026-12-01', NULL),
  (pg_temp.id('d1'), 'new', '2026-12-01', '2027-02-05');
-- วันที่สร้างนัด (ข้อมูลสมมติ · trigger ตั้งเวลาเองตอน INSERT จึงปรับด้วย replica)
SET LOCAL session_replication_role = replica;
UPDATE appointments SET created_at = '2026-12-02 10:00+07' WHERE contract_id = pg_temp.id('d2') AND kind = 'follow_up';
UPDATE appointments SET created_at = '2026-12-18 10:00+07' WHERE contract_id = pg_temp.id('d2') AND kind = 'renew';
SET LOCAL session_replication_role = origin;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a2');
SELECT is(pg_temp.done('2026-12-01', 'DONE-1'), '2026-12-08'::date, 'routine: first routine visit of the month');
SELECT is(pg_temp.done('2026-11-01', 'DONE-1'), '2026-11-10'::date, 'routine: each month uses its own visits');
SELECT is(pg_temp.done('2026-12-01', 'DONE-2'), NULL::date, 'routine: a problem visit does not count, no visit = NULL');
SELECT is(pg_temp.done('2026-12-01', 'DONE-3'), '2027-01-05'::date, 'routine: a makeup visit counts for the month it makes up');
SELECT is(pg_temp.done('2027-01-01', 'DONE-3'), NULL::date, 'routine: the makeup visit does not count for its own month');
SELECT is(pg_temp.done('2026-12-01', 'DONE-1', 'complain'), '2026-12-20'::date,
  'special job: first visit on/after the appointment date (any visit type)');
SELECT is(pg_temp.done('2026-12-01', 'DONE-2', 'follow_up'), '2026-12-03'::date,
  'special job without a date: first visit from the day it was created');
SELECT is(pg_temp.done('2026-12-01', 'DONE-2', 'renew'), NULL::date,
  'special job created after the only visit is not done (no back-dating)');
SELECT is(pg_temp.done('2026-12-01', 'DONE-1', 'new'), NULL::date,
  'special job: appointment after the 2-month window → visits in the window do not count');
SELECT throws_ok($$SELECT public.set_appointment_done(
                   (SELECT id FROM appointments WHERE contract_id = pg_temp.id('d1') AND kind = 'complain'))$$,
  '42501', NULL, 'the manual done button is gone (no EXECUTE)');

SELECT pg_temp.as_user('a3');
SELECT is(pg_temp.done('2026-12-01', 'DONE-1'), '2026-12-08'::date, 'recorder sees the same done date');
SELECT pg_temp.as_user('a5');
SELECT throws_ok($$SELECT * FROM public.list_month_appointments('2026-12-01')$$, '42501', NULL,
  'viewer cannot read the month list (no visit dates leak)');
RESET ROLE;

SELECT is(has_function_privilege('authenticated', 'public.set_appointment_done(uuid, boolean)', 'EXECUTE'), false,
  'authenticated has no EXECUTE on set_appointment_done');
SELECT is(has_function_privilege('anon', 'public.list_month_appointments(date)', 'EXECUTE'), false,
  'anon cannot call the month list');

SELECT * FROM finish();
ROLLBACK;
