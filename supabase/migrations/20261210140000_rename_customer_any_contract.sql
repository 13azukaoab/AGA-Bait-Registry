-- =====================================================================
-- M64b แก้ชื่อลูกค้าได้ทุกสัญญา — เจ้าของเลือก 10 ธ.ค. 2026 "แก้ได้ทุกสัญญา"
--      (หลังเจอ CT26-0030558 = Renew ไม่ผูกสัญญาเก่า แก้ชื่อไม่ได้เพราะ CN001)
--      สัญญาข้อมูล: docs/2026-12-10_renew-rename-customer-contract.md (อัปเดต §6)
--
-- สรุป logic:
--   1. RPC กลางใหม่ `rename_customer_for_contract(p_contract_id, p_name, p_confirm_duplicate)`
--      = เนื้อ rename_customer_for_renewal (20261210130000 · md5 ตรงกับ cloud ก่อนเขียน) **ตัด CN001 ออก**
--      → ใช้ได้กับสัญญาทุกแบบ: New · Renew ผูกสัญญาเก่า · Renew ไม่ผูก
--      * เพิ่มกฎสัญญาปิด/ยกเลิก (closed / cancelled) แก้ได้เฉพาะ host → AG007 (ตรงกฎแก้สัญญาเดิม DECISIONS 3.11
--        และ initialize_contract_stations · รหัสเดิมที่หน้าจอรู้จักแล้ว)
--      * ที่เหลือเหมือนเดิมทุกข้อ: host ทุกสาขา · admin ในขอบเขต · recorder/viewer/anon 42501 · CN002 ชื่อชน (เตือน+ยืนยัน)
--        · CN003 ชื่อว่าง/ยาวเกิน 200 · ชื่อเหมือนเดิม = changed false · ชื่อเดิมลง customer_name_history (trigger เดิม)
--   2. `rename_customer_for_renewal` (ตัวเดิม · signature/สิทธิ์เดิม) → CREATE OR REPLACE ให้เรียกตัวกลางต่อ
--      * เหตุผลที่เลือกทาง (ข) ไม่ใช่ (ก) แก้ตัวเดิมตรงๆ: ชื่อเดิมผูกกับ "Renew" ทำให้อ่านโค้ดผิดความหมายเมื่อใช้กับ New
--        · หน้าจอใหม่ย้ายไปเรียกชื่อกลางได้เลย · หน้าจอ 0.14.6 ที่ยังเรียกชื่อเดิมไม่พังระหว่างขึ้น (ผลลัพธ์/พารามิเตอร์เดิม)
--        · ตรรกะอยู่ที่เดียว (ตัวกลาง) ไม่ซ้ำสองชุด
--      * ผลข้างเคียง: ตัวเดิมเลิกตอบ CN001 (ไม่มีหน้าจอไหนพึ่ง CN001 เพื่อทำงานต่อ — มันคือข้อห้ามที่เจ้าของยกเลิก)
--      * เลิกใช้ (deprecated) — ลบได้ใน migration ถัดไปหลังหน้าจอทุกจุดย้ายไปชื่อกลางแล้ว
--   * error: CN001 เลิกใช้ · AG007 สัญญาปิด/ยกเลิก + ไม่ใช่ host · ที่เหลือเดิม (CN002 / CN003 / AG004 / 42501)
--   * ไม่แตะ audit_trigger / save_job_opening / customer_name_history / trigger ประวัติชื่อ
--   * migration แก้ฟังก์ชันอย่างเดียว ไม่มี UPDATE / DELETE ข้อมูล · เทส: supabase/tests/81_rename_customer_any_contract.test.sql
-- =====================================================================

