-- เลขจุดตามการ์ดงานระบบเหยื่อ "แบบง่าย" (20261209120000) — save_service_visit_points · stations.point_no
--   * ระบบให้เลขจุดเอง (IG ก่อน IC ตามลำดับที่สร้าง) · ไม่ใช้เลขซ้ำ · แก้ตรงไม่ได้ (SP005) · AG ไม่มีเลขจุด
--   * กรอกตามเลขจุด ชนิดตามที่กรอกแต่ละครั้ง (entered_type) ไม่จำ ไม่เตือน · งานซ่อมหาสถานีด้วยเลขจุดไม่สนชนิด
--   * SP001 เกินจำนวนจุด · SP003 ฝังเพิ่มไม่ใช่เลขถัดไป · SV001 จุดหาย/ถอนแล้ว · ชิ้นไม้ไม่ทราบจุด · สิทธิ์ · view
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(72);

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
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'host@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rec@test.local'),
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'viewer@test.local'),
  ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rec2@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope, position_code) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'host',      'user_a1', 'host',     '{central,province}', 'pm'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin',     'user_a2', 'admin',    '{central}',          'job_admin'),
  ('00000000-0000-0000-0000-0000000000a3', 'recorder',  'user_a3', 'recorder', '{central}',          'supervisor'),
  ('00000000-0000-0000-0000-0000000000a4', 'viewer',    'user_a4', 'viewer',   '{central}',          NULL),
  ('00000000-0000-0000-0000-0000000000a5', 'recorder2', 'user_a5', 'recorder', '{province}',         'supervisor');
INSERT INTO customers (id, branch_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'Test Point'),
  ('00000000-0000-0000-0000-0000000000c3', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'Test Move');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'TST-PT', '2026-01-15', 12, 50000, now()),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c3', 'TST-MV', '2026-01-15', 12, 50000, now());
-- d1: ตั้งด้วยจำนวน IG 2 + IC 5 (เลขภายในต่อชนิด) → ระบบให้เลขจุด 1–7 ตามลำดับที่สร้าง · AG ไม่มีเลขจุด
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1', 'IG', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d1', 'IG', 2, 'active'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'IC', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'IC', 2, 'active'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d1', 'IC', 3, 'active'),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000d1', 'IC', 4, 'active'),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000d1', 'IC', 5, 'active'),
  ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000d1', 'AG', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000b9', '00000000-0000-0000-0000-0000000000d3', 'IG', 7, 'active');

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
CREATE FUNCTION pg_temp.sid(p_id text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-0000000000' || p_id)::uuid
$$;
-- AG กล่องเดียวของ d1: ทุกการเข้าใส่ "ข้ามทุกจุด AG" (D10)
CREATE FUNCTION pg_temp.pl(p_visit text, p_extra jsonb, p_contract text DEFAULT 'd1') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid(p_contract),
                            'visit_date', '2026-11-10', 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '10:30', 'skip_all_ag', true,
                            'team_ids', jsonb_build_array((SELECT a FROM _t))) || p_extra
$$;
CREATE FUNCTION pg_temp.pt(p_id text) RETURNS text LANGUAGE sql AS $$
  SELECT type || ':' || station_no || ':' || coalesce(point_no::text, '-') || ':' || status
    FROM stations WHERE id = pg_temp.sid(p_id)
