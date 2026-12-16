-- M63 (20261210120000): กล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ)
--   * สัญญายังไม่ตั้งสถานี + follow_up: initialize_contract_stations ก่อน แล้วบันทึกได้ (ไม่ติด SV003 · ยังเป็น follow_up)
--   * pre_existing_ag สร้างกล่อง AG ใช้งาน ไม่ใช่งานติดตั้ง (S) · ตรวจผลในการเข้าเดียวกันได้ = F1 · SV004 ยังบังคับ
--   * แก้/ลบการเข้า: กล่องที่มีผลตรวจในการเข้าอื่น → SV005 · ไม่มี → ลบตาม
--   * ตั้ง/แก้ธงผ่าน REST ไม่ได้ · เรียก helper ตรงไม่ได้
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(40);

-- M72 (20261217110000): this file is not about the recorder edit window (RW001: recorder edits only the current
-- Bangkok month + 2 months back) — switch the window off inside this rolled-back transaction so its fixed dates keep
-- testing what they were written for. The window itself is tested in 89_recorder_edit_window.test.sql.
ALTER TABLE public.visits                    DISABLE TRIGGER visits_window_guard;
ALTER TABLE public.station_checks            DISABLE TRIGGER station_checks_window_guard;
ALTER TABLE public.station_works             DISABLE TRIGGER station_works_window_guard;
ALTER TABLE public.visit_teams               DISABLE TRIGGER visit_teams_window_guard;
ALTER TABLE public.station_ag_removals       DISABLE TRIGGER station_ag_removals_window_guard;
ALTER TABLE public.visit_offstation_findings DISABLE TRIGGER visit_offstation_findings_window_guard;

INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'preag_a3@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'preag_a3', 'recorder', '{central}');

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้ารับงานต่อ สมมติ');
-- สัญญายังไม่ตั้งสถานี (stations_initialized_at = NULL)
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'PREAG-1', '2026-06-01', 12, 30000);
-- สัญญาอื่น (มีสถานีปกติ) ไว้ลองใช้ id ของสถานีอื่น
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  (pg_temp.sid('d2'), pg_temp.sid('c1'), 'PREAG-2', '2026-06-01', 12, 30000, now());
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b9'), pg_temp.sid('d2'), 'AG', 1, 'active');

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
CREATE FUNCTION pg_temp.pl(p_visit text, p_date date, p_extra jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d1'),
                            'visit_date', p_date, 'visit_type', 'follow_up',
                            'start_time', '09:00', 'end_time', '10:00',
                            'team_ids', jsonb_build_array((SELECT a FROM _t))) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, date, jsonb) TO PUBLIC;
-- การเข้า f1: ลงกล่องเดิม e1 + ตรวจผล
CREATE FUNCTION pg_temp.f1(p_pre jsonb, p_checks jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.pl('f1', '2026-12-10', jsonb_build_object('pre_existing_ag', p_pre, 'checks', p_checks,
    'station_labels', jsonb_build_array(jsonb_build_object('station_id', pg_temp.sid('e1'), 'point_label', 'ห้องครัว สมมติ'))))
$$;
GRANT EXECUTE ON FUNCTION pg_temp.f1(jsonb, jsonb) TO PUBLIC;
CREATE FUNCTION pg_temp.e1_check() RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_build_object('station_id', pg_temp.sid('e1'), 'bait_added_g', 50, 'bait_eaten_pct', 25))
$$;
GRANT EXECUTE ON FUNCTION pg_temp.e1_check() TO PUBLIC;

SELECT has_column('public', 'stations', 'pre_existing', 'pre_existing column exists');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);

-- ---------------------------------------------------------------- ยังไม่ตั้งสถานี + follow_up
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.f1(
    jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e1'))), pg_temp.e1_check()))$$,
  'SV003', NULL, 'not set up yet → SV003 (unchanged)');
