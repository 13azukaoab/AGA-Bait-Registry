-- M68 (20261211110000): ไม่ให้ดาวได้ แต่ต้องมีเหตุผล (เฉพาะผลโทร นัดสำเร็จ / ขอเลื่อน)
--   * scheduled ไม่มีคะแนน + ไม่มีเหตุผล → AP010 · มีเหตุผล → ได้ · มีคะแนน → ได้ + ล้างเหตุผล
--   * unreachable ไม่มีอะไร → ได้ · code 'other' ไม่มีข้อความ → AP011
--   * คะแนนจากการโทรครั้งก่อนยังอยู่ → ไม่ต้องมีเหตุผล (ตรวจสถานะสุดท้ายของแถว)
--   * สัญญาไม่มีบริการเดือนก่อน → ระบบใส่ new_customer_no_prev_service ให้เอง
--   * REST ตรงก็ติดกติกาเดียวกัน · list_month_appointments คืนเหตุผล
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(22);

INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'rskip_a2@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ', 'rskip_a2', 'admin', '{central}');

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.appt(p_contract text) RETURNS uuid LANGUAGE sql AS
  $$ SELECT id FROM public.appointments WHERE contract_id = pg_temp.id(p_contract) AND kind = 'routine' $$;
GRANT EXECUTE ON FUNCTION pg_temp.appt(text) TO PUBLIC;
CREATE FUNCTION pg_temp.skip(p_contract text) RETURNS text LANGUAGE sql AS
  $$ SELECT coalesce(rating_skip_code, '-') || '|' || coalesce(rating_skip_note, '-')
       FROM public.appointments WHERE id = pg_temp.appt(p_contract) $$;
GRANT EXECUTE ON FUNCTION pg_temp.skip(text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.id('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าดาว สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  (pg_temp.id('d1'), pg_temp.id('c1'), 'RSKIP-1', '2026-01-15', 12, 30000),   -- มีบริการเดือนก่อน
  (pg_temp.id('d2'), pg_temp.id('c1'), 'RSKIP-2', '2026-12-01', 12, 30000);   -- เริ่มเดือนนี้

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', true);
SELECT lives_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d1'), '2026-12-01')$$, 'routine row d1');
SELECT lives_ok($$SELECT public.ensure_routine_appointment(pg_temp.id('d2'), '2026-12-01')$$, 'routine row d2');

SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'unreachable', '2026-12-05')$$,
  'unreachable without score or reason is fine');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled', NULL, '2026-12-10', '09:00')$$,
  'AP010', 'กรุณาให้คะแนนความพึงพอใจ หรือเลือกเหตุผลที่ไม่ให้คะแนน', 'scheduled without score and reason → AP010');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'postponed', '2026-12-20',
                   p_rating_skip_code => 'other')$$,
  'AP011', 'กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน', 'other without text → AP011');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled', NULL, '2026-12-10', '09:00',
                  p_rating_skip_code => 'customer_declined')$$, 'scheduled with a reason');
SELECT is(pg_temp.skip('d1'), 'customer_declined|-', 'reason saved');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'postponed', '2026-12-20',
                  p_rating_skip_code => 'other', p_rating_skip_note => '  ลูกค้ารีบ สมมติ  ')$$, 'other with text');
SELECT is(pg_temp.skip('d1'), 'other|ลูกค้ารีบ สมมติ', 'other text trimmed');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'scheduled', NULL, '2026-12-10', '09:00',
                  NULL, NULL, 4::smallint, NULL, 'customer_declined', 'ไม่ควรเก็บ')$$, 'scheduled with a score');
SELECT is(pg_temp.skip('d1'), '-|-', 'score given → reason cleared');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'postponed', '2026-12-22',
                  NULL, NULL, NULL, NULL, 4::smallint)$$,
  'later call keeps the earlier score (form sends it back) → no reason needed');
SELECT throws_ok($$UPDATE appointments SET call_status = 'postponed', callback_date = '2026-12-25', satisfaction_score = NULL
                    WHERE id = pg_temp.appt('d1')$$, 'AP010', NULL, 'direct update follows the same rule');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d2'), 'scheduled', NULL, '2026-12-12', '10:00')$$,
  'no previous service month: saved without a reason');
SELECT is((SELECT rating_skip_code FROM public.list_month_appointments('2026-12-01') WHERE contract_no = 'RSKIP-2'),
  'new_customer_no_prev_service', 'reason filled in automatically and returned by the month list');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'postponed', '2026-12-26')$$,
  'AP010', NULL, 'a call that leaves out the earlier score needs a reason again');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'postponed', '2026-12-26',
                   p_rating_skip_code => 'other', p_rating_skip_note => repeat('ก', 201))$$,
  'AP011', NULL, 'reason text over 200 characters → AP011');
SELECT throws_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'postponed', '2026-12-26',
                   p_rating_skip_code => 'bogus')$$, '23514', NULL, 'unknown reason code refused');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d1'), 'unreachable', '2026-12-26',
                  p_rating_skip_note => 'ข้อความลอย สมมติ')$$, 'text without a code on another status');
SELECT is(pg_temp.skip('d1'), '-|-', 'text without a code is not kept');
SELECT lives_ok($$SELECT public.record_appointment_call(pg_temp.appt('d2'), 'postponed', '2026-12-20')$$,
  'postponed on a contract without a previous month: reason filled in');
SELECT is(pg_temp.skip('d2'), 'new_customer_no_prev_service|-', 'auto reason on postponed');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
