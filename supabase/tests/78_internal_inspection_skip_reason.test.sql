-- M62 (20261210110000): สาเหตุที่ไม่ได้เข้าตรวจภายใน (งานบริการประจำเดือน)
--   * routine + ไม่ได้เข้าตรวจ (false) → ต้องมีสาเหตุ (VI001) · ตัดช่องว่าง · ≤ 200 (22023 ผ่าน RPC)
--   * เข้าตรวจ (true) / ไม่ใช่ routine → สาเหตุถูกล้างเป็น null เอง
--   * บังคับเฉพาะ INSERT และ UPDATE ที่เปลี่ยนตรวจภายใน / ประเภทงาน / ล้างสาเหตุเดิม
--     → แก้การเข้าเก่าเรื่องอื่นได้แม้ยังไม่มีสาเหตุ · นำเข้าข้อมูล (postgres/service_role) ไม่ติด
--   * save_service_visit_points รับ internal_inspection_skip_reason (ไม่มีคีย์ = ไม่แตะ)
-- ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(19);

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
   'skip_a3@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'skip_a3', 'recorder', '{central}');

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าตรวจภายใน สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'SKIP-1', '2026-01-15', 12, 50000, now());
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b1'), pg_temp.sid('d1'), 'IG', 1, 'active');
-- การเข้าเก่า (นำเข้าด้วย postgres): ประจำเดือน ไม่ได้เข้าตรวจ ไม่มีสาเหตุ → ต้องไม่พัง
INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time, internal_inspection)
VALUES (pg_temp.sid('f0'), pg_temp.sid('d1'), '2026-11-10', 'routine', '09:00', '10:00', false);

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
CREATE FUNCTION pg_temp.pl(p_visit text, p_extra jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d1'),
                            'visit_date', '2026-12-10', 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '12:00',
                            'point_checks', '[{"point_no":1,"type":"IG"}]'::jsonb,
                            'team_ids', jsonb_build_array((SELECT a FROM _t))) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, jsonb) TO PUBLIC;
CREATE FUNCTION pg_temp.reason(p_visit text) RETURNS text LANGUAGE sql AS
  $$ SELECT internal_inspection_skip_reason FROM public.visits WHERE id = pg_temp.sid(p_visit) $$;
GRANT EXECUTE ON FUNCTION pg_temp.reason(text) TO PUBLIC;

SELECT has_column('public', 'visits', 'internal_inspection_skip_reason', 'column exists');
SELECT is(pg_temp.reason('f0'), NULL, 'old visit imported without a reason is fine');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);

-- ---------------------------------------------------------------- สร้างการเข้าใหม่
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '{"internal_inspection":false}'))$$,
  'VI001', 'กรุณาระบุสาเหตุที่ไม่ได้เข้าตรวจภายใน', 'routine without inspection needs a reason');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1',
    '{"internal_inspection":false,"internal_inspection_skip_reason":"   "}'))$$,
  'VI001', NULL, 'blank reason is not a reason');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1',
    jsonb_build_object('internal_inspection', false, 'internal_inspection_skip_reason', repeat('ก', 201))))$$,
  '22023', NULL, 'reason over 200 characters');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1',
    '{"internal_inspection":false,"internal_inspection_skip_reason":"  ลูกค้าไม่อยู่บ้าน สมมติ  "}'))$$,
  'routine without inspection + reason');
SELECT is(pg_temp.reason('f1'), 'ลูกค้าไม่อยู่บ้าน สมมติ', 'reason saved trimmed');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f2',
    '{"internal_inspection":true,"internal_inspection_skip_reason":"ไม่ควรเก็บ","start_time":"13:00","end_time":"14:00"}'))$$,
  'inspected visit with a stray reason');
SELECT is(pg_temp.reason('f2'), NULL, 'inspected → reason cleared');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f3',
    '{"visit_type":"problem","internal_inspection":false,"start_time":"15:00","end_time":"16:00"}'))$$,
  'problem visit needs no reason');

-- ---------------------------------------------------------------- แก้การเข้าเดิม
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1',
    '{"internal_inspection":false,"internal_inspection_skip_reason":"ฝนตก สมมติ"}'))$$, 'change only the reason');
SELECT is(pg_temp.reason('f1'), 'ฝนตก สมมติ', 'reason updated');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1',
    '{"internal_inspection":false,"note":"แก้หมายเหตุ สมมติ"}'))$$, 'edit without the reason key');
SELECT is(pg_temp.reason('f1'), 'ฝนตก สมมติ', 'no key = reason kept');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f0',
    '{"visit_date":"2026-11-10","start_time":"09:00","end_time":"10:00","internal_inspection":false,
      "point_checks":[{"point_no":1,"type":"IG","timber_replaced":true}]}'))$$,
  'old visit without a reason can still be edited for other things (timber)');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f0',
    '{"visit_date":"2026-11-10","start_time":"09:00","end_time":"10:00","internal_inspection":true}'))$$,
  'old visit switched to inspected');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f0',
    '{"visit_date":"2026-11-10","start_time":"09:00","end_time":"10:00","internal_inspection":false}'))$$,
  'VI001', NULL, 'switching back to not inspected needs a reason');

-- ---------------------------------------------------------------- REST ตรง
SELECT throws_ok($$UPDATE visits SET internal_inspection_skip_reason = '' WHERE id = pg_temp.sid('f1')$$,
  'VI001', NULL, 'direct update cannot clear the reason');
SELECT throws_ok($$UPDATE visits SET internal_inspection = true WHERE id = pg_temp.sid('f3')$$,
  '23514', NULL, 'existing rule still holds: inspection only on routine visits');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
