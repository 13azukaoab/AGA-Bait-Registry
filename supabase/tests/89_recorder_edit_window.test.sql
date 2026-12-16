-- M72 (20261217110000): หน้าต่างแก้ไขข้อมูลบริการของหัวหน้างาน (recorder) = เดือนนี้ + ย้อน 2 เดือน (RW001)
--   * helper recorder_edit_window_ok(date, timestamptz) — เส้นแบ่งเที่ยงคืนเวลาไทย / เดือนอนาคต
--   * งานปกติ (save_service_visit_points / delete_service_visit / แก้ตรง) · ชดเชย (save_makeup_service_visit)
--     · หลังหมดสัญญา (save_post_term_visit) · ย้ายวันที่เข้า/ออกช่วง · ตารางลูกของการเข้าเก่า
--   * เลข F ของผลตรวจนอกช่วงถูกคำนวณใหม่ได้ เมื่อ recorder บันทึก/ลบผลตรวจในช่วง (ข้อยกเว้น follow_up_no)
--   * host ไม่จำกัด · admin เขียนไม่ได้ (เดิม) · postgres / service_role (ไม่มี auth.uid()) ไม่ติด
-- วันที่ทั้งหมดอิง "เดือนปัจจุบัน" เวลาไทย ผ่าน pg_temp.m(n) = วันที่ 1 ของเดือนปัจจุบัน + n เดือน → ผ่านได้ทุกวัน
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ
-- a1 host (pm) · a2 admin · a3 recorder {central}
--   d1 สัญญาปกติ (เริ่ม m(-12) · 36 เดือน) สถานี b1 (IG 1)
--   d2 สัญญาจบแล้ว (เริ่ม m(-18) · 12 เดือน) ไม่มีการเข้า → ตกบริการทุกเดือน (ชดเชย)
--   d3 สัญญาหมดอายุรอเก็บสถานี (เริ่ม m(-18) · 12 เดือน) สถานี b3 (หลังหมดสัญญา)
BEGIN;
SELECT plan(73);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@editwindow.test.local'
  FROM unnest(ARRAY['a1','a2','a3']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope, position_code) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'พีเอ็ม สมมติ',     'rw_a1', 'host',     '{central,province}', 'pm'),
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',     'rw_a2', 'admin',    '{central}',          NULL),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'rw_a3', 'recorder', '{central}',          NULL);

CREATE FUNCTION pg_temp.m(n int) RETURNS date LANGUAGE sql STABLE AS
  $$ SELECT (date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok') + make_interval(months => n))::date $$;
GRANT EXECUTE ON FUNCTION pg_temp.m(int) TO PUBLIC;
CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', coalesce('00000000-0000-0000-0000-0000000000' || p, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
-- payload ของ save_service_visit_points / save_post_term_visit: routine 1 ครั้ง · จุด 1 (IG) ใส่เหยื่อ 50 ก.
CREATE FUNCTION pg_temp.pl(p_visit text, p_contract text, p_date date, p_extra jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid(p_contract),
                            'visit_date', p_date, 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '10:00',
                            'team_ids', jsonb_build_array((SELECT a FROM _t)),
                            'point_checks', jsonb_build_array(
                              jsonb_build_object('point_no', 1, 'type', 'IG', 'bait_added_g', 50))) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, text, date, jsonb) TO PUBLIC;
-- คำสั่งบันทึกการเข้าชดเชย (payload ของ save_service_visit + makeup_for_month · NULL = เลิกผูก)
CREATE FUNCTION pg_temp.mk(p_visit text, p_date date, p_month date) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.save_makeup_service_visit(%L::jsonb)',
    jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d2'),
                       'visit_date', p_date, 'visit_type', 'routine', 'start_time', '09:00', 'end_time', '10:30',
                       'team_ids', jsonb_build_array((SELECT a FROM _t)), 'skip_all_ag', true,
                       'makeup_for_month', p_month))
