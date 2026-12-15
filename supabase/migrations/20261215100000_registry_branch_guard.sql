-- =====================================================================
-- M70 เปิดงานได้เฉพาะสาขาส่วนกลาง + HUB · ย้ายสาขาลูกค้าแบบมีเหตุผล/ประวัติ
--     เจ้าของเลือก 15 ธ.ค. 2026 (ผ่าน HQ#3): Proposal A · Q1 HUB.ภูเก็ต รวมตรัง · Q2 (a) ทุกคนรวมเจ้าของ
--     · Q3 แอดมิน (ในขอบเขตทั้งสาขาเดิมและสาขาใหม่) + เจ้าของ / OM ย้ายสาขาได้ · MV002 คงไว้ (เจ้าของ/OM สั่งข้ามได้)
--     เคสต้นเรื่อง: แอดมิน AG-02017 (division_scope central+province) เปิด CT26-0031146 ที่นครศรีธรรมราช แทนนครปฐม
--
-- ⚠ ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก (กัน bypass ด่านที่อ่าน current_setting)
--
-- สรุป logic:
--   1. branches.hub ('HUB.ขอนแก่น' / 'HUB.ภูเก็ต' / NULL) + seed 7 สาขา
--        HUB.ขอนแก่น = ขอนแก่น · โคราช · อุดรธานี   HUB.ภูเก็ต = ภูเก็ต · พังงา · กระบี่ · ตรัง
--      branch_opens_jobs(branch) = ส่วนกลาง (division = 'central') หรือ อยู่ใน HUB · และสาขายังใช้งาน (is_active)
--      * division_scope ของผู้ใช้ไม่เปลี่ยน (ยังใช้อ่านข้อมูล / หน้า Port ต่างจังหวัด)
--   2. BR001 "สาขานี้ไม่ได้เปิดงานในระบบทะเบียน" — trigger SECURITY INVOKER ดู current_user:
--        * customers BEFORE INSERT                       → สาขาของลูกค้าใหม่ต้อง branch_opens_jobs
--        * contracts BEFORE INSERT / UPDATE OF customer_id → สาขาของลูกค้าต้อง branch_opens_jobs
--      ครอบทั้ง save_job_opening (SECURITY INVOKER) และการเขียนตรงผ่าน REST · ใช้กับทุก role ของแอป (รวม host/เจ้าของ)
--      ไม่ใช้กับ service_role / postgres (งานนำเข้า + ผู้ดูแลฐานข้อมูล + RPC SECURITY DEFINER) — นำเข้า HUB ผ่านอยู่แล้ว
--      แถวเดิมไม่ถูกแตะ · แต่ลูกค้าที่อยู่สาขานอกรายการ (เช่น CT26-0031146) จะเปิดสัญญาใหม่ไม่ได้จนกว่าย้ายสาขา
--   3. MV001: ห้ามแก้ customers.branch_id ตรง (เดิม host + admin ในขอบเขตแก้ผ่าน REST ได้ ไม่มีเหตุผล) —
--      ย้ายได้ทาง RPC move_customer_branch เท่านั้น (RPC เป็น SECURITY DEFINER → current_user = เจ้าของฟังก์ชัน → ผ่านด่าน)
--   4. RPC move_customer_branch(p_customer_id, p_new_branch_id, p_reason, p_force DEFAULT false) → jsonb
--        * สิทธิ์: เจ้าของ / OM (is_owner_or_om) ทุกสาขา · admin ต้องมีสาขาเดิมและสาขาใหม่ในขอบเขต (branch_in_scope)
--          · role อื่น / ไม่ได้ล็อกอิน → 42501 (ตรวจก่อนอ่านข้อมูลลูกค้า กันเดาว่ามีลูกค้าไหม)
--        * MV004 ไม่พบลูกค้า · MV005 เหตุผลว่าง/ยาวเกิน 500 · สาขาเดิม = สาขาใหม่ → ไม่ทำอะไร (changed = false)
--        * BR001 สาขาใหม่ไม่ได้เปิดงาน (หรือไม่พบ/ปิดใช้งาน)
--        * MV003 ชื่อลูกค้าชนลูกค้าอื่นในสาขาใหม่ (name_key เดียวกัน · DETAIL = json รายชื่อ) — ล็อกชื่อ+สาขาแบบเดียวกับ save_job_opening
--        * MV002 ลูกค้ามีเดือนที่ปิดแล้ว (month_closures ตามส่วน central/province ของสาขาเดิมหรือสาขาใหม่) ในเดือนบริการ
--          ของสัญญาใดๆ หรือเดือนของการเข้าบริการใดๆ → DETAIL = รายการเดือน · เจ้าของ/OM ส่ง p_force = true ข้ามได้
--          (snapshot เดือนที่ปิดแล้วไม่เปลี่ยนเอง — ต้องสั่ง "คำนวณ snapshot ใหม่" · กฎข้อ 7)
--          admin ส่ง p_force = true → ไม่มีผล (ยัง MV002)
--        * เขียน customers.branch_id (audit_customers ลง audit_log: ค่าเดิม → ค่าใหม่ + ผู้ทำ) + customer_branch_history (เหตุผล)
--   5. customer_branch_history — ประวัติย้ายสาขา (จาก → ไป · เหตุผล · ข้ามเดือนปิดไหม · ผู้ย้าย · เวลา)
--      อ่าน: host / admin / recorder (เท่าตาราง customers) · viewer / anon ไม่ได้ (PDPA) · เขียนตรงไม่ได้ทุกบทบาท
--   * error ใหม่: BR001 · MV001–MV005 · migration เพิ่มอย่างเดียว (UPDATE เฉพาะ seed branches.hub) · ไม่แตะ audit_trigger
--   * เทส: supabase/tests/86_registry_branch_guard.test.sql
-- =====================================================================

-- =====================================================================
-- 1. branches.hub + seed
-- =====================================================================
ALTER TABLE public.branches
  ADD COLUMN hub text CHECK (hub IN ('HUB.ขอนแก่น', 'HUB.ภูเก็ต'));
COMMENT ON COLUMN public.branches.hub IS
  'M70: สาขาต่างจังหวัดที่อยู่ใน HUB (เปิดงานในระบบทะเบียนได้) · NULL = ไม่อยู่ใน HUB';

DO $$
DECLARE
  v_n int;
BEGIN
  UPDATE public.branches SET hub = 'HUB.ขอนแก่น' WHERE name IN ('ขอนแก่น', 'โคราช', 'อุดรธานี');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 3 THEN RAISE EXCEPTION 'M70 seed: expected 3 HUB.ขอนแก่น branches, got %', v_n; END IF;

  UPDATE public.branches SET hub = 'HUB.ภูเก็ต' WHERE name IN ('ภูเก็ต', 'พังงา', 'กระบี่', 'ตรัง');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 4 THEN RAISE EXCEPTION 'M70 seed: expected 4 HUB.ภูเก็ต branches, got %', v_n; END IF;
END;
$$;

CREATE FUNCTION public.branch_opens_jobs(p_branch_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT b.is_active AND (b.division = 'central' OR b.hub IS NOT NULL)
       FROM public.branches b WHERE b.id = p_branch_id),
    false
  );
