-- M49: ที่อยู่ / ผู้ติดต่อ / เบอร์โทร ตอนเปิดงาน (DECISIONS 2.142 + 2.144 · 1 ธ.ค. 2026)
--
-- Logic summary (สำหรับทีม):
--   1. app_settings เพิ่ม 2 ค่า (แก้ได้เฉพาะผู้ดูแลฐานข้อมูล postgres/supabase_admin — ด่านเดียวกับ go_live_month:
--      ไม่มี GRANT UPDATE ให้ authenticated/service_role + trigger app_settings_guard ตรวจ session_user → AS001)
--      * existing_customer_contact_mode  'fill_blank' (ค่าเริ่มต้น) | 'readonly'
--          - fill_blank: เปิดงานให้ลูกค้าเดิม (Renew/ใช้รายเดิม) เติมได้เฉพาะช่องที่ยังว่าง + เพิ่มเบอร์ใหม่
--          - readonly : เปิดงานให้ลูกค้าเดิม ห้ามส่งข้อมูลติดต่อมาเลย (แก้ที่หน้ารายละเอียดลูกค้าเท่านั้น)
--      * require_contact_on_existing     false (ค่าเริ่มต้น = แค่เตือน) | true (= บังคับ: ลูกค้าเดิมที่ยังไม่มี
--          ที่อยู่/เบอร์ เปิดงานใหม่ไม่ได้จนกว่าจะกรอก → CC005)
--      อ่านผ่าน helper existing_customer_contact_mode() / require_contact_on_existing() (แบบ go_live_month())
--
--   2. save_job_opening — DROP + CREATE (ผลลัพธ์เปลี่ยน) · เนื้อเดิม 20261115420000 (M48) ทุกบรรทัด
--      เพิ่มเฉพาะบล็อกติดป้าย "M49" · SECURITY INVOKER เดิม (RLS ตัดสินสิทธิ์: host ทั้งหมด · admin ในขอบเขต)
--      พารามิเตอร์ใหม่ (ท้ายสุด): p_address text · p_contact_name text · p_phones jsonb = [{phone, label?}, ...]
--      ผลลัพธ์เพิ่ม (ท้ายสุด): missing_address boolean · missing_phone boolean (ของลูกค้าหลังบันทึก)
--      * โหมดแก้ (p_contract_id มีค่า): ไม่สนใจ 3 พารามิเตอร์ใหม่เลย (ไม่ตรวจ ไม่เขียน) · ยังคืน missing_* ให้
--      * ลำดับตรวจ (เปิดงานใหม่): ด่านเดิมทั้งหมด → ตรวจรูปแบบ 3 ช่อง (CC002/CC003/22023) → ลูกค้า:
--          - ลูกค้าใหม่: ด่านชื่อซ้ำ AG001 → CC005 (ขาดที่อยู่/เบอร์) → INSERT ลูกค้า (มีที่อยู่ + ผู้ติดต่อ)
--            → INSERT เบอร์ (sort_order 1..n) — ไม่มีการเขียนใดๆ ก่อน INSERT ลูกค้า
--          - ลูกค้าเดิม: ล็อกแถวลูกค้า (FOR UPDATE) → ตามโหมด (ข้อ 1) → ถ้า require_contact_on_existing และยังขาด
--            → CC005 (ทั้ง transaction ย้อนกลับ)
--      * fill_blank: ที่อยู่ว่าง → ใส่ · มีแล้วและต่างกัน (หลัง trim) → 22023 · เท่ากัน → ไม่ทำอะไร
--                    ผู้ติดต่อ: ใส่เฉพาะตอนยังว่าง (มีแล้ว = ข้ามเงียบ)
--                    เบอร์: เพิ่มเฉพาะเบอร์ใหม่ (ตัวเลขซ้ำกับที่มี = ข้ามเงียบ) · ไม่ลบ/ไม่แก้เบอร์เดิม
--      * ประทับ "แก้ล่าสุด โดย" (contact_updated_at/by): ลูกค้าใหม่ = ตอน INSERT · ลูกค้าเดิม = เฉพาะเมื่อเขียนจริง
--        ทำผ่าน GUC `aga.contact_stamp` = id ลูกค้า (is_local · ล้างทันที) — แบบเดียวกับ `aga.job_opening` (M26)
--        เพราะ save_job_opening เป็น INVOKER (current_user = authenticated) ซึ่ง customers_contact_meta_guard
--        จะล้าง/คงค่า contact_updated_* เอง
--
--   3. save_customer_contact — เนื้อเดิม 20261115150000 + key ใหม่ `address` (ป้าย "M49"):
--      trim · ≤ 300 (CC002) · '' ขณะลูกค้ามีที่อยู่ → CC007 · '' ขณะว่างอยู่แล้ว → ไม่ทำอะไร
--      host / admin / recorder แก้ได้ · กติกาข้ามทีม CC001 / ประทับเวลา เหมือนช่องอื่น
--
--   4. customers_contact_meta_guard — เนื้อเดิม + address อยู่ในเงื่อนไขประทับ + รับ GUC aga.contact_stamp
--
--   5. ไม่เพิ่ม CHECK / NOT NULL บน customers (ลูกค้านำเข้าที่ไม่มีที่อยู่ยังถูกต้อง) · ไม่แก้ RLS/policy ·
--      ไม่แตะ audit_trigger (customers / customer_phones ลง audit อยู่แล้ว)
--
-- error codes (MESSAGE ภาษาไทยแสดงผู้ใช้ได้ตรง):
--   CC002 ข้อมูลไม่ถูกต้อง (ที่อยู่ > 300 · ผู้ติดต่อ > 80 · เบอร์ผิดรูปแบบ · ชื่อหน้าที่ > 40 · เบอร์เกิน 10)
--   CC003 เบอร์ซ้ำกันในรายการที่ส่งมา (เทียบเฉพาะตัวเลข)
--   CC005 ลูกค้าใหม่ (หรือลูกค้าเดิมเมื่อบังคับ) ขาดที่อยู่/เบอร์ — DETAIL = {"missing":["address","phone"]} (เฉพาะที่ขาด)
--   CC007 ลบที่อยู่ไม่ได้ (save_customer_contact)
--   22023 p_phones ไม่ใช่ array / รายการไม่ใช่ object · ลูกค้าเดิมโหมด readonly ส่งข้อมูลติดต่อมา ·
--         ลูกค้าเดิมมีที่อยู่อื่นอยู่แล้ว (fill_blank)
--   AS001 แก้ค่า app_settings ใหม่จาก session ที่ไม่ใช่ผู้ดูแลฐานข้อมูล
--
-- ⚠ LEGACY BYPASS — remove in a follow-up migration after FE ships (owner/HQ):
--   p_phones = SQL NULL (ค่าเริ่มต้น · FE เดิมที่ยังไม่ส่งพารามิเตอร์นี้) → ข้ามกติกา M49 ทั้งหมดทั้งลูกค้าใหม่และลูกค้าเดิม
--   (ไม่ตรวจ / ไม่เขียนที่อยู่-ผู้ติดต่อ-เบอร์ / ไม่ CC005 / ไม่ประทับ — เหมือนก่อน M49 ทุกอย่าง · ยังคืน missing_*)
--   FE ใหม่ต้องส่ง p_phones เสมอ (อย่างน้อย '[]') → ใช้กติกาเต็ม · JSON null ที่ส่งมา (jsonb 'null') = '[]' (ไม่ใช่ legacy)
--   → migration นี้ขึ้น cloud ก่อน FE ใหม่ได้ (กฎ "migration ก่อนโค้ด" ปกติ)

