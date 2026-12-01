-- M49: ที่อยู่ / ผู้ติดต่อ / เบอร์โทร ตอนเปิดงาน (20261115430000 · DECISIONS 2.142 + 2.144)
--   save_job_opening (p_address / p_contact_name / p_phones · missing_*) · legacy bypass (p_phones SQL NULL)
--   app_settings.existing_customer_contact_mode / require_contact_on_existing · save_customer_contact address
--   customers_contact_meta_guard (address + GUC aga.contact_stamp)
-- Role simulation: seed as postgres, then SET LOCAL ROLE authenticated/anon + request.jwt.claim.sub
BEGIN;
SELECT plan(88);

-- =====================================================================
-- โครงสร้าง + สิทธิ์
-- =====================================================================
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname = 'save_job_opening' AND pronamespace = 'public'::regnamespace),
  1, 'exactly one save_job_opening');
SELECT is((SELECT pg_get_expr(p.proargdefaults, 0) LIKE '%NULL::jsonb'
             FROM pg_proc p WHERE p.oid = 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)'::regprocedure),
  true, 'p_phones defaults to SQL NULL (legacy bypass)');
SELECT is((SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)'::regprocedure),
  false, 'save_job_opening is still SECURITY INVOKER');
SELECT ok(has_function_privilege('authenticated', 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)', 'EXECUTE'),
  'save_job_opening: authenticated yes, anon no');
SELECT is((SELECT array_agg(a ORDER BY ord)::text[] FROM (
            SELECT a, ord FROM pg_proc p, unnest(p.proargnames) WITH ORDINALITY AS u(a, ord)
             WHERE p.oid = 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)'::regprocedure
             ORDER BY ord DESC LIMIT 2) t),
  ARRAY['missing_address', 'missing_phone'], 'return columns end with missing_address, missing_phone');
SELECT has_column('public', 'app_settings', 'existing_customer_contact_mode', 'app_settings.existing_customer_contact_mode exists');
SELECT has_column('public', 'app_settings', 'require_contact_on_existing', 'app_settings.require_contact_on_existing exists');
SELECT is(public.existing_customer_contact_mode(), 'fill_blank', 'default mode = fill_blank');
SELECT is(public.require_contact_on_existing(), false, 'default require_contact_on_existing = false (warn only)');
SELECT throws_ok($$UPDATE app_settings SET existing_customer_contact_mode = 'other'$$, '23514', NULL,
  'mode must be fill_blank or readonly');
SELECT ok(NOT has_function_privilege('anon', 'public.existing_customer_contact_mode()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.require_contact_on_existing()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.existing_customer_contact_mode()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.require_contact_on_existing()', 'EXECUTE'),
  'setting readers: authenticated yes, anon no');
SELECT ok(NOT has_table_privilege('authenticated', 'public.app_settings', 'UPDATE')
  AND NOT has_table_privilege('service_role', 'public.app_settings', 'UPDATE'),
  'no UPDATE privilege on app_settings for authenticated / service_role (postgres only)');