$$;
GRANT EXECUTE ON FUNCTION pg_temp.mk(text, date, date) TO PUBLIC;
-- เลข F ของผลตรวจสถานี b1 ในการเข้านั้น
CREATE FUNCTION pg_temp.fno(p_visit text) RETURNS int LANGUAGE sql AS $$
  SELECT sc.follow_up_no FROM public.station_checks sc
   WHERE sc.visit_id = pg_temp.sid(p_visit) AND sc.station_id = pg_temp.sid('b1')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.fno(text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าหน้าต่างแก้ไข สมมติ'),
  (pg_temp.sid('c2'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าชดเชย สมมติ'),
  (pg_temp.sid('c3'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าหลังหมดสัญญา สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status, stations_initialized_at) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'RW-TEST-1', pg_temp.m(-12), 36, 60000, 'active', pg_temp.m(-12)),
  (pg_temp.sid('d2'), pg_temp.sid('c2'), 'RW-TEST-2', pg_temp.m(-18), 12, 24000, 'active', pg_temp.m(-18)),
  (pg_temp.sid('d3'), pg_temp.sid('c3'), 'RW-TEST-3', pg_temp.m(-18) + 9, 12, 40000, 'expired_pending_collection', pg_temp.m(-18) + 9);
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b1'), pg_temp.sid('d1'), 'IG', 1, 'active'),
  (pg_temp.sid('b3'), pg_temp.sid('d3'), 'IG', 1, 'active');
CREATE TEMP TABLE _g (k text PRIMARY KEY, id uuid);
GRANT ALL ON _g TO PUBLIC;

-- ---------------------------------------------------------------- โครงสร้าง
SELECT has_function('public', 'recorder_edit_window_ok', ARRAY['date', 'timestamp with time zone'],
  'helper recorder_edit_window_ok(date, timestamptz) exists');
SELECT has_function('public', 'recorder_edit_window_guard', 'trigger function exists');
SELECT has_trigger('public', 'visits', 'visits_window_guard', 'trigger on visits');
SELECT has_trigger('public', 'station_checks', 'station_checks_window_guard', 'trigger on station_checks');
SELECT has_trigger('public', 'station_works', 'station_works_window_guard', 'trigger on station_works');
SELECT has_trigger('public', 'visit_teams', 'visit_teams_window_guard', 'trigger on visit_teams');
SELECT has_trigger('public', 'station_ag_removals', 'station_ag_removals_window_guard', 'trigger on station_ag_removals');
SELECT has_trigger('public', 'visit_offstation_findings', 'visit_offstation_findings_window_guard',
  'trigger on visit_offstation_findings');
SELECT ok(NOT has_function_privilege('authenticated', 'public.recorder_edit_window_guard()', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.recorder_edit_window_ok(date, timestamptz)', 'EXECUTE'),
  'trigger function is not callable by users · anon cannot call the helper');

-- ---------------------------------------------------------------- helper: เส้นแบ่งเวลาไทย
SELECT is(public.recorder_edit_window_ok('2026-10-01', '2026-12-31 16:59:59+00'), true,
  '31 Dec 2026 23:59:59 Bangkok → October is still open');
SELECT is(public.recorder_edit_window_ok('2026-10-31', '2026-12-31 17:00:00+00'), false,
  '1 Jan 2027 00:00 Bangkok (= 31 Dec 17:00 UTC) → October closes');
SELECT is(public.recorder_edit_window_ok('2026-11-01', '2026-12-31 17:00:00+00'), true,
  '1 Jan 2027 00:00 Bangkok → November is open');
SELECT is(public.recorder_edit_window_ok('2027-01-31', '2026-12-31 17:00:00+00'), true,
  '1 Jan 2027 00:00 Bangkok → any day of January (current month) is open');
SELECT is(public.recorder_edit_window_ok('2027-02-01', '2026-12-31 17:00:00+00'), false,
  'a future month is outside the window');
SELECT ok(public.recorder_edit_window_ok(pg_temp.m(-2))
          AND NOT public.recorder_edit_window_ok(pg_temp.m(-2) - 1)
          AND public.recorder_edit_window_ok(pg_temp.m(1) - 1)
          AND NOT public.recorder_edit_window_ok(pg_temp.m(1)),
  'default now(): window = 1st of month −2 … last day of the current month');

-- ---------------------------------------------------------------- งานปกติ
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e0', 'd1', pg_temp.m(-3) + 4))$$,
  'host saves a visit 3 months ago (no window for host)');

SELECT pg_temp.as_user('a3');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e1', 'd1', pg_temp.m(-1) + 4))$$,
  'recorder saves a visit last month (inside the window)');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e2', 'd1', pg_temp.m(-3) + 4))$$,
  'RW001', NULL, 'recorder cannot create a visit 3 months ago');
SELECT is((SELECT count(*)::int FROM visits WHERE id = pg_temp.sid('e2')), 0, 'the refused save left nothing behind');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e3', 'd1', pg_temp.m(1) + 4))$$,
  'RW001', NULL, 'recorder cannot create a visit in a future month');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e1', 'd1', pg_temp.m(-3) + 5))$$,
  'RW001', NULL, 'recorder cannot move an in-window visit out of the window');
