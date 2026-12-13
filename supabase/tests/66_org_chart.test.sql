-- M45 (20261115400000): สายบังคับบัญชา / ผังองค์กร
-- ผู้ใช้ (ชื่อสมมติ): a1 = OM 1 · a2 = PM 1 · a3 = เจ้าของ · a4 = หัวหน้างาน 1 · a5 = หัวหน้างาน 2 · a6 = แอดมิน
--   a7 = viewer · a8 = PM 2 · a9 = OM ที่ปิดบัญชี · aa = หัวหน้างาน 3 · ab = ตำแหน่งเพิ่มเอง (qa)
-- ทีม: b1 ทีมบริการ (มีสัญญา + การเข้าบริการ) · b2 ทีมติดตั้ง · b3 ทีมบริการยังไม่มีสาย · b4 ทีมปิดใช้งาน · Sup (ทีมระบบ)
BEGIN;
SELECT plan(104);

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;

CREATE FUNCTION pg_temp.login(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', ('00000000-0000-0000-0000-0000000000' || p), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.login(text) TO PUBLIC;

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT pg_temp.id(s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', s || '@test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4','a5','a6','a7','a8','a9','aa','ab']) s;

INSERT INTO positions (code, name_th, role, sort_order) VALUES ('qa', 'QA ทดสอบ', 'recorder', 9);

INSERT INTO profiles (user_id, display_name, username, role, position_code, is_active) VALUES
  (pg_temp.id('a1'), 'โอเอ็ม หนึ่ง',      'ag-00001', 'host',     'om',         true),
  (pg_temp.id('a2'), 'พีเอ็ม หนึ่ง',      'ag-00002', 'host',     'pm',         true),
  (pg_temp.id('a3'), 'เจ้าของ ทดสอบ',     'ag-00003', 'host',     'owner',      true),
  (pg_temp.id('a4'), 'หัวหน้า หนึ่ง',     'ag-00004', 'recorder', 'supervisor', true),
  (pg_temp.id('a5'), 'หัวหน้า สอง',       'ag-00005', 'recorder', 'supervisor', true),
  (pg_temp.id('a6'), 'แอดมิน ทดสอบ',      'ag-00006', 'admin',    'job_admin',  true),
  (pg_temp.id('a7'), 'ผู้ชม ทดสอบ',       'ag-00007', 'viewer',   NULL,         true),
  (pg_temp.id('a8'), 'พีเอ็ม สอง',        'ag-00008', 'host',     'pm',         true),
  (pg_temp.id('a9'), 'โอเอ็ม ปิดบัญชี',   'ag-00009', 'host',     'om',         false),
  (pg_temp.id('aa'), 'หัวหน้า สาม',       'ag-00010', 'recorder', 'supervisor', true),
  (pg_temp.id('ab'), 'คิวเอ ทดสอบ',       'ag-00011', 'recorder', 'qa',         true);

INSERT INTO teams (id, code, name, kind, headcount, is_active) VALUES
  (pg_temp.id('b1'), 'OT1', 'ทีมทดสอบ 1', 'service', 3, true),
  (pg_temp.id('b2'), 'OT2', 'ทีมทดสอบ 2', 'install', 2, true),
  (pg_temp.id('b3'), 'OT3', 'ทีมทดสอบ 3', 'service', 4, true),
  (pg_temp.id('b4'), 'OT4', 'ทีมทดสอบ 4', 'service', 5, false);

INSERT INTO customers (id, branch_id, name) VALUES
  (pg_temp.id('c1'), (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1), 'ลูกค้าสมมติ');
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  (pg_temp.id('d1'), pg_temp.id('c1'), 'OR-1', current_date - 30, 12, 50000);
INSERT INTO contract_teams (contract_id, team_id) VALUES (pg_temp.id('d1'), pg_temp.id('b1'));
INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time) VALUES
  (pg_temp.id('f1'), pg_temp.id('d1'), current_date - 1, 'routine', '09:00', '10:00');
INSERT INTO visit_teams (visit_id, team_id) VALUES (pg_temp.id('f1'), pg_temp.id('b1'));

CREATE TEMP TABLE _t AS SELECT (SELECT id FROM teams WHERE code = 'Sup') AS sup;
GRANT SELECT ON _t TO PUBLIC;

-- =====================================================================
-- 1. โครงสร้าง
-- =====================================================================
SELECT has_table('public', 'org_person_lines', 'org_person_lines exists');
SELECT has_table('public', 'org_team_lines', 'org_team_lines exists');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_person_lines'::regclass), true, 'RLS on org_person_lines');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_team_lines'::regclass), true, 'RLS on org_team_lines');
SELECT hasnt_column('public', 'profiles', 'manager_id', 'profiles has no manager_id column (lines live in org_person_lines)');