-- =====================================================================
-- 1. app_settings: โหมดข้อมูลติดต่อของลูกค้าเดิม
-- =====================================================================
ALTER TABLE public.app_settings
  ADD COLUMN existing_customer_contact_mode text NOT NULL DEFAULT 'fill_blank'
    CONSTRAINT app_settings_existing_customer_contact_mode_check
    CHECK (existing_customer_contact_mode IN ('fill_blank', 'readonly')),
  ADD COLUMN require_contact_on_existing boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.app_settings.existing_customer_contact_mode IS
  'M49 (DECISIONS 2.144): เปิดงานให้ลูกค้าเดิม — fill_blank = เติมได้เฉพาะช่องว่าง + เพิ่มเบอร์ใหม่ · readonly = ห้ามส่งข้อมูลติดต่อ (แก้ที่หน้ารายละเอียดลูกค้า) — แก้ได้เฉพาะผู้ดูแลฐานข้อมูล (postgres)';
COMMENT ON COLUMN public.app_settings.require_contact_on_existing IS
  'M49 (DECISIONS 2.144): true = ลูกค้าเดิมที่ยังไม่มีที่อยู่/เบอร์ เปิดงานใหม่ไม่ได้ (CC005) · false = แค่เตือน (คืน missing_*) — แก้ได้เฉพาะผู้ดูแลฐานข้อมูล (postgres)';

-- app_settings_guard: เนื้อเดิม 20261115180000 (M25 + M28) + ด่าน 2 ค่าใหม่ (ป้าย "M49")
CREATE OR REPLACE FUNCTION public.app_settings_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'ลบค่าตั้งระบบไม่ได้ (ตารางนี้ต้องมี 1 แถวเสมอ)' USING ERRCODE = 'AS001';
  END IF;

  -- session_user = role ที่ต่อเข้ามาจริง (ทาง API = authenticator) — ไม่เปลี่ยนตาม SECURITY DEFINER / SET ROLE
  IF NEW.go_live_month IS DISTINCT FROM OLD.go_live_month
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'เดือนเริ่มใช้ระบบแก้ได้เฉพาะผู้ดูแลฐานข้อมูล' USING ERRCODE = 'AS001';
  END IF;
  -- M28: ช่วงเปิด Renew ไม่ผูกสัญญาเก่า — ผู้ดูแลฐานข้อมูลเท่านั้น
  IF NEW.allow_unlinked_renew_until IS DISTINCT FROM OLD.allow_unlinked_renew_until
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'วันสิ้นสุดการเปิด Renew แบบไม่ผูกสัญญาเก่า แก้ได้เฉพาะผู้ดูแลฐานข้อมูล' USING ERRCODE = 'AS001';
  END IF;
  -- M49: โหมดข้อมูลติดต่อของลูกค้าเดิม — ผู้ดูแลฐานข้อมูลเท่านั้น
  IF (NEW.existing_customer_contact_mode IS DISTINCT FROM OLD.existing_customer_contact_mode
      OR NEW.require_contact_on_existing IS DISTINCT FROM OLD.require_contact_on_existing)
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'ค่าข้อมูลติดต่อของลูกค้าเดิม แก้ได้เฉพาะผู้ดูแลฐานข้อมูล' USING ERRCODE = 'AS001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.app_settings_guard() FROM PUBLIC, anon, authenticated, service_role;

-- helper จุดอ่านเดียว (แบบ go_live_month) · ไม่พบแถว → error ไม่คืน NULL
CREATE FUNCTION public.existing_customer_contact_mode()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v text;
BEGIN
  SELECT s.existing_customer_contact_mode INTO v FROM app_settings s WHERE s.singleton;
  IF v IS NULL THEN
    RAISE EXCEPTION 'app_settings row is missing (existing_customer_contact_mode)' USING ERRCODE = 'AS001';
  END IF;
  RETURN v;
END;
$$;

CREATE FUNCTION public.require_contact_on_existing()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v boolean;
BEGIN
  SELECT s.require_contact_on_existing INTO v FROM app_settings s WHERE s.singleton;
  IF v IS NULL THEN
    RAISE EXCEPTION 'app_settings row is missing (require_contact_on_existing)' USING ERRCODE = 'AS001';
  END IF;
  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION public.existing_customer_contact_mode() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.require_contact_on_existing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.existing_customer_contact_mode() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.require_contact_on_existing() TO authenticated, service_role;

-- =====================================================================
-- 2. customers_contact_meta_guard: เนื้อเดิม 20261115150000 + address + GUC aga.contact_stamp (ป้าย "M49")
-- =====================================================================
CREATE OR REPLACE FUNCTION public.customers_contact_meta_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- RPC SECURITY DEFINER / migration / service_role ผ่าน · ตรวจเฉพาะคำขอตรงจาก API ของผู้ใช้
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- M49: save_job_opening (SECURITY INVOKER) ตั้ง GUC = id ลูกค้าที่บันทึกข้อมูลติดต่อจริง → ประทับให้
  --   (is_local · ตั้งแล้วล้างทันทีรอบคำสั่งเดียว — แบบเดียวกับ aga.job_opening ของ M26)
  IF coalesce(current_setting('aga.contact_stamp', true), '') = NEW.id::text THEN
    NEW.contact_updated_at := clock_timestamp();
    NEW.contact_updated_by := auth.uid();
    NEW.contact_cross_team := false;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.contact_updated_at := NULL;
    NEW.contact_updated_by := NULL;
    NEW.contact_cross_team := false;
  ELSIF NEW.contact_name IS DISTINCT FROM OLD.contact_name OR NEW.note IS DISTINCT FROM OLD.note
        OR NEW.address IS DISTINCT FROM OLD.address THEN                       -- M49
    NEW.contact_updated_at := clock_timestamp();
    NEW.contact_updated_by := auth.uid();
    NEW.contact_cross_team := false;
  ELSE
    NEW.contact_updated_at := OLD.contact_updated_at;
    NEW.contact_updated_by := OLD.contact_updated_by;
    NEW.contact_cross_team := OLD.contact_cross_team;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.customers_contact_meta_guard() FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 3. save_job_opening — เนื้อเดิม 20261115420000 (M48) ทุกบรรทัด · เพิ่มเฉพาะบล็อกติดป้าย "M49"
--    ผลลัพธ์เปลี่ยน (เพิ่ม missing_address / missing_phone) → DROP แล้ว CREATE · SECURITY INVOKER เดิม
-- =====================================================================
DROP FUNCTION public.save_job_opening(
  uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer);

