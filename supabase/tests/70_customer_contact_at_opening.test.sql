-- M49: ที่อยู่ / ผู้ติดต่อ / เบอร์โทร ตอนเปิดงาน (20261115430000 · DECISIONS 2.142 + 2.144)
-- ⚠ ไฟล์เริ่มต้น (ยังไม่ได้รัน — Docker ปิดอยู่ตอนเขียน) · เคสครบตาม brief จะเพิ่มต่อในไฟล์นี้
-- Role simulation: seed as postgres, then SET LOCAL ROLE authenticated + request.jwt.claim.sub
BEGIN;
SELECT plan(8);

-- =====================================================================
-- โครงสร้าง
-- =====================================================================
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname = 'save_job_opening' AND pronamespace = 'public'::regnamespace),
  1, 'exactly one save_job_opening');
SELECT is((SELECT pg_get_expr(p.proargdefaults, 0) LIKE '%NULL::jsonb'
             FROM pg_proc p WHERE p.oid = 'public.save_job_opening(uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer, text, text, jsonb)'::regprocedure),
  true, 'p_phones defaults to SQL NULL (legacy bypass)');

-- =====================================================================
-- seed (postgres = ข้าม RLS)
-- =====================================================================
INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'm49host@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-0000000007a1', 'host', 'user_m49_a1', 'host', '{central,province}');

CREATE TEMP TABLE _s AS
  SELECT (SELECT id FROM branches WHERE division = 'central' ORDER BY name LIMIT 1) AS central_id;
GRANT SELECT ON _s TO PUBLIC;
CREATE TEMP TABLE _legacy (contract_id uuid, customer_id uuid, missing_address boolean, missing_phone boolean);
GRANT ALL ON _legacy TO PUBLIC;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', true);

-- =====================================================================
-- legacy bypass: ไม่ส่ง p_phones (FE เดิม) → สร้างลูกค้าใหม่ได้แม้ไม่มีที่อยู่/เบอร์
-- =====================================================================
SELECT lives_ok($$
  INSERT INTO _legacy
  SELECT contract_id, customer_id, missing_address, missing_phone FROM public.save_job_opening(
    p_branch_id := (SELECT central_id FROM _s), p_customer_name := 'M49 legacy ลูกค้า',
    p_customer_type := 'house', p_contract_no := 'M49-L1', p_start_date := '2026-01-15',
    p_end_date := '2027-01-14', p_term_months := 12, p_value_total := 50000, p_sale_type := 'new')
$$, 'legacy call (no p_phones): new customer without address/phone is saved');
SELECT ok((SELECT missing_address AND missing_phone FROM _legacy),
  'legacy call still returns missing_address / missing_phone = true');
SELECT is((SELECT cu.contact_updated_at FROM customers cu JOIN _legacy l ON l.customer_id = cu.id), NULL,
  'legacy call does not stamp contact_updated_at (same as before M49)');

-- =====================================================================
-- FE ใหม่: ส่ง p_phones (แม้ '[]' หรือ JSON null) → กติกาเต็ม → CC005
-- =====================================================================
SELECT throws_ok($$
  SELECT * FROM public.save_job_opening(
    p_branch_id := (SELECT central_id FROM _s), p_customer_name := 'M49 ลูกค้าใหม่ ขาดทั้งคู่',
    p_customer_type := 'house', p_contract_no := 'M49-N1', p_start_date := '2026-01-15',
    p_end_date := '2027-01-14', p_term_months := 12, p_value_total := 50000, p_sale_type := 'new',
    p_phones := '[]'::jsonb)
$$, 'CC005', 'ลูกค้าใหม่ต้องมีที่อยู่และเบอร์โทรอย่างน้อย 1 เบอร์',
  'p_phones = [] (new FE) without address/phone → CC005');
SELECT throws_ok($$
  SELECT * FROM public.save_job_opening(
    p_branch_id := (SELECT central_id FROM _s), p_customer_name := 'M49 ลูกค้าใหม่ JSON null',
    p_customer_type := 'house', p_contract_no := 'M49-N2', p_start_date := '2026-01-15',
    p_end_date := '2027-01-14', p_term_months := 12, p_value_total := 50000, p_sale_type := 'new',
    p_address := 'ที่อยู่ทดสอบ', p_phones := 'null'::jsonb)
$$, 'CC005', NULL,
  'p_phones = JSON null is treated as [] (not legacy) → CC005 for missing phone');
SELECT is((SELECT count(*)::int FROM customers WHERE name LIKE 'M49 ลูกค้าใหม่%'), 0,
  'CC005 leaves no customer row behind');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
