-- M72 (20261217100000): ยืนยัน "IG / IC ปกติทั้งหมด" ต่อการเข้า — visits.ig_ic_all_normal
--   * save_service_visit_points รับคีย์ ig_ic_all_normal (true/false/null) · ไม่มีคีย์ = ไม่แตะ · null = ไม่ทราบ
--   * IG001: ค่าสุดท้าย true แต่มีพบปลวก / เปลี่ยนไม้ / ไม้ไม่ทราบจุด / งานซ่อม IG-IC / พบปลวกนอกสถานี
--   * ติดตามผล AG (follow_up) = NULL เสมอ · รายเก่าคง NULL · แก้ตรงผ่าน REST ไม่ได้ (42501)
--   * บันทึกครั้งแรกไม่เกิด audit "แก้ไข" · แก้พร้อมเรื่องอื่น = audit แถวเดียว · บริการหลังหมดสัญญาใช้ได้
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ
-- a3 recorder {central} · a4 viewer {central} · a5 recorder {province}
BEGIN;
SELECT plan(49);

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@ignormal.test.local'
  FROM unnest(ARRAY['a3','a4','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ',        'ign_a3', 'recorder', '{central}'),
  ('00000000-0000-0000-0000-0000000000a4', 'ผู้ชม สมมติ',             'ign_a4', 'viewer',   '{central}'),
  ('00000000-0000-0000-0000-0000000000a5', 'หัวหน้างานภูมิภาค สมมติ', 'ign_a5', 'recorder', '{province}');

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;

-- d1: สัญญา ม.ค.–ธ.ค. 2026 · IG 1 สถานี (จุด 1) + IC 1 สถานี (จุด 2)
INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE name = 'พระราม 2'), 'ลูกค้าปกติทั้งหมด สมมติ'),
  (pg_temp.sid('c2'), (SELECT id FROM branches WHERE name = 'พระราม 2'), 'ลูกค้าหลังหมดสัญญา สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'IGN-TEST-1', '2026-01-15', 12, 50000, now());
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b1'), pg_temp.sid('d1'), 'IG', 1, 'active'),
  (pg_temp.sid('b2'), pg_temp.sid('d1'), 'IC', 1, 'active');
-- d2: สัญญาหมดแล้ว (เดือนบริการสุดท้าย พ.ค. 2026) รอเก็บสถานี → บริการหลังหมดสัญญา
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status, stations_initialized_at) VALUES
  (pg_temp.sid('d2'), pg_temp.sid('c2'), 'IGN-TEST-2', '2025-06-10', 12, 40000, 'expired_pending_collection', '2025-06-10');
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b3'), pg_temp.sid('d2'), 'IG', 1, 'active');

-- การเข้าเก่า (นำเข้าด้วย postgres ก่อน M72) → ต้องคง NULL
INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time)
VALUES (pg_temp.sid('f0'), pg_temp.sid('d1'), '2026-11-10', 'routine', '09:00', '10:00');

