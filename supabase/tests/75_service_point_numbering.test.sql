-- เลขจุดตามการ์ดงานระบบเหยื่อ (20261209120000) — save_service_visit_points · stations.point_no · ไม้ไม่ทราบจุด
--   * ผูกจุดครั้งแรก (ชนิดตรงก่อน · ไม่เหลือ → เปลี่ยนชนิดสถานีว่าง) · ชนิดไม่ตรง = เตือน ไม่บล็อก
--   * SP001 เกินช่วง · SP002 ไม่มีสถานีว่างไม่มีประวัติ · SP003 ฝังเพิ่มทับ · SP004 แถวงานซ่อมคนละชนิด · SP005 เขียนตรง
--   * ฝังเพิ่ม/หาย ด้วยเลขจุด · บันทึกซ้ำไม่เพิ่มสถานี · พังกลางทางย้อนการผูกจุด · สิทธิ์ · view วัสดุ/ไม้รายเดือน
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(61);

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
  ('00000000-0000-0000-0000-0000000000c3', (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'Test History');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'TST-PT',  '2026-01-15', 12, 50000, now()),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c3', 'TST-HIS', '2026-01-15', 12, 50000, now());
-- d1: ตั้งด้วยจำนวน IG 2 + IC 5 (สถานีว่างทั้งหมด · เลขภายในต่อชนิด)
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1', 'IG', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d1', 'IG', 2, 'active'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'IC', 1, 'active'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'IC', 2, 'active'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d1', 'IC', 3, 'active'),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000d1', 'IC', 4, 'active'),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000d1', 'IC', 5, 'active'),
  -- d3: IG 1 ตัวเดียวที่มีผลตรวจเดิมแล้ว (ประวัติ) → ผูกจุดอัตโนมัติไม่ได้
  ('00000000-0000-0000-0000-0000000000b9', '00000000-0000-0000-0000-0000000000d3', 'IG', 1, 'active');
INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time) VALUES
  ('00000000-0000-0000-0000-0000000000f9', '00000000-0000-0000-0000-0000000000d3', '2026-11-01', 'routine', '09:00', '10:00');
INSERT INTO station_checks (visit_id, station_id, timber_replaced) VALUES
  ('00000000-0000-0000-0000-0000000000f9', '00000000-0000-0000-0000-0000000000b9', true);

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
CREATE TEMP TABLE _r (k text PRIMARY KEY, j jsonb);
GRANT SELECT ON _t TO PUBLIC;
GRANT ALL ON _r TO PUBLIC;
CREATE FUNCTION pg_temp.sid(p_id text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-0000000000' || p_id)::uuid
$$;
CREATE FUNCTION pg_temp.pl(p_visit text, p_extra jsonb, p_contract text DEFAULT 'd1') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid(p_contract),
                            'visit_date', '2026-11-10', 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '10:30',
                            'team_ids', jsonb_build_array((SELECT a FROM _t))) || p_extra
$$;
CREATE FUNCTION pg_temp.pt(p_id text) RETURNS text LANGUAGE sql AS $$
  SELECT type || ':' || station_no || ':' || coalesce(point_no::text, '-') || ':' || status
    FROM stations WHERE id = pg_temp.sid(p_id)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, jsonb, text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.pt(text) TO PUBLIC;

-- =====================================================================
-- โครงสร้าง / สิทธิ์
-- =====================================================================
SELECT has_column('public', 'stations', 'point_no', 'stations.point_no exists');
SELECT has_column('public', 'visits', 'timber_unknown_ig', 'visits.timber_unknown_ig exists');
SELECT has_column('public', 'visits', 'timber_unknown_ic', 'visits.timber_unknown_ic exists');
SELECT has_column('public', 'station_works', 'point_nos', 'station_works.point_nos exists');
SELECT ok(has_function_privilege('authenticated', 'public.save_service_visit_points(jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.save_service_visit_points(jsonb)', 'EXECUTE')
          AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_service_visit_points(jsonb)'::regprocedure),
  'RPC: SECURITY INVOKER · authenticated may execute · anon may not');
SELECT ok((SELECT bool_and(prosecdef AND proconfig::text LIKE '%search_path%') FROM pg_proc
            WHERE proname IN ('service_point_resolve', 'service_points_finish') AND pronamespace = 'public'::regnamespace),
  'internal helpers are SECURITY DEFINER with a pinned search_path');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 7, 'capacity of IG 2 + IC 5 = 7 points');

