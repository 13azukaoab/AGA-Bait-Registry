-- 20261213200000 / 20261213200100 — แก้ข้อค้นพบตรวจความปลอดภัย 13 ธ.ค. 2026
--   S13-01 ถอน TRUNCATE/TRIGGER/REFERENCES · default privileges ตารางใหม่
--   S13-09 ข้อความด่าน save_tier_rule_set · S13-06 health_ping + v_branch_summary ตัดคอลัมน์
--   S13-05 v_paused_branch_summary security_invoker (ผล viewer ทดสอบใน 56_contract_pause)
-- ผู้ใช้ทั้งหมดเป็นข้อมูลสมมติ
BEGIN;
SELECT plan(23);

-- ---------------------------------------------------------------- S13-01 ตารางที่มีอยู่
SELECT is((SELECT count(*)::int
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             CROSS JOIN unnest(ARRAY['anon', 'authenticated']) r(role)
             CROSS JOIN unnest(ARRAY['TRUNCATE', 'TRIGGER', 'REFERENCES']) p(priv)
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND has_table_privilege(r.role, c.oid, p.priv)),
  0, 'anon/authenticated hold no TRUNCATE/TRIGGER/REFERENCES on any public relation');
SELECT is(has_table_privilege('authenticated', 'public.customers', 'TRUNCATE'), false,
  'authenticated cannot TRUNCATE customers');
SELECT is(has_table_privilege('authenticated', 'public.customers', 'SELECT'), true,
  'authenticated keeps SELECT on customers (RLS still decides rows)');

-- ---------------------------------------------------------------- S13-01 ตารางใหม่ (default privileges)
CREATE TABLE public._sec13_probe (id int);
SELECT is(has_table_privilege('authenticated', 'public._sec13_probe', 'TRUNCATE'), false, 'new table: authenticated no TRUNCATE');
SELECT is(has_table_privilege('authenticated', 'public._sec13_probe', 'TRIGGER'), false, 'new table: authenticated no TRIGGER');
SELECT is(has_table_privilege('authenticated', 'public._sec13_probe', 'REFERENCES'), false, 'new table: authenticated no REFERENCES');
SELECT is(has_table_privilege('authenticated', 'public._sec13_probe', 'MAINTAIN'), false, 'new table: authenticated no MAINTAIN');
SELECT is(has_table_privilege('anon', 'public._sec13_probe', 'TRUNCATE'), false, 'new table: anon no TRUNCATE');
SELECT is(has_table_privilege('anon', 'public._sec13_probe', 'MAINTAIN'), false, 'new table: anon no MAINTAIN');
SELECT is(has_table_privilege('authenticated', 'public._sec13_probe', 'SELECT'), true,
  'new table: other default grants unchanged (SELECT)');
DROP TABLE public._sec13_probe;

-- ---------------------------------------------------------------- S13-05 view ยอดพัก
SELECT ok((SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class
            WHERE oid = 'public.v_paused_branch_summary'::regclass),
  'v_paused_branch_summary is security_invoker');

-- ---------------------------------------------------------------- S13-06 v_branch_summary
SELECT columns_are('public', 'v_branch_summary',
  ARRAY['month_key', 'zone_name', 'branch_name', 'division',
        's1', 's3', 'm1', 'm3', 'l1', 'l3', 'xl1', 'xl3', 'cust',
        'vS', 'vM', 'vL', 'vXL', 'value'],
  'v_branch_summary has exactly the columns /summary uses (source, value_annual dropped)');
SELECT ok(NOT coalesce((SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class
                         WHERE oid = 'public.v_branch_summary'::regclass), false),
  'v_branch_summary still runs with owner rights (anon reads it · DECISIONS 2.82)');
SELECT ok(has_table_privilege('anon', 'public.v_branch_summary', 'SELECT')
          AND has_table_privilege('authenticated', 'public.v_branch_summary', 'SELECT')
          AND has_table_privilege('service_role', 'public.v_branch_summary', 'SELECT'),
  'v_branch_summary SELECT grants kept (anon, authenticated, service_role)');
SET LOCAL ROLE anon;
SELECT lives_ok($$SELECT count(*) FROM public.v_branch_summary$$, 'anon reads v_branch_summary');
RESET ROLE;

-- ---------------------------------------------------------------- S13-06 health_ping
SELECT isnt_definer('public', 'health_ping', ARRAY[]::text[], 'health_ping is security invoker');
SET LOCAL ROLE anon;
SELECT is(public.health_ping(), 1, 'anon: health_ping() = 1 (used by /api/health)');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.health_ping(), 1, 'authenticated: health_ping() = 1');
RESET ROLE;

-- ---------------------------------------------------------------- S13-09 ข้อความด่านเกณฑ์ Tier
INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT ('00000000-0000-0000-0000-0000000095' || s)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', s || '@sec13.test.local'
  FROM unnest(ARRAY['a1','a2','a3']) s;
INSERT INTO profiles (user_id, display_name, username, role, position_code, division_scope, is_active) VALUES
  ('00000000-0000-0000-0000-0000000095a1', 'OM สมมติ',     'sec13_a1', 'host',  'om',        '{central,province}', true),
  ('00000000-0000-0000-0000-0000000095a2', 'PM สมมติ',     'sec13_a2', 'host',  'pm',        '{central,province}', true),
  ('00000000-0000-0000-0000-0000000095a3', 'แอดมิน สมมติ', 'sec13_a3', 'admin', 'job_admin', '{central}',          true);
CREATE FUNCTION pg_temp.as_user(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000095' || p, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO PUBLIC;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('a2');
SELECT throws_ok($$SELECT public.save_tier_rule_set('{"effective_month":"2099-01","min_m":30000,"min_l":100000,"min_xl":150000,"reason":"ทดสอบ สมมติ"}'::jsonb)$$,
  '42501', 'บันทึกเกณฑ์ Tier ได้เฉพาะเจ้าของหรือ OM', 'pm: save_tier_rule_set refused with owner/OM message');
SELECT pg_temp.as_user('a3');
SELECT throws_ok($$SELECT public.save_tier_rule_set('{"effective_month":"2099-01","min_m":30000,"min_l":100000,"min_xl":150000,"reason":"ทดสอบ สมมติ"}'::jsonb)$$,
  '42501', 'บันทึกเกณฑ์ Tier ได้เฉพาะเจ้าของหรือ OM', 'admin: save_tier_rule_set refused with owner/OM message');
SELECT pg_temp.as_user('a1');
SELECT lives_ok($$SELECT public.save_tier_rule_set('{"effective_month":"2099-01","min_m":30000,"min_l":100000,"min_xl":150000,"reason":"ทดสอบ สมมติ"}'::jsonb)$$,
  'om: save_tier_rule_set still works');
RESET ROLE;

-- ---------------------------------------------------------------- S13-04 complete_password_change (ไฟล์ 20261213200100)
SELECT is(has_function_privilege('authenticated', 'public.complete_password_change()', 'EXECUTE'), false,
  'authenticated cannot call complete_password_change');
SELECT is(has_function_privilege('service_role', 'public.complete_password_change()', 'EXECUTE'), true,
  'service_role can call complete_password_change');

SELECT * FROM finish();
ROLLBACK;
