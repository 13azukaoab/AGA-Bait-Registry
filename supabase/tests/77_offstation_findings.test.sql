-- M61 (20261210100000): พบปลวกนอกสถานี (ในอาคาร / นอกอาคาร)
--   * บันทึกผ่าน save_service_visit_points (offstation_findings) · ชุดทั้งหมด · ไม่มีคีย์ = ไม่แตะ · แก้เฉพาะที่เปลี่ยน
--   * ไม่แตะ station_checks (ไม่นับ F) · เคมีผงนอกสถานีรวมใน v_service_materials
--   * ผูกงานติดกล่อง AG ใหม่ (S) ของการเข้าเดียวกัน · งานถูกย้อน → ag_work_id = NULL
--   * ตรวจค่า: OF001 / OF002 / 22023 · เขียนตรงผ่าน REST ไม่ได้
--   * สิทธิ์อ่าน: recorder/admin ตามขอบเขต · viewer 0 แถว · anon ไม่มีสิทธิ์ · audit เฉพาะแก้/ลบ
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ
-- a2 admin (central) · a3 recorder (central) · a4 recorder (province) · a5 viewer
BEGIN;
SELECT plan(52);

-- M72 (20261217110000): this file is not about the recorder edit window (RW001: recorder edits only the current
-- Bangkok month + 2 months back) — switch the window off inside this rolled-back transaction so its fixed dates keep
-- testing what they were written for. The window itself is tested in 89_recorder_edit_window.test.sql.
ALTER TABLE public.visits                    DISABLE TRIGGER visits_window_guard;
ALTER TABLE public.station_checks            DISABLE TRIGGER station_checks_window_guard;
ALTER TABLE public.station_works             DISABLE TRIGGER station_works_window_guard;
ALTER TABLE public.visit_teams               DISABLE TRIGGER visit_teams_window_guard;
ALTER TABLE public.station_ag_removals       DISABLE TRIGGER station_ag_removals_window_guard;
ALTER TABLE public.visit_offstation_findings DISABLE TRIGGER visit_offstation_findings_window_guard;

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@offst.test.local'
  FROM unnest(ARRAY['a2','a3','a4','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',      'offst_a2', 'admin',    '{central}'),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ',   'offst_a3', 'recorder', '{central}'),
  ('00000000-0000-0000-0000-0000000000a4', 'หัวหน้างาน ภูมิภาค', 'offst_a4', 'recorder', '{province}'),
  ('00000000-0000-0000-0000-0000000000a5', 'ผู้ชม สมมติ',        'offst_a5', 'viewer',   '{central}');

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้านอกสถานี สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, stations_initialized_at) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'OFFST-1', '2026-01-15', 12, 50000, now());
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b1'), pg_temp.sid('d1'), 'IG', 1, 'active');

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
CREATE FUNCTION pg_temp.pl(p_visit text, p_extra jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d1'),
                            'visit_date', '2026-12-10', 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '12:00',
                            'team_ids', jsonb_build_array((SELECT a FROM _t))) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, jsonb) TO PUBLIC;
-- ชุดตั้งต้น: จุด 1 พบปลวกสวน ผง 2 จุด · นอกสถานี 2 รายการ
CREATE FUNCTION pg_temp.base(p_off jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.pl('f1', jsonb_build_object(
    'point_checks', '[{"point_no":1,"type":"IG","termite_group":"garden","powder_points":2}]'::jsonb,
    'offstation_findings', p_off))
$$;
GRANT EXECUTE ON FUNCTION pg_temp.base(jsonb) TO PUBLIC;
CREATE FUNCTION pg_temp.rows() RETURNS int LANGUAGE sql AS
  $$ SELECT count(*)::int FROM public.visit_offstation_findings WHERE visit_id = pg_temp.sid('f1') $$;
GRANT EXECUTE ON FUNCTION pg_temp.rows() TO PUBLIC;

-- ---------------------------------------------------------------- โครงสร้าง
SELECT has_table('public', 'visit_offstation_findings', 'table exists');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.visit_offstation_findings'::regclass), true,
  'RLS enabled');