-- =====================================================================
-- 1. ด่านเขียนตรง (SP005) / เรียกฟังก์ชันภายในตรง
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
SELECT throws_ok($$UPDATE stations SET point_no = 1 WHERE id = pg_temp.sid('b1')$$,
  'SP005', NULL, 'recorder cannot write point_no directly');
SELECT throws_ok($$SELECT * FROM public.service_point_resolve(pg_temp.sid('d1'), pg_temp.sid('f1'), 'IG', 1, 7)$$,
  '42501', NULL, 'calling the internal resolver outside the RPC → 42501');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT throws_ok($$UPDATE stations SET point_no = 1 WHERE id = pg_temp.sid('b1')$$,
  'SP005', NULL, 'host cannot write point_no directly either');

-- =====================================================================
-- 2. บันทึกครั้งแรก: การ์ด IC IC IG IC IG IC IC (จุด 3, 5 = IG)
-- =====================================================================
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
INSERT INTO _r SELECT 'v1', public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean',
                       'bait_added_g', 100, 'timber_replaced', true),
    jsonb_build_object('point_no', 5, 'type', 'IG', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)),
  'timber_unknown', jsonb_build_object('ig', 1, 'ic', 2))));
SELECT is((SELECT jsonb_array_length(j -> 'bound') FROM _r WHERE k = 'v1'), 3, 'three points were bound');
SELECT is((SELECT jsonb_array_length(j -> 'warnings') FROM _r WHERE k = 'v1'), 0, 'no warnings on first entry');
SELECT is(pg_temp.pt('b1'), 'IG:1:3:active', 'IG point 3 bound to the IG station with the lowest internal number');
SELECT is(pg_temp.pt('b2'), 'IG:2:5:active', 'IG point 5 bound to the next IG station');
SELECT is(pg_temp.pt('e1'), 'IC:1:4:active', 'IC point 4 bound to the lowest IC station');
SELECT is((SELECT count(*)::int FROM station_checks WHERE visit_id = pg_temp.sid('f1')), 3, 'three check rows saved');
SELECT is((SELECT timber_replaced FROM station_checks WHERE visit_id = pg_temp.sid('f1') AND station_id = pg_temp.sid('b1')),
  true, 'timber replaced is stored on the bound station');
SELECT is((SELECT timber_unknown_ig || '/' || timber_unknown_ic FROM visits WHERE id = pg_temp.sid('f1')), '1/2',
  'timber at unknown points is stored on the visit');
SELECT is((SELECT timber_pcs FROM v_service_materials WHERE visit_id = pg_temp.sid('f1')), 9,
  'materials: IG 2×2 + IC 1 + unknown IG 1×2 + IC 2 = 9 pieces');
SELECT results_eq(
  $$SELECT ig_points, ic_points, total_points, timber_pieces, ig_point_nos, ic_point_nos, unknown_ig_points, unknown_ic_points
      FROM v_contract_monthly_timber WHERE contract_id = pg_temp.sid('d1')$$,
  $$VALUES (3, 3, 6, 9, '{3,5}'::int[], '{4}'::int[], 1, 2)$$,
  'monthly timber includes unknown points and card point numbers');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 7, 'binding does not change the capacity');

-- บันทึกซ้ำ (retry) ได้ผลเท่าเดิม ไม่ผูกเพิ่ม
INSERT INTO _r SELECT 'v1b', public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean',
                       'bait_added_g', 100, 'timber_replaced', true),
    jsonb_build_object('point_no', 5, 'type', 'IG', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)))));
SELECT is((SELECT jsonb_array_length(j -> 'bound') FROM _r WHERE k = 'v1b'), 0, 'retrying binds nothing new');
SELECT is((SELECT timber_unknown_ig FROM visits WHERE id = pg_temp.sid('f1')), 1,
  'omitting timber_unknown on edit keeps the stored counts');

-- =====================================================================
-- 3. การ์ดมี IG มากกว่าที่ตั้ง → เปลี่ยนชนิดสถานีว่าง · ชนิดไม่ตรง → เตือน
-- =====================================================================
INSERT INTO _r SELECT 'v2', public.save_service_visit_points(pg_temp.pl('f2', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 1, 'type', 'IG', 'timber_replaced', true),
    jsonb_build_object('point_no', 3, 'type', 'IC', 'timber_replaced', true)))));
SELECT is((SELECT j -> 'bound' -> 0 ->> 'retyped' FROM _r WHERE k = 'v2'), 'true', 'third IG retypes a free IC station');
SELECT is(pg_temp.pt('e2'), 'IG:3:1:active', 'the free IC station became IG point 1 with a new internal number');
SELECT is((SELECT j -> 'warnings' FROM _r WHERE k = 'v2'),
  '[{"code": "type_mismatch", "point_no": 3, "entered_type": "IC", "learned_type": "IG"}]'::jsonb,
  'entering IC for learned IG point 3 warns (not an error)');