-- =====================================================================
-- seed (postgres = ข้าม RLS)
--   e1 = ลูกค้าเดิมไม่มีที่อยู่/ผู้ติดต่อ/เบอร์ · e2 = มีครบ · e3 = ไม่มีอะไร (ใช้ทดสอบ require/readonly)
--   s1 = ลูกค้าทีม A (save_customer_contact) · ra = recorder ทีม A · rb = recorder ทีม B
-- =====================================================================
INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'h@m49.local'),
  ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@m49.local'),
  ('00000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ra@m49.local'),
  ('00000000-0000-0000-0000-0000000007a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rb@m49.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope, team_id) VALUES
  ('00000000-0000-0000-0000-0000000007a1', 'host',  'm49_h',  'host',     '{central,province}', NULL),
  ('00000000-0000-0000-0000-0000000007a2', 'admin', 'm49_ad', 'admin',    '{central}',          NULL),
  ('00000000-0000-0000-0000-0000000007a3', 'recA',  'm49_ra', 'recorder', '{central}',          (SELECT id FROM teams WHERE code = 'A')),
  ('00000000-0000-0000-0000-0000000007a4', 'recB',  'm49_rb', 'recorder', '{central}',          (SELECT id FROM teams WHERE code = 'B'));

CREATE TEMP TABLE _s AS
  SELECT (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1) AS central_id;
GRANT SELECT ON _s TO PUBLIC;

INSERT INTO customers (id, branch_id, name, address, contact_name) VALUES
  ('00000000-0000-0000-0000-0000000007e1', (SELECT central_id FROM _s), 'M49 E1', NULL, NULL),
  ('00000000-0000-0000-0000-0000000007e2', (SELECT central_id FROM _s), 'M49 E2', 'ที่อยู่เดิม', 'คุณเดิม'),
  ('00000000-0000-0000-0000-0000000007e3', (SELECT central_id FROM _s), 'M49 E3', NULL, NULL),
  ('00000000-0000-0000-0000-0000000007c1', (SELECT central_id FROM _s), 'M49 S1', NULL, 'คุณติดต่อ');
INSERT INTO customer_phones (id, customer_id, phone, label, sort_order) VALUES
  ('00000000-0000-0000-0000-0000000007f2', '00000000-0000-0000-0000-0000000007e2', '02-111-2222', 'สำนักงาน', 1),
  ('00000000-0000-0000-0000-0000000007f1', '00000000-0000-0000-0000-0000000007c1', '02-333-4444', NULL, 1);
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total) VALUES
  ('00000000-0000-0000-0000-0000000007d1', '00000000-0000-0000-0000-0000000007c1', 'M49-S1', '2026-01-15', 12, 50000);
INSERT INTO contract_teams (contract_id, team_id) VALUES
  ('00000000-0000-0000-0000-0000000007d1', (SELECT id FROM teams WHERE code = 'A'));

-- ตัวช่วย: เปิดงาน (ส่วนกลาง · New · 12 เดือน) · p_phones ไม่ส่ง = SQL NULL (legacy)
CREATE FUNCTION pg_temp.open_job(p_no text, p_name text, p_cust uuid, p_address text, p_contact text, p_phones jsonb)
RETURNS TABLE (contract_id uuid, customer_id uuid, missing_address boolean, missing_phone boolean)
LANGUAGE sql AS $$
  SELECT r.contract_id, r.customer_id, r.missing_address, r.missing_phone
    FROM public.save_job_opening(
      p_branch_id := (SELECT central_id FROM _s), p_customer_name := p_name, p_customer_type := 'house',
      p_contract_no := p_no, p_start_date := '2026-01-15', p_end_date := '2027-01-14', p_term_months := 12,
      p_value_total := 50000, p_sale_type := 'new', p_customer_id := p_cust,
      p_address := p_address, p_contact_name := p_contact, p_phones := p_phones) r
$$;
-- ตัวช่วย: SQLSTATE + DETAIL ของ error (ตรวจ DETAIL ของ CC005)
CREATE FUNCTION pg_temp.err(p_sql text)
RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_detail text;
BEGIN
  EXECUTE p_sql;
  RETURN 'no error';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_detail = PG_EXCEPTION_DETAIL;
  RETURN v_state || ' ' || coalesce(v_detail, '');
END;
$$;
CREATE TEMP TABLE _r (tag text, contract_id uuid, customer_id uuid, missing_address boolean, missing_phone boolean);
GRANT ALL ON _r TO PUBLIC;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', true);   -- admin (ส่วนกลาง)

-- =====================================================================
-- A. legacy bypass: ไม่ส่ง p_phones (FE เดิม) → ทำงานเหมือนก่อน M49
-- =====================================================================
SELECT lives_ok($$INSERT INTO _r SELECT 'legacy', * FROM pg_temp.open_job('M49-L1', 'M49 legacy', NULL, NULL, NULL, NULL)$$,
  'legacy call (no p_phones): new customer without address/phone is saved');
SELECT ok((SELECT missing_address AND missing_phone FROM _r WHERE tag = 'legacy'),
  'legacy call still returns missing_address / missing_phone = true');
