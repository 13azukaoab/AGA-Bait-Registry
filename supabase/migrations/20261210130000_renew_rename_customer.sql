-- =====================================================================
-- M64 แก้ชื่อลูกค้าตอนเปิดงาน Renew ที่ผูกสัญญาเก่า — เจ้าของเลือกแนวทาง (ก) 10 ธ.ค. 2026
--     "แก้ชื่อตอนที่ แอดมิน กด renew และบอกว่าเชื่อมกับสัญญาเก่าตัวไหน"
--     สัญญาข้อมูล: docs/2026-12-10_renew-rename-customer-contract.md
--
-- ปัญหา: ลูกค้าต่อสัญญาแล้วเปลี่ยนชื่อ แต่ Renew ที่ผูกสัญญาเก่าต้องเป็นลูกค้ารายเดิม (trigger contracts_renewal_same_customer)
--        และ save_job_opening ทางลูกค้าเดิมไม่ใช้ p_customer_name → ชื่อค้างเป็นชื่อเดิม (เช่น CT26-0025639)
--
-- สรุป logic:
--   1. RPC ใหม่ `rename_customer_for_renewal(p_contract_id, p_name, p_confirm_duplicate)` — แก้ customers.name
--      ของลูกค้ารายเดิม (name_key เป็นคอลัมน์ generated คำนวณใหม่เอง) · ไม่สร้างลูกค้าใหม่ · ไม่แตะกฎ same customer
--      * ใช้ได้เฉพาะสัญญา Renew ที่ผูกสัญญาเก่า (renewed_from_contract_id มีค่า) → CN001
--        ทั้งสัญญาที่เพิ่งสร้าง (หน้าจอเรียกต่อจาก save_job_opening ในปุ่มบันทึกเดียวกัน) และสัญญา Renew ที่บันทึกไปแล้ว
--        (แอดมินแก้ CT26-0025639 เองได้จากหน้าแก้เปิดงาน)
--      * เลือกแยก RPC แทนการแทนที่ save_job_opening (450 บรรทัด · signature 26 พารามิเตอร์) — ความเสี่ยงต่ำกว่ามาก
--        ⚠ ไม่ atomic กับ save_job_opening: ถ้าแก้ชื่อไม่ผ่าน (เช่น CN002) สัญญาถูกบันทึกแล้วด้วยชื่อเดิม
--          → หน้าจอแจ้ง error แล้วให้แก้ชื่อซ้ำจากหน้าแก้เปิดงานได้ (ไม่มีข้อมูลเสียหาย)
--      * สิทธิ์: host ทุกสาขา · admin เฉพาะสาขาในขอบเขต (branch_in_scope) · recorder / viewer / anon → 42501
--        SECURITY INVOKER → RLS customers (customers_admin_update) บังคับซ้ำอีกชั้น
--      * ชื่อ: ตัดช่องว่างหัวท้าย · ว่าง/ช่องว่างล้วน → CN003 · ยาวเกิน 200 → CN003
--        เหมือนชื่อปัจจุบัน (หลังตัดช่องว่าง) → ไม่ทำอะไร (changed = false · ไม่เกิดประวัติ)
--      * ชื่อใหม่ชนลูกค้าอื่นในสาขาเดียวกัน (name_key เดียวกัน) → CN002 + DETAIL รายชื่อที่ชน (แบบเดียวกับ AG001)
--        ยืนยันแล้ว (p_confirm_duplicate = true) → แก้ได้ (บางรายชื่อซ้ำจริง เช่น สาขาของบริษัทเดียวกัน)
--      * กันกดพร้อมกัน: advisory lock ชื่อ+สาขาเดียวกับ save_job_opening + ล็อกแถวลูกค้า
--   2. ชื่อเดิมเก็บใน `customer_name_history` (old_name / new_name / สัญญา Renew ที่ทำให้แก้ / ผู้แก้ / เวลา)
--      * เขียนโดย trigger `customers_name_history` (AFTER UPDATE OF name · SECURITY DEFINER) → ครอบทุกทาง
--        (RPC นี้ · host/admin แก้ตรงผ่าน REST) · ชื่อเหมือนเดิมหลังตัดช่องว่าง → ไม่ลง
--      * ค้นหาชื่อเดิมได้: old_name_key (generated · customer_name_key) + index trigram บน old_name
--      * อ่าน: host / admin / recorder (เท่าตาราง customers) · viewer / anon ไม่ได้ (PDPA) · เขียนตรงไม่ได้ทุกบทบาท
--   3. audit: customers มี audit_trigger อยู่แล้ว (การแก้ชื่อลง audit_log ตามเดิม) · ตารางประวัติไม่มีการแก้/ลบจากผู้ใช้
--      → ไม่แตะ audit_trigger
--   * error ใหม่: CN001 ไม่ใช่สัญญา Renew ที่ผูกสัญญาเก่า · CN002 ชื่อชนลูกค้าอื่นในสาขา (DETAIL = json รายชื่อ)
--                 CN003 ชื่อว่าง/ยาวเกิน · AG004 ไม่พบสัญญา (หรือไม่มีสิทธิ์เห็น) · 42501 ไม่มีสิทธิ์
--   * migration เพิ่มอย่างเดียว ไม่มี UPDATE / DELETE ข้อมูลเดิม · เทส: supabase/tests/80_renew_rename_customer.test.sql
-- =====================================================================