$$;
CREATE FUNCTION pg_temp.et(p_visit text, p_station text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(entered_type::text, '-') FROM station_checks
   WHERE visit_id = pg_temp.sid(p_visit) AND station_id = pg_temp.sid(p_station)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, jsonb, text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.pt(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.et(text, text) TO PUBLIC;

-- =====================================================================
-- โครงสร้าง / สิทธิ์ / เลขจุดที่ระบบให้
-- =====================================================================
SELECT has_column('public', 'stations', 'point_no', 'stations.point_no exists');
SELECT has_column('public', 'station_checks', 'entered_type', 'station_checks.entered_type exists');
SELECT has_column('public', 'visits', 'timber_unknown_ig_pcs', 'visits.timber_unknown_ig_pcs exists');
SELECT has_column('public', 'visits', 'timber_unknown_ic_pcs', 'visits.timber_unknown_ic_pcs exists');
SELECT has_column('public', 'station_works', 'by_point', 'station_works.by_point exists');
SELECT ok(has_function_privilege('authenticated', 'public.save_service_visit_points(jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.save_service_visit_points(jsonb)', 'EXECUTE')
          AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_service_visit_points(jsonb)'::regprocedure),
  'RPC: SECURITY INVOKER · authenticated may execute · anon may not');
SELECT ok((SELECT prosecdef AND proconfig::text LIKE '%search_path%' FROM pg_proc
            WHERE oid = 'public.service_points_finish(uuid, uuid, jsonb)'::regprocedure),
  'internal helper is SECURITY DEFINER with a pinned search_path');
SELECT is((SELECT string_agg(point_no::text, ',' ORDER BY point_no) FROM stations WHERE contract_id = pg_temp.sid('d1')),
  '1,2,3,4,5,6,7', 'IG 2 + IC 5 get card points 1–7 (IG first, in creation order)');
SELECT is(pg_temp.pt('e1'), 'IC:1:3:active', 'IC-1 is card point 3');
SELECT is((SELECT point_no FROM stations WHERE id = pg_temp.sid('e9')), NULL, 'AG boxes have no point number');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 7, 'capacity = 7 points');

-- ย้ายสัญญา (Renew / คืนสถานี · ทำในนามระบบ): เลขชน → เลขถัดไป · ไม่ชน → คงเลขเดิม
UPDATE stations SET contract_id = pg_temp.sid('d1') WHERE id = pg_temp.sid('b9');
SELECT is(pg_temp.pt('b9'), 'IG:7:8:active', 'moving point 1 into a contract that already has point 1 → next point 8');
UPDATE stations SET contract_id = pg_temp.sid('d3') WHERE id = pg_temp.sid('b9');
SELECT is(pg_temp.pt('b9'), 'IG:7:8:active', 'moving back where 8 is free keeps point 8');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 7, 'd1 is back to 7 points');

-- ทางจริง: initialize_contract_stations (IG ก่อน IC) + Renew ย้ายสถานี
INSERT INTO customers (id, branch_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c5', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'Test Init');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000c5', 'TST-IN', '2026-01-15', 12, 50000);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT is(public.initialize_contract_stations(pg_temp.sid('d5'), '{1,2}', '{1,2,3}', '{}'), 5,
  'initialize_contract_stations sets up IG 2 + IC 3');
RESET ROLE;
SELECT is((SELECT string_agg(type::text || point_no, ',' ORDER BY point_no) FROM stations WHERE contract_id = pg_temp.sid('d5')),
  'IG1,IG2,IC3,IC4,IC5', 'the real setup path numbers IG first then IC');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, renewed_from_contract_id) VALUES
  ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000c5', 'TST-RN', '2027-01-15', 12, 50000,
   '00000000-0000-0000-0000-0000000000d5');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT lives_ok($$SELECT public.initialize_contract_stations(pg_temp.sid('d6'), '{5}', '{}',
    ARRAY(SELECT id FROM stations WHERE contract_id = pg_temp.sid('d5') AND point_no IN (1, 3)))$$,
  'Renew moves points 1 and 3 and adds one new IG');
RESET ROLE;
SELECT is((SELECT string_agg(type::text || point_no, ',' ORDER BY point_no) FROM stations WHERE contract_id = pg_temp.sid('d6')),
  'IG1,IC3,IG4', 'moved stations keep their points · the new one continues after the moved max');

-- =====================================================================
-- 1. ด่านเขียนตรง (SP005)
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
SELECT throws_ok($$UPDATE stations SET point_no = 99 WHERE id = pg_temp.sid('b1')$$,
  'SP005', NULL, 'recorder cannot write point_no directly');
SELECT throws_ok($$SELECT public.service_points_finish(pg_temp.sid('d1'), pg_temp.sid('f1'), '[]')$$,
  '42501', NULL, 'calling the internal helper outside the RPC → 42501');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT throws_ok($$UPDATE stations SET point_no = 99 WHERE id = pg_temp.sid('b1')$$,
  'SP005', NULL, 'host cannot write point_no directly either');

-- =====================================================================
-- 2. บันทึกตามเลขจุด · ชนิดตามที่กรอก
-- =====================================================================
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean', 'bait_added_g', 100,
                       'timber_replaced', true),
    jsonb_build_object('point_no', 1, 'type', 'IC', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)),
  'timber_unknown', jsonb_build_object('ig_pcs', 3, 'ic_pcs', 1))))$$,
  'recorder saves checks by card point number');
SELECT is((SELECT count(*)::int FROM station_checks sc JOIN stations s ON s.id = sc.station_id
            WHERE sc.visit_id = pg_temp.sid('f1') AND s.type IN ('IG', 'IC')), 3, 'three IG/IC check rows saved');
SELECT is(pg_temp.et('f1', 'e1'), 'IG', 'point 3 (stored IC) is recorded as IG as entered');
SELECT is(pg_temp.et('f1', 'b1'), 'IC', 'point 1 (stored IG) is recorded as IC as entered — no warning');
SELECT is(pg_temp.pt('e1'), 'IC:1:3:active', 'the station itself is unchanged (type is not learned)');
SELECT is((SELECT timber_unknown_ig_pcs || '/' || timber_unknown_ic_pcs FROM visits WHERE id = pg_temp.sid('f1')), '3/1',
  'unknown-point timber pieces are stored on the visit');