SELECT is((SELECT cu.contact_updated_at FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'legacy'), NULL,
  'legacy call does not stamp contact_updated_at');
SELECT lives_ok($$INSERT INTO _r SELECT 'legacy-addr', * FROM pg_temp.open_job('M49-L2', 'M49 legacy 2', NULL, 'ไม่ควรบันทึก', 'ไม่ควรบันทึก', NULL)$$,
  'legacy call with p_address but no p_phones is saved');
SELECT is((SELECT cu.address FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'legacy-addr'), NULL,
  'legacy call ignores p_address / p_contact_name entirely');

-- =====================================================================
-- B. ลูกค้าใหม่: CC005 (DETAIL บอกเฉพาะช่องที่ขาด) · ไม่เหลือแถวลูกค้า
-- =====================================================================
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-N1', 'M49 ใหม่ ขาดทั้งคู่', NULL, NULL, NULL, '[]')$$,
  'CC005', 'ลูกค้าใหม่ต้องมีที่อยู่และเบอร์โทรอย่างน้อย 1 เบอร์', 'p_phones = [] without address/phone → CC005');
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-N1', 'M49 ใหม่ ขาดทั้งคู่', NULL, NULL, NULL, '[]')$$),
  'CC005 {"missing": ["address", "phone"]}', 'both missing → DETAIL lists address + phone');
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-N2', 'M49 ใหม่ ขาดที่อยู่', NULL, '   ', NULL, '[{"phone":"081-000-0001"}]')$$),
  'CC005 {"missing": ["address"]}', 'missing (blank) address only → DETAIL lists address only');
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-N3', 'M49 ใหม่ ขาดเบอร์', NULL, 'ที่อยู่ 1', NULL, '[]')$$),
  'CC005 {"missing": ["phone"]}', 'missing phone only → DETAIL lists phone only');
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-N4', 'M49 ใหม่ JSON null', NULL, 'ที่อยู่ 1', NULL, 'null')$$),
  'CC005 {"missing": ["phone"]}', 'p_phones = JSON null is treated as [] (not legacy)');
SELECT is((SELECT count(*)::int FROM customers WHERE name LIKE 'M49 ใหม่%'), 0, 'CC005 leaves no customer row behind');

-- รูปแบบผิด
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, '[{"phone":"12ab"}]')$$,
  'CC002', NULL, 'bad phone format → CC002');
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, '[{"phone":"-- () ++ //"}]')$$,
  'CC002', NULL, 'phone without a digit → CC002');
SELECT throws_ok(format($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, %L)$$,
                        (SELECT jsonb_agg(jsonb_build_object('phone', '081-000-00' || lpad(i::text, 2, '0'))) FROM generate_series(1, 11) i)),
  'CC002', 'เบอร์โทรได้ไม่เกิน 10 เบอร์', 'more than 10 phones → CC002');
SELECT throws_ok(format($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, %L, NULL, '[{"phone":"081-000-0001"}]')$$, repeat('ก', 301)),
  'CC002', 'ที่อยู่ยาวเกิน 300 ตัวอักษร', 'address > 300 → CC002');
SELECT throws_ok(format($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', %L, '[{"phone":"081-000-0001"}]')$$, repeat('ก', 81)),
  'CC002', 'ชื่อผู้ติดต่อยาวเกิน 80 ตัวอักษร', 'contact_name > 80 → CC002');
SELECT throws_ok(format($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, %L)$$,
                        jsonb_build_array(jsonb_build_object('phone', '081-000-0001', 'label', repeat('ก', 41)))),
  'CC002', 'ชื่อ/หน้าที่ของเบอร์ยาวเกิน 40 ตัวอักษร', 'label > 40 → CC002');
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, '[{"phone":"02-123 4567"},{"phone":"021234567"}]')$$,
  'CC003', 'มีเบอร์ซ้ำกันในรายการ', 'duplicate phones (by digits) in payload → CC003');
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, '{"phone":"081-000-0001"}')$$,
  '22023', NULL, 'p_phones not an array → 22023');
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-V1', 'M49 V', NULL, 'ที่อยู่', NULL, '["081-000-0001"]')$$,
  '22023', NULL, 'p_phones item not an object → 22023');