$$;
COMMENT ON FUNCTION public.branch_opens_jobs(uuid) IS
  'M70: สาขานี้เปิดงานในระบบทะเบียนได้ไหม (ส่วนกลาง หรือ อยู่ใน HUB · และยังใช้งาน)';
REVOKE ALL ON FUNCTION public.branch_opens_jobs(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.branch_opens_jobs(uuid) TO authenticated, service_role;

-- =====================================================================
-- 2–3. ด่าน BR001 / MV001 (SECURITY INVOKER — ต้องเห็น current_user ของผู้เรียกจริง)
-- =====================================================================
CREATE FUNCTION public.customers_branch_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;   -- service_role / postgres / RPC SECURITY DEFINER (move_customer_branch)
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.branch_opens_jobs(NEW.branch_id) THEN
      RAISE EXCEPTION 'this branch does not open jobs in the registry (central or HUB only)'
        USING ERRCODE = 'BR001';
    END IF;
  ELSIF NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
    RAISE EXCEPTION 'the branch of a customer can only be changed with move_customer_branch'
      USING ERRCODE = 'MV001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.customers_branch_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER customers_branch_guard
  BEFORE INSERT OR UPDATE OF branch_id ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customers_branch_guard();

CREATE FUNCTION public.contracts_branch_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch uuid;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.customer_id IS NOT DISTINCT FROM OLD.customer_id THEN
    RETURN NEW;
  END IF;

  SELECT cu.branch_id INTO v_branch FROM public.customers cu WHERE cu.id = NEW.customer_id;
  IF NOT public.branch_opens_jobs(v_branch) THEN
    RAISE EXCEPTION 'this branch does not open jobs in the registry (central or HUB only)'
      USING ERRCODE = 'BR001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.contracts_branch_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER contracts_branch_guard
  BEFORE INSERT OR UPDATE OF customer_id ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.contracts_branch_guard();

-- =====================================================================
-- 5. ประวัติย้ายสาขา
-- =====================================================================
CREATE TABLE public.customer_branch_history (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    uuid NOT NULL REFERENCES public.customers (id) ON DELETE CASCADE,
  from_branch_id uuid NOT NULL REFERENCES public.branches (id),
  to_branch_id   uuid NOT NULL REFERENCES public.branches (id),
  reason         text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  forced_closed  boolean NOT NULL DEFAULT false,
  moved_by       uuid REFERENCES auth.users (id),
  moved_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);
CREATE INDEX customer_branch_history_customer_idx ON public.customer_branch_history (customer_id, moved_at DESC);
CREATE INDEX customer_branch_history_from_idx ON public.customer_branch_history (from_branch_id);
CREATE INDEX customer_branch_history_to_idx ON public.customer_branch_history (to_branch_id);
CREATE INDEX customer_branch_history_moved_by_idx ON public.customer_branch_history (moved_by);
COMMENT ON TABLE public.customer_branch_history IS
  'M70: ประวัติย้ายสาขาลูกค้า (เขียนโดย move_customer_branch เท่านั้น)';

ALTER TABLE public.customer_branch_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_branch_history_select ON public.customer_branch_history FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) IN ('host', 'admin', 'recorder'));
REVOKE ALL ON public.customer_branch_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_branch_history TO authenticated;
GRANT ALL ON public.customer_branch_history TO service_role;