-- =====================================================================
-- 2. OM จัดสาย: ชั้นถูกผ่าน
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a1');   -- OM
SELECT is(public.can_edit_org_lines(), true, 'OM can edit org lines');

SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('a2'), pg_temp.id('a1'))$$, 'PM under OM ok');
SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('a3'), pg_temp.id('a1'), 'เจ้าของอยู่ช่อง PM')$$,
  'owner under OM ok (set by OM — no PS001)');
SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('a4'), pg_temp.id('a2'))$$, 'supervisor under PM ok');
SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('a5'), pg_temp.id('a3'))$$, 'supervisor under owner ok');
SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('aa'), pg_temp.id('a2'))$$, 'supervisor 3 under PM ok');
SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('a6'), pg_temp.id('a1'))$$, 'admin under OM ok');
SELECT lives_ok($$SELECT public.set_team_supervisor(pg_temp.id('b1'), pg_temp.id('a4'), 'ย้ายเข้าสาย')$$,
  'service team under supervisor ok');
SELECT lives_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), NULL)$$, 'clearing a line (NULL) ok');

-- =====================================================================
-- 3. ชั้นผิด / ตัวเอง / วนลูป
-- =====================================================================
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a4'), pg_temp.id('a1'))$$,
  'OR006', NULL, 'supervisor under OM rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a4'), pg_temp.id('a5'))$$,
  'OR006', NULL, 'supervisor under supervisor rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a2'))$$,
  'OR006', NULL, 'PM under PM rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a3'))$$,
  'OR006', NULL, 'PM under owner rejected (owner is PM-level)');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a3'), pg_temp.id('a2'))$$,
  'OR006', NULL, 'owner under PM rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a6'), pg_temp.id('a2'))$$,
  'OR006', NULL, 'admin under PM rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a2'), pg_temp.id('a6'))$$,
  'OR006', NULL, 'PM under admin rejected');
SELECT throws_ok($$SELECT public.set_team_supervisor(pg_temp.id('b2'), pg_temp.id('a2'))$$,
  'OR006', NULL, 'team under PM rejected');
SELECT throws_ok($$SELECT public.set_team_supervisor(pg_temp.id('b2'), pg_temp.id('a3'))$$,
  'OR006', NULL, 'team under owner rejected');
SELECT throws_ok($$SELECT public.set_team_supervisor(pg_temp.id('b2'), pg_temp.id('a1'))$$,
  'OR006', NULL, 'team under OM rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a1'), pg_temp.id('a8'))$$,
  'OR004', NULL, 'OM cannot have a manager');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a8'))$$,
  'OR001', NULL, 'self reference rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a1'), pg_temp.id('a2'))$$,
  'OR002', NULL, 'cycle rejected (OM under its own PM)');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a7'), pg_temp.id('a1'))$$,
  'OR003', NULL, 'viewer (no position) is not in the chart');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('ab'), pg_temp.id('a1'))$$,
  'OR003', NULL, 'custom position is not in the chart');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('ab'))$$,
  'OR006', NULL, 'custom position cannot be a parent');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a9'))$$,
  'OR005', NULL, 'inactive manager rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('ff'))$$,
  'OR005', NULL, 'unknown manager rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('ff'), pg_temp.id('a1'))$$,
  'OR007', NULL, 'unknown person rejected');