SELECT ok(EXISTS (SELECT 1 FROM station_checks WHERE visit_id = pg_temp.sid('f2') AND station_id = pg_temp.sid('b1')),
  'the mismatched entry is saved on the learned IG station');
SELECT is(pg_temp.pt('b1'), 'IG:1:3:active', 'the learned type stays IG');

-- =====================================================================
-- 4. ช่วงเลข / ฝังเพิ่ม / หาย
-- =====================================================================
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', '{"point_checks":[{"point_no":8,"type":"IG"}]}'))$$,
  'SP001', NULL, 'point 8 on a 7-point card → SP001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', '{"point_checks":[{"point_no":0,"type":"IG"}]}'))$$,
  'SP001', NULL, 'point 0 → SP001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[6]'::jsonb)))))$$,
  'SP003', NULL, 'adding a station at an existing (unbound) card point 6 → SP003');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[3]'::jsonb)))))$$,
  'SP003', NULL, 'adding a station at a bound point 3 → SP003');

-- ฝังเพิ่ม IG จุด 8 (= R + 1)
INSERT INTO _r SELECT 'v3', public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[8]'::jsonb)))));
SELECT is((SELECT type || ':' || station_no || ':' || point_no FROM stations
            WHERE contract_id = pg_temp.sid('d1') AND point_no = 8), 'IG:4:8',
  'the new IG station gets point 8 and the next internal IG number');
SELECT is((SELECT point_nos FROM station_works WHERE id = pg_temp.sid('71')), '{8}'::int[],
  'the work keeps the card point numbers');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 8, 'capacity grows to 8');
INSERT INTO _r SELECT 'v3b', public.save_service_visit_points(pg_temp.pl('f3', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'IG', 'point_nos', '[8]'::jsonb)))));
SELECT is((SELECT count(*)::int FROM stations WHERE contract_id = pg_temp.sid('d1')), 8,
  'saving the same added work again does not create another station');

-- IC จุด 4 หาย
INSERT INTO _r SELECT 'v4', public.save_service_visit_points(pg_temp.pl('f4', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('72'), 'kind', 'lost', 'station_type', 'IC', 'point_nos', '[4]'::jsonb,
                     'detail', 'สมมติ')))));
SELECT is(pg_temp.pt('e1'), 'IC:1:4:lost', 'point 4 (IC) is marked lost');
SELECT is((SELECT station_nos || point_nos FROM station_works WHERE id = pg_temp.sid('72')), '{1,4}'::int[],
  'the lost work stores internal number 1 and card point 4');
SELECT is(public.contract_point_capacity(pg_temp.sid('d1')), 8, 'a lost point still counts on the card');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', '{"point_checks":[{"point_no":4,"type":"IC"}]}'))$$,
  'SV001', NULL, 'checking a lost point → SV001');
INSERT INTO _r SELECT 'v4b', public.save_service_visit_points(pg_temp.pl('f4', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('72'), 'kind', 'lost', 'station_type', 'IC', 'point_nos', '[4]'::jsonb,
                     'detail', 'สมมติ แก้ข้อความ')))));
SELECT is((SELECT detail FROM station_works WHERE id = pg_temp.sid('72')), 'สมมติ แก้ข้อความ',
  'editing the lost work keeps the same station (detail updated only)');

-- ฝังใหม่ที่เลขจุด 4 (เลขที่หายแล้ว · 2.20)
INSERT INTO _r SELECT 'v5', public.save_service_visit_points(pg_temp.pl('f5', jsonb_build_object('works', jsonb_build_array(
  jsonb_build_object('id', pg_temp.sid('73'), 'kind', 'added', 'station_type', 'IC', 'point_nos', '[4]'::jsonb)))));
SELECT is((SELECT type || ':' || point_no FROM stations
            WHERE contract_id = pg_temp.sid('d1') AND point_no = 4 AND status = 'active'), 'IC:4',
  'a new station may reuse the card number of a lost point');

-- แก้การเข้าเก่าหลังเลขจุด 4 ถูกใช้ซ้ำ → ยังชี้สถานีเดิม (ประวัติไม่ย้าย)
INSERT INTO _r SELECT 'v1c', public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
  'point_checks', jsonb_build_array(
    jsonb_build_object('point_no', 3, 'type', 'IG', 'termite_group', 'subterranean',
                       'bait_added_g', 100, 'timber_replaced', true),
    jsonb_build_object('point_no', 5, 'type', 'IG', 'timber_replaced', true),
    jsonb_build_object('point_no', 4, 'type', 'IC', 'timber_replaced', true)))));
