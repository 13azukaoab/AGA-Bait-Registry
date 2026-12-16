-- =====================================================================
-- M71 บริการหลังหมดสัญญา (สิทธิ์บริการเพิ่ม N ครั้ง) — เจ้าของเลือก 15 ธ.ค. 2026 (ผ่าน HQ#3/HQ#4)
--     Design A · Q1 (a) หน่วย = จำนวนครั้ง N (+ วันหมดสิทธิ์ ไม่บังคับ) · Q2 (c) ผู้ให้สิทธิ์ = host (เจ้าของ/OM/PM)
--     + หัวหน้างาน (recorder) ในขอบเขต · เหตุผลบังคับ + audit · Q3 (a) ไม่นับ Dashboard / F1–F10 / ตกบริการ
--     · Q4 (a) ผลตรวจดูในประวัติสัญญา · Q5 (a) สัญญาที่ต่ออายุแล้ว ให้/ใช้สิทธิ์ไม่ได้ · Q6 (a) กรอกทีละสัญญาบนเว็บ
--     ใช้งานจริงครั้งแรก: CT23-0003656 (ชดเชยเพิ่ม 12 ครั้ง หลังหมดสัญญา)
--
-- ⚠ ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก (กัน bypass ด่านที่อ่าน current_setting)
--   (ด่าน aga.post_term_link ข้างล่าง = แบบเดียวกับ aga.makeup_link: เปิดได้เฉพาะ "การเข้านี้" ภายใน RPC ที่ตรวจสิทธิ์แล้ว)
--
-- สรุป logic:
--   1. ตาราง contract_post_term_grants — 1 แถว = สิทธิ์ 1 ครั้งที่ให้ (สัญญาเดียวมีได้หลายแถว)
--        visits_granted 1–60 · valid_until (ไม่บังคับ) · reason 1–500 (บังคับ) · note · ผู้ให้/เวลา
--        · ยกเลิกสิทธิ์ = revoked_at / revoked_by / revoke_reason (ไม่ลบแถว)
--      อ่าน: host / admin / recorder (เท่าตาราง contracts) · viewer / anon ไม่ได้ (PDPA) · เขียนตรงไม่ได้ทุกบทบาท
--      audit_trigger ติดที่ตาราง (insert/update/delete) — ไม่แทนที่ audit_trigger (be/appt-phase2 แทนที่อยู่)
--        → แถว audit ของตารางนี้ไม่มีคอลัมน์ contract_id (ค้นจาก new_data ->> 'contract_id' ได้)
--   2. visits.post_term_grant_id (FK · ว่าง = ไม่ใช่บริการหลังหมดสัญญา) + trigger visits_post_term_guard
--        * เปลี่ยนการผูกได้เฉพาะผ่าน save_post_term_visit (aga.post_term_link = id ของการเข้านั้น) · service_role/ระบบไม่ติด
--        * การเข้าที่ผูก ต้อง: routine · ไม่ใช่ชดเชย (makeup_for_month ว่าง) · วันที่อยู่หลังเดือนบริการสุดท้าย
--          (เดือนเริ่ม + term_months − 1 · กฎข้อ 5) · ไม่ใช่วันในอนาคต · สิทธิ์เป็นของสัญญาเดียวกัน
--          — ตรวจทุกครั้งที่แก้วันที่/ชนิด/ชดเชย/สัญญา ของการเข้าที่ผูกอยู่ (ย้ายเข้าเดือนบริการไม่ได้)
--        * ตอนผูกใหม่เพิ่ม: สิทธิ์ไม่ถูกยกเลิก · ยังไม่เลยวันหมดสิทธิ์ (เทียบวันที่ของการเข้า) · สัญญาไม่ยกเลิก
--          · ไม่ถูกต่ออายุ (Q5) · ไม่ปิด · ยังเหลือครั้ง
--   3. สัญญาปิดแล้ว (closed) = ให้/ใช้สิทธิ์ไม่ได้ (PT010 · เจ้าของตอบ 16 ธ.ค.: "ใช้ไม่ได้" ต้องเปิดสัญญาก่อน)
--      แก้สัญญา (start_date / term_months) จนการเข้าที่ผูกไว้ตกในเดือนบริการ → PT004 (contracts_post_term_guard)
--   4. RPC
--        * grant_post_term_service(p_contract_id, p_visits, p_reason, p_valid_until, p_note) → jsonb
--            host ทุกสาขา · recorder เฉพาะสัญญาในขอบเขต · admin / viewer / anon → 42501
--        * revoke_post_term_grant(p_grant_id, p_reason) → jsonb (สิทธิ์เดียวกับผู้ให้ · การเข้าที่บันทึกแล้วคงไว้)
--        * save_post_term_visit(p jsonb) — payload เดียวกับ save_service_visit_points + 'post_term_grant_id'
--            (ไม่ส่ง = เลือกสิทธิ์ที่ใช้ได้เก่าสุดเอง) · บันทึก + ผูก ใน transaction เดียว · คืนผล + จำนวนที่เหลือ
--   5. view post_term_grant_balances (security_invoker) — ให้ / ใช้ / เหลือ / ใช้ได้ไหม ต่อสิทธิ์
--   6. F1–F10 ไม่นับ (Q3 a): compute_follow_up_no — เนื้อเดิม 20261112130100 + ข้ามการเข้าหลังหมดสัญญา
--        ผลตรวจของการเข้าหลังหมดสัญญาได้ follow_up_no = NULL และไม่ขยับเลข F ของการเข้าอื่น
--        (ผูกหลังบันทึก → trigger visits_post_term_renumber คำนวณเลขใหม่ทั้งสถานีของการเข้านั้น)
--      Dashboard / snapshot / ตกบริการ: คำนวณจากเดือนบริการอยู่แล้ว (lib/rules) — การเข้าหลังเดือนบริการไม่ถูกนับ
--   * error ใหม่: PT001–PT014 (ดูข้อความใน RAISE) · เทส: supabase/tests/87_post_term_grants.test.sql
-- =====================================================================

-- =====================================================================
-- 1. ตารางสิทธิ์
-- =====================================================================
CREATE TABLE public.contract_post_term_grants (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id    uuid NOT NULL REFERENCES public.contracts (id) ON DELETE CASCADE,
  visits_granted smallint NOT NULL CHECK (visits_granted BETWEEN 1 AND 60),
  valid_until    date,
  reason         text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  note           text CHECK (note IS NULL OR char_length(note) <= 1000),
  granted_by     uuid REFERENCES auth.users (id),
  granted_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz,
  revoked_by     uuid REFERENCES auth.users (id),
  revoke_reason  text CHECK (revoke_reason IS NULL OR char_length(btrim(revoke_reason)) BETWEEN 1 AND 500),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE INDEX contract_post_term_grants_contract_idx ON public.contract_post_term_grants (contract_id, granted_at);
CREATE INDEX contract_post_term_grants_granted_by_idx ON public.contract_post_term_grants (granted_by);
CREATE INDEX contract_post_term_grants_revoked_by_idx ON public.contract_post_term_grants (revoked_by);
COMMENT ON TABLE public.contract_post_term_grants IS
  'M71: สิทธิ์บริการหลังหมดสัญญา N ครั้ง (เขียนผ่าน grant_post_term_service / revoke_post_term_grant เท่านั้น)';

ALTER TABLE public.contract_post_term_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY contract_post_term_grants_select ON public.contract_post_term_grants FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) IN ('host', 'admin', 'recorder'));
REVOKE ALL ON public.contract_post_term_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contract_post_term_grants TO authenticated;
GRANT ALL ON public.contract_post_term_grants TO service_role;

