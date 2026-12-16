-- M71 (20261216100000): บริการหลังหมดสัญญา (สิทธิ์บริการเพิ่ม N ครั้ง)
--   * grant_post_term_service / revoke_post_term_grant: สิทธิ์ (host · recorder ในขอบเขต) · PT001/PT006/PT008–PT014
--   * save_post_term_visit: บันทึก + ผูกใน transaction เดียว · เลือกสิทธิ์เอง · PT003/PT004/PT005/PT011 · แก้ซ้ำได้
--   * ผูก/เลิกผูกตรงไม่ได้ (42501) · F1–F10 ไม่นับการเข้าหลังหมดสัญญา · view ยอดคงเหลือ · viewer อ่านไม่ได้ · audit
-- ผู้ใช้/ลูกค้า/สัญญา ทั้งหมดเป็นข้อมูลสมมติ (วันที่อิงวันนี้ ≥ 2026-12-16)
-- a1 host (pm) · a2 admin · a3 recorder {central} · a4 viewer · a5 recorder {province}
BEGIN;
SELECT plan(50);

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
       'authenticated', 'authenticated', s || '@postterm.test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4','a5']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope, position_code) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'พีเอ็ม สมมติ',     'pt_a1', 'host',     '{central,province}', 'pm'),
  ('00000000-0000-0000-0000-0000000000a2', 'แอดมิน สมมติ',     'pt_a2', 'admin',    '{central}',          NULL),
  ('00000000-0000-0000-0000-0000000000a3', 'หัวหน้างาน สมมติ', 'pt_a3', 'recorder', '{central}',          NULL),
  ('00000000-0000-0000-0000-0000000000a4', 'ผู้ชม สมมติ',      'pt_a4', 'viewer',   '{central}',          NULL),
  ('00000000-0000-0000-0000-0000000000a5', 'หัวหน้างานภูมิภาค สมมติ', 'pt_a5', 'recorder', '{province}', NULL);

CREATE FUNCTION pg_temp.sid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.sid(text) TO PUBLIC;
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;
CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'A') AS a;
GRANT SELECT ON _t TO PUBLIC;
-- การเข้า routine 1 ครั้ง · ผลตรวจจุด 1 (IG) ใส่เหยื่อ 50 ก.
CREATE FUNCTION pg_temp.pl(p_visit text, p_date text, p_extra jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('visit_id', pg_temp.sid(p_visit), 'contract_id', pg_temp.sid('d1'),
                            'visit_date', p_date, 'visit_type', 'routine',
                            'start_time', '09:00', 'end_time', '10:00',
                            'team_ids', jsonb_build_array((SELECT a FROM _t)),
                            'point_checks', jsonb_build_array(
                              jsonb_build_object('point_no', 1, 'type', 'IG', 'bait_added_g', 50))) || p_extra
$$;
GRANT EXECUTE ON FUNCTION pg_temp.pl(text, text, jsonb) TO PUBLIC;
CREATE FUNCTION pg_temp.fno(p_visit text) RETURNS int LANGUAGE sql AS $$
  SELECT sc.follow_up_no FROM public.station_checks sc
   WHERE sc.visit_id = pg_temp.sid(p_visit) AND sc.station_id = pg_temp.sid('b1')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.fno(text) TO PUBLIC;
CREATE FUNCTION pg_temp.left_(p_grant uuid) RETURNS int LANGUAGE sql AS $$
  SELECT remaining FROM public.post_term_grant_balances WHERE grant_id = p_grant
$$;
GRANT EXECUTE ON FUNCTION pg_temp.left_(uuid) TO PUBLIC;
CREATE TEMP TABLE _g (k text PRIMARY KEY, id uuid);
GRANT ALL ON _g TO PUBLIC;

-- สัญญา 12 เดือน เริ่ม มิ.ย. 2025 → เดือนบริการสุดท้าย พ.ค. 2026 · หมดอายุ รอเก็บสถานี
INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.sid('c1'), (SELECT id FROM branches WHERE name = 'พระราม 2'), 'ลูกค้าชดเชยหลังหมดสัญญา สมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status, stations_initialized_at) VALUES
  (pg_temp.sid('d1'), pg_temp.sid('c1'), 'PT-TEST-1', '2025-06-10', 12, 40000, 'expired_pending_collection', '2025-06-10');
INSERT INTO stations (id, contract_id, type, station_no, status) VALUES
  (pg_temp.sid('b1'), pg_temp.sid('d1'), 'IG', 1, 'active');

-- ---------------------------------------------------------------- โครงสร้าง
SELECT has_table('public', 'contract_post_term_grants', 'grants table exists');
SELECT has_column('public', 'visits', 'post_term_grant_id', 'visits.post_term_grant_id exists');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.contract_post_term_grants'::regclass), true,
  'RLS enabled');