-- วันที่ในเทสต์อิงเดือนปัจจุบัน (เวลาไทย) → ผ่านด่านหัวหน้างานแก้ย้อนหลังได้ 3 เดือน (M73) ทุกวัน
--   '2026-12-DD' → เดือนนี้วันที่ DD · '2026-08-10' → เดือนก่อน · '2026-07-10' → 2 เดือนก่อน (หลังหมดสัญญา d2 เสมอ)
CREATE FUNCTION pg_temp.rd(p_date text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_date LIKE '2026-12-%' THEN to_char(date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok'), 'YYYY-MM') || substr(p_date, 8)
    WHEN p_date = '2026-08-10' THEN to_char(date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok') - interval '1 month', 'YYYY-MM') || '-10'
    WHEN p_date = '2026-07-10' THEN to_char(date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok') - interval '2 months', 'YYYY-MM') || '-10'
    ELSE p_date END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.rd(text) TO PUBLIC;

-- payload: จุด 1 (IG) ตรวจแล้วปกติ · วันที่ต่างกันทุกการเข้า (ทีมเดียวกันไม่ชนเวลา)
CREATE FUNCTION pg_temp.pl(p_visit text, p_date text, p_extra jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d1'),
                            'visit_date', pg_temp.rd(p_date), 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '10:00',
                            'team_ids', jsonb_build_array((SELECT a FROM _t)),
                            'point_checks', '[{"point_no":1,"type":"IG"}]'::jsonb) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, text, jsonb) TO PUBLIC;
CREATE FUNCTION pg_temp.ppl(p_visit text, p_date text, p_extra jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.pl(p_visit, p_date, p_extra) || jsonb_build_object('contract_id', pg_temp.sid('d2'))
$$;
GRANT EXECUTE ON FUNCTION pg_temp.ppl(text, text, jsonb) TO PUBLIC;
CREATE FUNCTION pg_temp.nrm(p_visit text) RETURNS boolean LANGUAGE sql AS
  $$ SELECT ig_ic_all_normal FROM public.visits WHERE id = pg_temp.sid(p_visit) $$;
GRANT EXECUTE ON FUNCTION pg_temp.nrm(text) TO PUBLIC;

-- ---------------------------------------------------------------- โครงสร้าง / สิทธิ์
SELECT has_column('public', 'visits', 'ig_ic_all_normal', 'visits.ig_ic_all_normal exists');
SELECT col_type_is('public', 'visits', 'ig_ic_all_normal', 'boolean', 'ig_ic_all_normal is boolean');
SELECT col_is_null('public', 'visits', 'ig_ic_all_normal', 'ig_ic_all_normal is nullable (NULL = unknown)');
SELECT has_trigger('public', 'visits', 'visits_ig_ic_normal_entry', 'entry trigger exists');
SELECT ok(NOT has_function_privilege('anon', 'public.save_service_visit_points(jsonb)', 'EXECUTE'),
  'anon still cannot execute save_service_visit_points');
SELECT ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_service_visit_points(jsonb)'::regprocedure),
  'save_service_visit_points stays SECURITY INVOKER');
SELECT is(pg_temp.nrm('f0'), NULL, 'legacy visit stays NULL (no backfill)');

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a3');

-- ---------------------------------------------------------------- สร้างการเข้าใหม่
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-12-01', '{"ig_ic_all_normal":true}'))$$,
  'clean visit confirmed all normal');
SELECT is(pg_temp.nrm('f1'), true, 'true is stored');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f2', '2026-12-02', '{"ig_ic_all_normal":false}'))$$,
  'visit saved with false');
SELECT is(pg_temp.nrm('f2'), false, 'false is stored');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3', '2026-12-03', '{"ig_ic_all_normal":null}'))$$,
  'visit saved with explicit null');
SELECT is(pg_temp.nrm('f3'), NULL, 'explicit null is stored as unknown');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f9', '2026-12-09'))$$,
  'visit saved without the key (old screen)');
SELECT is(pg_temp.nrm('f9'), NULL, 'no key on a new visit → NULL');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-04', '{"ig_ic_all_normal":"yes"}'))$$,
  '22023', NULL, 'non-boolean value refused');

-- ---------------------------------------------------------------- แก้การเข้าเดิม
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-12-01', '{"note":"แก้หมายเหตุ สมมติ"}'))$$,
  'edit without the key');
SELECT is(pg_temp.nrm('f1'), true, 'no key on edit = stored value kept');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-12-01',
    '{"ig_ic_all_normal":null,"note":"แก้ครั้งที่ 2 สมมติ"}'))$$,
  'edit note + clear the flag in one save');
SELECT is(pg_temp.nrm('f1'), NULL, 'explicit null on edit clears the flag');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-12-01', '{"ig_ic_all_normal":true}'))$$,
  'edit only the flag');
SELECT is(pg_temp.nrm('f1'), true, 'flag-only edit stored');

-- ---------------------------------------------------------------- IG001
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-04', jsonb_build_object(
    'ig_ic_all_normal', true,
    'point_checks', jsonb_build_array(
      jsonb_build_object('point_no', 1, 'type', 'IG'),
      jsonb_build_object('point_no', 2, 'type', 'IC', 'termite_group', 'subterranean', 'bait_added_g', 100)))))$$,
  'IG001', NULL, 'true + termites found at an IC point → IG001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-04',
    '{"ig_ic_all_normal":true,"point_checks":[{"point_no":1,"type":"IG","timber_replaced":true}]}'))$$,
  'IG001', NULL, 'true + timber replaced → IG001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-04',
    '{"ig_ic_all_normal":true,"timber_unknown":{"ig_pcs":2,"ic_pcs":0}}'))$$,
  'IG001', NULL, 'true + timber pieces with unknown point → IG001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-04', jsonb_build_object(
    'ig_ic_all_normal', true,
    'works', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'cap_replaced',
                                                  'station_type', 'IG', 'point_nos', '[1]'::jsonb, 'detail', 'สมมติ')))))$$,
  'IG001', NULL, 'true + an IG/IC repair work → IG001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f4', '2026-12-04',
    '{"ig_ic_all_normal":true,"offstation_findings":[{"location_kind":"outdoor","location_spot":"tree","termite_group":"garden"}]}'))$$,
  'IG001', NULL, 'true + termites found off-station → IG001');