SELECT is((SELECT visit_date FROM visits WHERE id = pg_temp.sid('e1')), pg_temp.m(-1) + 4, 'the visit date is unchanged');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e0', 'd1', pg_temp.m(-1) + 6))$$,
  'RW001', NULL, 'recorder cannot move an old visit into the window');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e0', 'd1', pg_temp.m(-3) + 4, '{"end_time":"11:00"}'))$$,
  'RW001', NULL, 'recorder cannot edit an old visit');
SELECT throws_ok($$UPDATE station_checks SET note = 'แก้ย้อนหลัง' WHERE visit_id = pg_temp.sid('e0')$$,
  'RW001', NULL, 'recorder cannot edit a check of an old visit directly');
SELECT throws_ok($$DELETE FROM station_checks WHERE visit_id = pg_temp.sid('e0')$$,
  'RW001', NULL, 'recorder cannot delete a check of an old visit directly');
SELECT throws_ok($$SELECT public.delete_service_visit(pg_temp.sid('e0'))$$,
  'RW001', NULL, 'recorder cannot delete an old visit');
-- หัวการเข้าเหมือนเดิม (RPC ไม่ UPDATE visits) แก้แค่ผลตรวจ → ด่านของตารางลูกต้องกันเอง
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e0', 'd1', pg_temp.m(-3) + 4,
                     jsonb_build_object('point_checks', jsonb_build_array(
                       jsonb_build_object('point_no', 1, 'type', 'IG', 'bait_added_g', 100)))))$$,
  'RW001', NULL, 'recorder cannot change only the point checks of an old visit (same header)');
SELECT throws_ok($$DELETE FROM visit_teams WHERE visit_id = pg_temp.sid('e0')$$,
  'RW001', NULL, 'recorder cannot remove a team from an old visit directly');
SELECT throws_ok($$INSERT INTO visit_offstation_findings (visit_id, location_kind, location_spot, termite_group)
                   VALUES (pg_temp.sid('e0'), 'outdoor', 'tree', 'subterranean')$$,
  'RW001', NULL, 'recorder cannot add an off-station finding to an old visit directly');
-- ในช่วง: งานติดตั้ง (station_works) + จุดนอกสถานี + ทีม ผ่าน RPC ได้ตามปกติ
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e1', 'd1', pg_temp.m(-1) + 4, jsonb_build_object(
                    'works', jsonb_build_array(
                      jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[2]'::jsonb)),
                    'offstation_findings', jsonb_build_array(
                      jsonb_build_object('id', pg_temp.sid('11'), 'location_kind', 'outdoor', 'location_spot', 'tree',
                                         'termite_group', 'subterranean')))))$$,
  'recorder adds a work + an off-station finding to an in-window visit');
SELECT ok((SELECT count(*) FROM station_works WHERE visit_id = pg_temp.sid('e1')) = 1
          AND (SELECT count(*) FROM visit_offstation_findings WHERE visit_id = pg_temp.sid('e1')) = 1
          AND (SELECT count(*) FROM visit_teams WHERE visit_id = pg_temp.sid('e1')) = 1,
  'in-window child rows saved (station_works / visit_offstation_findings / visit_teams)');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('e1'))$$,
  'recorder deletes an in-window visit (child rows cascade)');
SELECT ok(EXISTS (SELECT 1 FROM visits WHERE id = pg_temp.sid('e0'))
          AND NOT EXISTS (SELECT 1 FROM visits WHERE id = pg_temp.sid('e1'))
          AND (SELECT count(*) FROM station_checks WHERE visit_id = pg_temp.sid('e0')) = 1,
  'old visit and its check are intact · in-window visit is gone');

-- ---------------------------------------------------------------- เลข F ของผลตรวจนอกช่วง (ข้อยกเว้น follow_up_no)
-- ผลตรวจที่ "หลังกว่า" เท่านั้นที่เลขเปลี่ยนเมื่อเพิ่ม/ลบผลตรวจก่อนหน้า → ใช้การเข้าเดือนหน้า (นอกช่วง) ที่ host บันทึก
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e4', 'd1', pg_temp.m(1) + 4))$$,
  'host saves a visit next month (future month, outside the recorder window)');