SELECT is(has_table_privilege('anon', 'public.contract_post_term_grants', 'SELECT'), false, 'anon has no SELECT');
SELECT hasnt_function('public', 'post_term_allows_closed', 'closed contracts are a hard guard (owner 16 Dec) — no flip function');
SELECT ok(NOT has_function_privilege('anon', 'public.grant_post_term_service(uuid, int, text, date, text)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.save_post_term_visit(jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.revoke_post_term_grant(uuid, text)', 'EXECUTE'),
  'anon cannot execute the RPCs');
SELECT ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_post_term_visit(jsonb)'::regprocedure),
  'save_post_term_visit is SECURITY INVOKER (same RLS as normal service entry)');

-- ---------------------------------------------------------------- ให้สิทธิ์: สิทธิ์ผู้ใช้
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a2');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 2, 'ชดเชย')$$,
  '42501', NULL, 'admin cannot grant');
SELECT pg_temp.as_user('a4');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 2, 'ชดเชย')$$,
  '42501', NULL, 'viewer cannot grant');
SELECT pg_temp.as_user('a5');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 2, 'ชดเชย')$$,
  '42501', NULL, 'recorder outside the branch scope cannot grant');

-- ---------------------------------------------------------------- ให้สิทธิ์: ตรวจค่า (recorder ในขอบเขต)
SELECT pg_temp.as_user('a3');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 2, '   ')$$,
  'PT012', NULL, 'reason is required');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 0, 'ชดเชย')$$,
  'PT013', NULL, 'visits must be 1–60');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 61, 'ชดเชย')$$,
  'PT013', NULL, 'more than 60 visits refused');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 2, 'ชดเชย', current_date - 1)$$,
  'PT014', NULL, 'expiry date in the past refused');
SELECT pg_temp.as_user('a1');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('ff'), 2, 'ชดเชย')$$,
  'PT001', NULL, 'unknown contract → PT001');

SELECT pg_temp.as_user('a3');
INSERT INTO _g SELECT 'g1', (public.grant_post_term_service(pg_temp.sid('d1'), 2, '  ชดเชยเพิ่มตามการ์ดงาน  ') ->> 'grant_id')::uuid;
SELECT results_eq($$SELECT visits_granted::int, reason, granted_by FROM contract_post_term_grants WHERE id = (SELECT id FROM _g WHERE k = 'g1')$$,
  $$VALUES (2, 'ชดเชยเพิ่มตามการ์ดงาน'::text, '00000000-0000-0000-0000-0000000000a3'::uuid)$$,
  'recorder in scope grants 2 visits · reason trimmed · who granted');
SELECT results_eq($$SELECT remaining, usable FROM post_term_grant_balances WHERE grant_id = (SELECT id FROM _g WHERE k = 'g1')$$,
  $$VALUES (2, true)$$, 'balance: 2 left, usable');
SELECT throws_ok($$INSERT INTO contract_post_term_grants (contract_id, visits_granted, reason) VALUES (pg_temp.sid('d1'), 5, 'ตรง')$$,
  '42501', NULL, 'grants cannot be written directly');

-- ---------------------------------------------------------------- บันทึก
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f1', '2026-04-10'))$$,
  'normal visit inside the service months');
SELECT is(pg_temp.fno('f1'), 1, 'in-term check is F1');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f2', '2026-05-20'))$$,
  'PT004', NULL, 'a post-term visit inside the last service month is refused');
SELECT is((SELECT count(*)::int FROM visits WHERE id = pg_temp.sid('f2')), 0, 'refused call saved nothing (one transaction)');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f2', '2026-07-10', '{"makeup_for_month":"2026-03-01"}'))$$,
  'PT003', NULL, 'make-up payload refused');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f2', to_char(current_date + 5, 'YYYY-MM-DD')))$$,
  'PT005', NULL, 'future date refused');

SELECT is((public.save_post_term_visit(pg_temp.pl('f2', '2026-07-10')) ->> 'post_term_remaining')::int, 1,
  'post-term visit saved without naming the grant (oldest usable picked) · 1 left');
SELECT is((SELECT post_term_grant_id FROM visits WHERE id = pg_temp.sid('f2')), (SELECT id FROM _g WHERE k = 'g1'),
  'visit is linked to the grant');
SELECT is(pg_temp.fno('f2'), NULL, 'post-term check has no F number (Q3 a)');
SELECT throws_ok($$UPDATE visits SET post_term_grant_id = NULL WHERE id = pg_temp.sid('f2')$$,
  '42501', NULL, 'unlinking directly is blocked');
SELECT throws_ok($$UPDATE visits SET visit_date = '2026-05-05' WHERE id = pg_temp.sid('f2')$$,
  'PT004', NULL, 'a linked visit cannot be moved into the service months');
SELECT lives_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f2', '2026-07-10', '{"end_time":"11:00"}'))$$,
  'editing a linked visit through the RPC keeps its grant');
SELECT is(pg_temp.left_((SELECT id FROM _g WHERE k = 'g1')), 1, 'editing does not use another visit');