-- happy path (admin)
SELECT lives_ok($$INSERT INTO _r SELECT 'new', * FROM pg_temp.open_job('M49-H1', 'M49 ลูกค้าครบ', NULL,
                    '  99 ถ.ทดสอบ  ', '  คุณสมชาย  ',
                    '[{"phone":"081-111-1111","label":" เจ้าของ "},{"phone":"02-222-2222"}]')$$,
  'new customer with address + contact + 2 phones is saved');
SELECT ok((SELECT NOT missing_address AND NOT missing_phone FROM _r WHERE tag = 'new'), 'happy path: missing_* = false');
SELECT is((SELECT cu.address || '|' || cu.contact_name FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'new'),
  '99 ถ.ทดสอบ|คุณสมชาย', 'address + contact_name saved (trimmed)');
SELECT is((SELECT string_agg(cp.phone || '/' || coalesce(cp.label, '-') || '/' || cp.sort_order, ',' ORDER BY cp.sort_order)
             FROM customer_phones cp JOIN _r ON _r.customer_id = cp.customer_id WHERE tag = 'new'),
  '081-111-1111/เจ้าของ/1,02-222-2222/-/2', 'phones saved in order with sort_order 1..n (label trimmed)');
SELECT is((SELECT cu.contact_updated_by FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'new'),
  '00000000-0000-0000-0000-0000000007a2'::uuid, 'new customer: contact_updated_by = admin');
SELECT ok((SELECT cu.contact_updated_at IS NOT NULL AND NOT cu.contact_cross_team
             FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'new'),
  'new customer: contact_updated_at stamped, not cross-team');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM audit_log a JOIN _r ON _r.customer_id = a.row_id
            WHERE tag = 'new' AND a.table_name = 'customers' AND a.action = 'insert'
              AND a.new_data ->> 'address' = '99 ถ.ทดสอบ'
              AND a.changed_by = '00000000-0000-0000-0000-0000000007a2'), 1,
  'audit_log: one customers insert row with the address');
SELECT is((SELECT count(*)::int FROM audit_log a
            WHERE a.table_name = 'customer_phones' AND a.action = 'insert'
              AND a.new_data ->> 'customer_id' = (SELECT customer_id::text FROM _r WHERE tag = 'new')), 2,
  'audit_log: one customer_phones insert row per phone');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', true);

-- =====================================================================
-- C. ลูกค้าเดิม · fill_blank (ค่าเริ่มต้น)
-- =====================================================================
-- e1 ว่างทั้งหมด → เติมที่อยู่ + ผู้ติดต่อ + เบอร์
SELECT lives_ok($$INSERT INTO _r SELECT 'e1', * FROM pg_temp.open_job('M49-E1a', 'M49 E1', '00000000-0000-0000-0000-0000000007e1',
                    'ที่อยู่ใหม่ E1', 'คุณใหม่', '[{"phone":"089-000-0001"}]')$$,
  'fill_blank: existing customer with empty contact data → fills it');
SELECT is((SELECT address || '|' || contact_name FROM customers WHERE id = '00000000-0000-0000-0000-0000000007e1'),
  'ที่อยู่ใหม่ E1|คุณใหม่', 'fill_blank: empty address + contact filled');
SELECT is((SELECT contact_updated_by FROM customers WHERE id = '00000000-0000-0000-0000-0000000007e1'),
  '00000000-0000-0000-0000-0000000007a2'::uuid, 'fill_blank write: contact_updated_by = admin');
SELECT ok((SELECT NOT missing_address AND NOT missing_phone FROM _r WHERE tag = 'e1'), 'fill_blank: missing_* = false after filling');

