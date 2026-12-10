-- M50c (20261115446000): admin อ่าน audit_log ของ customer_phones (ประวัติแก้เบอร์) + contract_files (ไฟล์แนบ) ได้
--   * แถวมาจาก audit_trigger จริง (insert / update / delete เบอร์) · row_id = phone id · branch = สาขาลูกค้า
--     · contract_id NULL · old/new_data มี customer_id
--   * admin: เห็น customer_phones + contract_files + 3 ตารางเดิม · ตารางอื่น (visits / stations ฯลฯ) ยัง 0
--   * recorder / viewer = 0 · host เห็นเหมือนเดิม · policy ยังมี 2 ตัว (host + admin)
-- ผู้ใช้ (ชื่อสมมติ): a1 = host · a2 = admin · a3 = recorder · a4 = viewer · ข้อมูลสมมติทั้งหมด (เบอร์สมมติ)
BEGIN;
SELECT plan(21);

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO PUBLIC;
CREATE FUNCTION pg_temp.login(p text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', coalesce('00000000-0000-0000-0000-0000000000' || p, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.login(text) TO PUBLIC;
CREATE FUNCTION pg_temp.bp() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM branches WHERE division = 'province' ORDER BY name LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION pg_temp.bp() TO PUBLIC;
-- แถว audit ของเบอร์ทดสอบ (p1) ที่ผู้ใช้ปัจจุบันเห็น
CREATE FUNCTION pg_temp.phone_rows() RETURNS int LANGUAGE sql STABLE AS
  $$ SELECT count(*)::int FROM public.audit_log
      WHERE table_name = 'customer_phones' AND row_id = pg_temp.id('b1') $$;
GRANT EXECUTE ON FUNCTION pg_temp.phone_rows() TO PUBLIC;

INSERT INTO auth.users (id, instance_id, aud, role, email)
SELECT pg_temp.id(s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', s || '@test.local'
  FROM unnest(ARRAY['a1','a2','a3','a4']) s;
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  (pg_temp.id('a1'), 'โฮสต์ ทดสอบ',   'ag-90001', 'host',     '{central,province}'),
  (pg_temp.id('a2'), 'แอดมิน ทดสอบ',  'ag-90002', 'admin',    '{central}'),
  (pg_temp.id('a3'), 'ผู้บันทึก ทดสอบ', 'ag-90003', 'recorder', '{central}'),
  (pg_temp.id('a4'), 'ผู้ชม ทดสอบ',    'ag-90004', 'viewer',   '{central}');

-- ลูกค้าสาขาภูมิภาค + เบอร์ (ผ่าน audit_trigger จริง: insert → update → delete)
INSERT INTO customers (id, branch_id, name) VALUES (pg_temp.id('c1'), pg_temp.bp(), 'ลูกค้าสมมติ เบอร์');
INSERT INTO customer_phones (id, customer_id, phone, label) VALUES (pg_temp.id('b1'), pg_temp.id('c1'), '081-000-0001', 'สมมติ');
UPDATE customer_phones SET phone = '081-000-0002' WHERE id = pg_temp.id('b1');
DELETE FROM customer_phones WHERE id = pg_temp.id('b1');
-- แถวไฟล์แนบ (b2 · เปิดแล้ว) + ตารางที่ยังไม่เปิด (b3 visits · b4 stations) — ใส่ตรง · ข้อมูลสมมติ
INSERT INTO audit_log (table_name, row_id, action, old_data, new_data, branch_id, contract_id) VALUES
  ('contract_files', pg_temp.id('b2'), 'update',
     '{"file_name":"ไฟล์เก่าสมมติ.pdf","storage_path":"x/old.pdf"}',
     '{"file_name":"ไฟล์ใหม่สมมติ.pdf","storage_path":"x/new.pdf"}', pg_temp.bp(), pg_temp.id('b5')),
  ('visits',         pg_temp.id('b3'), 'update', '{}', '{}', pg_temp.bp(), pg_temp.id('b5')),
  ('stations',       pg_temp.id('b4'), 'update', '{}', '{}', pg_temp.bp(), pg_temp.id('b5'));

-- =====================================================================
-- 1. โครงสร้าง + รูปแถว (postgres)
-- =====================================================================
SELECT policies_are('public', 'audit_log', ARRAY['audit_log_select'],
  'audit_log still has exactly host + admin select policies (M65: merged into one SELECT policy host OR admin)');
SELECT ok((SELECT qual FROM pg_policies WHERE tablename = 'audit_log' AND policyname = 'audit_log_select')
            LIKE '%customer_phones%', 'admin policy includes customer_phones');
SELECT ok((SELECT qual FROM pg_policies WHERE tablename = 'audit_log' AND policyname = 'audit_log_select')
            LIKE '%contract_files%', 'admin policy includes contract_files');
SELECT is((SELECT cmd FROM pg_policies WHERE tablename = 'audit_log' AND policyname = 'audit_log_select'),
  'SELECT', 'admin policy is still SELECT only');
SELECT is(pg_temp.phone_rows(), 3, 'audit_trigger logged insert + update + delete of the phone');
SELECT is((SELECT branch_id FROM audit_log WHERE row_id = pg_temp.id('b1') AND action = 'insert'), pg_temp.bp(),
  'phone audit row: branch_id = customer branch');
SELECT is((SELECT contract_id FROM audit_log WHERE row_id = pg_temp.id('b1') AND action = 'insert'), NULL,
  'phone audit row: contract_id is NULL');

SET LOCAL ROLE authenticated;

-- =====================================================================
-- 2. admin
-- =====================================================================
SELECT pg_temp.login('a2');
SELECT is(pg_temp.phone_rows(), 3, 'admin sees all 3 phone audit rows (province customer, all branches)');
SELECT is((SELECT new_data ->> 'customer_id' FROM audit_log WHERE row_id = pg_temp.id('b1') AND action = 'insert'),
  pg_temp.id('c1')::text, 'insert row: new_data has customer_id');
SELECT is((SELECT (old_data ->> 'phone') || '>' || (new_data ->> 'phone') FROM audit_log
            WHERE row_id = pg_temp.id('b1') AND action = 'update'),
  '081-000-0001>081-000-0002', 'update row: admin reads old and new phone');
SELECT is((SELECT old_data ->> 'customer_id' FROM audit_log WHERE row_id = pg_temp.id('b1') AND action = 'delete'),
  pg_temp.id('c1')::text, 'delete row: old_data has customer_id (new_data NULL)');
SELECT is((SELECT count(*)::int FROM audit_log WHERE table_name = 'customers' AND row_id = pg_temp.id('c1')), 1,
  'admin still sees customers rows');
SELECT is((SELECT count(*)::int FROM audit_log WHERE contract_id = pg_temp.id('b5') AND table_name = 'contract_files'), 1,
  'admin sees contract_files row by contract_id');
SELECT is((SELECT (old_data ->> 'file_name') || '>' || (new_data ->> 'file_name') FROM audit_log WHERE row_id = pg_temp.id('b2')),
  'ไฟล์เก่าสมมติ.pdf>ไฟล์ใหม่สมมติ.pdf', 'admin reads old and new file_name');
SELECT is((SELECT count(*)::int FROM audit_log WHERE row_id IN (pg_temp.id('b3'), pg_temp.id('b4'))), 0,
  'admin still cannot see visits / stations rows');
SELECT is((SELECT count(*)::int FROM audit_log
            WHERE table_name NOT IN ('contracts', 'customers', 'contract_teams', 'customer_phones', 'contract_files')), 0,
  'admin sees no row of any other table');
SELECT throws_ok($$DELETE FROM audit_log WHERE row_id = pg_temp.id('b1')$$, '42501', NULL,
  'admin still cannot DELETE audit_log');

-- =====================================================================
-- 3. recorder / viewer / host
-- =====================================================================
SELECT pg_temp.login('a3');
SELECT is(pg_temp.phone_rows(), 0, 'recorder sees 0 phone audit rows');
SELECT pg_temp.login('a4');
SELECT is(pg_temp.phone_rows(), 0, 'viewer sees 0 phone audit rows');
SELECT pg_temp.login('a1');
SELECT is(pg_temp.phone_rows(), 3, 'host sees all phone audit rows');
SELECT is((SELECT count(*)::int FROM audit_log WHERE row_id IN (pg_temp.id('b2'), pg_temp.id('b3'), pg_temp.id('b4'))), 3,
  'host still sees contract_files / visits / stations rows');

SELECT * FROM finish();
ROLLBACK;