SELECT lives_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f3', '2026-08-10'))$$, 'second post-term visit');
SELECT results_eq($$SELECT remaining, usable FROM post_term_grant_balances WHERE grant_id = (SELECT id FROM _g WHERE k = 'g1')$$,
  $$VALUES (0, false)$$, 'grant used up');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f4', '2026-09-10'))$$,
  'PT011', NULL, 'no usable grant left → PT011');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f4', '2026-09-10',
                     jsonb_build_object('post_term_grant_id', (SELECT id FROM _g WHERE k = 'g1'))))$$,
  'PT011', NULL, 'naming a used-up grant → PT011');

-- ไม่ขยับเลข F: การเข้าปกติหลังจากนั้นได้ F2 (ไม่ใช่ F4)
SELECT lives_ok($$SELECT public.save_service_visit_points(pg_temp.pl('f5', '2026-10-10'))$$,
  'a later normal visit');
SELECT is(pg_temp.fno('f5'), 2, 'later normal check is F2 — post-term checks are not counted');
RESET ROLE;
SELECT throws_ok($$UPDATE contracts SET term_months = 14 WHERE id = pg_temp.sid('d1')$$,
  'PT004', NULL, 'extending the term over linked post-term visits is refused (even for the system)');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a3');

-- ---------------------------------------------------------------- ยกเลิกสิทธิ์
SELECT pg_temp.as_user('a1');
INSERT INTO _g SELECT 'g2', (public.grant_post_term_service(pg_temp.sid('d1'), 3, 'ชดเชยรอบสอง', current_date + 30, 'หมายเหตุ') ->> 'grant_id')::uuid;
SELECT is(pg_temp.left_((SELECT id FROM _g WHERE k = 'g2')), 3, 'host (pm) grants 3 more with an expiry date');
SELECT pg_temp.as_user('a5');
SELECT throws_ok($$SELECT public.revoke_post_term_grant((SELECT id FROM _g WHERE k = 'g2'), 'ยกเลิก')$$,
  'PT001', NULL, 'recorder out of scope sees no grant to revoke');
SELECT pg_temp.as_user('a3');
SELECT throws_ok($$SELECT public.revoke_post_term_grant((SELECT id FROM _g WHERE k = 'g2'), '')$$,
  'PT012', NULL, 'revoke needs a reason');
SELECT lives_ok($$SELECT public.revoke_post_term_grant((SELECT id FROM _g WHERE k = 'g2'), 'ลูกค้าไม่ต้องการแล้ว')$$,
  'recorder in scope revokes');
SELECT throws_ok($$SELECT public.revoke_post_term_grant((SELECT id FROM _g WHERE k = 'g2'), 'ซ้ำ')$$,
  'PT006', NULL, 'already revoked → PT006');
SELECT throws_ok($$SELECT public.save_post_term_visit(pg_temp.pl('f6', '2026-11-10',
                     jsonb_build_object('post_term_grant_id', (SELECT id FROM _g WHERE k = 'g2'))))$$,
  'PT006', NULL, 'revoked grant cannot be used');
SELECT is((SELECT count(*)::int FROM visits WHERE post_term_grant_id = (SELECT id FROM _g WHERE k = 'g1')), 2,
  'visits already recorded are kept');

-- ---------------------------------------------------------------- สัญญาปิด / ต่ออายุ / ยกเลิก
RESET ROLE;
UPDATE contracts SET status = 'closed' WHERE id = pg_temp.sid('d1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a1');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 1, 'ชดเชย')$$,
  'PT010', NULL, 'closed contract → PT010 (owner: must reopen first)');
RESET ROLE;
UPDATE contracts SET status = 'expired_pending_collection' WHERE id = pg_temp.sid('d1');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, sale_type, renewed_from_contract_id) VALUES
  (pg_temp.sid('d2'), pg_temp.sid('c1'), 'PT-TEST-2', '2026-06-10', 12, 40000, 'renew', pg_temp.sid('d1'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a1');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 1, 'ชดเชย')$$,
  'PT009', NULL, 'renewed contract → PT009 (Q5 a)');
RESET ROLE;
UPDATE contracts SET status = 'cancelled', cancelled_at = now() WHERE id = pg_temp.sid('d2');
UPDATE contracts SET status = 'cancelled', cancelled_at = now() WHERE id = pg_temp.sid('d1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a1');
SELECT throws_ok($$SELECT public.grant_post_term_service(pg_temp.sid('d1'), 1, 'ชดเชย')$$,
  'PT008', NULL, 'cancelled contract → PT008');

-- ---------------------------------------------------------------- อ่าน + audit
SELECT pg_temp.as_user('a4');
SELECT is((SELECT count(*)::int FROM contract_post_term_grants), 0, 'viewer reads no grants (PDPA)');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'contract_post_term_grants'
            AND row_id = (SELECT id FROM _g WHERE k = 'g2') AND changed_by = '00000000-0000-0000-0000-0000000000a3'
            AND action = 'update' AND new_data ->> 'revoke_reason' = 'ลูกค้าไม่ต้องการแล้ว'),
  1, 'audit_log records the revoke with who and why');

SELECT * FROM finish();
ROLLBACK;