-- e2 มีครบ: ที่อยู่เดียวกัน (ต่างแค่ช่องว่างหัวท้าย) = ผ่าน · ผู้ติดต่อไม่ถูกทับ · เบอร์ซ้ำข้าม · เบอร์ใหม่เพิ่ม
SELECT lives_ok($$SELECT * FROM pg_temp.open_job('M49-E2a', 'M49 E2', '00000000-0000-0000-0000-0000000007e2',
                    '  ที่อยู่เดิม ', 'คนอื่น', '[{"phone":"021112222"},{"phone":"089-000-0002","label":"ใหม่"}]')$$,
  'fill_blank: same address (after trim) is OK');
SELECT is((SELECT contact_name FROM customers WHERE id = '00000000-0000-0000-0000-0000000007e2'), 'คุณเดิม',
  'fill_blank: existing contact_name is not overwritten');
SELECT is((SELECT string_agg(phone || '/' || coalesce(label, '-') || '/' || sort_order, ',' ORDER BY sort_order)
             FROM customer_phones WHERE customer_id = '00000000-0000-0000-0000-0000000007e2'),
  '02-111-2222/สำนักงาน/1,089-000-0002/ใหม่/2', 'fill_blank: duplicate phone skipped, old untouched, new phone appended');
SELECT is((SELECT contact_updated_by FROM customers WHERE id = '00000000-0000-0000-0000-0000000007e2'),
  '00000000-0000-0000-0000-0000000007a2'::uuid, 'fill_blank: phone-only write is stamped');
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-E2b', 'M49 E2', '00000000-0000-0000-0000-0000000007e2',
                    'ที่อยู่อื่น', NULL, '[]')$$,
  '22023', 'ที่อยู่ลูกค้ามีอยู่แล้ว แก้ได้ที่หน้ารายละเอียดลูกค้า', 'fill_blank: different address → 22023');
SELECT is((SELECT count(*)::int FROM contracts WHERE contract_no = 'M49-E2b'), 0, 'rejected open leaves no contract');

-- e3 ว่าง + ไม่ส่งอะไร → โหมดเตือน: บันทึกได้ คืน missing_* = true · ไม่ประทับ
SELECT lives_ok($$INSERT INTO _r SELECT 'e3', * FROM pg_temp.open_job('M49-E3a', 'M49 E3', '00000000-0000-0000-0000-0000000007e3',
                    NULL, NULL, '[]')$$,
  'warn mode: existing customer without contact data can still open a job');
SELECT ok((SELECT missing_address AND missing_phone FROM _r WHERE tag = 'e3'), 'warn mode: missing_address / missing_phone = true');
SELECT is((SELECT contact_updated_at FROM customers WHERE id = '00000000-0000-0000-0000-0000000007e3'), NULL,
  'nothing written → not stamped');

-- =====================================================================
-- D. require_contact_on_existing = true (ตั้งด้วย postgres) → CC005
-- =====================================================================
RESET ROLE;
UPDATE app_settings SET require_contact_on_existing = true;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', true);
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-E3b', 'M49 E3', '00000000-0000-0000-0000-0000000007e3', NULL, NULL, '[]')$$),
  'CC005 {"missing": ["address", "phone"]}', 'require mode: existing customer lacking both → CC005 with both');
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-E3c', 'M49 E3', '00000000-0000-0000-0000-0000000007e3', 'ที่อยู่ E3', NULL, '[]')$$),
  'CC005 {"missing": ["phone"]}', 'require mode: address filled but still no phone → CC005 (phone)');
SELECT is((SELECT address FROM customers WHERE id = '00000000-0000-0000-0000-0000000007e3'), NULL,
  'require mode CC005 rolls back the fill');
SELECT lives_ok($$SELECT * FROM pg_temp.open_job('M49-E3d', 'M49 E3', '00000000-0000-0000-0000-0000000007e3',
                    'ที่อยู่ E3', NULL, '[{"phone":"089-000-0003"}]')$$,
  'require mode: filling both in the same call succeeds');
SELECT is(pg_temp.err($$SELECT * FROM pg_temp.open_job('M49-L3', 'M49 legacy 3', NULL, NULL, NULL, NULL)$$),
  'no error', 'require mode does not affect legacy calls');
RESET ROLE;
UPDATE app_settings SET require_contact_on_existing = false;