-- =====================================================================
-- 1. ประวัติชื่อลูกค้า
-- =====================================================================
CREATE TABLE public.customer_name_history (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  uuid NOT NULL REFERENCES public.customers (id) ON DELETE CASCADE,
  old_name     text NOT NULL,
  new_name     text NOT NULL,
  old_name_key text GENERATED ALWAYS AS (public.customer_name_key(old_name)) STORED,
  contract_id  uuid REFERENCES public.contracts (id) ON DELETE SET NULL,   -- สัญญา Renew ที่ทำให้แก้ (ถ้ามี)
  changed_by   uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  changed_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.customer_name_history IS
  'M64: ชื่อเดิมของลูกค้า (ทุกครั้งที่ customers.name เปลี่ยน) · ค้นด้วย old_name_key / old_name · ดูหัวไฟล์ 20261210130000';

CREATE INDEX customer_name_history_customer_idx ON public.customer_name_history (customer_id, changed_at DESC);
CREATE INDEX customer_name_history_old_key_idx ON public.customer_name_history (old_name_key);
CREATE INDEX customer_name_history_old_name_trgm_idx
  ON public.customer_name_history USING gin (old_name extensions.gin_trgm_ops);

ALTER TABLE public.customer_name_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_name_history_select ON public.customer_name_history FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) IN ('host', 'admin', 'recorder'));   -- เท่าตาราง customers · viewer ไม่ได้
REVOKE ALL ON public.customer_name_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_name_history TO authenticated;
GRANT ALL ON public.customer_name_history TO service_role;

-- trigger: ชื่อเปลี่ยน (หลังตัดช่องว่าง) → ลงประวัติ · สัญญาที่ทำให้แก้มาจาก GUC aga.rename_contract (ตั้งใน RPC)
CREATE FUNCTION public.customers_name_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_contract uuid;
BEGIN
  IF btrim(coalesce(NEW.name, '')) = btrim(coalesce(OLD.name, '')) THEN
    RETURN NULL;
  END IF;
  BEGIN
    v_contract := nullif(current_setting('aga.rename_contract', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_contract := NULL;
  END;
  IF v_contract IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.id = v_contract AND c.customer_id = NEW.id) THEN
    v_contract := NULL;                                  -- ต้องเป็นสัญญาของลูกค้ารายนี้เท่านั้น
  END IF;
  INSERT INTO customer_name_history (customer_id, old_name, new_name, contract_id, changed_by)
  VALUES (NEW.id, OLD.name, NEW.name, v_contract, auth.uid());
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.customers_name_history() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER customers_name_history
  AFTER UPDATE OF name ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customers_name_history();

-- =====================================================================
-- 2. RPC แก้ชื่อลูกค้าของสัญญา Renew
-- =====================================================================
CREATE FUNCTION public.rename_customer_for_renewal(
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
  v_link     uuid;
  v_current  text;
  v_matches  jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'not allowed to rename customers' USING ERRCODE = '42501';
  END IF;

  SELECT c.customer_id, c.renewed_from_contract_id, cu.branch_id
    INTO v_customer, v_link, v_branch
    FROM contracts c JOIN customers cu ON cu.id = c.customer_id
   WHERE c.id = p_contract_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract not found' USING ERRCODE = 'AG004';
  END IF;
  IF v_role = 'admin' AND NOT branch_in_scope(v_branch) THEN
    RAISE EXCEPTION 'not allowed to rename customers of this branch' USING ERRCODE = '42501';
  END IF;
  IF v_link IS NULL THEN
    RAISE EXCEPTION 'แก้ชื่อลูกค้าได้เฉพาะสัญญา Renew ที่ผูกสัญญาเก่า' USING ERRCODE = 'CN001';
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

COMMENT ON FUNCTION public.rename_customer_for_renewal(uuid, text, boolean) IS
  'M64: แก้ชื่อลูกค้าของสัญญา Renew ที่ผูกสัญญาเก่า (host / admin ในขอบเขต) · ชื่อเดิมลง customer_name_history · CN001/CN002/CN003';
REVOKE ALL ON FUNCTION public.rename_customer_for_renewal(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_customer_for_renewal(uuid, text, boolean) TO authenticated;