SELECT lives_ok($$SELECT public.initialize_contract_stations(pg_temp.sid('d1'), '{}', '{}')$$,
  'recorder sets up the contract with 0 IG / 0 IC before a follow-up visit');

-- ---------------------------------------------------------------- ลงกล่องเดิม + ตรวจผล
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.f1(
    jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e1'))), '[]'::jsonb))$$,
  'SV004', NULL, 'a registered box still needs a result (SV004)');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.f1(
    jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e1'))), pg_temp.e1_check()))$$,
  'follow-up visit registers a pre-existing AG box and records its result');
SELECT results_eq($$SELECT type::text, station_no, status::text, pre_existing, registered_visit_id, installed_at, point_label
                      FROM stations WHERE id = pg_temp.sid('e1')$$,
  $$VALUES ('AG'::text, 1, 'active'::text, true, '00000000-0000-0000-0000-0000000000f1'::uuid, NULL::date,
            'ห้องครัว สมมติ'::text)$$,
  'active AG box · flagged pre-existing · no install date · label saved');
SELECT is((SELECT visit_type::text FROM visits WHERE id = pg_temp.sid('f1')), 'follow_up', 'visit stays follow-up');
SELECT is((SELECT follow_up_no FROM station_checks WHERE station_id = pg_temp.sid('e1') AND visit_id = pg_temp.sid('f1')), 1,
  'this result is F1');
SELECT is((SELECT count(*)::int FROM station_works WHERE visit_id = pg_temp.sid('f1')), 0, 'no install work (not S)');
SELECT results_eq($$SELECT install_bait_g, bait_inside_g FROM v_service_materials WHERE visit_id = pg_temp.sid('f1')$$,
  $$VALUES (0, 50)$$, 'no install bait counted · checked bait counted as usual');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.f1(
    jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e1'))), pg_temp.e1_check()))$$,
  'saving the same visit again');
SELECT is((SELECT count(*)::int FROM stations WHERE contract_id = pg_temp.sid('d1')), 1, 'no duplicate box');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-12-10', jsonb_build_object(
    'checks', pg_temp.e1_check(), 'note', 'แก้หมายเหตุ สมมติ')))$$, 'edit without the key');
SELECT is((SELECT count(*)::int FROM stations WHERE id = pg_temp.sid('e1')), 1, 'no key = box kept');

-- ---------------------------------------------------------------- การเข้าครั้งถัดไป
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f2', '2027-01-10', jsonb_build_object(
    'checks', pg_temp.e1_check())))$$, 'next follow-up checks the box like any AG box');
SELECT is((SELECT follow_up_no FROM station_checks WHERE station_id = pg_temp.sid('e1') AND visit_id = pg_temp.sid('f2')), 2,
  'next result is F2');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.f1('[]'::jsonb, '[]'::jsonb))$$,
  'SV005', NULL, 'cannot drop a box that has results in another visit');
SELECT throws_ok($$SELECT public.delete_service_visit(pg_temp.sid('f1'))$$,
  'SV005', NULL, 'cannot delete the registering visit while later visits checked the box');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('f2'))$$, 'delete the later visit first');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.f1('[]'::jsonb, '[]'::jsonb))$$,
  'now the box can be dropped from the list');
SELECT is((SELECT count(*)::int FROM stations WHERE id = pg_temp.sid('e1')), 0, 'box removed with its result');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.f1(
    jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e1'))), pg_temp.e1_check()))$$, 'register it again');
SELECT is((SELECT station_no FROM stations WHERE id = pg_temp.sid('e1')), 1, 'removed box left no trace, number 1 again');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('f1'))$$, 'deleting the registering visit');
SELECT is((SELECT count(*)::int FROM stations WHERE id = pg_temp.sid('e1')), 0, 'its pre-existing box goes with it');

-- ---------------------------------------------------------------- กล่องเดิม + ติดกล่องใหม่ในรอบเดียวกัน
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', '2026-12-12', jsonb_build_object(
    'pre_existing_ag', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e3'))),
    'works', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'AG',
                                                  'station_nos', '[1]'::jsonb)),
    'checks', jsonb_build_array(jsonb_build_object('station_id', pg_temp.sid('e3'), 'bait_added_g', 50)))))$$,
  'old box + new AG install in the same save');