RESET ROLE;   -- audit_log อ่านในนามระบบ (recorder อ่านไม่ได้)
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name IN ('station_checks', 'visits') AND action = 'update'
              AND (row_id = pg_temp.sid('f1') OR new_data ->> 'visit_id' = pg_temp.sid('f1')::text)), 0,
  'a first-time save writes no "update" audit rows (values are set on insert)');
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'stations') >= 0
          AND EXISTS (SELECT 1 FROM station_checks WHERE visit_id = pg_temp.sid('f1') AND entered_type IS NOT NULL),
  'sanity: audit_log is readable here and the first save stored entered types');
SET LOCAL ROLE authenticated;
SELECT is((SELECT timber_pcs FROM v_service_materials WHERE visit_id = pg_temp.sid('f1')), 8,
  'materials: IG 2 + IC 1 + IC 1 + unknown 3 + 1 = 8 pieces (entered types)');
SELECT results_eq(
  $$SELECT ig_points, ic_points, total_points, timber_pieces, ig_point_nos, ic_point_nos, unknown_ig_pcs, unknown_ic_pcs
      FROM v_contract_monthly_timber WHERE contract_id = pg_temp.sid('d1')$$,
  $$VALUES (1, 2, 3, 8, '{3}'::int[], '{1,4}'::int[], 3, 1)$$,
  'monthly timber uses entered types, card points and unknown pieces');

-- บันทึกซ้ำ (retry) ได้ผลเท่าเดิม · ไม่ส่ง timber_unknown = คงค่าเดิม
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean', 'bait_added_g', 100,
                       'timber_replaced', true),
    jsonb_build_object('point_no', 1, 'type', 'IC', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)))))$$,
  'saving the same visit again is fine');
SELECT is((SELECT timber_unknown_ig_pcs FROM visits WHERE id = pg_temp.sid('f1')), 3,
  'omitting timber_unknown on edit keeps the stored pieces');

-- แก้การเข้าเดิม: เปลี่ยนแค่ชนิดที่กรอก → บันทึกเป็นการแก้จริง 1 แถว
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean', 'bait_added_g', 100,
                       'timber_replaced', true),
    jsonb_build_object('point_no', 1, 'type', 'IG', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)))))$$,
  'editing only the entered type of point 1');
SELECT is(pg_temp.et('f1', 'b1'), 'IG', 'the edited entered type is saved');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'station_checks' AND action = 'update' AND new_data ->> 'visit_id' = pg_temp.sid('f1')::text), 1,
  'the real edit is audited once');
SET LOCAL ROLE authenticated;

-- จุดเดิม กรอกชนิดต่างจากครั้งก่อน → บันทึกได้ ไม่เตือน
SELECT is(public.save_service_visit_points(pg_temp.pl('f2', '{"point_checks":[{"point_no":3,"type":"IC","timber_replaced":true}]}')) ? 'warnings',
  false, 'a different type on a later visit saves without warnings');
SELECT is(pg_temp.et('f2', 'e1'), 'IC', 'the later visit stores its own entered type');

-- =====================================================================
-- 3. ช่วงเลข / ฝังเพิ่ม / หาย
-- =====================================================================
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', '{"point_checks":[{"point_no":8,"type":"IG"}]}'))$$,
  'SP001', NULL, 'point 8 on a 7-point card → SP001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', '{"point_checks":[{"point_no":0,"type":"IG"}]}'))$$,
  'SP001', NULL, 'point 0 → SP001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'cap_replaced', 'station_type', 'IG', 'point_nos', '[9]'::jsonb)))))$$,
  'SP001', NULL, 'a repair on point 9 → SP001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[9]'::jsonb)))))$$,
  'SP003', NULL, 'adding at point 9 when the next point is 8 → SP003');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[2]'::jsonb)))))$$,
  'SP003', NULL, 'adding at an existing point 2 → SP003');

-- ฝังเพิ่ม IG จุด 8 + IC จุด 9 ในการบันทึกเดียว
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[8]'::jsonb),
  jsonb_build_object('id', pg_temp.sid('74'), 'kind', 'added', 'station_type', 'IC', 'point_nos', '[9]'::jsonb)))))$$,
  'adding IG at point 8 and IC at point 9 in one save');
SELECT is((SELECT type || ':' || station_no FROM stations WHERE contract_id = pg_temp.sid('d1') AND point_no = 8), 'IG:3',
  'the new IG gets point 8 and the next internal IG number');