-- =====================================================================
-- E. readonly → ส่งข้อมูลติดต่อมา = 22023 · ไม่ส่ง = ผ่าน
-- =====================================================================
UPDATE app_settings SET existing_customer_contact_mode = 'readonly';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', true);
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-E1b', 'M49 E1', '00000000-0000-0000-0000-0000000007e1', NULL, NULL, '[{"phone":"089-000-0009"}]')$$,
  '22023', 'ลูกค้าเดิม: แก้ข้อมูลติดต่อที่หน้ารายละเอียดลูกค้า', 'readonly: sending phones → 22023');
SELECT throws_ok($$SELECT * FROM pg_temp.open_job('M49-E1b', 'M49 E1', '00000000-0000-0000-0000-0000000007e1', 'ที่อยู่ใหม่ E1', NULL, '[]')$$,
  '22023', NULL, 'readonly: sending an address (even the same one) → 22023');
SELECT lives_ok($$SELECT * FROM pg_temp.open_job('M49-E1c', 'M49 E1', '00000000-0000-0000-0000-0000000007e1', NULL, NULL, '[]')$$,
  'readonly: no contact data → OK');
RESET ROLE;
UPDATE app_settings SET existing_customer_contact_mode = 'fill_blank';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', true);

-- =====================================================================
-- F. โหมดแก้: ไม่สนใจ 3 พารามิเตอร์ใหม่ (แม้ผิดรูปแบบ) · ยังคืน missing_*
-- =====================================================================
SELECT lives_ok($$INSERT INTO _r SELECT 'edit', r.contract_id, r.customer_id, r.missing_address, r.missing_phone
  FROM public.save_job_opening(
    p_branch_id := (SELECT central_id FROM _s), p_customer_name := 'M49 legacy', p_customer_type := 'house',
    p_contract_no := 'M49-L1', p_start_date := '2026-01-15', p_end_date := '2027-01-14', p_term_months := 12,
    p_value_total := 60000, p_sale_type := 'new',
    p_contract_id := (SELECT contract_id FROM _r WHERE tag = 'legacy'),
    p_expected_updated_at := (SELECT c.updated_at FROM contracts c JOIN _r ON _r.contract_id = c.id WHERE tag = 'legacy'),
    p_address := repeat('x', 400), p_contact_name := 'ไม่ควรบันทึก', p_phones := '"not an array"') r$$,
  'edit mode ignores p_address / p_contact_name / p_phones (no validation)');
SELECT is((SELECT cu.address FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'edit'), NULL,
  'edit mode writes no contact data');
SELECT ok((SELECT missing_address AND missing_phone FROM _r WHERE tag = 'edit'), 'edit mode still returns missing_*');

-- =====================================================================
-- G. save_customer_contact: address
-- =====================================================================
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', true);   -- host
SELECT lives_ok($$SELECT public.save_customer_contact('{"customer_id":"00000000-0000-0000-0000-0000000007c1","address":"  ที่อยู่ host  "}')$$,
  'host sets address');