SELECT is(pg_temp.fno('e4'), 2, 'next-month check is F2 (after the old F1)');
SELECT pg_temp.as_user('a3');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e5', 'd1', pg_temp.m(-1) + 8))$$,
  'recorder saves an in-window check that renumbers a check outside the window');
SELECT is(pg_temp.fno('e4'), 3, 'the out-of-window check was renumbered F2 → F3');
SELECT is(pg_temp.fno('e5'), 2, 'the new in-window check is F2');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('e5'))$$,
  'recorder deletes the in-window visit (cascade + renumber of the out-of-window check)');
SELECT is(pg_temp.fno('e4'), 2, 'the out-of-window check is back to F2');
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e6', 'd1', pg_temp.m(-1) + 8))$$,
  'host saves the same in-window check');
SELECT is(pg_temp.fno('e4'), 3, 'host: out-of-window check renumbered F2 → F3');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('e6'))$$, 'host deletes it again');
SELECT is(pg_temp.fno('e4'), 2, 'host: out-of-window check back to F2');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('e0', 'd1', pg_temp.m(-3) + 4, '{"end_time":"11:00"}'))$$,
  'host edits the old visit');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('e4'))$$, 'host deletes the future-month visit');

-- ---------------------------------------------------------------- ชดเชย (save_makeup_service_visit) — MS008 ยังอยู่ · หน้าต่างเพิ่มขึ้นมา
SELECT pg_temp.as_user('a3');
SELECT lives_ok(pg_temp.mk('e7', pg_temp.m(0), pg_temp.m(-13)), 'recorder records an in-window make-up visit');
SELECT is((SELECT makeup_for_month FROM visits WHERE id = pg_temp.sid('e7')), pg_temp.m(-13), 'make-up is linked');
SELECT throws_ok(pg_temp.mk('e8', pg_temp.m(-3) + 1, pg_temp.m(-12)),
  'RW001', NULL, 'recorder cannot record a make-up visit dated 3 months ago');
SELECT pg_temp.as_user('a1');
SELECT lives_ok(pg_temp.mk('e9', pg_temp.m(-3) + 1, pg_temp.m(-12)), 'host records the same make-up visit');
SELECT pg_temp.as_user('a3');
SELECT throws_ok(pg_temp.mk('e9', pg_temp.m(-3) + 1, NULL),
  'RW001', NULL, 'recorder cannot unlink the old make-up visit');

-- ---------------------------------------------------------------- หลังหมดสัญญา (save_post_term_visit)
SELECT pg_temp.as_user('a1');
INSERT INTO _g SELECT 'g', (public.grant_post_term_service(pg_temp.sid('d3'), 3, 'ทดสอบหน้าต่างแก้ไข') ->> 'grant_id')::uuid;
SELECT pg_temp.as_user('a3');
SELECT lives_ok($$SELECT public.save_post_term_visit(pg_temp.pl('ea', 'd3', pg_temp.m(0)))$$,
  'recorder records an in-window post-term visit');
SELECT is((SELECT post_term_grant_id FROM visits WHERE id = pg_temp.sid('ea')), (SELECT id FROM _g WHERE k = 'g'),
  'post-term visit is linked to the grant');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('eb', 'd3', pg_temp.m(-3) + 1))$$,
  'RW001', NULL, 'recorder cannot record a post-term visit dated 3 months ago');
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.save_post_term_visit(pg_temp.pl('ec', 'd3', pg_temp.m(-3) + 1))$$,
  'host records the same post-term visit');
SELECT pg_temp.as_user('a3');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('ec', 'd3', pg_temp.m(-3) + 1, '{"end_time":"11:00"}'))$$,
  'RW001', NULL, 'recorder cannot edit the old post-term visit');

-- ---------------------------------------------------------------- admin เขียนไม่ได้ (เดิม)
SELECT pg_temp.as_user('a2');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('ed', 'd1', pg_temp.m(0)))$$,
  '42501', NULL, 'admin cannot record service (unchanged)');
SELECT throws_ok($$INSERT INTO visits (contract_id, visit_date, visit_type, start_time, end_time)
                   VALUES (pg_temp.sid('d1'), pg_temp.m(0), 'routine', '09:00', '10:00')$$,
  '42501', NULL, 'admin cannot insert a visit directly (unchanged)');
