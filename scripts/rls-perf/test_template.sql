-- M65 (20261210150000): RLS เร็วขึ้นโดยสิทธิ์เท่าเดิม — เทส "ก่อน/หลัง" ต่อ role × ตาราง × คำสั่ง
--   * นิพจน์เดิม (OR ของ policy ก่อน M65 · ดึงจาก cloud 10 ธ.ค. 2026 md5 544b2d1d…) เทียบกับ policy ที่ใช้อยู่จริงตอนนี้
--     โดยนับแถวที่ผ่าน USING / WITH CHECK ทีละผู้ใช้ทดสอบ (host · admin ส่วนกลาง/ภูมิภาค · recorder ส่วนกลาง/ภูมิภาค ·
--     viewer · admin ปิดใช้งาน · ผู้ใช้ไม่มีโปรไฟล์ · ไม่ล็อกอิน) บนข้อมูลสมมติสองส่วนงาน + GUC ของ RPC เปิด/ปิด
--   * โครงสร้าง: permissive ≤ 1 ตัวต่อ (ตาราง, คำสั่ง) · ฟังก์ชันไม่ขึ้นกับแถวถูกห่อ (SELECT …) ทุกจุด
--   * viewer อ่านตาราง PII ไม่ได้ (กฎข้อ 2) · RLS เปิดทุกตาราง public
-- ไฟล์นี้สร้างจาก scripts/rls-perf/generate_policies.py (+ test_template.sql) — ห้ามแก้รายการกรณีด้วยมือ
-- ข้อมูลทั้งหมดเป็นข้อมูลสมมติ
BEGIN;
SELECT plan(8);

-- ---------------------------------------------------------------- ผู้ใช้ทดสอบ
INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@rlsperf.test.local'
  FROM unnest(ARRAY['a1','a2','a4','a3','a6','a5','a7','a8']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'host สมมติ',        'rlsp_a1', 'host',     '{central,province}', true),
  ('00000000-0000-0000-0000-0000000000a2', 'admin กลาง สมมติ',   'rlsp_a2', 'admin',    '{central}',          true),
  ('00000000-0000-0000-0000-0000000000a4', 'admin ภูมิภาค สมมติ', 'rlsp_a4', 'admin',    '{province}',         true),
  ('00000000-0000-0000-0000-0000000000a3', 'rec กลาง สมมติ',     'rlsp_a3', 'recorder', '{central}',          true),
  ('00000000-0000-0000-0000-0000000000a6', 'rec ภูมิภาค สมมติ',  'rlsp_a6', 'recorder', '{province}',         true),
  ('00000000-0000-0000-0000-0000000000a5', 'viewer สมมติ',       'rlsp_a5', 'viewer',   '{central}',          true),
  ('00000000-0000-0000-0000-0000000000a7', 'admin ปิด สมมติ',    'rlsp_a7', 'admin',    '{central}',          false);
-- a8 = ผู้ใช้ที่ไม่มีโปรไฟล์ · '' = ไม่ล็อกอิน

-- ---------------------------------------------------------------- ข้อมูลสมมติ 2 ส่วนงาน
CREATE TEMP TABLE _br AS
SELECT (SELECT id FROM branches WHERE division = 'central'  ORDER BY name LIMIT 1) AS c,
       (SELECT id FROM branches WHERE division = 'province' ORDER BY name LIMIT 1) AS p;
INSERT INTO customers (id, branch_id, name)
SELECT ('00000000-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid,
       CASE WHEN g % 2 = 0 THEN (SELECT c FROM _br) ELSE (SELECT p FROM _br) END, 'ลูกค้า rlsp ' || g
  FROM generate_series(1, 6) g;
INSERT INTO customer_phones (customer_id, phone)
SELECT id, '0800000' || right(id::text, 3) FROM customers WHERE name LIKE 'ลูกค้า rlsp %';
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total)
SELECT ('00000000-0000-0000-0000-0000000002' || right(c.id::text, 2))::uuid, c.id, 'RLSP-' || right(c.id::text, 2),
       '2026-01-15', 12, 30000
  FROM customers c WHERE c.name LIKE 'ลูกค้า rlsp %';