SELECT is(has_table_privilege('anon', 'public.visit_offstation_findings', 'SELECT'), false, 'anon has no SELECT grant');
SELECT is((SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.visit_offstation_findings'::regclass
            AND tgname = 'audit_visit_offstation_findings'), 1, 'audit trigger attached');

-- ---------------------------------------------------------------- บันทึก (recorder a3)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a3');

SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('11'), 'location_kind', 'indoor', 'location_spot', 'wall_frame',
                       'location_note', '  วงกบประตูครัว  ', 'termite_group', 'garden', 'powder_points', 3),
    jsonb_build_object('id', pg_temp.sid('12'), 'location_kind', 'outdoor', 'location_spot', 'tree',
                       'termite_group', 'subterranean'))))$$,
  'save a visit with two offstation findings');
SELECT is(pg_temp.rows(), 2, 'two offstation rows saved');
SELECT results_eq($$SELECT location_kind, location_spot, location_note, termite_group::text, powder_points, created_by
                      FROM visit_offstation_findings WHERE id = pg_temp.sid('11')$$,
  $$VALUES ('indoor'::text, 'wall_frame'::text, 'วงกบประตูครัว'::text, 'garden'::text, 3,
            '00000000-0000-0000-0000-0000000000a3'::uuid)$$,
  'values saved · note trimmed · created_by = recorder');
SELECT is((SELECT count(*)::int FROM station_checks WHERE visit_id = pg_temp.sid('f1')), 1,
  'station_checks untouched (only the station point) → F count unchanged');
SELECT results_eq($$SELECT powder_points, powder_g, powder_points_offstation
                      FROM v_service_materials WHERE visit_id = pg_temp.sid('f1')$$,
  $$VALUES (5, 1.5::numeric, 3)$$, 'visit powder = station 2 + offstation 3 points (1.5 g)');

SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('11'), 'location_kind', 'indoor', 'location_spot', 'wall_frame',
                       'location_note', 'วงกบประตูครัว', 'termite_group', 'garden', 'powder_points', 3),
    jsonb_build_object('id', pg_temp.sid('12'), 'location_kind', 'outdoor', 'location_spot', 'tree',
                       'termite_group', 'subterranean'))))$$,
  'saving the same list again');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
    'point_checks', '[{"point_no":1,"type":"IG","termite_group":"garden","powder_points":2}]'::jsonb)))$$,
  'saving without the offstation key');
SELECT is(pg_temp.rows(), 2, 'no key = existing offstation rows kept');

-- แก้: เปลี่ยนผง 3 → 4 · เอารายการที่ 2 ออก · เพิ่มรายการใหม่ไม่มี id
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('11'), 'location_kind', 'indoor', 'location_spot', 'wall_frame',
                       'location_note', 'วงกบประตูครัว', 'termite_group', 'garden', 'powder_points', 4),
    jsonb_build_object('location_kind', 'outdoor', 'location_spot', 'other', 'termite_group', 'garden'))))$$,
  'edit: change one, drop one, add one without id');
SELECT results_eq($$SELECT location_spot, powder_points FROM visit_offstation_findings
                     WHERE visit_id = pg_temp.sid('f1') ORDER BY location_spot$$,
  $$VALUES ('other'::text, NULL::int), ('wall_frame', 4)$$, 'list replaced as sent');
SELECT is((SELECT powder_points_offstation FROM v_service_materials WHERE visit_id = pg_temp.sid('f1')), 4,
  'offstation powder follows the edit');

-- ผูกงานติดกล่อง AG ใหม่ (S) ของการเข้าเดียวกัน
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
    'point_checks', '[{"point_no":1,"type":"IG"}]'::jsonb,
    'works', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('71'), 'kind', 'added', 'station_type', 'AG',
                                                  'station_nos', '[1]'::jsonb)),
    'offstation_findings', jsonb_build_array(
      jsonb_build_object('id', pg_temp.sid('13'), 'location_kind', 'outdoor', 'location_spot', 'fence_wood',
                         'termite_group', 'subterranean', 'ag_work_id', pg_temp.sid('71'))))))$$,
  'subterranean finding linked to a new AG box of this visit');