CREATE TRIGGER audit_contract_post_term_grants
  AFTER INSERT OR UPDATE OR DELETE ON public.contract_post_term_grants
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

-- =====================================================================
-- 2. visits.post_term_grant_id + ด่าน
-- =====================================================================
ALTER TABLE public.visits
  ADD COLUMN post_term_grant_id uuid REFERENCES public.contract_post_term_grants (id);
CREATE INDEX visits_post_term_grant_idx ON public.visits (post_term_grant_id) WHERE post_term_grant_id IS NOT NULL;
COMMENT ON COLUMN public.visits.post_term_grant_id IS
  'M71: การเข้านี้ใช้สิทธิ์บริการหลังหมดสัญญาแถวไหน (ว่าง = ไม่ใช่) · ผูกผ่าน save_post_term_visit เท่านั้น';

CREATE FUNCTION public.visits_post_term_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link_change boolean;
  v_today       date := (now() AT TIME ZONE 'Asia/Bangkok')::date;
  v_grant       public.contract_post_term_grants%ROWTYPE;
  v_start       date;
  v_term        int;
  v_status      public.contract_status;
  v_cancelled   timestamptz;
  v_used        int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_link_change := NEW.post_term_grant_id IS NOT NULL;
  ELSE
    v_link_change := NEW.post_term_grant_id IS DISTINCT FROM OLD.post_term_grant_id;
  END IF;

  -- ผู้ใช้ (มี auth.uid) เปลี่ยนการผูกได้เฉพาะผ่าน RPC · service_role / ระบบไม่ติด
  IF v_link_change AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('aga.post_term_link', true), '') <> NEW.id::text THEN
    RAISE EXCEPTION 'post-term links are changed through save_post_term_visit' USING ERRCODE = '42501';
  END IF;

  IF NEW.post_term_grant_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- ล็อกแถวสิทธิ์ → นับครั้งที่ใช้ได้ถูกต้องเมื่อบันทึกพร้อมกัน
  SELECT * INTO v_grant FROM contract_post_term_grants g WHERE g.id = NEW.post_term_grant_id FOR UPDATE;
  IF v_grant.contract_id IS DISTINCT FROM NEW.contract_id THEN
    RAISE EXCEPTION 'the grant belongs to another contract' USING ERRCODE = 'PT002';
  END IF;
  IF NEW.visit_type <> 'routine' OR NEW.makeup_for_month IS NOT NULL THEN
    RAISE EXCEPTION 'a post-term visit must be a routine visit and not a make-up' USING ERRCODE = 'PT003';
  END IF;

  SELECT c.start_date, c.term_months, c.status, c.cancelled_at
    INTO v_start, v_term, v_status, v_cancelled
    FROM contracts c WHERE c.id = NEW.contract_id FOR SHARE;
  IF date_trunc('month', NEW.visit_date) <= date_trunc('month', v_start) + make_interval(months => v_term - 1) THEN
    RAISE EXCEPTION 'a post-term visit must be dated after the last service month' USING ERRCODE = 'PT004';
  END IF;
  IF NEW.visit_date > v_today THEN
    RAISE EXCEPTION 'a post-term visit cannot be dated in the future' USING ERRCODE = 'PT005';
  END IF;

  IF v_link_change THEN
    IF v_grant.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'the grant has been revoked' USING ERRCODE = 'PT006';
    END IF;
    IF v_grant.valid_until IS NOT NULL AND NEW.visit_date > v_grant.valid_until THEN
      RAISE EXCEPTION 'the grant expired on %', v_grant.valid_until USING ERRCODE = 'PT007';
    END IF;
    IF v_status = 'cancelled' OR v_cancelled IS NOT NULL THEN
      RAISE EXCEPTION 'the contract is cancelled' USING ERRCODE = 'PT008';
    END IF;
    IF contract_is_renewed(NEW.contract_id) THEN
      RAISE EXCEPTION 'the contract has been renewed' USING ERRCODE = 'PT009';
    END IF;
    IF v_status = 'closed' THEN
      RAISE EXCEPTION 'the contract is closed' USING ERRCODE = 'PT010';
    END IF;
    SELECT count(*)::int INTO v_used
      FROM visits v WHERE v.post_term_grant_id = v_grant.id AND v.id <> NEW.id;
    IF v_used >= v_grant.visits_granted THEN
      RAISE EXCEPTION 'all % visits of this grant are used', v_grant.visits_granted USING ERRCODE = 'PT011';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.visits_post_term_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER visits_post_term_guard
  BEFORE INSERT OR UPDATE OF post_term_grant_id, visit_date, visit_type, makeup_for_month, contract_id
  ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.visits_post_term_guard();

