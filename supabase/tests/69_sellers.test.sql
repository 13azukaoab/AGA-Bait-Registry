-- M48 (20261115420000): ทะเบียนผู้ขาย sellers
--   * normalize ชื่อ (ตัดหัวท้าย · ยุบช่องว่าง · NBSP / zero-width) · SL001 ว่าง / > 80 · SL002 ซ้ำสาขาเดียวกัน
--   * RLS: host อ่าน/เขียน · admin อ่านได้แต่เขียนตรงไม่ได้ · recorder / viewer 0 แถว · anon 42501
--   * save_job_opening เพิ่มชื่อ Sale / AM อัตโนมัติ (มีแล้ว / ว่าง / ยาวเกิน = ข้าม)
--   * audit_log · นำเข้าแบบ service_role + ON CONFLICT DO NOTHING
-- ผู้ใช้ (ชื่อสมมติ): a1 = host · a2 = admin (central) · a3 = recorder · a4 = viewer · ข้อมูลสมมติทั้งหมด
BEGIN;
SELECT plan(75);

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.login(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', coalesce('00000000-0000-0000-0000-0000000000' || p, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.login(text) TO PUBLIC;
CREATE FUNCTION pg_temp.b1() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.b1() TO PUBLIC;
CREATE FUNCTION pg_temp.b2() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM branches WHERE division = 'central' ORDER BY name OFFSET 1 LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.b2() TO PUBLIC;

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT pg_temp.id(s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', s || '@test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  (pg_temp.id('a1'), 'โฮสต์ ทดสอบ',   'ag-90001', 'host',     '{central,province}'),
  (pg_temp.id('a2'), 'แอดมิน ทดสอบ',  'ag-90002', 'admin',    '{central}'),
  (pg_temp.id('a3'), 'ผู้บันทึก ทดสอบ', 'ag-90003', 'recorder', '{central}'),
  (pg_temp.id('a4'), 'ผู้ชม ทดสอบ',    'ag-90004', 'viewer',   '{central}');

INSERT INTO customers (id, branch_id, name) VALUES (pg_temp.id('c1'), pg_temp.b1(), 'ลูกค้าสมมติ ผู้ขาย'),
  (pg_temp.id('c2'), pg_temp.b2(), 'ลูกค้าสมมติ สาขาสอง');

-- =====================================================================
-- 1. โครงสร้าง + normalize
-- =====================================================================
SELECT has_table('public', 'sellers', 'sellers exists');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sellers'::regclass), true, 'RLS on sellers');
SELECT is((SELECT indisunique FROM pg_index WHERE indexrelid = 'public.sellers_name_branch_key'::regclass), true,
  'unique index sellers_name_branch_key exists');
SELECT hasnt_column('public', 'contracts', 'seller_id', 'contracts has no seller_id');
SELECT is(public.seller_name_normalize(E'  สมชาย \t\n  ใจดี  '), 'สมชาย ใจดี', 'normalize: trim + collapse space/tab/newline');
SELECT is(public.seller_name_normalize(E'\tสมชาย\u00A0\u00A0ใจดี\uFEFF\n'), 'สมชาย ใจดี',
  'normalize: NBSP / BOM / tab / newline = whitespace (JS \s set) · trimmed at both ends');
SELECT is(public.seller_name_normalize(E'\u3000A\u2003\u202F\u205F\u1680B\u2028\u2029C\u200A'), 'A B C',
  'normalize: U+3000 / U+2000–200A / U+202F / U+205F / U+1680 / U+2028–2029 collapse + trim');
SELECT is(public.seller_name_normalize(E'A\u200BB'), E'A\u200BB', 'normalize: zero-width space U+200B is not whitespace (same as JS \s) → kept');
SELECT is(public.seller_name_normalize('Somchai  Dee'), 'Somchai Dee', 'normalize keeps case (no lowercasing)');
SELECT is(public.seller_name_normalize('   '), '', 'normalize: blank → empty');

-- =====================================================================
-- 2. host เขียน: normalize · SL001 · SL002 · ต่างสาขาได้ · ไม่มีสาขาซ้ำไม่ได้
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a1');

SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source)
                  VALUES (E'  Somchai   \t Jaidee ', 'Sale', pg_temp.b1(), 'app')$$, 'host inserts a seller');
SELECT is((SELECT name FROM sellers WHERE branch_id = pg_temp.b1() AND lower(name) = 'somchai jaidee'),
  'Somchai Jaidee', 'name stored trimmed + collapsed, case kept (not lowercased)');