SELECT is((SELECT count(*)::int FROM visits WHERE id = pg_temp.sid('f4')), 0, 'refused saves stored nothing');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-12-01',
    '{"point_checks":[{"point_no":1,"type":"IG","termite_group":"subterranean","bait_added_g":50}]}'))$$,
  'IG001', NULL, 'stored true + new finding without sending the key → IG001 (must send false)');
SELECT is((SELECT count(*)::int FROM station_checks WHERE visit_id = pg_temp.sid('f1') AND termite_group IS NOT NULL), 0,
  'refused edit rolled back');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', '2026-12-05',
    '{"ig_ic_all_normal":false,"point_checks":[{"point_no":1,"type":"IG","termite_group":"subterranean","bait_added_g":50}]}'))$$,
  'false + finding is fine');
SELECT is(pg_temp.nrm('f5'), false, 'false stored with the finding');

-- ---------------------------------------------------------------- ติดตามผล AG อย่างเดียว
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f6', '2026-12-06',
    '{"visit_type":"follow_up","point_checks":[],"ig_ic_all_normal":true}'))$$,
  'follow-up visit with true is accepted');
SELECT is(pg_temp.nrm('f6'), NULL, 'follow-up visit stores NULL (no IG/IC part)');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f2', '2026-12-02',
    '{"visit_type":"follow_up","point_checks":[]}'))$$,
  'switch an existing visit to follow-up');
SELECT is(pg_temp.nrm('f2'), NULL, 'switching to follow-up clears the flag');

-- ---------------------------------------------------------------- REST ตรง
SELECT throws_ok($$UPDATE visits SET ig_ic_all_normal = false WHERE id = pg_temp.sid('f1')$$,
  '42501', NULL, 'direct update of the flag is blocked');
SELECT throws_ok($$UPDATE visits SET ig_ic_all_normal = true WHERE id = pg_temp.sid('f0')$$,
  '42501', NULL, 'cannot backfill a legacy visit directly');

-- ---------------------------------------------------------------- สิทธิ์
SELECT pg_temp.as_user('a4');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '2026-12-07', '{"ig_ic_all_normal":true}'))$$,
  '42501', NULL, 'viewer cannot record');
SELECT is((SELECT count(*)::int FROM visits WHERE id = pg_temp.sid('f1')), 0, 'viewer reads no visits (PDPA)');
SELECT pg_temp.as_user('a5');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f7', '2026-12-07', '{"ig_ic_all_normal":true}'))$$,
  '42501', NULL, 'recorder outside the branch scope cannot record');

-- ---------------------------------------------------------------- บริการหลังหมดสัญญา
SELECT pg_temp.as_user('a3');
SELECT lives_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d2'), 2, 'ชดเชย สมมติ')$$, 'post-term grant');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.ppl('e1', '2026-07-10',
    '{"ig_ic_all_normal":true,"point_checks":[{"point_no":1,"type":"IG","termite_group":"subterranean","bait_added_g":50}]}'))$$,
  'IG001', NULL, 'post-term path: true + finding → IG001');
SELECT lives_ok($$SELECT public.save_post_term_visit(pg_temp.ppl('e2', '2026-08-10', '{"ig_ic_all_normal":true}'))$$,
  'post-term visit confirmed all normal');
SELECT is(pg_temp.nrm('e2'), true, 'post-term visit stores true');

-- ---------------------------------------------------------------- audit + รายเก่า
RESET ROLE;   -- audit_log อ่านในนามระบบ
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'visits' AND row_id = pg_temp.sid('f5')), 0,
  'first save with the flag leaves no audit "update" row');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'visits' AND row_id = pg_temp.sid('f1')
            AND old_data ->> 'ig_ic_all_normal' = 'true' AND new_data ->> 'ig_ic_all_normal' IS NULL
            AND new_data ->> 'note' = 'แก้ครั้งที่ 2 สมมติ'), 1,
  'flag change riding on another edit = one audit row with both changes');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'visits' AND row_id = pg_temp.sid('f1')
            AND old_data ->> 'ig_ic_all_normal' IS NULL AND new_data ->> 'ig_ic_all_normal' = 'true'), 1,
  'flag-only edit = one audit row');
SELECT is(pg_temp.nrm('f0'), NULL, 'legacy visit still NULL at the end');

SELECT * FROM finish();
ROLLBACK;