SELECT throws_ok($$SELECT public.set_team_supervisor(pg_temp.id('fe'), pg_temp.id('a4'))$$,
  'OR007', NULL, 'unknown team rejected');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a1'), repeat('ก', 501))$$,
  'OR008', NULL, 'reason > 500 chars rejected');

-- M47 (20261115410000): ทีม Sup ถูกลบ · ประเภท supervisor ไม่มีแล้ว → OR009 เกิดไม่ได้ (ทีมเดิมไม่มีจริง = OR007)
SELECT is((SELECT sup FROM _t), NULL, 'M47: the Sup team no longer exists');
SELECT throws_ok($$SELECT public.set_team_supervisor((SELECT sup FROM _t), pg_temp.id('a4'))$$,
  'OR007', NULL, 'linking the former Sup team reports team not found (OR007)');
SELECT hasnt_trigger('public', 'teams', 'teams_org_kind_guard',
  'M47: the OR011 kind guard trigger is gone');

-- เขียนตารางตรงไม่ได้ (แม้ OM)
SELECT throws_ok($$INSERT INTO org_person_lines (id, manager_id) VALUES (pg_temp.id('a8'), pg_temp.id('a1'))$$,
  '42501', NULL, 'OM cannot INSERT org_person_lines directly');
SELECT throws_ok($$UPDATE org_person_lines SET manager_id = NULL WHERE id = pg_temp.id('a2')$$,
  '42501', NULL, 'OM cannot UPDATE org_person_lines directly');
SELECT throws_ok($$UPDATE org_team_lines SET supervisor_id = NULL$$,
  '42501', NULL, 'OM cannot UPDATE org_team_lines directly');
RESET ROLE;

-- =====================================================================
-- 4. เจ้าของจัดสายได้ · PM / แอดมิน / หัวหน้างาน ไม่ได้
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a3');   -- เจ้าของ
SELECT is(public.can_edit_org_lines(), true, 'owner can edit org lines');
SELECT lives_ok($$SELECT public.set_team_supervisor(pg_temp.id('b2'), pg_temp.id('a5'))$$, 'owner links install team under supervisor');
SELECT throws_ok($$UPDATE org_team_lines SET supervisor_id = NULL$$,
  '42501', NULL, 'owner cannot UPDATE org_team_lines directly (RPC only)');

SELECT pg_temp.login('a2');   -- PM (host แต่ไม่ใช่ om/owner)
SELECT is(public.can_edit_org_lines(), false, 'other PM cannot edit org lines');
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a1'))$$,
  '42501', NULL, 'PM cannot call set_person_manager');
SELECT throws_ok($$SELECT public.set_team_supervisor(pg_temp.id('b3'), pg_temp.id('a4'))$$,
  '42501', NULL, 'PM cannot call set_team_supervisor');
SELECT throws_ok($$INSERT INTO org_team_lines (id, supervisor_id) VALUES (pg_temp.id('b3'), pg_temp.id('a4'))$$,
  '42501', NULL, 'PM cannot INSERT org_team_lines directly');
SELECT throws_ok($$UPDATE org_person_lines SET manager_id = NULL$$,
  '42501', NULL, 'PM cannot UPDATE org_person_lines directly');

SELECT pg_temp.login('a6');   -- แอดมิน
SELECT throws_ok($$SELECT public.set_person_manager(pg_temp.id('a8'), pg_temp.id('a1'))$$,
  '42501', NULL, 'admin cannot call set_person_manager');
SELECT throws_ok($$UPDATE org_person_lines SET manager_id = NULL$$,
  '42501', NULL, 'admin cannot UPDATE org_person_lines directly');

SELECT pg_temp.login('a4');   -- หัวหน้างาน
SELECT throws_ok($$SELECT public.set_team_supervisor(pg_temp.id('b3'), pg_temp.id('a4'))$$,
  '42501', NULL, 'supervisor cannot call set_team_supervisor');
