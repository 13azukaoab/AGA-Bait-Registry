-- M48: ทะเบียนผู้ขาย (sellers) — รายชื่อ AM / Sale กลาง (DECISIONS 2.143 · 1 ธ.ค. 2026)
--
-- Logic summary (สำหรับทีม):
--   1. ตาราง `public.sellers` (id · name · position 'AM'|'Sale' · branch_id NULL ได้ · is_active · source 'import'|'app'
--      · created_at · created_by) — เป็นรายชื่ออ้างอิงอย่างเดียว · **ไม่ผูกกับ contracts** (ไม่มี contracts.seller_id ·
--      contracts.sale_name / am_name ยังเป็นข้อความเหมือนเดิมทุกอย่าง)
--
--   2. กฎทำชื่อให้เป็นมาตรฐาน (normalize) — function เดียว `public.seller_name_normalize(text)` ใช้ทั้ง trigger, helper, CHECK
--      (ทีม DATA ทำตามนี้ให้ตรงทุกตัวอักษร หรือเรียก RPC `seller_name_normalize` เอง):
--        ชุดช่องว่าง = ชุดเดียวกับ JavaScript `\s` ทุกตัว (FE ใช้ .trim() + /\s+/g → ' ' ได้ผลเท่ากัน):
--          tab U+0009 · LF U+000A · VT U+000B · FF U+000C · CR U+000D · space U+0020 · NBSP U+00A0 · U+1680 ·
--          U+2000–U+200A · LS U+2028 · PS U+2029 · U+202F · U+205F · U+3000 · BOM U+FEFF
--          (U+200B zero-width space ไม่อยู่ในชุด — JS \s ก็ไม่นับ — คงไว้ตามที่พิมพ์)
--        a) ช่องว่างในชุดที่ติดกันกี่ตัวก็ตาม → space 1 ตัว
--           regex (Postgres ARE): [\t\n\v\f\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+ → ' '
--        b) ตัด space 1 ตัวที่หัว/ท้าย (ทำหลังข้อ a จึงเท่ากับตัดทุกตัวในชุด) — regex ^ | $ → ''
--           (ไม่ใช้ btrim() เพราะตัดได้แค่ space ASCII)
--      ชื่อที่เก็บ = ตามที่พิมพ์ (ตัดหัวท้าย + ยุบช่องว่าง) **ไม่แปลงเป็นตัวเล็ก**
--      key กันซ้ำ = lower(ชื่อที่ normalize แล้ว) (ชื่อไทยไม่มีตัวพิมพ์ ผลเท่าเดิม)
--      ตัวอย่าง JS ที่ให้ผลเท่ากัน: name.trim().replace(/\s+/g, ' ') · key = ผลลัพธ์.toLowerCase()
--      หรือเรียก RPC `seller_name_normalize` (authenticated / service_role)
--
--   3. trigger `sellers_before_write` (BEFORE INSERT/UPDATE):
--      * name := seller_name_normalize(name) · ว่าง หรือ > 80 ตัวอักษร → SL001
--      * created_by := auth.uid() เมื่อไม่ได้ส่งมา (INSERT)
--      * UPDATE ที่เปลี่ยน created_by หรือ source โดยผู้ใช้ล็อกอิน → SL003 (service_role แก้ได้ — ใช้แก้ข้อมูล)
--      * กันซ้ำ (ชื่อเดียวกัน + สาขาเดียวกัน · branch NULL นับเป็นกลุ่มเดียวกัน) → SL002 ข้อความไทย
--        **ตรวจเฉพาะเมื่อมีผู้ใช้ล็อกอิน (auth.uid() IS NOT NULL)** — service_role / งานนำเข้า ข้ามการตรวจนี้
--        เพื่อให้ `INSERT ... ON CONFLICT DO NOTHING` ทำงานได้ (BEFORE trigger รันก่อนเช็ก conflict ถ้า raise จะข้ามไม่ได้)
--      * ด่านสำรอง: CHECK ชื่อต้องเป็นรูป normalize แล้ว + ยาว 1–80 (23514) · UNIQUE index (23505)
--   4. UNIQUE INDEX `sellers_name_branch_key` ON (lower(name), coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid))
--      ชื่อเดียวกันต่างสาขา = ได้ · ชื่อเดียวกันไม่มีสาขา 2 แถว = ไม่ได้
--   5. สิทธิ์: RLS เปิด · อ่าน = host + admin · เขียนตรง (INSERT/UPDATE/DELETE) = host เท่านั้น
--      recorder / viewer อ่านได้ 0 แถว เขียนไม่ได้ · anon ถูกปฏิเสธที่ชั้นสิทธิ์ (42501) · service_role ทำได้ทุกอย่าง
--   6. audit: trigger `audit_sellers` ใช้ `audit_trigger()` เดิม (ไม่แทนที่) · ตาราง sellers ไม่มี case ใน audit_trigger
--      → audit_log.branch_id = NULL · row_id = sellers.id · อ่าน audit_log ได้เฉพาะ host (policy เดิม)
--   7. เพิ่มผู้ขายอัตโนมัติตอนบันทึกงาน: `save_job_opening` (signature เดิม · SECURITY INVOKER เดิม · เนื้อเดิม 20261115230000
--      ทุกบรรทัด) เพิ่มแค่บล็อกติดป้าย "M48" หลังบันทึกสัญญาสำเร็จ → เรียก `sellers_ensure(ชื่อ, 'Sale'|'AM', สาขา)`
--      เฉพาะชื่อที่ไม่ว่าง
--      `sellers_ensure` (SECURITY DEFINER): normalize → ว่าง/ยาวเกิน 80 = ข้ามเงียบ (ไม่ทำให้งานบันทึกไม่ได้) →
--      มีชื่อนี้อยู่แล้ว (ทุกสาขา ทั้ง active / ไม่ active · เทียบ lower) = ไม่ทำอะไร → ไม่มี = INSERT source 'app'
--      ชนกันพร้อมกัน (23505 / SL002) = ข้ามเงียบ
--      สิทธิ์: save_job_opening เป็น INVOKER → ผู้เรียกต้องมีสิทธิ์ EXECUTE helper เอง จึง GRANT ให้ authenticated
--      แต่ helper ตรวจ current_app_role() IN ('host','admin') ไม่ใช่ → 42501 · anon / PUBLIC ไม่มีสิทธิ์
--      (ผลข้างเคียง: admin เรียก RPC sellers_ensure ตรงได้ — เพิ่มได้เฉพาะชื่อที่ยังไม่มี · source 'app')
--   8. นำเข้าข้อมูล (ทีม DATA · service_role): INSERT ตรง source = 'import'
--      * SQL: ON CONFLICT (lower(name), coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO NOTHING
--        หรือ ON CONFLICT DO NOTHING (ไม่ระบุ target) ใช้ได้ทั้ง 2 แบบ (มีเทส)
--        ⚠ index เทียบ lower(name) ของชื่อที่ normalize แล้ว — ส่งชื่อดิบมาได้ trigger normalize ให้ก่อนเช็ก conflict
--      * PostgREST (on_conflict ระบุ expression ไม่ได้): อ่านของเดิม → normalize → insert เฉพาะที่ไม่มี ·
--        ได้ 23505 = ซ้ำ ข้ามได้ (service_role ไม่เจอ SL002 เพราะข้ามการตรวจซ้ำในข้อ 3)
--
-- error codes: SL001 ชื่อว่าง/ยาวเกิน 80 · SL002 ชื่อซ้ำในสาขาเดียวกัน (ผู้ใช้ล็อกอิน) · SL003 แก้ created_by/source (ผู้ใช้ล็อกอิน) · 23505 ซ้ำ (service_role / ชนกันพร้อมกัน)
--              · 23514 position/source ผิด หรือ CHECK ชื่อ · 42501 ไม่มีสิทธิ์

-- =====================================================================
-- 1. normalize function
-- =====================================================================
CREATE FUNCTION public.seller_name_normalize(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  -- ชุดช่องว่าง = JavaScript \s · ยุบก่อน แล้วตัด space ตัวเดียวที่หัว/ท้าย
  SELECT regexp_replace(
           regexp_replace(p_name, '[\t\n\v\f\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+', ' ', 'g'),
           '^ | $', '', 'g');
$$;
REVOKE ALL ON FUNCTION public.seller_name_normalize(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_name_normalize(text) TO authenticated, service_role;

-- =====================================================================
-- 2. ตาราง sellers
-- =====================================================================
CREATE TABLE public.sellers (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL,
  position    text        NOT NULL CHECK (position IN ('AM', 'Sale')),
  branch_id   uuid        NULL REFERENCES public.branches (id),
  is_active   boolean     NOT NULL DEFAULT true,
  source      text        NOT NULL CHECK (source IN ('import', 'app')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid        NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  CONSTRAINT sellers_name_normalized_check
    CHECK (name = public.seller_name_normalize(name) AND char_length(name) BETWEEN 1 AND 80)
);

COMMENT ON TABLE public.sellers IS
  'ทะเบียนผู้ขาย AM / Sale (M48) — อ้างอิงอย่างเดียว ไม่ผูก contracts · ชื่อ normalize ด้วย seller_name_normalize()';

CREATE UNIQUE INDEX sellers_name_branch_key ON public.sellers
  (lower(name), coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- =====================================================================
-- 3. trigger ก่อนเขียน: normalize · SL001 · created_by · SL002
-- =====================================================================
CREATE FUNCTION public.sellers_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER   -- ตรวจซ้ำต้องเห็นทุกแถว (ไม่ขึ้นกับ RLS ของผู้เขียน)
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.name := public.seller_name_normalize(NEW.name);
  IF NEW.name IS NULL OR NEW.name = '' THEN
    RAISE EXCEPTION 'กรุณากรอกชื่อผู้ขาย' USING ERRCODE = 'SL001';
  END IF;
  IF char_length(NEW.name) > 80 THEN
    RAISE EXCEPTION 'ชื่อผู้ขายยาวเกิน 80 ตัวอักษร' USING ERRCODE = 'SL001', DETAIL = char_length(NEW.name)::text;
  END IF;

  IF TG_OP = 'INSERT' AND NEW.created_by IS NULL THEN
    NEW.created_by := auth.uid();
  END IF;

  -- ผู้สร้าง / ที่มา แก้ไม่ได้สำหรับผู้ใช้ล็อกอิน (host ผ่าน REST) · service_role แก้ได้ (แก้ข้อมูลโดยผู้ดูแล)
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL
     AND (NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.source IS DISTINCT FROM OLD.source) THEN
    RAISE EXCEPTION 'แก้ผู้สร้าง/ที่มาของรายชื่อไม่ได้' USING ERRCODE = 'SL003';
  END IF;

  -- กันซ้ำแบบอ่านง่ายสำหรับผู้ใช้ล็อกอิน · service_role / นำเข้า ใช้ unique index (23505 / ON CONFLICT)
  IF auth.uid() IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.sellers s
        WHERE lower(s.name) = lower(NEW.name)
          AND s.branch_id IS NOT DISTINCT FROM NEW.branch_id
          AND (TG_OP = 'INSERT' OR s.id <> NEW.id)) THEN
    RAISE EXCEPTION 'มีผู้ขายชื่อ "%" ในสาขานี้แล้ว', NEW.name USING ERRCODE = 'SL002', DETAIL = NEW.name;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sellers_before_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER sellers_before_write
  BEFORE INSERT OR UPDATE ON public.sellers
  FOR EACH ROW EXECUTE FUNCTION public.sellers_before_write();

-- =====================================================================
-- 4. สิทธิ์ + RLS
-- =====================================================================
REVOKE ALL ON public.sellers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sellers TO authenticated;
GRANT ALL ON public.sellers TO service_role;

ALTER TABLE public.sellers ENABLE ROW LEVEL SECURITY;

CREATE POLICY sellers_select ON public.sellers FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('host', 'admin'));
CREATE POLICY sellers_host_insert ON public.sellers FOR INSERT TO authenticated
  WITH CHECK (public.is_host());
CREATE POLICY sellers_host_update ON public.sellers FOR UPDATE TO authenticated
  USING (public.is_host()) WITH CHECK (public.is_host());
CREATE POLICY sellers_host_delete ON public.sellers FOR DELETE TO authenticated
  USING (public.is_host());

-- =====================================================================
-- 5. audit (audit_trigger เดิม ไม่แทนที่ · branch_id ใน audit_log = NULL)
-- =====================================================================
CREATE TRIGGER audit_sellers
  AFTER INSERT OR UPDATE OR DELETE ON public.sellers
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

-- =====================================================================
-- 6. helper เพิ่มผู้ขายอัตโนมัติ (เรียกจาก save_job_opening)
-- =====================================================================
CREATE FUNCTION public.sellers_ensure(p_name text, p_position text, p_branch_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := public.seller_name_normalize(p_name);
BEGIN
  IF coalesce(public.current_app_role()::text, '') NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'not allowed to add sellers' USING ERRCODE = '42501';
  END IF;

  -- ว่าง / ยาวเกิน → ข้ามเงียบ (ไม่ทำให้การบันทึกงานล้ม)
  IF v_name IS NULL OR v_name = '' OR char_length(v_name) > 80 THEN
    RETURN;
  END IF;

  -- มีชื่อนี้แล้ว (สาขาไหนก็ได้ · active หรือไม่ก็ได้) → ไม่เพิ่ม
  IF EXISTS (SELECT 1 FROM public.sellers s WHERE lower(s.name) = lower(v_name)) THEN
    RETURN;
  END IF;

  BEGIN
    INSERT INTO public.sellers (name, position, branch_id, source, created_by)
    VALUES (v_name, p_position, p_branch_id, 'app', auth.uid());
  EXCEPTION
    WHEN unique_violation OR SQLSTATE 'SL002' THEN
      NULL;   -- มีคนเพิ่มชื่อเดียวกันพร้อมกัน → ถือว่ามีแล้ว
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.sellers_ensure(text, text, uuid) FROM PUBLIC, anon, authenticated;
-- save_job_opening เป็น SECURITY INVOKER → ผู้เรียก (authenticated) ต้องมีสิทธิ์ EXECUTE · helper ตรวจ role เอง
GRANT EXECUTE ON FUNCTION public.sellers_ensure(text, text, uuid) TO authenticated, service_role;

-- =====================================================================
-- 7. save_job_opening — เนื้อเดิม 20261115230000 ทุกบรรทัด · เพิ่มเฉพาะบล็อกติดป้าย "M48"
--    signature / ผลลัพธ์ / SECURITY INVOKER / สิทธิ์ เหมือนเดิม → CREATE OR REPLACE
-- =====================================================================
CREATE OR REPLACE FUNCTION public.save_job_opening(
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
  p_term_months              integer DEFAULT NULL            -- M30: ระยะสัญญา (เดือน 1–36) · M30b: บังคับ (NULL → 22004)
)
RETURNS TABLE (
  contract_id            uuid,
  customer_id            uuid,
  reused_customer        boolean,
  existing_customer_type text,
  updated_at             timestamptz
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

    INSERT INTO customers (branch_id, name, customer_type)
    VALUES (p_branch_id, btrim(p_customer_name), nullif(btrim(p_customer_type), ''))
    RETURNING id INTO v_customer_id;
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
                      (SELECT c.updated_at FROM contracts c WHERE c.id = v_contract_id);
END;
$$;
REVOKE ALL ON FUNCTION public.save_job_opening(
  uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_job_opening(
  uuid, text, text, text, date, date, numeric, public.sale_type, uuid[], uuid, uuid, boolean, text, text, boolean, uuid, date, date, time, text, timestamptz, text, integer) TO authenticated;
