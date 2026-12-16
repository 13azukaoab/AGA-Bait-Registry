-- แก้ข้อพบหลังขึ้น cloud (20261209130000): (2) ระบุเลขจุดชนตอนสร้าง → SP003 · (3) ไม้รายเดือนนับ 1 จุดต่อเดือน ·
-- (6) แก้จำนวน/ชนิดงานฝังเพิ่มเดิมได้ไม่ติด SP003 · ย้ายสัญญายังให้เลขถัดไป
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(14);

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
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rec@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope, position_code) VALUES
  ('00000000-0000-0000-0000-0000000000a3', 'recorder', 'user_a3', 'recorder', '{central}', 'supervisor');
INSERT INTO customers (id, branch_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'Test Fix'),
  ('00000000-0000-0000-0000-0000000000c3', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'Test Move');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'TST-FX', '2026-01-15', 12, 50000, now()),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c3', 'TST-MV', '2026-01-15', 12, 50000, now());
-- d1: จุด 1 (IG) · จุด 2–3 (IC)
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1', 'IG', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'IC', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'IC', 2, 'active'),
  ('00000000-0000-0000-0000-0000000000b9', '00000000-0000-0000-0000-0000000000d3', 'IG', 7, 'active');

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
CREATE FUNCTION pg_temp.sid(p_id text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-0000000000' || p_id)::uuid
$$;
CREATE FUNCTION pg_temp.pl(p_visit text, p_date date, p_start text, p_extra jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d1'),
                            'visit_date', p_date, 'visit_type', 'routine',
                            'start_time', p_start, 'end_time', '17:00',
                            'team_ids', jsonb_build_array((SELECT a FROM _t))) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, date, text, jsonb) TO PUBLIC;

-- =====================================================================
-- (2) ระบุเลขจุดชนตอนสร้าง → SP003 · ไม่ระบุ = เลขถัดไป · ย้ายสัญญาชน = เลขถัดไป
-- =====================================================================
SELECT throws_ok($$INSERT INTO stations (contract_id, type, station_no, point_no, status)
                   VALUES (pg_temp.sid('d1'), 'IG', 9, 2, 'active')$$,
  'SP003', NULL, 'creating a station with an existing point number → SP003 (no silent renumber)');
SELECT lives_ok($$INSERT INTO stations (id, contract_id, type, station_no, status)
                  VALUES (pg_temp.sid('b2'), pg_temp.sid('d1'), 'IG', 2, 'active')$$,
  'creating a station without a point number still works');
SELECT is((SELECT point_no FROM stations WHERE id = pg_temp.sid('b2')), 4, 'it gets the next point (4)');
UPDATE stations SET contract_id = pg_temp.sid('d1') WHERE id = pg_temp.sid('b9');   -- point 1 ชนใน d1
SELECT is((SELECT point_no FROM stations WHERE id = pg_temp.sid('b9')), 5,
  'moving a station into a contract where its point clashes still gets the next point (Renew path)');
UPDATE stations SET contract_id = pg_temp.sid('d3') WHERE id = pg_temp.sid('b9');
DELETE FROM stations WHERE id = pg_temp.sid('b2');

-- =====================================================================
-- (3) ไม้รายเดือน: จุดเดียว 2 ครั้งในเดือน กรอกชนิดต่างกัน → นับ 1 จุด ตามครั้งล่าสุด
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-11-05', '09:00',
    '{"point_checks":[{"point_no":2,"type":"IG","timber_replaced":true}]}'))$$, 'first visit: point 2 as IG');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f2', '2026-11-20', '09:00',
    '{"point_checks":[{"point_no":2,"type":"IC","timber_replaced":true}]}'))$$, 'later visit: point 2 as IC');
SELECT results_eq(
  $$SELECT ig_points, ic_points, total_points, timber_pieces, ig_point_nos, ic_point_nos
      FROM v_contract_monthly_timber WHERE contract_id = pg_temp.sid('d1') AND month = '2026-11-01'$$,
  $$VALUES (0, 1, 1, 1, '{}'::int[], '{2}'::int[])$$,
  'one point counted once per month, typed by the latest visit (IC)');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', '2026-11-20', '15:00',
    '{"point_checks":[{"point_no":2,"type":"IG","timber_replaced":true}]}'))$$, 'same-day later visit: point 2 as IG');
SELECT results_eq(
  $$SELECT ig_points, ic_points, total_points, timber_pieces FROM v_contract_monthly_timber
     WHERE contract_id = pg_temp.sid('d1') AND month = '2026-11-01'$$,
  $$VALUES (1, 0, 1, 2)$$,
  'same-day tie is broken by start time (IG, 2 pieces)');

-- =====================================================================
-- (6) แก้งานฝังเพิ่มเดิม
-- =====================================================================
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-01', '09:00', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[4]'::jsonb)))))$$,
  'add IG at point 4');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-01', '09:00', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[4,5]'::jsonb)))))$$,
  'editing the same added work to 2 stations (points 4–5) is allowed');
SELECT is((SELECT string_agg(type::text || point_no, ',' ORDER BY point_no) FROM stations WHERE contract_id = pg_temp.sid('d1')),
  'IG1,IC2,IC3,IG4,IG5', 'the contract now has points 1–5');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-01', '09:00', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IC', 'point_nos', '[4]'::jsonb)))))$$,
  'editing it back to 1 station and changing the type is allowed');
SELECT is((SELECT string_agg(type::text || point_no, ',' ORDER BY point_no) FROM stations WHERE contract_id = pg_temp.sid('d1')),
  'IG1,IC2,IC3,IC4', 'the old added stations were removed and point 4 is IC');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