SELECT is((SELECT created_by FROM sellers WHERE branch_id = pg_temp.b1() AND lower(name) = 'somchai jaidee'),
  pg_temp.id('a1'), 'created_by filled from auth.uid()');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('   ', 'Sale', pg_temp.b1(), 'app')$$,
  'SL001', NULL, 'blank name → SL001');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES (NULL, 'Sale', pg_temp.b1(), 'app')$$,
  'SL001', NULL, 'NULL name → SL001');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES (repeat('ก', 81), 'AM', pg_temp.b1(), 'app')$$,
  'SL001', NULL, '81 chars → SL001');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES (repeat('ข', 80), 'AM', pg_temp.b1(), 'app')$$,
  '80 chars ok');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source)
                  VALUES ('  ' || repeat('ค', 80) || '  ', 'AM', pg_temp.b1(), 'app')$$,
  '80 chars + outer spaces ok (length counted after normalize)');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source)
                   VALUES ('somchai  JAIDEE', 'AM', pg_temp.b1(), 'app')$$,
  'SL002', NULL, 'same branch, other case + spaces → SL002');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source)
                   VALUES (E'Somchai\u00A0Jaidee', 'AM', pg_temp.b1(), 'app')$$,
  'SL002', NULL, 'NBSP variant collides with plain name → SL002');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source)
                   VALUES (E'\tSomchai\t\tJaidee\u3000', 'AM', pg_temp.b1(), 'app')$$,
  'SL002', NULL, 'tab / ideographic-space variant collides with plain name → SL002');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('X', 'Boss', pg_temp.b1(), 'app')$$,
  '23514', NULL, 'bad position → 23514');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('X', 'AM', pg_temp.b1(), 'excel')$$,
  '23514', NULL, 'bad source → 23514');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source)
                  VALUES ('Somchai Jaidee', 'Sale', pg_temp.b2(), 'app')$$, 'same name at another branch ok');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('Central Guy', 'AM', NULL, 'app')$$,
  'NULL-branch seller ok');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES (' central  guy', 'Sale', NULL, 'app')$$,
  'SL002', NULL, 'NULL-branch duplicate → SL002');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('Branch Guy', 'AM', pg_temp.b1(), 'app')$$,
  'host inserts a second seller');
SELECT throws_ok($$UPDATE sellers SET name = 'SOMCHAI jaidee' WHERE name = 'Branch Guy'$$,
  'SL002', NULL, 'rename into a duplicate (same branch) → SL002');
SELECT lives_ok($$UPDATE sellers SET name = ' Branch   Guy ', is_active = false WHERE name = 'Branch Guy'$$,
  'host updates own row (same normalized name is not a duplicate of itself)');
SELECT is((SELECT is_active FROM sellers WHERE name = 'Branch Guy'), false, 'host update applied');
SELECT throws_ok($$UPDATE sellers SET source = 'import' WHERE name = 'Branch Guy'$$,
  'SL003', NULL, 'host cannot change source → SL003');
SELECT throws_ok($$UPDATE sellers SET created_by = NULL WHERE name = 'Branch Guy'$$,
  'SL003', NULL, 'host cannot change created_by → SL003');
SELECT throws_ok($$UPDATE sellers SET created_by = pg_temp.id('a2') WHERE name = 'Branch Guy'$$,
  'SL003', NULL, 'host cannot reassign created_by → SL003');
SELECT lives_ok($$UPDATE sellers SET source = 'app', created_by = pg_temp.id('a1'), is_active = false WHERE name = 'Branch Guy'$$,
  'host update that keeps created_by / source unchanged is fine');
SELECT lives_ok($$DELETE FROM sellers WHERE name = repeat('ข', 80)$$, 'host deletes');
SELECT is((SELECT count(*)::int FROM sellers WHERE name = repeat('ข', 80)), 0, 'row deleted');

-- audit (host อ่าน audit_log ได้)
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name = 'sellers' AND action = 'insert' AND new_data ->> 'name' = 'Central Guy'
              AND changed_by = pg_temp.id('a1') AND row_id = (new_data ->> 'id')::uuid AND branch_id IS NULL),
  1, 'audit_log has the seller insert (row_id = id · branch_id NULL)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'sellers' AND action IN ('update', 'delete')),
  3, 'audit_log has the 2 updates and the delete');

-- =====================================================================
-- 3. admin: อ่านได้ · เขียนตรงไม่ได้
-- =====================================================================
SELECT pg_temp.login('a2');
SELECT is((SELECT count(*)::int FROM sellers), 5, 'admin reads all sellers');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('Admin Direct', 'AM', pg_temp.b1(), 'app')$$,
  '42501', NULL, 'admin direct insert denied');