INSERT INTO contract_teams (contract_id, team_id)
SELECT id, (SELECT id FROM teams WHERE code = 'A') FROM contracts WHERE contract_no LIKE 'RLSP-%';
INSERT INTO stations (id, contract_id, type, station_no, status)
SELECT ('00000000-0000-0000-0000-0000000003' || right(c.id::text, 2))::uuid, c.id, 'IG', 1, 'active'
  FROM contracts c WHERE c.contract_no LIKE 'RLSP-%';
INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time)
SELECT ('00000000-0000-0000-0000-0000000004' || right(c.id::text, 2))::uuid, c.id, '2026-11-10', 'routine', '09:00', '10:00'
  FROM contracts c WHERE c.contract_no LIKE 'RLSP-%';
INSERT INTO visit_teams (visit_id, team_id)
SELECT id, (SELECT id FROM teams WHERE code = 'A') FROM visits WHERE id::text LIKE '00000000-0000-0000-0000-0000000004%';
INSERT INTO station_checks (visit_id, station_id, checked)
SELECT v.id, s.id, true FROM visits v JOIN stations s ON s.contract_id = v.contract_id
 WHERE v.id::text LIKE '00000000-0000-0000-0000-0000000004%';
INSERT INTO appointments (contract_id, kind, service_month)
SELECT id, 'complain', '2026-12-01' FROM contracts WHERE contract_no LIKE 'RLSP-%';
INSERT INTO user_notifications (user_id, kind)
SELECT ('00000000-0000-0000-0000-0000000000' || s)::uuid, 'rlsp_test' FROM unnest(ARRAY['a1','a3']) s;
INSERT INTO visit_offstation_findings (visit_id, location_kind, location_spot, termite_group)
SELECT id, 'indoor', 'tree', 'garden' FROM visits WHERE id::text LIKE '00000000-0000-0000-0000-0000000004%';

-- ---------------------------------------------------------------- กรณีเทียบ (สร้างอัตโนมัติ)
CREATE TEMP TABLE _cases (t text, cmd text, kind text, old_expr text, gen_expr text);
INSERT INTO _cases VALUES
-- @@CASES@@
;

-- นิพจน์ที่ใช้อยู่จริง (หลัง migration) ของ (ตาราง, คำสั่ง, ชนิด) — OR ของทุก permissive ที่ใช้กับคำสั่งนั้น
CREATE FUNCTION pg_temp.live_expr(p_t text, p_cmd text, p_kind text) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg('(' || e || ')', ' OR ')
    FROM (SELECT CASE WHEN p_kind = 'using' THEN qual ELSE coalesce(with_check, qual) END AS e
            FROM pg_policies
           WHERE schemaname = 'public' AND tablename = p_t AND permissive = 'PERMISSIVE'
             AND cmd IN (p_cmd, 'ALL')
             AND (p_kind = 'using' AND p_cmd IN ('SELECT', 'UPDATE', 'DELETE')
                  OR p_kind = 'check' AND p_cmd IN ('INSERT', 'UPDATE'))) x
   WHERE e IS NOT NULL
$$;

-- เทียบทุกกรณี × ผู้ใช้ × GUC ของ RPC (ปิด / เปิดที่การเข้าแรก) → รายการที่ไม่ตรง
CREATE FUNCTION pg_temp.mismatches() RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE
  r     record;
  u     text;
  g     text;
  n_old text;
  n_new text;
  v_new text;
  bad   text[] := '{}';