SELECT is(public.can_edit_org_lines(), false, 'supervisor cannot edit org lines');
SELECT throws_ok($$UPDATE org_person_lines SET manager_id = NULL$$,
  '42501', NULL, 'supervisor cannot UPDATE org_person_lines directly');
SELECT throws_ok($$INSERT INTO org_team_lines (id, supervisor_id) VALUES (pg_temp.id('b3'), pg_temp.id('a4'))$$,
  '42501', NULL, 'supervisor cannot INSERT org_team_lines directly');
RESET ROLE;

-- =====================================================================
-- 5. อ่านผัง
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a6');   -- แอดมิน อ่าน profiles ของคนอื่นตรงๆ ไม่ได้ แต่อ่านผังได้
SELECT is((SELECT count(*)::int FROM profiles WHERE user_id = pg_temp.id('a2')), 0, 'admin still cannot read other profiles directly');
SELECT is((SELECT parent_id FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('a2')), pg_temp.id('a1'),
  'admin reads PM 1 -> OM 1 from the chart');
SELECT is((SELECT count(*)::int FROM public.org_chart_nodes() WHERE node_type = 'person'
             AND node_id IN (pg_temp.id('a7'), pg_temp.id('ab'))), 0, 'viewer / custom position not in the chart');
SELECT is((SELECT position_name FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('a3')), 'เจ้าของ',
  'owner shown with position name');
SELECT is((SELECT org_level FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('a3')), 'pm', 'owner is PM-level');

SELECT pg_temp.login('a4');   -- หัวหน้างาน (recorder)
SELECT is((SELECT count(*)::int FROM public.org_chart_nodes() WHERE node_type = 'person'
             AND node_id IN (pg_temp.id('a1'), pg_temp.id('a2'), pg_temp.id('a3'), pg_temp.id('a6'))), 4,
  'recorder sees other people in the chart');
SELECT is((SELECT count(*)::int FROM public.org_chart_nodes() WHERE node_id = (SELECT sup FROM _t)), 0,
  'Sup team not in the chart');
SELECT is((SELECT count(*)::int FROM public.org_chart_nodes() WHERE node_type = 'team' AND team_kind = 'supervisor'), 0,
  'no supervisor-kind team in the chart');
SELECT results_eq(
  $$SELECT team_count, headcount, active_contracts, branch_count FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('b1')$$,
  $$VALUES (1, 3, 1, 1)$$, 'team metrics (own team)');
SELECT results_eq(
  $$SELECT team_count, headcount, active_contracts, branch_count FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('a4')$$,
  $$VALUES (1, 3, 1, 1)$$, 'supervisor metrics roll up from teams');
SELECT results_eq(
  $$SELECT team_count, headcount, active_contracts FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('a1')$$,
  $$VALUES (2, 5, 1)$$, 'OM metrics roll up through PM + owner');
SELECT results_eq(
  $$SELECT team_count, headcount FROM public.org_chart_nodes() WHERE node_id = pg_temp.id('b4')$$,
  $$VALUES (0, 0)$$, 'inactive team not counted');

-- รายการยังไม่มีสาย
SELECT is((SELECT orphan_reason FROM public.org_orphans() WHERE node_id = pg_temp.id('b3')), 'no_parent', 'unlinked team is an orphan');
SELECT is((SELECT orphan_reason FROM public.org_orphans() WHERE node_id = pg_temp.id('a8')), 'no_parent', 'unlinked PM is an orphan');
SELECT is((SELECT count(*)::int FROM public.org_orphans() WHERE node_id = pg_temp.id('a1')), 0, 'OM is never an orphan');
SELECT is((SELECT count(*)::int FROM public.org_orphans() WHERE node_id = pg_temp.id('b4')), 0, 'inactive team is not an orphan');
SELECT is((SELECT count(*)::int FROM public.org_orphans() WHERE node_id = (SELECT sup FROM _t)), 0, 'Sup team is not an orphan');
SELECT is((SELECT count(*)::int FROM public.org_orphans() WHERE node_id = pg_temp.id('b1')), 0, 'linked team is not an orphan');