CREATE FUNCTION public.rename_customer_for_contract(
  p_contract_id       uuid,
  p_name              text,
  p_confirm_duplicate boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role     text := current_app_role()::text;
  v_name     text := btrim(coalesce(p_name, ''));
  v_key      text;
  v_customer uuid;
  v_branch   uuid;
  v_status   public.contract_status;                    -- M64b: แทน v_link (ไม่บังคับ Renew ที่ผูกแล้ว)
  v_current  text;
  v_matches  jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'not allowed to rename customers' USING ERRCODE = '42501';
  END IF;

  SELECT c.customer_id, c.status, cu.branch_id
    INTO v_customer, v_status, v_branch
    FROM contracts c JOIN customers cu ON cu.id = c.customer_id
   WHERE c.id = p_contract_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract not found' USING ERRCODE = 'AG004';
  END IF;
  IF v_role = 'admin' AND NOT branch_in_scope(v_branch) THEN
    RAISE EXCEPTION 'not allowed to rename customers of this branch' USING ERRCODE = '42501';
  END IF;
  -- M64b: สัญญาปิด/ยกเลิก แก้ได้เฉพาะ host (DECISIONS 3.11)
  IF v_status IN ('closed', 'cancelled') AND v_role <> 'host' THEN
    RAISE EXCEPTION 'a closed or cancelled contract can be changed by host only' USING ERRCODE = 'AG007';
  END IF;

  v_key := customer_name_key(v_name);
  IF v_key = '' THEN
    RAISE EXCEPTION 'กรุณาใส่ชื่อลูกค้า' USING ERRCODE = 'CN003';
  END IF;
  IF char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'ชื่อลูกค้ายาวเกิน 200 ตัวอักษร' USING ERRCODE = 'CN003';
  END IF;

  -- กันกดพร้อมกัน: ชื่อ+สาขาเดียวกับ save_job_opening · แล้วล็อกแถวลูกค้า
  PERFORM pg_advisory_xact_lock(hashtextextended('public.customers:' || v_branch::text || ':' || v_key, 0));
  SELECT cu.name INTO v_current FROM customers cu WHERE cu.id = v_customer FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract not found' USING ERRCODE = 'AG004';   -- ลูกค้าถูกลบระหว่างทาง
  END IF;

  IF btrim(v_current) = v_name THEN
    RETURN jsonb_build_object('customer_id', v_customer, 'name', v_current, 'changed', false);
  END IF;

  IF NOT coalesce(p_confirm_duplicate, false) THEN
    SELECT jsonb_agg(jsonb_build_object(
             'customer_id', cu.id,
             'name', cu.name,
             'customer_type', cu.customer_type,
             'latest_contract_no', (SELECT c.contract_no FROM contracts c
                                     WHERE c.customer_id = cu.id ORDER BY c.start_date DESC LIMIT 1))
           ORDER BY cu.created_at)
      INTO v_matches
      FROM customers cu
     WHERE cu.branch_id = v_branch AND cu.name_key = v_key AND cu.id <> v_customer;
    IF v_matches IS NOT NULL THEN
      RAISE EXCEPTION 'มีลูกค้าชื่อนี้อยู่แล้วในสาขานี้' USING ERRCODE = 'CN002', DETAIL = v_matches::text;
    END IF;
  END IF;

  PERFORM set_config('aga.rename_contract', p_contract_id::text, true);
  UPDATE customers cu SET name = v_name, updated_at = now() WHERE cu.id = v_customer;
  IF NOT FOUND THEN
    PERFORM set_config('aga.rename_contract', '', true);
    RAISE EXCEPTION 'not allowed to rename customers of this branch' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('aga.rename_contract', '', true);

  RETURN jsonb_build_object('customer_id', v_customer, 'name', v_name, 'changed', true);
END;
$$;

COMMENT ON FUNCTION public.rename_customer_for_contract(uuid, text, boolean) IS
  'M64b: แก้ชื่อลูกค้าผ่านสัญญาใดก็ได้ (host / admin ในขอบเขต · ปิด/ยกเลิก = host เท่านั้น AG007) · ชื่อเดิมลง customer_name_history · CN002/CN003';
REVOKE ALL ON FUNCTION public.rename_customer_for_contract(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_customer_for_contract(uuid, text, boolean) TO authenticated;

-- ตัวเดิม (หน้าจอ 0.14.6) → เรียกตัวกลาง · signature / ผลลัพธ์ / สิทธิ์เดิม
CREATE OR REPLACE FUNCTION public.rename_customer_for_renewal(
  p_contract_id       uuid,
  p_name              text,
  p_confirm_duplicate boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT public.rename_customer_for_contract(p_contract_id, p_name, p_confirm_duplicate);
$$;

COMMENT ON FUNCTION public.rename_customer_for_renewal(uuid, text, boolean) IS
  'เลิกใช้ (M64b) — เรียก rename_customer_for_contract ต่อ · ไม่จำกัด Renew แล้ว · ลบได้หลังหน้าจอย้ายชื่อกลางครบ';
REVOKE ALL ON FUNCTION public.rename_customer_for_renewal(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_customer_for_renewal(uuid, text, boolean) TO authenticated;