-- ผูก/เลิกผูกแล้ว → คำนวณเลข F ใหม่ทั้งสถานีของการเข้านั้น (ผลตรวจถูกนับเลขไปแล้วตอนบันทึกก่อนผูก)
-- trigger function ไม่ต้องให้สิทธิ์ EXECUTE ผู้ใช้ (renumber_station_follow_ups ถอนสิทธิ์ผู้ใช้ไว้)
CREATE FUNCTION public.visits_post_term_renumber()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- ล็อกสถานีตามลำดับ id (แบบ visits_renumber) กัน deadlock
  PERFORM renumber_station_follow_ups(s.station_id)
     FROM (SELECT DISTINCT sc.station_id FROM station_checks sc WHERE sc.visit_id = NEW.id) s
    ORDER BY s.station_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.visits_post_term_renumber() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER visits_post_term_renumber
  AFTER UPDATE OF post_term_grant_id ON public.visits
  FOR EACH ROW WHEN (NEW.post_term_grant_id IS DISTINCT FROM OLD.post_term_grant_id)
  EXECUTE FUNCTION public.visits_post_term_renumber();

-- =====================================================================
-- 6. F1–F10 — เนื้อเดิม 20261112130100 · เพิ่มเฉพาะบล็อก "M71"
-- =====================================================================
CREATE OR REPLACE FUNCTION public.compute_follow_up_no(p_station_id uuid, p_visit_id uuid, p_check_id uuid)
RETURNS int
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    -- M71: ผลตรวจของการเข้าหลังหมดสัญญา ไม่มีเลข F
    WHEN (SELECT v0.post_term_grant_id FROM public.visits v0 WHERE v0.id = p_visit_id) IS NOT NULL THEN NULL
    ELSE (
      SELECT 1 + count(*)::int
        FROM public.station_checks sc
        JOIN public.visits v ON v.id = sc.visit_id
       WHERE sc.station_id = p_station_id
         AND sc.checked
         AND sc.id IS DISTINCT FROM p_check_id
         AND v.post_term_grant_id IS NULL   -- M71: ไม่นับการเข้าหลังหมดสัญญา
         AND v.visit_date < (SELECT v2.visit_date FROM public.visits v2 WHERE v2.id = p_visit_id))
  END;