CREATE FUNCTION public.save_job_opening(
  p_branch_id                uuid,
  p_customer_name            text,
  p_customer_type            text,
  p_contract_no              text,
  p_start_date               date,
  p_end_date                 date,
  p_value_total              numeric,
  p_sale_type                public.sale_type,
  p_team_ids                 uuid[]  DEFAULT '{}',
  p_contract_id              uuid    DEFAULT NULL,
  p_customer_id              uuid    DEFAULT NULL,
  p_confirm_new_customer     boolean DEFAULT false,
  p_sale_name                text    DEFAULT NULL,
  p_am_name                  text    DEFAULT NULL,
  p_is_urgent                boolean DEFAULT false,
  p_renewed_from_contract_id uuid    DEFAULT NULL,
  p_mail_received_date       date    DEFAULT NULL,
  p_first_service_date       date    DEFAULT NULL,
  p_first_service_time       time    DEFAULT NULL,
  p_note                     text    DEFAULT NULL,
  p_expected_updated_at      timestamptz DEFAULT NULL,
  p_renew_unlinked_reason    text    DEFAULT NULL,           -- M28 รอบ 2
  p_term_months              integer DEFAULT NULL,           -- M30: ระยะสัญญา (เดือน 1–36) · M30b: บังคับ (NULL → 22004)
  p_address                  text    DEFAULT NULL,           -- M49: ที่อยู่ลูกค้า (≤ 300)
  p_contact_name             text    DEFAULT NULL,           -- M49: ชื่อผู้ติดต่อ (ไม่บังคับ · ≤ 80)
  p_phones                   jsonb   DEFAULT NULL            -- M49: [{phone, label?}] ≤ 10 เบอร์ · SQL NULL = เรียกแบบเดิม (legacy bypass)
)
RETURNS TABLE (
  contract_id            uuid,
  customer_id            uuid,
  reused_customer        boolean,
  existing_customer_type text,
  updated_at             timestamptz,
  missing_address        boolean,                           -- M49: ลูกค้า (หลังบันทึก) ยังไม่มีที่อยู่
  missing_phone          boolean                            -- M49: ลูกค้า (หลังบันทึก) ยังไม่มีเบอร์โทร
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_customer_id   uuid;
  v_customer_type text;
  v_old_customer  uuid;
  v_old_branch    uuid;
  v_status        public.contract_status;
  v_updated_at    timestamptz;
  v_reused        boolean := false;
  v_contract_id   uuid;
  v_key           text;
  v_matches       jsonb;
  v_team_ids      uuid[] := ARRAY(SELECT DISTINCT t FROM unnest(coalesce(p_team_ids, '{}')) t
                                   WHERE t IS NOT NULL);
  -- M28: ค่าเดิมของสัญญา (โหมดแก้) + วันที่ของสัญญาเก่าที่ผูก
  v_cur_start     date;
  v_cur_sale      public.sale_type;
  v_cur_link      uuid;
  v_o_start       date;
  v_o_end         date;
  v_o_term        integer;
  v_cur_reason    text;                                     -- M28 รอบ 2
  v_was_unlinked  boolean := false;
  v_reason        text := nullif(btrim(p_renew_unlinked_reason), '');
  v_term_months   integer := p_term_months;                 -- M30b: ไม่รับระยะแบบปีแล้ว
  v_added         uuid[];                                   -- M26/33: ทีมที่เพิ่มเทียบกับ contract_teams เดิม
  v_bad_teams     text;                                     -- M26/33
  -- M49: ข้อมูลติดต่อตอนเปิดงาน
  v_address       text;
  v_contact       text;
  v_phone_list    jsonb := '[]'::jsonb;                     -- เบอร์ที่ผ่านการตรวจแล้ว [{phone, label}]
  v_phone_digits  text[] := '{}';
  v_item          jsonb;
  v_phone         text;
  v_label         text;
  v_digits        text;
  v_sort          integer;
  v_mode          text;
  v_cur_address   text;
  v_cur_contact   text;
  v_set_address   boolean := false;
  v_set_contact   boolean := false;
  v_wrote_phone   boolean := false;
  v_missing       jsonb;
  v_m49           boolean := p_contract_id IS NULL AND p_phones IS NOT NULL;   -- M49 ใช้กติกาใหม่ (ไม่ใช่ legacy / ไม่ใช่โหมดแก้)
BEGIN
  -- ---------- ล้มเร็ว: admin นอกขอบเขตหน่วยงาน (RLS ปฏิเสธอยู่แล้ว นี่แค่ไม่ต้องทำงานเปล่า) ----------
  --   host ข้ามได้: policy ของ host ไม่ขึ้นกับ division_scope
  IF NOT is_host() AND NOT branch_in_scope(p_branch_id) THEN
    RAISE EXCEPTION 'branch is outside your division' USING ERRCODE = '42501';
  END IF;

  -- ---------- โหมดแก้: สัญญาต้องมีอยู่และมองเห็น · ห้ามย้ายสาขา ----------
  IF p_contract_id IS NOT NULL THEN
    SELECT c.customer_id, cu.branch_id, c.status, c.updated_at,
           c.start_date, c.sale_type, c.renewed_from_contract_id, c.renew_unlinked_reason   -- M28
      INTO v_old_customer, v_old_branch, v_status, v_updated_at,
           v_cur_start, v_cur_sale, v_cur_link, v_cur_reason
      FROM contracts c JOIN customers cu ON cu.id = c.customer_id
     WHERE c.id = p_contract_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'contract not found' USING ERRCODE = 'AG004';
    END IF;
    -- สาขาของสัญญา = สาขาของลูกค้าเดิม · เปลี่ยนสาขาผ่านหน้าเปิดงานไม่ได้ (กันย้ายสัญญาข้ามสาขา)
    IF p_branch_id IS DISTINCT FROM v_old_branch THEN
      RAISE EXCEPTION 'the branch of a saved contract cannot be changed' USING ERRCODE = 'AG006';
    END IF;
    -- M12 / DECISIONS 3.11: สัญญาปิด/ยกเลิก แก้ได้เฉพาะ host (trigger contracts_closed_guard กันซ้ำอีกชั้น)
    IF v_status IN ('closed', 'cancelled') AND NOT is_host() THEN
      RAISE EXCEPTION 'a closed or cancelled contract can be edited by host only' USING ERRCODE = 'AG007';
    END IF;
    -- M12 / DECISIONS 3.12: กันเขียนทับ — ต้องส่งเวลาแก้ล่าสุดที่หน้าจอเห็นมาด้วย
    IF p_expected_updated_at IS NULL THEN
      RAISE EXCEPTION 'p_expected_updated_at is required when editing' USING ERRCODE = '22004';
    END IF;
    IF date_trunc('milliseconds', v_updated_at) IS DISTINCT FROM date_trunc('milliseconds', p_expected_updated_at) THEN
      RAISE EXCEPTION 'this contract was changed by someone else' USING ERRCODE = 'AG008';
    END IF;
  END IF;

  -- ---------- M30 / DECISIONS 2.53: ระยะสัญญา (เดือน) ----------
  IF v_term_months IS NULL THEN
    RAISE EXCEPTION 'contract term is required (p_term_months)' USING ERRCODE = '22004';
  END IF;
  -- M30b: ลบพารามิเตอร์ระยะแบบปี + ด่านที่ใช้ปี (23514 ปีไม่ใช่ 1/3 · AG016 ปีกับเดือนขัดกัน · AG017 แก้ Custom ด้วยปี)
  --   ช่วง 1–36 → CHECK contracts_term_months_check (23514) เหมือนเดิม

  -- ---------- M28 / DECISIONS 2.51: Renew ต้องเริ่มไม่เกิน 2 เดือนหลังสัญญาเก่าจบ ----------
  --   ตรวจเมื่อเปิดงานใหม่ที่ผูกสัญญาเก่า หรือโหมดแก้ที่เปลี่ยนวันเริ่ม/sale_type (ลิงก์เดิม) — เปลี่ยนลิงก์ในโหมดแก้
  --   ปล่อยให้ AG009 (M23) ปฏิเสธเอง · trigger contracts_renewed_gap_guard กันซ้ำทุกทาง (รวม REST)
  IF p_renewed_from_contract_id IS NOT NULL
     AND (p_contract_id IS NULL
          OR (p_renewed_from_contract_id IS NOT DISTINCT FROM v_cur_link
              AND (p_start_date IS DISTINCT FROM v_cur_start OR p_sale_type IS DISTINCT FROM v_cur_sale))) THEN
    IF p_sale_type IS DISTINCT FROM 'renew' THEN
      RAISE EXCEPTION 'a contract linked to an old contract must have sale_type renew'
        USING ERRCODE = 'AG011',
              HINT = 'สัญญาที่ผูกกับสัญญาเก่าต้องเป็นประเภท Renew — ถ้าเป็นลูกค้าใหม่ (New) ไม่ต้องผูกสัญญาเก่า';
    END IF;
    SELECT o.start_date, o.end_date, o.term_months INTO v_o_start, v_o_end, v_o_term
      FROM contracts o WHERE o.id = p_renewed_from_contract_id;
    -- ไม่พบ (ไม่มีจริง/มองไม่เห็น) → ปล่อยให้ FK (23503) / M9 (P0001) ปฏิเสธตามเดิม
    IF FOUND AND NOT renewal_gap_ok(v_o_start, v_o_end, v_o_term, p_start_date) THEN
      IF p_start_date <= v_o_start THEN
        RAISE EXCEPTION 'a renewal must start after the old contract starts'
          USING ERRCODE = 'AG010',
                DETAIL = to_char(renewal_latest_start_month(v_o_start, v_o_end, v_o_term), 'YYYY-MM'),
                HINT = 'วันเริ่มสัญญาใหม่ต้องอยู่หลังวันเริ่มสัญญาเก่า — ตรวจวันที่ หรือเปิดเป็นลูกค้าใหม่ (New)';
      END IF;
      RAISE EXCEPTION 'a renewal must start within 2 months after the old contract ends; open it as New'
        USING ERRCODE = 'AG010',
              DETAIL = to_char(renewal_latest_start_month(v_o_start, v_o_end, v_o_term), 'YYYY-MM'),
              HINT = 'สัญญาใหม่เริ่มเกิน 2 เดือนหลังสัญญาเก่าจบ (กฎบริษัท) — ให้เปิดงานเป็นลูกค้าใหม่ (New) ไม่ผูกสัญญาเก่า';
    END IF;
  END IF;

  -- ---------- M28 รอบ 2: Renew ไม่ผูกสัญญาเก่า — ต้องมีเหตุผล (AG012) · เปิดได้ถึงวันที่กำหนด (AG013) ----------
  --   ตรวจเมื่อ "กลายเป็น" Renew ไม่ผูก (เปิดงานใหม่ / เดิมไม่ใช่) หรือแก้เหตุผลจนว่าง — แบบเดียวกับ trigger
  --   New / ผูกแล้ว → ไม่เก็บเหตุผล (NULL · CHECK contracts_renew_unlinked_reason_check)
  --   โหมดแก้ที่ล้างลิงก์เดิม (มีค่า → NULL) ไม่ตรวจที่นี่ — ปล่อยให้ AG009 (M23) ปฏิเสธก่อน
  IF p_sale_type = 'renew' AND p_renewed_from_contract_id IS NULL
     AND (p_contract_id IS NULL OR v_cur_link IS NULL) THEN
    v_was_unlinked := p_contract_id IS NOT NULL AND coalesce(v_cur_sale = 'renew' AND v_cur_link IS NULL, false);
    IF v_reason IS NULL AND (NOT v_was_unlinked OR v_cur_reason IS NOT NULL) THEN
      RAISE EXCEPTION 'a renewal without a link to the old contract needs a reason'
        USING ERRCODE = 'AG012',
              HINT = 'Renew ที่ไม่ผูกสัญญาเก่า ต้องระบุเหตุผล (เช่น สัญญาเก่าไม่อยู่ในระบบ)';
    END IF;
    IF NOT v_was_unlinked AND NOT unlinked_renew_open() THEN
      RAISE EXCEPTION 'renewals without a link to the old contract are no longer allowed'
        USING ERRCODE = 'AG013', DETAIL = to_char(allow_unlinked_renew_until(), 'YYYY-MM-DD'),
              HINT = 'เลยช่วงที่เปิด Renew แบบไม่ผูกสัญญาเก่าได้แล้ว — เลือกสัญญาเก่าที่ต่อ หรือเปิดเป็นลูกค้าใหม่ (New)';
    END IF;
  ELSE
    v_reason := NULL;
  END IF;

  -- ---------- M26/33: ทีมที่ "เพิ่ม" (เปิดงานใหม่ = ทุกทีม · โหมดแก้ = ที่ยังไม่อยู่ใน contract_teams) ----------
  --   หัวหน้างาน → TM005 (L2) · ปิดใช้งาน → TM004 (M33) · ส่งรายการทีมเดิมครบชุดซ้ำ = ไม่มีทีมเพิ่ม → ผ่าน
  --   ทีมที่ไม่มีจริง → ปล่อยให้ FK (23503) ปฏิเสธตามเดิม · trigger team_links_guard ตรวจซ้ำตอน INSERT
  v_added := ARRAY(SELECT t FROM unnest(v_team_ids) t
                    WHERE p_contract_id IS NULL
                       OR NOT EXISTS (SELECT 1 FROM contract_teams ct
                                       WHERE ct.contract_id = p_contract_id AND ct.team_id = t));
  SELECT string_agg(tm.code, ',' ORDER BY tm.code) INTO v_bad_teams
    FROM teams tm WHERE tm.id = ANY (v_added) AND tm.kind = 'supervisor';
  IF v_bad_teams IS NOT NULL THEN
    RAISE EXCEPTION 'ทีม % เป็นทีมหัวหน้างาน ผูกกับสัญญาหรือการเข้าบริการไม่ได้', v_bad_teams
      USING ERRCODE = 'TM005', DETAIL = v_bad_teams;
  END IF;
  SELECT string_agg(tm.code, ',' ORDER BY tm.code) INTO v_bad_teams
    FROM teams tm WHERE tm.id = ANY (v_added) AND NOT tm.is_active;
  IF v_bad_teams IS NOT NULL THEN
    RAISE EXCEPTION 'ทีม % ปิดใช้งานอยู่ เลือกให้งานใหม่ไม่ได้', v_bad_teams
      USING ERRCODE = 'TM004', DETAIL = v_bad_teams;
  END IF;

  -- ---------- M49 / DECISIONS 2.142 + 2.144: ตรวจรูปแบบที่อยู่ / ผู้ติดต่อ / เบอร์ (เฉพาะเปิดงานใหม่) ----------
  --   โหมดแก้ (p_contract_id มีค่า) ไม่สนใจ 3 ช่องนี้เลย · ตรวจครบก่อนเขียนอะไรทั้งสิ้น
  --   LEGACY BYPASS: p_phones เป็น SQL NULL (FE เดิมที่ยังไม่ส่งพารามิเตอร์นี้) → ข้ามกติกา M49 ทั้งหมด
  --   (ไม่ตรวจ ไม่เขียน ไม่ประทับ — ทำงานเหมือนก่อน M49 · ยังคืน missing_*) — ลบออกใน migration ถัดไปหลัง FE ใหม่ขึ้นแล้ว
  IF v_m49 THEN
    v_address := nullif(btrim(p_address), '');
    IF char_length(v_address) > 300 THEN
      RAISE EXCEPTION 'ที่อยู่ยาวเกิน 300 ตัวอักษร' USING ERRCODE = 'CC002';
    END IF;
    v_contact := nullif(btrim(p_contact_name), '');
    IF char_length(v_contact) > 80 THEN
      RAISE EXCEPTION 'ชื่อผู้ติดต่อยาวเกิน 80 ตัวอักษร' USING ERRCODE = 'CC002';
    END IF;
    IF p_phones IS NOT NULL AND jsonb_typeof(p_phones) NOT IN ('array', 'null') THEN
      RAISE EXCEPTION 'p_phones must be a json array' USING ERRCODE = '22023';
    END IF;
    IF coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(p_phones) = 'array' THEN p_phones END), 0) > 10 THEN
      RAISE EXCEPTION 'เบอร์โทรได้ไม่เกิน 10 เบอร์' USING ERRCODE = 'CC002';
    END IF;
    FOR v_item IN SELECT e.value FROM jsonb_array_elements(
                    CASE WHEN jsonb_typeof(p_phones) = 'array' THEN p_phones ELSE '[]'::jsonb END) e LOOP
      IF jsonb_typeof(v_item) <> 'object' THEN
        RAISE EXCEPTION 'p_phones items must be objects' USING ERRCODE = '22023';
      END IF;
      v_phone := btrim(v_item ->> 'phone');
      v_label := nullif(btrim(v_item ->> 'label'), '');
      IF v_phone IS NULL OR v_phone !~ '^[0-9+() ,/.-]{8,40}$' OR v_phone !~ '[0-9]' THEN
        RAISE EXCEPTION 'เบอร์โทรไม่ถูกต้อง — ใช้ตัวเลข เว้นวรรค - + ( ) ได้ อย่างน้อย 8 ตัว' USING ERRCODE = 'CC002';
      END IF;
      IF char_length(v_label) > 40 THEN
        RAISE EXCEPTION 'ชื่อ/หน้าที่ของเบอร์ยาวเกิน 40 ตัวอักษร' USING ERRCODE = 'CC002';
      END IF;
      v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
      IF v_digits = ANY (v_phone_digits) THEN
        RAISE EXCEPTION 'มีเบอร์ซ้ำกันในรายการ' USING ERRCODE = 'CC003';
      END IF;
      v_phone_digits := v_phone_digits || v_digits;
      v_phone_list   := v_phone_list || jsonb_build_array(jsonb_build_object('phone', v_phone, 'label', v_label));
    END LOOP;
  END IF;

  -- ---------- ลูกค้า ----------
  IF p_customer_id IS NOT NULL OR p_contract_id IS NOT NULL THEN
    -- เลือกรายเดิม (หรือคงรายเดิมของสัญญาที่แก้)
    v_customer_id := coalesce(p_customer_id, v_old_customer);
    SELECT cu.customer_type INTO v_customer_type
      FROM customers cu WHERE cu.id = v_customer_id AND cu.branch_id = p_branch_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'customer is not in this branch' USING ERRCODE = 'AG002';
    END IF;
    v_reused := true;

    -- ---------- M49: ลูกค้าเดิม + เปิดงานใหม่ → ข้อมูลติดต่อตามโหมด app_settings (legacy bypass ข้าม) ----------
    IF v_m49 THEN
      PERFORM 1 FROM customers cu WHERE cu.id = v_customer_id FOR UPDATE;   -- กันบันทึกพร้อมกัน
      v_mode := existing_customer_contact_mode();
      IF v_mode = 'readonly' THEN
        IF v_address IS NOT NULL OR v_contact IS NOT NULL OR jsonb_array_length(v_phone_list) > 0 THEN
          RAISE EXCEPTION 'ลูกค้าเดิม: แก้ข้อมูลติดต่อที่หน้ารายละเอียดลูกค้า' USING ERRCODE = '22023';
        END IF;
      ELSE
        -- fill_blank: เติมเฉพาะช่องที่ว่าง · ที่อยู่ต่างจากเดิม = ปฏิเสธ · เบอร์ใหม่เพิ่มต่อท้าย (ซ้ำ = ข้าม)
        SELECT nullif(btrim(cu.address), ''), nullif(btrim(cu.contact_name), '')
          INTO v_cur_address, v_cur_contact
          FROM customers cu WHERE cu.id = v_customer_id;
        IF v_address IS NOT NULL AND v_cur_address IS NOT NULL AND v_cur_address <> v_address THEN
          RAISE EXCEPTION 'ที่อยู่ลูกค้ามีอยู่แล้ว แก้ได้ที่หน้ารายละเอียดลูกค้า' USING ERRCODE = '22023';
        END IF;
        v_set_address := v_address IS NOT NULL AND v_cur_address IS NULL;
        v_set_contact := v_contact IS NOT NULL AND v_cur_contact IS NULL;

        SELECT coalesce(max(cp.sort_order), 0) INTO v_sort
          FROM customer_phones cp WHERE cp.customer_id = v_customer_id;
        FOR v_item IN SELECT e.value FROM jsonb_array_elements(v_phone_list) e LOOP
          v_phone := v_item ->> 'phone';
          CONTINUE WHEN EXISTS (
            SELECT 1 FROM customer_phones cp
             WHERE cp.customer_id = v_customer_id
               AND regexp_replace(cp.phone, '[^0-9]', '', 'g') = regexp_replace(v_phone, '[^0-9]', '', 'g'));
          BEGIN
            INSERT INTO customer_phones (customer_id, phone, label, sort_order)
            VALUES (v_customer_id, v_phone, v_item ->> 'label', v_sort + 1);
            v_sort := v_sort + 1;
            v_wrote_phone := true;
          EXCEPTION WHEN unique_violation THEN
            NULL;   -- เพิ่มพร้อมกันจากทางเขียนตรง (host/admin REST) → ถือว่ามีแล้ว ข้ามเงียบ
          END;
        END LOOP;

        -- ประทับ "แก้ล่าสุด โดย" เฉพาะเมื่อเขียนจริง (GUC → customers_contact_meta_guard)
        IF v_set_address OR v_set_contact OR v_wrote_phone THEN
          PERFORM set_config('aga.contact_stamp', v_customer_id::text, true);
          UPDATE customers cu SET
            address      = CASE WHEN v_set_address THEN v_address ELSE cu.address END,
            contact_name = CASE WHEN v_set_contact THEN v_contact ELSE cu.contact_name END,
            updated_at   = now()
          WHERE cu.id = v_customer_id;
          PERFORM set_config('aga.contact_stamp', '', true);
        END IF;
      END IF;

      -- บังคับ (ไม่ใช่แค่เตือน): ลูกค้าเดิมที่ยังขาดที่อยู่/เบอร์ → CC005 (ย้อนทั้ง transaction)
      IF require_contact_on_existing() THEN
        v_missing := '[]'::jsonb;
        IF NOT EXISTS (SELECT 1 FROM customers cu
                        WHERE cu.id = v_customer_id AND nullif(btrim(cu.address), '') IS NOT NULL) THEN
          v_missing := v_missing || jsonb_build_array('address');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM customer_phones cp WHERE cp.customer_id = v_customer_id) THEN
          v_missing := v_missing || jsonb_build_array('phone');
        END IF;
        IF jsonb_array_length(v_missing) > 0 THEN
          RAISE EXCEPTION 'ลูกค้าต้องมีที่อยู่และเบอร์โทรอย่างน้อย 1 เบอร์ก่อนเปิดงานใหม่'
            USING ERRCODE = 'CC005', DETAIL = jsonb_build_object('missing', v_missing)::text;
        END IF;
      END IF;
    END IF;
  ELSE
    v_key := customer_name_key(p_customer_name);
    IF v_key = '' THEN
      RAISE EXCEPTION 'customer name is required' USING ERRCODE = '23514';
    END IF;

    -- กันกดพร้อมกัน: ชื่อ+สาขาเดียวกันเข้าทีละรายการ (ปลดเองเมื่อจบ transaction)
    PERFORM pg_advisory_xact_lock(
      hashtextextended('public.customers:' || p_branch_id::text || ':' || v_key, 0));

    IF NOT p_confirm_new_customer THEN
      SELECT jsonb_agg(jsonb_build_object(
               'customer_id', cu.id,
               'name', cu.name,
               'customer_type', cu.customer_type,
               'latest_contract_no', (SELECT c.contract_no FROM contracts c
                                       WHERE c.customer_id = cu.id
                                       ORDER BY c.start_date DESC LIMIT 1))
             ORDER BY cu.created_at)
        INTO v_matches
        FROM customers cu
       WHERE cu.branch_id = p_branch_id AND cu.name_key = v_key;
      IF v_matches IS NOT NULL THEN
        RAISE EXCEPTION 'a customer with this name already exists in this branch'
          USING ERRCODE = 'AG001', DETAIL = v_matches::text;
      END IF;
    END IF;

    -- ---------- M49: ลูกค้าใหม่ต้องมีที่อยู่ + เบอร์อย่างน้อย 1 (หลังด่าน AG001 · ก่อน INSERT ใดๆ) ----------
    --   legacy bypass (p_phones SQL NULL): ไม่ตรวจ · v_address / v_contact / v_phone_list ว่าง → INSERT แบบเดิม ไม่ประทับ
    IF v_m49 THEN
      v_missing := '[]'::jsonb;
      IF v_address IS NULL THEN
        v_missing := v_missing || jsonb_build_array('address');
      END IF;
      IF jsonb_array_length(v_phone_list) = 0 THEN
        v_missing := v_missing || jsonb_build_array('phone');
      END IF;
      IF jsonb_array_length(v_missing) > 0 THEN
        RAISE EXCEPTION 'ลูกค้าใหม่ต้องมีที่อยู่และเบอร์โทรอย่างน้อย 1 เบอร์'
          USING ERRCODE = 'CC005', DETAIL = jsonb_build_object('missing', v_missing)::text;
      END IF;
    END IF;

    -- M49: สร้าง id เอง + GUC aga.contact_stamp → meta_guard ประทับ contact_updated_* ตอน INSERT (ไม่ใช่ legacy)
    v_customer_id := gen_random_uuid();
    IF v_m49 THEN
      PERFORM set_config('aga.contact_stamp', v_customer_id::text, true);
    END IF;
    INSERT INTO customers (id, branch_id, name, customer_type, address, contact_name)
    VALUES (v_customer_id, p_branch_id, btrim(p_customer_name), nullif(btrim(p_customer_type), ''),
            v_address, v_contact)
    RETURNING id INTO v_customer_id;
    PERFORM set_config('aga.contact_stamp', '', true);

    INSERT INTO customer_phones (customer_id, phone, label, sort_order)
    SELECT v_customer_id, e.value ->> 'phone', e.value ->> 'label', e.ord::integer
      FROM jsonb_array_elements(v_phone_list) WITH ORDINALITY AS e(value, ord);
  END IF;

  -- ---------- สัญญา ----------
  IF p_contract_id IS NULL THEN
    -- M26: สร้าง id เอง แล้วเปิดด่าน contracts_renewed_rpc_only เฉพาะแถวนี้ (is_local · ล้างทันทีหลัง INSERT)
    v_contract_id := gen_random_uuid();
    PERFORM set_config('aga.job_opening', v_contract_id::text, true);
    INSERT INTO contracts (
      id, customer_id, contract_no, start_date, end_date, term_months, value_total, sale_type,
      sale_name, am_name, is_urgent, renewed_from_contract_id, mail_received_date,
      first_service_date, first_service_time, note, renew_unlinked_reason)
    VALUES (
      v_contract_id, v_customer_id, p_contract_no, p_start_date, p_end_date, v_term_months, p_value_total,
      p_sale_type, nullif(btrim(p_sale_name), ''), nullif(btrim(p_am_name), ''),
      coalesce(p_is_urgent, false), p_renewed_from_contract_id, p_mail_received_date,
      p_first_service_date, p_first_service_time, nullif(btrim(p_note), ''), v_reason)
    RETURNING id INTO v_contract_id;
    PERFORM set_config('aga.job_opening', '', true);
  ELSE
    UPDATE contracts c SET
      customer_id              = v_customer_id,
      contract_no              = p_contract_no,
      start_date               = p_start_date,
      end_date                 = p_end_date,
      term_months              = v_term_months,             -- M30
      value_total              = p_value_total,
      sale_type                = p_sale_type,
      sale_name                = nullif(btrim(p_sale_name), ''),
      am_name                  = nullif(btrim(p_am_name), ''),
      is_urgent                = coalesce(p_is_urgent, false),
      renewed_from_contract_id = p_renewed_from_contract_id,
      mail_received_date       = p_mail_received_date,
      first_service_date       = p_first_service_date,
      first_service_time       = p_first_service_time,
      note                     = nullif(btrim(p_note), ''),
      renew_unlinked_reason    = v_reason
    WHERE c.id = p_contract_id
      AND date_trunc('milliseconds', c.updated_at) = date_trunc('milliseconds', p_expected_updated_at)
          -- มีคนแก้ระหว่างอ่านกับเขียน = 0 แถว
    RETURNING c.id INTO v_contract_id;
    -- 0 แถว: มีคนแก้ไปก่อน (AG008) หรือ RLS ไม่ให้แก้ (ไม่ error แค่ 0 แถว → แปลงเป็น 42501)
    IF v_contract_id IS NULL THEN
      IF (SELECT date_trunc('milliseconds', c.updated_at) FROM contracts c WHERE c.id = p_contract_id)
         IS DISTINCT FROM date_trunc('milliseconds', p_expected_updated_at) THEN
        RAISE EXCEPTION 'this contract was changed by someone else' USING ERRCODE = 'AG008';
      END IF;
      RAISE EXCEPTION 'not allowed to update this contract' USING ERRCODE = '42501';
    END IF;

    -- ทีมที่ไม่อยู่ในรายการใหม่ → ลบ
    DELETE FROM contract_teams ct
     WHERE ct.contract_id = v_contract_id AND NOT (ct.team_id = ANY (v_team_ids));
  END IF;

  -- ---------- M48: เพิ่มชื่อผู้ขายเข้าทะเบียน sellers อัตโนมัติ (มีแล้ว / ว่าง / ยาวเกิน = ข้าม) ----------
  IF nullif(btrim(p_sale_name), '') IS NOT NULL THEN
    PERFORM public.sellers_ensure(btrim(p_sale_name), 'Sale', p_branch_id);
  END IF;
  IF nullif(btrim(p_am_name), '') IS NOT NULL THEN
    PERFORM public.sellers_ensure(btrim(p_am_name), 'AM', p_branch_id);
  END IF;

  -- ---------- ทีม (เพิ่มเฉพาะที่ยังไม่มี) ----------
  INSERT INTO contract_teams (contract_id, team_id)
  SELECT v_contract_id, t FROM unnest(v_added) t             -- M26/33: เฉพาะทีมที่เพิ่ม (trigger team_links_guard ตรวจซ้ำ)
  ON CONFLICT DO NOTHING;

  -- ---------- เปลี่ยนไปใช้ลูกค้ารายอื่น: ลูกค้าเดิมที่ไม่เหลือสัญญาลบทิ้ง (ไม่ปล่อย PII ค้าง) ----------
  IF v_old_customer IS NOT NULL AND v_old_customer <> v_customer_id
     AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.customer_id = v_old_customer) THEN
    DELETE FROM customers cu WHERE cu.id = v_old_customer;
  END IF;

  RETURN QUERY SELECT v_contract_id, v_customer_id, v_reused,
                      CASE WHEN v_reused THEN v_customer_type END,
                      (SELECT c.updated_at FROM contracts c WHERE c.id = v_contract_id),
                      -- M49: สถานะข้อมูลติดต่อของลูกค้าหลังบันทึก (ใช้เตือนบนหน้าจอ)
                      NOT EXISTS (SELECT 1 FROM customers cu
                                   WHERE cu.id = v_customer_id AND nullif(btrim(cu.address), '') IS NOT NULL),
                      NOT EXISTS (SELECT 1 FROM customer_phones cp WHERE cp.customer_id = v_customer_id);