SELECT lives_ok('SET CONSTRAINTS ALL IMMEDIATE', 'deferred visit link is valid');
SET CONSTRAINTS ALL DEFERRED;   -- คืนค่าปกติของ transaction (PostgREST ไม่ตั้ง IMMEDIATE)
SELECT results_eq($$SELECT pre_existing, station_no FROM stations WHERE contract_id = pg_temp.sid('d1') AND type = 'AG'
                     ORDER BY station_no$$,
  $$VALUES (false, 1), (true, 2)$$, 'new install keeps its number, old box takes the next one');
-- การเข้าครั้งหลังถอดกล่องเดิม (ไม่มีแถวผล) → เอาออกจากการเข้าที่ลงไว้ไม่ได้
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', '2027-01-12', jsonb_build_object(
    'skip_all_ag', true,
    'station_statuses', jsonb_build_array(jsonb_build_object('station_id', pg_temp.sid('e3'), 'status', 'removed')))))$$,
  'later visit removes the old box');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', '2026-12-12', jsonb_build_object(
    'pre_existing_ag', '[]'::jsonb,
    'works', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'AG',
                                                  'station_nos', '[1]'::jsonb)))))$$,
  'SV005', NULL, 'a box removed in a later visit cannot be dropped');
SELECT throws_ok($$UPDATE stations SET pre_existing = false WHERE id = pg_temp.sid('e3')$$,
  '42501', NULL, 'flag cannot be changed through REST');

-- ---------------------------------------------------------------- กล่องย้ายไปสัญญาต่ออายุ
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '2027-02-10', jsonb_build_object(
    'skip_all_ag', true,
    'pre_existing_ag', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e4'))),
    'checks', jsonb_build_array(jsonb_build_object('station_id', pg_temp.sid('e4'), 'bait_added_g', 50)))))$$,
  'register another old box');
RESET ROLE;
UPDATE stations SET contract_id = pg_temp.sid('d2'), station_no = 7 WHERE id = pg_temp.sid('e4');   -- จำลองย้ายตอนต่ออายุ
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '2027-02-10', jsonb_build_object(
    'skip_all_ag', true, 'pre_existing_ag', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('e4'))))))$$,
  'old visit still saves with its original list after the box moved');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '2027-02-10', jsonb_build_object(
    'skip_all_ag', true, 'pre_existing_ag', '[]'::jsonb)))$$, 'dropping it from the old visit');
SELECT is((SELECT contract_id FROM stations WHERE id = pg_temp.sid('e4')), pg_temp.sid('d2'),
  'the moved box is not touched');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('f7'))$$, 'deleting the old visit');
SELECT results_eq($$SELECT contract_id, registered_visit_id FROM stations WHERE id = pg_temp.sid('e4')$$,
  $$VALUES ('00000000-0000-0000-0000-0000000000d2'::uuid, NULL::uuid)$$, 'moved box kept, link cleared');

-- ---------------------------------------------------------------- กันทางอ้อม
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.f1(
    jsonb_build_array(jsonb_build_object('id', pg_temp.sid('b9'))), '[]'::jsonb))$$,
  '22023', NULL, 'an id of another station is refused');
SELECT throws_ok($$INSERT INTO stations (contract_id, type, station_no, status, pre_existing, registered_visit_id)
                   VALUES (pg_temp.sid('d2'), 'AG', 5, 'active', true, NULL)$$,
  '42501', NULL, 'flag cannot be set through REST');
SELECT throws_ok($$SELECT public.service_pre_existing_ag_sync(pg_temp.sid('f9'), pg_temp.sid('d1'),
                   ARRAY[pg_temp.sid('e5')])$$,
  '42501', NULL, 'helper cannot be called directly');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