SELECT is((SELECT type || ':' || station_no FROM stations WHERE contract_id = pg_temp.sid('d1') AND point_no = 9), 'IC:6',
  'the new IC gets point 9 and the next internal IC number');
SELECT is((SELECT by_point FROM station_works WHERE id = pg_temp.sid('71')), true, 'the work is marked as point-numbered');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 9, 'capacity grows to 9');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[8]'::jsonb),
  jsonb_build_object('id', pg_temp.sid('74'), 'kind', 'added', 'station_type', 'IC', 'point_nos', '[9]'::jsonb)))))$$,
  'saving the same added works again is fine');
SELECT is((SELECT count(*)::int FROM stations WHERE contract_id = pg_temp.sid('d1')), 10,
  'no extra stations were created by the retry');

-- จุด 4 หาย (สถานี IC-2)
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('72'), 'kind', 'lost', 'station_type', 'IG', 'point_nos', '[4]'::jsonb,
                     'detail', 'สมมติ')))))$$,
  'marking point 4 lost (entered as IG, stored IC — type does not matter)');
SELECT is(pg_temp.pt('e2'), 'IC:2:4:lost', 'point 4 is lost');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 9, 'a lost point keeps its number on the card');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', '{"point_checks":[{"point_no":4,"type":"IC"}]}'))$$,
  'SV001', NULL, 'checking a lost point → SV001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'added', 'station_type', 'IC', 'point_nos', '[4]'::jsonb)))))$$,
  'SP003', NULL, 'a lost number is not reused for a new station');
-- แก้การเข้าเก่าที่มีผลจุด 4 → ยังชี้สถานีเดิม
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean', 'bait_added_g', 100,
                       'timber_replaced', true),
    jsonb_build_object('point_no', 1, 'type', 'IC', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)))))$$,
  'an old visit with a check on the now-lost point 4 can still be re-saved');
SELECT ok(EXISTS (SELECT 1 FROM station_checks WHERE visit_id = pg_temp.sid('f1') AND station_id = pg_temp.sid('e2')),
  'the old check stays on the original station');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('72'), 'kind', 'lost', 'station_type', 'IG', 'point_nos', '[4]'::jsonb,
                     'detail', 'สมมติ แก้')))))$$,
  're-saving the lost work keeps it (detail only)');
SELECT is(pg_temp.pt('e2'), 'IC:2:4:lost', 'point 4 stays lost after the re-save');

-- งานซ่อม 1 แถวครอบจุดต่างชนิดที่เก็บไว้ (IG-1 = จุด 1 · IC-1 = จุด 3) → ได้
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('75'), 'kind', 'cap_replaced', 'station_type', 'IC', 'point_nos', '[1,3]'::jsonb)))))$$,
  'one repair row may cover points of any stored type');

-- =====================================================================
-- 4. รูปแบบ payload / ทางเดิม
-- =====================================================================
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7',
    '{"point_checks":[{"point_no":2,"type":"IC"},{"point_no":2,"type":"IG"}]}'))$$,
  '22023', NULL, 'the same point twice in point_checks → 22023');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '{"point_checks":[{"point_no":2,"type":"AG"}]}'))$$,
  '22023', NULL, 'type AG in point_checks → 22023');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'cap_replaced', 'station_type', 'IG', 'station_nos', '[1]'::jsonb)))))$$,
  '22023', NULL, 'a new IG/IC work by per-type number → 22023 (must use point_nos)');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '{"timber_unknown":{"ig_pcs":-1,"ic_pcs":0}}'))$$,
  '22023', NULL, 'negative unknown timber pieces → 22023');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7',
    '{"makeup_for_month":"2030-01-01","point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  'MS001', NULL, 'a makeup payload is routed to save_makeup_service_visit');
SELECT lives_ok($$SELECT public.save_service_visit(pg_temp.pl('f8', jsonb_build_object('checks', jsonb_build_array(
    jsonb_build_object('station_id', pg_temp.sid('e3'), 'timber_replaced', true)))))$$,
  'the old save_service_visit still saves by station_id');
SELECT is(pg_temp.et('f8', 'e3'), '-', 'old-path checks leave entered_type empty (the station type is used)');

-- =====================================================================
-- 5. สิทธิ์
-- =====================================================================
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', true);
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('fa', '{"point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  '42501', NULL, 'admin → 42501');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a4', true);
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('fa', '{"point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  '42501', NULL, 'viewer → 42501');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a5', true);
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('fa', '{"point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  '42501', NULL, 'recorder out of scope → 42501');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('fb', '{"point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  'host records by point number');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.save_service_visit_points('{}'::jsonb)$$, '42501', NULL, 'anon → 42501 (no EXECUTE)');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