SELECT throws_ok($$SELECT * FROM org_person_lines$$, '42501', NULL, 'authenticated cannot read the line table directly');

SELECT pg_temp.login('a7');   -- viewer
SELECT throws_ok($$SELECT * FROM public.org_chart_nodes()$$, '42501', NULL, 'viewer cannot read the chart');
SELECT throws_ok($$SELECT * FROM public.org_orphans()$$, '42501', NULL, 'viewer cannot read orphans');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.org_chart_nodes()$$, '42501', NULL, 'anon cannot execute org_chart_nodes');
SELECT throws_ok($$SELECT * FROM public.org_orphans()$$, '42501', NULL, 'anon cannot execute org_orphans');
SELECT throws_ok($$SELECT public.set_person_manager(NULL, NULL)$$, '42501', NULL, 'anon cannot execute set_person_manager');
SELECT throws_ok($$SELECT * FROM public.org_team_lines$$, '42501', NULL, 'anon cannot read org_team_lines');
RESET ROLE;

-- =====================================================================
-- 6. audit
-- =====================================================================
SELECT results_eq(
  $$SELECT action::text, new_data ->> 'supervisor_id', new_data ->> 'reason', changed_by, actor_position_code
      FROM audit_log WHERE table_name = 'org_team_lines' AND row_id = pg_temp.id('b1')$$,
  $$VALUES ('insert', pg_temp.id('a4')::text, 'ย้ายเข้าสาย', pg_temp.id('a1'), 'om')$$,
  'team line change audited with reason + actor');
SELECT results_eq(
  $$SELECT new_data ->> 'manager_id', new_data ->> 'reason', actor_position_code
      FROM audit_log WHERE table_name = 'org_person_lines' AND row_id = pg_temp.id('a3')$$,
  $$VALUES (pg_temp.id('a1')::text, 'เจ้าของอยู่ช่อง PM', 'om')$$,
  'owner line change audited');

-- เปลี่ยนสาย = update แถวเดิม → audit แถวที่ 2 พร้อม old_data
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a1');
SELECT lives_ok($$SELECT public.set_team_supervisor(pg_temp.id('b1'), pg_temp.id('aa'), 'สลับหัวหน้า')$$, 'move team to supervisor 3');
SELECT lives_ok($$SELECT public.set_team_supervisor(pg_temp.id('b1'), pg_temp.id('aa'), 'สลับหัวหน้า')$$, 'same call again is a no-op');
RESET ROLE;
SELECT results_eq(
  $$SELECT old_data ->> 'supervisor_id', new_data ->> 'supervisor_id' FROM audit_log
     WHERE table_name = 'org_team_lines' AND row_id = pg_temp.id('b1') AND action = 'update'$$,
  $$VALUES (pg_temp.id('a4')::text, pg_temp.id('aa')::text)$$,
  'move audited once with old -> new (no-op not logged)');

-- =====================================================================
-- 7. ด่านเปลี่ยนตำแหน่ง / ประเภททีม / ปิดบัญชี (ผ่านหน้าจัดการผู้ใช้ · host)
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a1');   -- M66: OM แก้ผู้ใช้ (PM จัดการผู้ใช้ไม่ได้แล้ว)
SELECT throws_ok($$UPDATE profiles SET position_code = 'pm' WHERE user_id = pg_temp.id('aa')$$,
  'OR010', NULL, 'supervisor with a team cannot change level');
SELECT throws_ok($$UPDATE profiles SET position_code = 'supervisor' WHERE user_id = pg_temp.id('a2')$$,
  'OR010', NULL, 'PM with reports cannot change level');