UPDATE sellers SET is_active = false WHERE name = 'Central Guy';
DELETE FROM sellers WHERE name = 'Central Guy';
RESET ROLE;
SELECT is((SELECT is_active FROM sellers WHERE name = 'Central Guy'), true, 'admin direct update changed nothing');
SELECT is((SELECT count(*)::int FROM sellers WHERE name = 'Central Guy'), 1, 'admin direct delete changed nothing');

-- =====================================================================
-- 4. recorder / viewer / anon
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a3');
SELECT is((SELECT count(*)::int FROM sellers), 0, 'recorder reads 0 rows');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('Rec', 'AM', pg_temp.b1(), 'app')$$,
  '42501', NULL, 'recorder insert denied');
SELECT throws_ok($$SELECT public.sellers_ensure('Rec Ensure', 'AM', pg_temp.b1())$$,
  '42501', NULL, 'recorder cannot call sellers_ensure');
SELECT pg_temp.login('a4');
SELECT is((SELECT count(*)::int FROM sellers), 0, 'viewer reads 0 rows');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.sellers$$, '42501', NULL, 'anon denied at grant layer');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon', 'public.sellers_ensure(text, text, uuid)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'public.sellers_ensure(text, text, uuid)', 'EXECUTE'),
  'sellers_ensure: anon no, authenticated yes (role checked inside)');
SELECT ok(NOT has_table_privilege('anon', 'public.sellers', 'SELECT'), 'anon has no SELECT on sellers');

-- =====================================================================
-- 5. save_job_opening เพิ่มผู้ขายอัตโนมัติ
-- =====================================================================
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname = 'save_job_opening' AND pronamespace = 'public'::regnamespace),
  1, 'still exactly one save_job_opening');
SELECT is((SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)'::regprocedure),
  false, 'save_job_opening still SECURITY INVOKER');

SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a2');   -- admin
SELECT lives_ok($$SELECT * FROM public.save_job_opening(
      p_branch_id := pg_temp.b1(), p_customer_name := 'ลูกค้าสมมติ ผู้ขาย', p_customer_type := NULL,
      p_contract_no := 'SL-T1', p_start_date := '2026-03-01', p_end_date := NULL, p_value_total := 1000,
      p_sale_type := 'new', p_customer_id := pg_temp.id('c1'), p_term_months := 12,
      p_sale_name := '  New   Sale ', p_am_name := 'New AM')$$,
  'admin job save with new sale/am names works');
RESET ROLE;
SELECT is((SELECT row(name, position, branch_id, source, created_by)::text FROM sellers WHERE lower(name) = 'new sale'),
  row('New Sale', 'Sale', pg_temp.b1(), 'app', pg_temp.id('a2'))::text, 'admin save added Sale seller (branch, source app, created_by)');
SELECT is((SELECT row(name, position, branch_id, source)::text FROM sellers WHERE lower(name) = 'new am'),
  row('New AM', 'AM', pg_temp.b1(), 'app')::text, 'admin save added AM seller');
SELECT is((SELECT sale_name FROM contracts WHERE contract_no = 'SL-T1'), 'New   Sale', 'contracts.sale_name unchanged behavior (btrim only)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'sellers' AND action = 'insert'
              AND new_data ->> 'name' IN ('New Sale', 'New AM') AND changed_by = pg_temp.id('a2')),
  2, 'auto-added sellers are audited');

SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a1');   -- host
-- 'SOMCHAI JAIDEE' มีแล้ว (b1 + b2) · 'branch guy' มีแล้วแต่ปิดใช้งาน · 'Host AM' ใหม่
SELECT lives_ok($$SELECT * FROM public.save_job_opening(
      p_branch_id := pg_temp.b1(), p_customer_name := 'ลูกค้าสมมติ ผู้ขาย', p_customer_type := NULL,
      p_contract_no := 'SL-T2', p_start_date := '2026-03-01', p_end_date := NULL, p_value_total := 1000,
      p_sale_type := 'new', p_customer_id := pg_temp.id('c1'), p_term_months := 12,
      p_sale_name := 'SOMCHAI  jaidee', p_am_name := 'Host AM')$$,
  'host job save works');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM sellers WHERE lower(name) = 'somchai jaidee'), 2, 'existing name (other case) → no new row');
SELECT is((SELECT row(position, branch_id, created_by)::text FROM sellers WHERE name = 'Host AM'),
  row('AM', pg_temp.b1(), pg_temp.id('a1'))::text, 'host save added AM seller');

SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a1');
SELECT lives_ok($$SELECT * FROM public.save_job_opening(
      p_branch_id := pg_temp.b2(), p_customer_name := 'ลูกค้าสมมติ สาขาสอง', p_customer_type := NULL,
      p_contract_no := 'SL-T3', p_start_date := '2026-03-01', p_end_date := NULL, p_value_total := 1000,
      p_sale_type := 'new', p_customer_id := pg_temp.id('c2'), p_term_months := 12,
      p_sale_name := 'BRANCH guy', p_am_name := 'new am')$$,
  'host job save at another branch with names existing elsewhere (inactive / other branch)');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM sellers WHERE lower(name) IN ('branch guy', 'new am')), 2,
  'name existing at any branch (even inactive) → no new row');

SELECT is((SELECT count(*)::int FROM sellers), 8, 'seller count before blank / long saves');
SET LOCAL ROLE authenticated;
SELECT pg_temp.login('a2');
SELECT lives_ok($$SELECT * FROM public.save_job_opening(
      p_branch_id := pg_temp.b1(), p_customer_name := 'ลูกค้าสมมติ ผู้ขาย', p_customer_type := NULL,
      p_contract_no := 'SL-T4', p_start_date := '2026-03-01', p_end_date := NULL, p_value_total := 1000,
      p_sale_type := 'new', p_customer_id := pg_temp.id('c1'), p_term_months := 12,
      p_sale_name := '   ', p_am_name := NULL)$$,
  'job save with blank names works');
SELECT lives_ok($$SELECT * FROM public.save_job_opening(
      p_branch_id := pg_temp.b1(), p_customer_name := 'ลูกค้าสมมติ ผู้ขาย', p_customer_type := NULL,
      p_contract_no := 'SL-T5', p_start_date := '2026-03-01', p_end_date := NULL, p_value_total := 1000,
      p_sale_type := 'new', p_customer_id := pg_temp.id('c1'), p_term_months := 12,
      p_sale_name := repeat('y', 81), p_am_name := '')$$,
  'job save with an 81-char sale_name still works');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM sellers), 8, 'blank / too-long names add no seller');
SELECT is((SELECT char_length(sale_name) FROM contracts WHERE contract_no = 'SL-T5'), 81, 'long sale_name stored on contract as before');

-- =====================================================================
-- 6. นำเข้า (service_role · ไม่มีผู้ใช้ล็อกอิน)
-- =====================================================================
SELECT set_config('request.jwt.claim.sub', '', true);
SET LOCAL ROLE service_role;
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source)
                  VALUES (' somchai   JAIDEE ', 'Sale', pg_temp.b1(), 'import')
                  ON CONFLICT (lower(name), coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO NOTHING$$,
  'import duplicate with ON CONFLICT (expression target) DO NOTHING → skipped, no error');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source)
                  VALUES ('Central  guy', 'AM', NULL, 'import') ON CONFLICT DO NOTHING$$,
  'import NULL-branch duplicate with ON CONFLICT DO NOTHING (no target) → skipped');
SELECT lives_ok($$INSERT INTO sellers (name, position, branch_id, source)
                  VALUES ('Imported One', 'Sale', pg_temp.b1(), 'import'),
                         ('Imported One', 'Sale', pg_temp.b2(), 'import')
                  ON CONFLICT DO NOTHING$$,
  'import new names');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES ('IMPORTED one', 'Sale', pg_temp.b1(), 'import')$$,
  '23505', NULL, 'service_role plain duplicate → 23505 (no SL002 pre-check without a user)');
SELECT throws_ok($$INSERT INTO sellers (name, position, branch_id, source) VALUES (repeat('ก', 81), 'Sale', NULL, 'import')$$,
  'SL001', NULL, 'service_role too-long name → SL001');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM sellers WHERE lower(name) = 'somchai jaidee' AND branch_id = pg_temp.b1()), 1,
  'import duplicate left the original row');
SELECT is((SELECT count(*)::int FROM sellers WHERE name = 'Imported One' AND source = 'import' AND created_by IS NULL), 2,
  'imported rows: source import, created_by NULL');
SET LOCAL ROLE service_role;
SELECT lives_ok($$UPDATE sellers SET source = 'app', created_by = pg_temp.id('a1') WHERE name = 'Imported One' AND branch_id = pg_temp.b1()$$,
  'service_role may change source / created_by (data fix)');
RESET ROLE;
SELECT is((SELECT row(source, created_by)::text FROM sellers WHERE name = 'Imported One' AND branch_id = pg_temp.b1()),
  row('app', pg_temp.id('a1'))::text, 'service_role change applied');

SELECT * FROM finish();
ROLLBACK;