SELECT is((SELECT address FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'), 'ที่อยู่ host', 'address saved (trimmed)');
SELECT is((SELECT contact_updated_by FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'),
  '00000000-0000-0000-0000-0000000007a1'::uuid, 'address save stamps contact_updated_by = host');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', true);   -- admin
SELECT lives_ok($$SELECT public.save_customer_contact('{"customer_id":"00000000-0000-0000-0000-0000000007c1","address":"ที่อยู่ admin"}')$$,
  'admin (in scope) sets address');
SELECT is((SELECT address FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'), 'ที่อยู่ admin', 'admin address saved');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a3', true);   -- recorder ทีม A
SELECT lives_ok($$SELECT public.save_customer_contact('{"customer_id":"00000000-0000-0000-0000-0000000007c1","address":"ที่อยู่ recA"}')$$,
  'same-team recorder sets address');
SELECT is((SELECT address FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'), 'ที่อยู่ recA', 'recorder address saved');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a4', true);   -- recorder ทีม B
SELECT throws_ok($$SELECT public.save_customer_contact('{"customer_id":"00000000-0000-0000-0000-0000000007c1","address":"ที่อยู่ recB"}')$$,
  'CC001', NULL, 'cross-team recorder without confirm → CC001');
SELECT is((SELECT address FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'), 'ที่อยู่ recA', 'CC001 changes nothing');
SELECT lives_ok($$SELECT public.save_customer_contact('{"customer_id":"00000000-0000-0000-0000-0000000007c1","address":"ที่อยู่ recB","confirm_cross_team":true}')$$,
  'cross-team recorder with confirm sets address');
SELECT is((SELECT address || '|' || contact_cross_team::text FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'),
  'ที่อยู่ recB|true', 'confirmed cross-team address saved and flagged');
SELECT throws_ok($$SELECT public.save_customer_contact('{"customer_id":"00000000-0000-0000-0000-0000000007c1","address":"  ","confirm_cross_team":true}')$$,
  'CC007', 'ลบที่อยู่ไม่ได้ (แก้เป็นที่อยู่ใหม่แทน)', 'clearing an existing address → CC007');
SELECT throws_ok(format($$SELECT public.save_customer_contact(%L)$$,
                        jsonb_build_object('customer_id', '00000000-0000-0000-0000-0000000007c1', 'address', repeat('ก', 301), 'confirm_cross_team', true)),
  'CC002', 'ที่อยู่ยาวเกิน 300 ตัวอักษร', 'address > 300 → CC002');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', true);   -- host
SELECT lives_ok(format($$SELECT public.save_customer_contact(%L)$$,
                       jsonb_build_object('customer_id', (SELECT customer_id FROM _r WHERE tag = 'legacy'), 'address', '')),
  'clearing an already-empty address is a no-op (not CC007, not "nothing to save")');
SELECT is((SELECT cu.address FROM customers cu JOIN _r ON _r.customer_id = cu.id WHERE tag = 'legacy'), NULL, 'empty address stays empty');
RESET ROLE;
SELECT ok(EXISTS (SELECT 1 FROM audit_log
                   WHERE table_name = 'customers' AND row_id = '00000000-0000-0000-0000-0000000007c1' AND action = 'update'
                     AND old_data ->> 'address' = 'ที่อยู่ recA' AND new_data ->> 'address' = 'ที่อยู่ recB'
                     AND changed_by = '00000000-0000-0000-0000-0000000007a4'),
  'audit_log has the address change (old → new) by the recorder');

-- =====================================================================
-- H. meta_guard: host แก้ที่อยู่ตรงผ่าน REST → ประทับเอง
-- =====================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', true);
SELECT lives_ok($$UPDATE customers SET address = 'ที่อยู่ตรง', contact_updated_by = NULL
                   WHERE id = '00000000-0000-0000-0000-0000000007c1'$$,
  'host updates the address directly');
SELECT is((SELECT contact_updated_by FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'),
  '00000000-0000-0000-0000-0000000007a1'::uuid, 'meta_guard stamps contact_updated_by on a direct address change');
SELECT is((SELECT contact_cross_team FROM customers WHERE id = '00000000-0000-0000-0000-0000000007c1'), false,
  'meta_guard resets contact_cross_team on a direct address change');
SELECT throws_ok($$UPDATE app_settings SET require_contact_on_existing = true$$, '42501', NULL,
  'authenticated host cannot update app_settings (grant layer)');
SELECT throws_ok($$UPDATE app_settings SET existing_customer_contact_mode = 'readonly'$$, '42501', NULL,
  'authenticated host cannot change the contact mode');

-- =====================================================================
-- I. anon ถูกปฏิเสธ (PDPA)
-- =====================================================================
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.customers$$, '42501', NULL, 'anon cannot read customers');
SELECT throws_ok($$SELECT count(*) FROM public.customer_phones$$, '42501', NULL, 'anon cannot read customer_phones');

RESET ROLE;
SELECT is(public.existing_customer_contact_mode() || '|' || public.require_contact_on_existing()::text, 'fill_blank|false',
  'settings unchanged by authenticated attempts');

SELECT * FROM finish();
ROLLBACK;