BEGIN
  FOREACH u IN ARRAY ARRAY['a1','a2','a4','a3','a6','a5','a7','a8',''] LOOP
    PERFORM set_config('request.jwt.claim.sub',
                       CASE WHEN u = '' THEN '' ELSE '00000000-0000-0000-0000-0000000000' || u END, true);
    FOREACH g IN ARRAY ARRAY['', (SELECT min(id::text) FROM visits WHERE id::text LIKE '00000000-0000-0000-0000-0000000004%')] LOOP
      PERFORM set_config('aga.offstation_visit', g, true);
      -- M66 (20261210160000) ตั้งใจเปลี่ยน: เขียน profiles / positions / tier_rules = owner/om เท่านั้น → เทสใน 83
      FOR r IN SELECT * FROM _cases
                WHERE NOT (t IN ('profiles', 'positions', 'tier_rules') AND cmd <> 'SELECT') LOOP
        v_new := pg_temp.live_expr(r.t, r.cmd, r.kind);
        IF v_new IS NULL THEN
          bad := bad || format('%s %s %s: policy หาย', r.t, r.cmd, r.kind);
          CONTINUE;
        END IF;
        -- ชุดแถวที่ผ่าน (ctid เรียงแล้ว) ไม่ใช่แค่จำนวน
        EXECUTE format('SELECT count(*) || '':'' || md5(coalesce(string_agg(ctid::text, '','' ORDER BY ctid), '''')) FROM public.%I WHERE (%s) IS TRUE', r.t, r.old_expr) INTO n_old;
        EXECUTE format('SELECT count(*) || '':'' || md5(coalesce(string_agg(ctid::text, '','' ORDER BY ctid), '''')) FROM public.%I WHERE (%s) IS TRUE', r.t, v_new) INTO n_new;
        IF n_old <> n_new THEN
          bad := bad || format('%s %s %s user=%s guc=%s old=%s new=%s', r.t, r.cmd, r.kind, u, g, n_old, n_new);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('aga.offstation_visit', '', true);
  RETURN bad;
END;
$$;

-- ---------------------------------------------------------------- 1. ความหมายสิทธิ์เท่าเดิม
SELECT ok((SELECT count(*) FROM _cases) >= 100, 'equivalence cases loaded (every table × command × using/check)');
SELECT is(pg_temp.mismatches(), '{}'::text[],
  'every role × table × command allows exactly the same rows as before (USING and WITH CHECK)');
SELECT is((SELECT count(*)::int FROM (
            SELECT DISTINCT c.t, c.cmd, c.kind FROM _cases c) x
          WHERE pg_temp.live_expr(x.t, x.cmd, x.kind) IS NULL), 0, 'no table/command lost its policy');

-- ---------------------------------------------------------------- 2. โครงสร้าง
SELECT is((SELECT count(*)::int FROM (
            SELECT tablename, c FROM pg_policies,
                   LATERAL unnest(CASE WHEN cmd = 'ALL' THEN ARRAY['SELECT','INSERT','UPDATE','DELETE'] ELSE ARRAY[cmd] END) c
             WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
             GROUP BY tablename, c HAVING count(*) > 1) x), 0,
  'at most one permissive policy per table and command (no multiple_permissive_policies)');
SELECT is((SELECT count(*)::int FROM pg_policies
            WHERE schemaname = 'public'
              AND (regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                     '\( SELECT (is_host\(\) AS is_host|current_app_role\(\) AS current_app_role|auth\.uid\(\) AS uid|current_setting\([^)]*\) AS current_setting|scope_branch_ids\(\) AS scope_branch_ids)\)', '', 'g')
                   ~ '(is_host|current_app_role|auth\.uid|current_setting|branch_in_scope)\(')), 0,
  'row-independent functions are always wrapped in (SELECT …) — no per-row calls');
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity), 0, 'RLS is on for every public table');

-- ---------------------------------------------------------------- 3. viewer / anon (กฎข้อ 2)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a5', true);
SELECT is((SELECT (SELECT count(*) FROM customers) + (SELECT count(*) FROM contracts) + (SELECT count(*) FROM stations)
                + (SELECT count(*) FROM visits) + (SELECT count(*) FROM station_checks) + (SELECT count(*) FROM customer_phones))::int,
  0, 'viewer reads no customers / contracts / stations / visits / station_checks / phones');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok('SELECT count(*) FROM public.customers', '42501', NULL, 'anon has no access to customers');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