-- =====================================================================
-- 4. RPC ย้ายสาขาลูกค้า
-- =====================================================================
CREATE FUNCTION public.move_customer_branch(
  p_customer_id   uuid,
  p_new_branch_id uuid,
  p_reason        text,
  p_force         boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_role     text := public.current_app_role()::text;
  v_owner_om boolean := public.is_owner_or_om();
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_old      uuid;
  v_key      text;
  v_dups     jsonb;
  v_closed   text[];
  v_forced   boolean := false;
BEGIN
  -- ---------- สิทธิ์ขั้นแรก (ก่อนอ่านข้อมูลลูกค้า) ----------
  IF v_uid IS NULL OR NOT (v_owner_om OR coalesce(v_role, '') = 'admin') THEN
    RAISE EXCEPTION 'not allowed to move a customer to another branch' USING ERRCODE = '42501';
  END IF;

  IF v_reason = '' OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'a reason (1–500 characters) is required' USING ERRCODE = 'MV005';
  END IF;

  SELECT cu.branch_id, cu.name_key INTO v_old, v_key
    FROM public.customers cu WHERE cu.id = p_customer_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'customer not found' USING ERRCODE = 'MV004';
  END IF;

  -- ---------- สิทธิ์ตามสาขา: admin ต้องมีทั้งสาขาเดิมและสาขาใหม่ในขอบเขต ----------
  IF NOT v_owner_om
     AND NOT (public.branch_in_scope(v_old) AND public.branch_in_scope(p_new_branch_id)) THEN
    RAISE EXCEPTION 'branch is outside your division' USING ERRCODE = '42501';
  END IF;

  IF p_new_branch_id IS NOT DISTINCT FROM v_old THEN
    RETURN jsonb_build_object('changed', false, 'from_branch_id', v_old, 'to_branch_id', v_old);
  END IF;

  IF NOT public.branch_opens_jobs(p_new_branch_id) THEN
    RAISE EXCEPTION 'this branch does not open jobs in the registry (central or HUB only)'
      USING ERRCODE = 'BR001';
  END IF;

  -- ---------- ชื่อชนในสาขาใหม่ (ล็อกเดียวกับ save_job_opening) ----------
  PERFORM pg_advisory_xact_lock(
    hashtextextended('public.customers:' || p_new_branch_id::text || ':' || v_key, 0));
  SELECT jsonb_agg(jsonb_build_object('id', cu.id, 'name', cu.name) ORDER BY cu.name)
    INTO v_dups
    FROM public.customers cu
   WHERE cu.branch_id = p_new_branch_id AND cu.name_key = v_key AND cu.id <> p_customer_id;
  IF v_dups IS NOT NULL THEN
    RAISE EXCEPTION 'a customer with this name already exists in the target branch'
      USING ERRCODE = 'MV003', DETAIL = v_dups::text;
  END IF;

  -- ---------- เดือนที่ปิดแล้ว (เดือนบริการของทุกสัญญา + เดือนของทุกการเข้า) ----------
  WITH months AS (
    SELECT to_char(gs, 'YYYY-MM') AS m
      FROM public.contracts c,
           generate_series(date_trunc('month', c.start_date),
                           date_trunc('month', c.start_date) + make_interval(months => c.term_months - 1),
                           interval '1 month') AS gs
     WHERE c.customer_id = p_customer_id
    UNION
    SELECT to_char(v.visit_date, 'YYYY-MM')
      FROM public.visits v JOIN public.contracts c ON c.id = v.contract_id
     WHERE c.customer_id = p_customer_id
  ),
  scopes AS (
    SELECT DISTINCT b.division::text::public.closure_scope AS s
      FROM public.branches b WHERE b.id IN (v_old, p_new_branch_id)
  )
  SELECT array_agg(DISTINCT mc.month_key ORDER BY mc.month_key)
    INTO v_closed
    FROM public.month_closures mc
    JOIN months ON months.m = mc.month_key
    JOIN scopes ON scopes.s = mc.scope;

  IF v_closed IS NOT NULL THEN
    IF coalesce(p_force, false) AND v_owner_om THEN
      v_forced := true;
    ELSE
      RAISE EXCEPTION 'the customer has data in closed months — re-sync snapshots after the move'
        USING ERRCODE = 'MV002', DETAIL = array_to_string(v_closed, ',');
    END IF;
  END IF;

  -- ---------- ย้าย + ประวัติ ----------
  UPDATE public.customers SET branch_id = p_new_branch_id WHERE id = p_customer_id;

  INSERT INTO public.customer_branch_history
    (customer_id, from_branch_id, to_branch_id, reason, forced_closed, moved_by)
  VALUES (p_customer_id, v_old, p_new_branch_id, v_reason, v_forced, v_uid);

  RETURN jsonb_build_object(
    'changed', true,
    'from_branch_id', v_old,
    'to_branch_id', p_new_branch_id,
    'forced_closed_months', CASE WHEN v_forced THEN to_jsonb(v_closed) ELSE '[]'::jsonb END
  );
END;
$$;
COMMENT ON FUNCTION public.move_customer_branch(uuid, uuid, text, boolean) IS
  'M70: ย้ายสาขาลูกค้า (เจ้าของ/OM ทุกสาขา · admin ในขอบเขตทั้งสองสาขา) · เหตุผลบังคับ · ลงประวัติ customer_branch_history';
REVOKE ALL ON FUNCTION public.move_customer_branch(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_customer_branch(uuid, uuid, text, boolean) TO authenticated;