$$;

-- แก้วันเริ่ม/ระยะสัญญา จนการเข้าหลังหมดสัญญาที่ผูกไว้ตกในเดือนบริการ → PT004 (ทุก role · ข้อมูลต้องไม่ขัดกัน)
CREATE FUNCTION public.contracts_post_term_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM visits v
     WHERE v.contract_id = NEW.id AND v.post_term_grant_id IS NOT NULL
       AND date_trunc('month', v.visit_date)
           <= date_trunc('month', NEW.start_date) + make_interval(months => NEW.term_months - 1)) THEN
    RAISE EXCEPTION 'post-term visits would fall inside the service months' USING ERRCODE = 'PT004';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.contracts_post_term_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER contracts_post_term_guard
  BEFORE UPDATE OF start_date, term_months ON public.contracts
  FOR EACH ROW
  WHEN (NEW.start_date IS DISTINCT FROM OLD.start_date OR NEW.term_months IS DISTINCT FROM OLD.term_months)
  EXECUTE FUNCTION public.contracts_post_term_guard();

-- =====================================================================
-- 5. ยอดคงเหลือต่อสิทธิ์
-- =====================================================================
CREATE VIEW public.post_term_grant_balances
WITH (security_invoker = true) AS
SELECT g.id AS grant_id,
       g.contract_id,
       g.visits_granted,
       u.used,
       greatest(g.visits_granted - u.used, 0) AS remaining,
       g.valid_until,
       g.revoked_at,
       g.granted_by,
       g.granted_at,
       g.reason,
       (g.revoked_at IS NULL
        AND u.used < g.visits_granted
        AND (g.valid_until IS NULL OR g.valid_until >= (now() AT TIME ZONE 'Asia/Bangkok')::date)
        AND c.status <> 'cancelled' AND c.cancelled_at IS NULL
        AND c.status <> 'closed'
        AND NOT public.contract_is_renewed(g.contract_id)) AS usable
  FROM public.contract_post_term_grants g
  JOIN public.contracts c ON c.id = g.contract_id
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS used FROM public.visits v WHERE v.post_term_grant_id = g.id
  ) u;
COMMENT ON VIEW public.post_term_grant_balances IS
  'M71: สิทธิ์บริการหลังหมดสัญญา — ให้ / ใช้ / เหลือ / ใช้ได้ไหม (RLS ตามผู้เรียก)';
REVOKE ALL ON public.post_term_grant_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.post_term_grant_balances TO authenticated;
GRANT SELECT ON public.post_term_grant_balances TO service_role;