SELECT is((SELECT ag_work_id FROM visit_offstation_findings WHERE id = pg_temp.sid('13')), pg_temp.sid('71'),
  'AG work linked');
SELECT is(pg_temp.rows(), 1, 'earlier findings dropped (not in the list)');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', jsonb_build_object(
    'point_checks', '[{"point_no":1,"type":"IG"}]'::jsonb, 'works', '[]'::jsonb)))$$,
  'removing the AG work (offstation key omitted)');
SELECT results_eq($$SELECT count(*)::int, count(ag_work_id)::int FROM visit_offstation_findings
                     WHERE visit_id = pg_temp.sid('f1')$$,
  $$VALUES (1, 0)$$, 'finding kept, link cleared when the AG work is undone');

-- ตรวจค่า
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"location_kind":"indoor","location_spot":"roof","termite_group":"garden"}]'::jsonb))$$,
  'OF001', NULL, 'unknown spot → OF001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"location_kind":"indoor","location_spot":"tree","termite_group":"garden"},{"location_kind":"basement","location_spot":"tree","termite_group":"garden"}]'::jsonb))$$,
  'OF001', 'รายการพบปลวกนอกสถานีที่ 2 ไม่ครบหรือไม่ถูกต้อง (ในอาคาร/นอกอาคาร · ตำแหน่ง · ชนิดปลวก · หมายเหตุไม่เกิน 80 ตัว)',
  'unknown location kind → OF001 naming the item');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"location_kind":"indoor","location_spot":"tree"}]'::jsonb))$$,
  'OF001', NULL, 'termite group is required');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(jsonb_build_object(
    'location_kind', 'indoor', 'location_spot', 'other', 'termite_group', 'garden', 'location_note', repeat('ก', 81)))))$$,
  'OF001', NULL, 'note over 80 characters → OF001');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"location_kind":"indoor","location_spot":"tree","termite_group":"subterranean","powder_points":2}]'::jsonb))$$,
  'OF001', NULL, 'powder only for garden termites');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"location_kind":"indoor","location_spot":"tree","termite_group":"garden","powder_points":0}]'::jsonb))$$,
  'OF001', NULL, 'powder points must be at least 1');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"location_kind":"indoor","location_spot":"tree","termite_group":"garden","powder_points":1.5}]'::jsonb))$$,
  'OF001', NULL, 'powder points must be whole');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(jsonb_build_object(
    'location_kind', 'indoor', 'location_spot', 'tree', 'termite_group', 'garden', 'ag_work_id', pg_temp.sid('71')))))$$,
  'OF001', NULL, 'AG link only for subterranean termites');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(jsonb_build_object(
    'location_kind', 'indoor', 'location_spot', 'tree', 'termite_group', 'subterranean', 'ag_work_id', pg_temp.sid('79')))))$$,
  'OF002', NULL, 'AG link must be an AG box added in this visit');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base('{"x":1}'::jsonb))$$,
  '22023', NULL, 'offstation_findings must be an array');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(
    '[{"id":"not-a-uuid","location_kind":"indoor","location_spot":"tree","termite_group":"garden"}]'::jsonb))$$,
  'OF001', NULL, 'a malformed id → OF001 (not a raw cast error)');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.base('null'::jsonb))$$,
  'offstation_findings: null = key not sent');
SELECT is(pg_temp.rows(), 1, 'null keeps the existing findings');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(
    jsonb_build_object('id', pg_temp.sid('14'), 'location_kind', 'indoor', 'location_spot', 'tree', 'termite_group', 'garden'),
    jsonb_build_object('id', pg_temp.sid('14'), 'location_kind', 'indoor', 'location_spot', 'tree', 'termite_group', 'garden'))))$$,
  '22023', NULL, 'duplicate ids → 22023');