SELECT throws_ok($$UPDATE profiles SET position_code = 'supervisor' WHERE user_id = pg_temp.id('a6')$$,
  'OR010', NULL, 'admin whose manager would be wrong-level cannot change level');
SELECT lives_ok($$UPDATE profiles SET position_code = 'supervisor' WHERE user_id = pg_temp.id('a8')$$,
  'person without lines can change position');
SELECT lives_ok($$UPDATE profiles SET position_code = 'job_admin' WHERE user_id = pg_temp.id('a8')$$,
  'and change again');

-- ทีม: M47 ถอด OR011 — ประเภท supervisor ไม่มีแล้ว (CHECK 23514) · service ↔ install ผ่าน
SELECT throws_ok($$UPDATE teams SET kind = 'supervisor' WHERE id = pg_temp.id('b2')$$,
  '23514', NULL, 'M47: team with a supervisor line cannot become supervisor-kind (CHECK, no OR011)');
SELECT lives_ok($$UPDATE teams SET kind = 'service' WHERE id = pg_temp.id('b2')$$, 'install -> service keeps the line');

-- ปิดบัญชีหัวหน้าที่มีทีม = ได้ · ทีมขึ้นรายการยังไม่มีสาย (parent_inactive)
SELECT lives_ok($$UPDATE profiles SET is_active = false WHERE user_id = pg_temp.id('a5')$$,
  'deactivating a supervisor with a team is allowed');
SELECT is((SELECT orphan_reason FROM public.org_orphans() WHERE node_id = pg_temp.id('b2')), 'parent_inactive',
  'team of a deactivated supervisor surfaces as orphan');

-- =====================================================================
-- 8. flow เดิมยังทำงาน (grants ของ profiles / teams ไม่เปลี่ยน)
-- =====================================================================
SELECT lives_ok($$UPDATE profiles SET display_name = 'หัวหน้า หนึ่ง (แก้)', division_scope = '{central}'
                   WHERE user_id = pg_temp.id('a4')$$, 'host still edits another user (user management)');
SELECT is((SELECT display_name FROM profiles WHERE user_id = pg_temp.id('a4')), 'หัวหน้า หนึ่ง (แก้)', 'user edit applied');
SELECT lives_ok($$UPDATE teams SET name = 'ทีมทดสอบ 3 (แก้)', headcount = 6 WHERE id = pg_temp.id('b3')$$,
  'host still edits team name + headcount (team settings)');
SELECT is((SELECT headcount::int FROM teams WHERE id = pg_temp.id('b3')), 6, 'team edit applied');

RESET ROLE;
SET LOCAL ROLE service_role;   -- 20261213200100 (S13-04): server ล้างธงด้วย service role หลังเปลี่ยนรหัสสำเร็จ
SELECT pg_temp.login('a4');   -- หัวหน้างาน เปลี่ยนรหัสครั้งแรก
SELECT lives_ok($$SELECT public.complete_password_change()$$, 'server clears the user''s own must_change_password');
RESET ROLE;
SELECT is((SELECT must_change_password FROM profiles WHERE user_id = pg_temp.id('a4')), false, 'must_change_password cleared');

-- ลบทีมว่างที่มีหัวหน้าในผัง (delete_team) ได้ · แถวสายถูกลบ + ลง audit
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a2');
SELECT lives_ok($$SELECT public.delete_team(pg_temp.id('b2'))$$, 'delete_team still deletes an empty team that has a line');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM org_team_lines WHERE id = pg_temp.id('b2')), 0, 'line row removed with the team');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'org_team_lines' AND row_id = pg_temp.id('b2')
             AND action = 'delete'), 1, 'line removal audited');

-- ลบบัญชีหัวหน้า → สายของทีมเป็น NULL (FK SET NULL)
DELETE FROM auth.users WHERE id = pg_temp.id('aa');
SELECT is((SELECT supervisor_id FROM org_team_lines WHERE id = pg_temp.id('b1')), NULL, 'deleted supervisor -> line NULL');

SELECT * FROM finish();
ROLLBACK;