SELECT ok(EXISTS (SELECT 1 FROM station_checks WHERE visit_id = pg_temp.sid('f1') AND station_id = pg_temp.sid('e1'))
          AND NOT EXISTS (SELECT 1 FROM station_checks sc JOIN stations s ON s.id = sc.station_id
                           WHERE sc.visit_id = pg_temp.sid('f1') AND s.point_no = 4 AND s.status = 'active'),
  're-saving an old visit keeps its point-4 check on the original (now lost) station');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('72'), 'kind', 'lost', 'station_type', 'IC', 'point_nos', '[4]'::jsonb,
                       'detail', 'สมมติ แก้ข้อความ')))))$$,
  're-saving the old lost work after point 4 was reused still works');
SELECT ok(pg_temp.pt('e1') = 'IC:1:4:lost'
          AND (SELECT count(*) FROM stations WHERE contract_id = pg_temp.sid('d1') AND point_no = 4 AND status = 'active') = 1,
  'the lost station stays lost and the new point-4 station is untouched');

-- แถวงานซ่อมเดียวมีจุดต่างชนิด
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'cap_replaced', 'station_type', 'IG', 'point_nos', '[3,4]'::jsonb)))))$$,
  'SP004', NULL, 'one repair row covering an IG and an IC point → SP004');

-- =====================================================================
-- 5. พังกลางทางย้อนการผูกจุด · ไม่มีสถานีว่างไม่มีประวัติ
-- =====================================================================
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6',
    '{"point_checks":[{"point_no":2,"type":"IC"},{"point_no":99,"type":"IC"}]}'))$$,
  'SP001', NULL, 'a bad point later in the list fails the whole save');
SELECT is((SELECT count(*)::int FROM stations WHERE contract_id = pg_temp.sid('d1') AND point_no = 2), 0,
  'the earlier binding of point 2 was rolled back');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '{"point_checks":[{"point_no":1,"type":"IG"}]}', 'd3'))$$,
  'SP002', NULL, 'the only free station already has history → SP002');

-- =====================================================================
-- 6. ตรวจรูปแบบ payload
-- =====================================================================
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6',
    '{"point_checks":[{"point_no":2,"type":"IC"},{"point_no":2,"type":"IG"}]}'))$$,
  '22023', NULL, 'the same point twice in point_checks → 22023');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', jsonb_build_object('works', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'cap_replaced', 'station_type', 'IG',
                       'point_nos', '[3]'::jsonb, 'station_nos', '[1]'::jsonb)))))$$,
  '22023', NULL, 'point_nos together with station_nos → 22023');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', '{"timber_unknown":{"ig":-1,"ic":0}}'))$$,
  '22023', NULL, 'negative unknown timber count → 22023');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', '{"point_checks":[{"point_no":2,"type":"AG"}]}'))$$,
  '22023', NULL, 'type AG in point_checks → 22023');

-- บันทึกชดเชยผ่าน RPC เดียวกัน → ส่งต่อ save_makeup_service_visit (เดือนที่ไม่ใช่เดือนบริการที่ผ่านมา → MS001)
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6',
    '{"makeup_for_month":"2030-01-01","point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  'MS001', NULL, 'a makeup payload is routed to save_makeup_service_visit');

-- RPC เดิมยังใช้ได้ (หน้าจอเก่า)
SELECT lives_ok($$SELECT public.save_service_visit(pg_temp.pl('f8', jsonb_build_object('checks', jsonb_build_array(
    jsonb_build_object('station_id', pg_temp.sid('e3'), 'timber_replaced', true)))))$$,
  'the old save_service_visit still saves by station_id');

-- =====================================================================
-- 7. สิทธิ์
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
-- host ทำได้
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('fb', '{"point_checks":[{"point_no":2,"type":"IC"}]}'))$$,
  'host records by point number');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.save_service_visit_points('{}'::jsonb)$$, '42501', NULL, 'anon → 42501 (no EXECUTE)');
RESET ROLE;

-- =====================================================================
-- 8. audit
-- =====================================================================
SELECT ok(EXISTS (SELECT 1 FROM audit_log
                   WHERE table_name = 'stations' AND row_id = pg_temp.sid('b1')
                     AND (new_data ->> 'point_no') = '3' AND (old_data ->> 'point_no') IS NULL),
  'binding a point is written to audit_log by the existing stations trigger');

SELECT * FROM finish();
ROLLBACK;