-- =====================================================================
-- 4a. ให้สิทธิ์
-- =====================================================================
CREATE FUNCTION public.grant_post_term_service(
  p_contract_id uuid,
  p_visits      int,
  p_reason      text,
  p_valid_until date DEFAULT NULL,
  p_note        text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
  v_today  date := (now() AT TIME ZONE 'Asia/Bangkok')::date;
  v_status public.contract_status;
  v_cancel timestamptz;
  v_id     uuid;
BEGIN
  -- สิทธิ์ก่อนอ่านข้อมูลสัญญา (กันเดาว่ามีสัญญาไหม)
  IF v_uid IS NULL OR NOT (public.is_host() OR public.current_app_role() = 'recorder') THEN
    RAISE EXCEPTION 'not allowed to grant post-term service' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_host() AND NOT public.contract_in_scope(p_contract_id) THEN
    RAISE EXCEPTION 'not allowed to grant post-term service for this contract' USING ERRCODE = '42501';
  END IF;

  IF v_reason = '' OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'a reason (1–500 characters) is required' USING ERRCODE = 'PT012';
  END IF;
  IF p_visits IS NULL OR p_visits NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'number of visits must be 1–60' USING ERRCODE = 'PT013';
  END IF;
  IF p_valid_until IS NOT NULL AND p_valid_until < v_today THEN
    RAISE EXCEPTION 'the expiry date is in the past' USING ERRCODE = 'PT014';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'the note is longer than 1000 characters' USING ERRCODE = 'PT012';
  END IF;

  SELECT c.status, c.cancelled_at INTO v_status, v_cancel
    FROM contracts c WHERE c.id = p_contract_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract not found' USING ERRCODE = 'PT001';
  END IF;
  IF v_status = 'cancelled' OR v_cancel IS NOT NULL THEN
    RAISE EXCEPTION 'the contract is cancelled' USING ERRCODE = 'PT008';
  END IF;
  IF public.contract_is_renewed(p_contract_id) THEN
    RAISE EXCEPTION 'the contract has been renewed' USING ERRCODE = 'PT009';
  END IF;
  IF v_status = 'closed' THEN
    RAISE EXCEPTION 'the contract is closed' USING ERRCODE = 'PT010';
  END IF;

  INSERT INTO contract_post_term_grants (contract_id, visits_granted, valid_until, reason, note, granted_by)
  VALUES (p_contract_id, p_visits, p_valid_until, v_reason, v_note, v_uid)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('grant_id', v_id, 'contract_id', p_contract_id,
                            'visits_granted', p_visits, 'valid_until', p_valid_until);
END;
$$;
COMMENT ON FUNCTION public.grant_post_term_service(uuid, int, text, date, text) IS
  'M71: ให้สิทธิ์บริการหลังหมดสัญญา N ครั้ง (host ทุกสาขา · recorder ในขอบเขต · เหตุผลบังคับ)';
REVOKE ALL ON FUNCTION public.grant_post_term_service(uuid, int, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_post_term_service(uuid, int, text, date, text) TO authenticated;

-- =====================================================================
-- 4b. ยกเลิกสิทธิ์ (ครั้งที่ใช้ไปแล้วคงไว้)
-- =====================================================================
CREATE FUNCTION public.revoke_post_term_grant(p_grant_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_contract uuid;
  v_revoked  timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_host() OR public.current_app_role() = 'recorder') THEN
    RAISE EXCEPTION 'not allowed to revoke post-term service' USING ERRCODE = '42501';
  END IF;

  SELECT g.contract_id, g.revoked_at INTO v_contract, v_revoked
    FROM contract_post_term_grants g WHERE g.id = p_grant_id FOR UPDATE;
  IF NOT FOUND OR (NOT public.is_host() AND NOT public.contract_in_scope(v_contract)) THEN
    -- recorder นอกขอบเขต = เหมือนไม่พบ (ไม่บอกว่ามีแถว)
    RAISE EXCEPTION 'grant not found' USING ERRCODE = 'PT001';
  END IF;
  IF v_revoked IS NOT NULL THEN
    RAISE EXCEPTION 'the grant is already revoked' USING ERRCODE = 'PT006';
  END IF;
  IF v_reason = '' OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'a reason (1–500 characters) is required' USING ERRCODE = 'PT012';
  END IF;

  UPDATE contract_post_term_grants
     SET revoked_at = now(), revoked_by = v_uid, revoke_reason = v_reason
   WHERE id = p_grant_id;

  RETURN jsonb_build_object('grant_id', p_grant_id, 'revoked', true);
END;
$$;
COMMENT ON FUNCTION public.revoke_post_term_grant(uuid, text) IS
  'M71: ยกเลิกสิทธิ์บริการหลังหมดสัญญา (การเข้าที่บันทึกแล้วคงไว้)';
REVOKE ALL ON FUNCTION public.revoke_post_term_grant(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_post_term_grant(uuid, text) TO authenticated;

-- =====================================================================
-- 4c. บันทึกบริการหลังหมดสัญญา — save_service_visit_points + ผูกสิทธิ์ ใน transaction เดียว
--     SECURITY INVOKER: สิทธิ์บันทึก/RLS เหมือนการลงผลบริการปกติทุกอย่าง
-- =====================================================================
CREATE FUNCTION public.save_post_term_visit(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_visit    uuid;
  v_contract uuid;
  v_grant    uuid;
  v_result   jsonb;
  v_left     int;
BEGIN
  IF NOT (is_host() OR current_app_role() = 'recorder') THEN
    RAISE EXCEPTION 'not allowed to record service' USING ERRCODE = '42501';
  END IF;
  IF p IS NULL OR jsonb_typeof(p) <> 'object'
     OR nullif(p ->> 'visit_id', '') IS NULL OR nullif(p ->> 'contract_id', '') IS NULL THEN
    RAISE EXCEPTION 'visit_id and contract_id are required' USING ERRCODE = '22004';
  END IF;
  IF p ? 'makeup_for_month' THEN
    RAISE EXCEPTION 'a post-term visit must be a routine visit and not a make-up' USING ERRCODE = 'PT003';
  END IF;
  v_visit    := (p ->> 'visit_id')::uuid;
  v_contract := (p ->> 'contract_id')::uuid;
  IF NOT (is_host() OR contract_in_scope(v_contract)) THEN
    RAISE EXCEPTION 'not allowed to record service for this contract' USING ERRCODE = '42501';
  END IF;

  -- คิวของสัญญาก่อนแตะแถว visits (ลำดับเดียวกับ save_service_visit — กัน deadlock)
  PERFORM pg_advisory_xact_lock(hashtextextended('public.save_service_visit:' || v_contract::text, 0));

  -- การเข้าที่ผูกอยู่แล้ว (แก้ไข) → ใช้สิทธิ์เดิม · ไม่งั้นใช้ค่าที่ส่งมา หรือสิทธิ์ที่ใช้ได้เก่าสุด
  SELECT vi.post_term_grant_id INTO v_grant FROM visits vi WHERE vi.id = v_visit AND vi.contract_id = v_contract;
  IF v_grant IS NULL THEN
    v_grant := nullif(p ->> 'post_term_grant_id', '')::uuid;
  END IF;
  IF v_grant IS NULL THEN
    -- วันหมดสิทธิ์เทียบวันที่ของการเข้า (เหมือนด่าน) · สถานะสัญญาให้ด่านตัดสิน
    SELECT b.grant_id INTO v_grant
      FROM post_term_grant_balances b
     WHERE b.contract_id = v_contract AND b.revoked_at IS NULL AND b.remaining > 0
       AND (b.valid_until IS NULL OR b.valid_until >= nullif(p ->> 'visit_date', '')::date)
     ORDER BY b.granted_at, b.grant_id
     LIMIT 1;
    IF v_grant IS NULL THEN
      RAISE EXCEPTION 'this contract has no usable post-term grant' USING ERRCODE = 'PT011';
    END IF;
  END IF;

  v_result := save_service_visit_points(p - 'post_term_grant_id');

  PERFORM set_config('aga.post_term_link', v_visit::text, true);
  UPDATE visits vi SET post_term_grant_id = v_grant
   WHERE vi.id = v_visit AND vi.contract_id = v_contract
     AND vi.post_term_grant_id IS DISTINCT FROM v_grant;
  PERFORM set_config('aga.post_term_link', '', true);

  SELECT b.remaining INTO v_left FROM post_term_grant_balances b WHERE b.grant_id = v_grant;
  RETURN coalesce(v_result, '{}'::jsonb)
         || jsonb_build_object('post_term_grant_id', v_grant, 'post_term_remaining', v_left);
END;
$$;
COMMENT ON FUNCTION public.save_post_term_visit(jsonb) IS
  'M71: บันทึกบริการหลังหมดสัญญา (payload เดียวกับ save_service_visit_points + post_term_grant_id ไม่บังคับ)';
REVOKE ALL ON FUNCTION public.save_post_term_visit(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_post_term_visit(jsonb) TO authenticated;