END;
$$;

REVOKE ALL ON FUNCTION public.save_job_opening(
  uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer,
  text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_job_opening(
  uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer,
  text, text, jsonb) TO authenticated;

-- =====================================================================
-- 4. save_customer_contact — เนื้อเดิม 20261115150000 ทุกบรรทัด + key `address` (ป้าย "M49")
-- =====================================================================
CREATE OR REPLACE FUNCTION public.save_customer_contact(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role        public.user_role := public.current_app_role();
  v_customer_id uuid;
  v_branch      uuid;
  v_cross       boolean;
  v_confirm     boolean;
  v_contact     text;
  v_note        text;
  v_address     text;                                       -- M49
  v_cur_address text;                                       -- M49
  v_item        jsonb;
  v_phone_id    uuid;
  v_phone       text;
  v_label       text;
  v_sort        integer;
  v_owner       uuid;
  v_before      integer;
  v_after       integer;
  v_added       uuid[] := '{}';
  v_teams       jsonb;
BEGIN
  -- ---- รูปแบบ payload ----
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
    RAISE EXCEPTION 'payload must be a json object' USING ERRCODE = '22023';
  END IF;
  IF (p ? 'phones_upsert') AND jsonb_typeof(p -> 'phones_upsert') <> 'array' THEN
    RAISE EXCEPTION 'phones_upsert must be an array' USING ERRCODE = '22023';
  END IF;
  IF (p ? 'phones_delete') AND jsonb_typeof(p -> 'phones_delete') <> 'array' THEN
    RAISE EXCEPTION 'phones_delete must be an array' USING ERRCODE = '22023';
  END IF;
  IF coalesce(jsonb_array_length(p -> 'phones_upsert'), 0) + coalesce(jsonb_array_length(p -> 'phones_delete'), 0) > 50 THEN
    RAISE EXCEPTION 'too many items in one save' USING ERRCODE = '22023';
  END IF;
  -- ไม่มีอะไรให้บันทึก → ปฏิเสธ (กันประทับ "แก้ไขล่าสุด/ข้ามทีม" ทั้งที่ข้อมูลไม่เปลี่ยน — ผลตรวจ Opus ข้อ 1)
  IF NOT (p ? 'contact_name' OR p ? 'note' OR p ? 'address'                  -- M49: address
          OR coalesce(jsonb_array_length(p -> 'phones_upsert'), 0) > 0
          OR coalesce(jsonb_array_length(p -> 'phones_delete'), 0) > 0) THEN
    RAISE EXCEPTION 'nothing to save' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_customer_id := (p ->> 'customer_id')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'customer_id is not a valid id' USING ERRCODE = '22023';
  END;
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'customer_id is required' USING ERRCODE = '22023';
  END IF;
  IF (p ? 'confirm_cross_team') AND jsonb_typeof(p -> 'confirm_cross_team') NOT IN ('boolean', 'null') THEN
    RAISE EXCEPTION 'confirm_cross_team must be true or false' USING ERRCODE = '22023';
  END IF;
  v_confirm := coalesce((p ->> 'confirm_cross_team')::boolean, false);

  -- ---- สิทธิ์ ----
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin', 'recorder') THEN
    RAISE EXCEPTION 'ไม่มีสิทธิ์แก้ข้อมูลติดต่อลูกค้า' USING ERRCODE = '42501';
  END IF;

  SELECT cu.branch_id, nullif(btrim(cu.address), '')                        -- M49: ที่อยู่ปัจจุบัน
    INTO v_branch, v_cur_address
    FROM public.customers cu WHERE cu.id = v_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบลูกค้า' USING ERRCODE = 'AG004';
  END IF;
  IF v_role <> 'host' AND NOT public.branch_in_scope(v_branch) THEN
    RAISE EXCEPTION 'ไม่มีสิทธิ์แก้ข้อมูลลูกค้าสาขานี้' USING ERRCODE = '42501';
  END IF;

  -- ---- ข้ามทีม (เฉพาะ recorder) ----
  v_cross := public.customer_contact_is_cross_team(v_customer_id);
  IF v_cross AND NOT v_confirm THEN
    SELECT coalesce(jsonb_agg(t.code ORDER BY t.code), '[]'::jsonb) INTO v_teams
      FROM public.teams t
     WHERE t.id = ANY (public.customer_team_ids(v_customer_id));
    RAISE EXCEPTION 'ลูกค้ารายนี้เป็นของทีมอื่น — ยืนยันก่อนแก้ข้อมูลติดต่อ'
      USING ERRCODE = 'CC001', DETAIL = jsonb_build_object('team_codes', v_teams)::text;
  END IF;

  -- ---- ผู้ติดต่อ / หมายเหตุ ----
  IF p ? 'contact_name' THEN
    v_contact := btrim(p ->> 'contact_name');
    IF v_contact IS NULL OR v_contact = '' THEN
      RAISE EXCEPTION 'กรุณากรอกชื่อผู้ติดต่อ' USING ERRCODE = 'CC002';
    END IF;
    IF char_length(v_contact) > 80 THEN
      RAISE EXCEPTION 'ชื่อผู้ติดต่อยาวเกิน 80 ตัวอักษร' USING ERRCODE = 'CC002';
    END IF;
  END IF;
  IF p ? 'note' THEN
    v_note := nullif(btrim(p ->> 'note'), '');
    IF char_length(v_note) > 300 THEN
      RAISE EXCEPTION 'หมายเหตุยาวเกิน 300 ตัวอักษร' USING ERRCODE = 'CC002';
    END IF;
  END IF;
  -- M49: ที่อยู่ — ล้างที่อยู่ที่มีอยู่ไม่ได้ (CC007) · '' ขณะว่างอยู่แล้ว = ไม่ทำอะไร
  IF p ? 'address' THEN
    v_address := nullif(btrim(p ->> 'address'), '');
    IF char_length(v_address) > 300 THEN
      RAISE EXCEPTION 'ที่อยู่ยาวเกิน 300 ตัวอักษร' USING ERRCODE = 'CC002';
    END IF;
    IF v_address IS NULL AND v_cur_address IS NOT NULL THEN
      RAISE EXCEPTION 'ลบที่อยู่ไม่ได้ (แก้เป็นที่อยู่ใหม่แทน)' USING ERRCODE = 'CC007';
    END IF;
  END IF;

  UPDATE public.customers cu SET
    contact_name       = CASE WHEN p ? 'contact_name' THEN v_contact ELSE cu.contact_name END,
    note               = CASE WHEN p ? 'note' THEN v_note ELSE cu.note END,
    address            = CASE WHEN v_address IS NOT NULL THEN v_address ELSE cu.address END,   -- M49
    contact_updated_at = clock_timestamp(),
    contact_updated_by = auth.uid(),
    contact_cross_team = v_cross,
    updated_at         = now()
  WHERE cu.id = v_customer_id;

  SELECT count(*) INTO v_before FROM public.customer_phones WHERE customer_id = v_customer_id;

  -- ---- ลบเบอร์ ----
  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'phones_delete', '[]'::jsonb)) LOOP
    BEGIN
      v_phone_id := (v_item #>> '{}')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'phones_delete has an invalid id' USING ERRCODE = '22023';
    END;
    DELETE FROM public.customer_phones WHERE id = v_phone_id AND customer_id = v_customer_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ไม่พบเบอร์โทรนี้ของลูกค้ารายนี้' USING ERRCODE = 'AG004';
    END IF;
  END LOOP;

  -- ---- เพิ่ม / แก้เบอร์ ----
  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'phones_upsert', '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'phones_upsert items must be objects' USING ERRCODE = '22023';
    END IF;
    v_phone := btrim(v_item ->> 'phone');
    v_label := nullif(btrim(v_item ->> 'label'), '');
    IF v_phone IS NULL OR v_phone !~ '^[0-9+() ,/.-]{8,40}$' OR v_phone !~ '[0-9]' THEN
      RAISE EXCEPTION 'เบอร์โทรไม่ถูกต้อง — ใช้ตัวเลข เว้นวรรค - + ( ) ได้ อย่างน้อย 8 ตัว' USING ERRCODE = 'CC002';
    END IF;
    IF char_length(v_label) > 40 THEN
      RAISE EXCEPTION 'ชื่อ/หน้าที่ของเบอร์ยาวเกิน 40 ตัวอักษร' USING ERRCODE = 'CC002';
    END IF;
    BEGIN
      v_phone_id := (v_item ->> 'id')::uuid;
      v_sort     := (v_item ->> 'sort_order')::integer;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'phones_upsert has an invalid id or sort_order' USING ERRCODE = '22023';
    END;

    -- เบอร์ซ้ำ (เทียบตัวเลข) กับเบอร์อื่นของลูกค้านี้
    IF EXISTS (SELECT 1 FROM public.customer_phones cp
                WHERE cp.customer_id = v_customer_id
                  AND cp.id IS DISTINCT FROM v_phone_id
                  AND regexp_replace(cp.phone, '[^0-9]', '', 'g') = regexp_replace(v_phone, '[^0-9]', '', 'g')) THEN
      RAISE EXCEPTION 'มีเบอร์นี้อยู่แล้ว' USING ERRCODE = 'CC003';
    END IF;

    IF v_phone_id IS NULL THEN
      IF v_sort IS NULL THEN
        SELECT coalesce(max(sort_order), 0) + 1 INTO v_sort
          FROM public.customer_phones WHERE customer_id = v_customer_id;
      END IF;
      BEGIN
        INSERT INTO public.customer_phones (customer_id, phone, label, sort_order)
        VALUES (v_customer_id, v_phone, v_label, v_sort)
        RETURNING id INTO v_phone_id;
      EXCEPTION WHEN unique_violation THEN   -- เพิ่มพร้อมกันจากทางเขียนตรง (admin/host) → ข้อความเดียวกัน
        RAISE EXCEPTION 'มีเบอร์นี้อยู่แล้ว' USING ERRCODE = 'CC003';
      END;
      v_added := v_added || v_phone_id;
    ELSE
      SELECT cp.customer_id INTO v_owner FROM public.customer_phones cp WHERE cp.id = v_phone_id;
      IF v_owner IS NULL OR v_owner <> v_customer_id THEN
        RAISE EXCEPTION 'ไม่พบเบอร์โทรนี้ของลูกค้ารายนี้' USING ERRCODE = 'AG004';
      END IF;
      BEGIN
        UPDATE public.customer_phones cp SET
          phone      = v_phone,
          label      = v_label,
          sort_order = coalesce(v_sort, cp.sort_order)
        WHERE cp.id = v_phone_id;
      EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'มีเบอร์นี้อยู่แล้ว' USING ERRCODE = 'CC003';
      END;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_after FROM public.customer_phones WHERE customer_id = v_customer_id;
  IF v_before > 0 AND v_after = 0 THEN
    RAISE EXCEPTION 'ลบเบอร์สุดท้ายไม่ได้ — ลูกค้าต้องมีเบอร์โทรอย่างน้อย 1 เบอร์' USING ERRCODE = 'CC004';
  END IF;

  RETURN jsonb_build_object(
    'customer_id', v_customer_id,
    'cross_team', v_cross,
    'added_phone_ids', to_jsonb(v_added));
END;
$$;
REVOKE ALL ON FUNCTION public.save_customer_contact(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_customer_contact(jsonb) TO authenticated;