-- รายการของการเข้าอื่น
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f2', jsonb_build_object(
    'offstation_findings', jsonb_build_array(jsonb_build_object('id', pg_temp.sid('21'), 'location_kind', 'indoor',
      'location_spot', 'tree', 'termite_group', 'garden'))) || '{"start_time":"13:00","end_time":"15:00"}'::jsonb))$$,
  'second visit with its own finding');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base(jsonb_build_array(jsonb_build_object(
    'id', pg_temp.sid('21'), 'location_kind', 'indoor', 'location_spot', 'tree', 'termite_group', 'garden'))))$$,
  '22023', NULL, 'an id from another visit is refused');

-- เขียนตรงผ่าน REST ไม่ได้
SELECT throws_ok($$INSERT INTO visit_offstation_findings (visit_id, location_kind, location_spot, termite_group)
                   VALUES (pg_temp.sid('f1'), 'indoor', 'tree', 'garden')$$,
  '42501', NULL, 'direct insert is refused (RPC only)');
UPDATE visit_offstation_findings SET location_spot = 'tree' WHERE visit_id = pg_temp.sid('f1');
DELETE FROM visit_offstation_findings WHERE visit_id = pg_temp.sid('f2');
SELECT is((SELECT count(*)::int FROM visit_offstation_findings
            WHERE (visit_id = pg_temp.sid('f1') AND location_spot = 'fence_wood') OR visit_id = pg_temp.sid('f2')), 2,
  'direct update / delete change nothing');

-- ---------------------------------------------------------------- อ่านตามสิทธิ์
SELECT pg_temp.as_user('a2');
SELECT is((SELECT count(*)::int FROM visit_offstation_findings WHERE visit_id IN (pg_temp.sid('f1'), pg_temp.sid('f2'))), 2,
  'central admin reads central findings');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base('[]'::jsonb))$$,
  '42501', NULL, 'admin cannot record service');
SELECT pg_temp.as_user('a4');
SELECT is((SELECT count(*)::int FROM visit_offstation_findings WHERE visit_id IN (pg_temp.sid('f1'), pg_temp.sid('f2'))), 0,
  'province recorder reads nothing out of scope');
SELECT throws_ok($$SELECT public.save_service_visit_points(pg_temp.base('[]'::jsonb))$$,
  '42501', NULL, 'province recorder cannot record this contract');
SELECT pg_temp.as_user('a5');
SELECT is((SELECT count(*)::int FROM visit_offstation_findings), 0, 'viewer reads no findings');
SELECT pg_temp.as_user('a3');
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.base('[]'::jsonb))$$,
  'empty list clears the findings of the visit');
SELECT is(pg_temp.rows(), 0, 'all findings of the visit removed');
SELECT results_eq($$SELECT powder_points, powder_points_offstation FROM v_service_materials WHERE visit_id = pg_temp.sid('f1')$$,
  $$VALUES (2, 0)$$, 'no offstation rows → powder = station only, offstation 0');
SELECT lives_ok($$SELECT public.delete_service_visit(pg_temp.sid('f2'))$$, 'deleting a visit');
SELECT is((SELECT count(*)::int FROM visit_offstation_findings WHERE visit_id = pg_temp.sid('f2')), 0,
  'its offstation findings go with it');

RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.visit_offstation_findings$$, '42501', NULL, 'anon has no access');
RESET ROLE;

-- ---------------------------------------------------------------- audit (postgres)
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'visit_offstation_findings' AND action = 'insert'), 0,
  'first entry is not audited (same as station_checks)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'visit_offstation_findings'
            AND action = 'update' AND row_id = pg_temp.sid('11')), 1,
  'only the real change is audited (saving the same list again adds nothing)');
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'visit_offstation_findings' AND action = 'delete'
            AND contract_id = pg_temp.sid('d1') AND month_key = '2026-12'
            AND branch_id = (SELECT branch_id FROM customers WHERE id = pg_temp.sid('c1'))) >= 2,
  'deletes are audited with contract, month and branch');

SELECT * FROM finish();
ROLLBACK;