RESET ROLE;

-- ---------------------------------------------------------------- postgres / service_role (ไม่มี auth.uid()) ไม่ติด
SELECT pg_temp.as_user(NULL);
SELECT lives_ok($$INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time)
                  VALUES (pg_temp.sid('ee'), pg_temp.sid('d1'), pg_temp.m(-6) + 3, 'routine', '09:00', '10:00')$$,
  'postgres (import / system) inserts a visit 6 months ago');
SELECT lives_ok($$UPDATE station_checks SET note = 'แก้โดยระบบ' WHERE visit_id = pg_temp.sid('e0')$$,
  'postgres edits a check of an old visit');
SET LOCAL ROLE service_role;
SELECT lives_ok($$INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time)
                  VALUES (pg_temp.sid('ef'), pg_temp.sid('d1'), pg_temp.m(-6) + 4, 'routine', '09:00', '10:00')$$,
  'service_role inserts a visit 6 months ago');
SELECT lives_ok($$DELETE FROM visits WHERE id = pg_temp.sid('ef')$$, 'service_role deletes it again');
RESET ROLE;

-- ---------------------------------------------------------------- M72b: ตัดสินเดือนที่ตกบริการ (หน้าต่างตามเดือนที่ตก)
RESET ROLE;
SELECT pg_temp.as_user(NULL);
INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c4'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าตกบริการ สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status, stations_initialized_at) VALUES
  (pg_temp.sid('d4'), pg_temp.sid('c4'), 'RW-TEST-4', pg_temp.m(-12), 36, 60000, 'active', pg_temp.m(-12));
INSERT INTO missed_service_resolutions (contract_id, missed_month, kind, reason) VALUES
  (pg_temp.sid('d4'), pg_temp.m(-5), 'waived', 'ไม่ชดเชย สมมติ');
INSERT INTO missed_service_notes (contract_id, missed_month, note) VALUES
  (pg_temp.sid('d4'), pg_temp.m(-6), 'หมายเหตุเก่า สมมติ');
CREATE FUNCTION pg_temp.ms(p_fn text, p_month date, p_extra jsonb DEFAULT '{}') RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.%I(%L::jsonb)', p_fn,
    jsonb_build_object('contract_id', pg_temp.sid('d4'), 'missed_month', p_month) || p_extra)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.ms(text, date, jsonb) TO PUBLIC;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a3');
SELECT lives_ok(pg_temp.ms('resolve_missed_service', pg_temp.m(-1), '{"reason":"ลูกค้าปิดร้าน สมมติ"}'),
  'recorder: waive a missed month inside the window');
SELECT throws_ok(pg_temp.ms('resolve_missed_service', pg_temp.m(-4), '{"reason":"ลูกค้าปิดร้าน สมมติ"}'),
  'RW001', NULL, 'recorder: waive a missed month outside the window → RW001');
SELECT lives_ok(pg_temp.ms('reopen_missed_service', pg_temp.m(-1)),
  'recorder: reopen a waived month inside the window');
SELECT throws_ok(pg_temp.ms('reopen_missed_service', pg_temp.m(-5)),
  'RW001', NULL, 'recorder: reopen a waived month outside the window → RW001');
SELECT lives_ok(pg_temp.ms('save_missed_service_note', pg_temp.m(-1), '{"note":"โทรนัดแล้ว สมมติ"}'),
  'recorder: note on a missed month inside the window');
SELECT throws_ok(pg_temp.ms('save_missed_service_note', pg_temp.m(-4), '{"note":"โทรนัดแล้ว สมมติ"}'),
  'RW001', NULL, 'recorder: note on a missed month outside the window → RW001');
SELECT throws_ok(pg_temp.ms('save_missed_service_note', pg_temp.m(-6), '{"note":""}'),
  'RW001', NULL, 'recorder: deleting a note outside the window → RW001');
SELECT pg_temp.as_user('a1');
SELECT lives_ok(pg_temp.ms('resolve_missed_service', pg_temp.m(-4), '{"reason":"PM ตัดสิน สมมติ"}'),
  'host: waive outside the window');
SELECT lives_ok(pg_temp.ms('reopen_missed_service', pg_temp.m(-5)),
  'host: reopen outside the window');
SELECT lives_ok(pg_temp.ms('save_missed_service_note', pg_temp.m(-6), '{"note":"PM แก้ สมมติ"}'),
  'host: note outside the window');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
