-- =====================================================================
-- M72 หน้าต่างแก้ไขข้อมูลบริการของหัวหน้างาน (recorder) — เจ้าของตัดสิน 16 ธ.ค. 2026 (final)
--     คำเจ้าของ: "ให้แก้ไขย้อนหลังได้ไม่เกิน 3 เดือน ... หัวหน้าก็ต้องแค่กรอกข้อมูลปัจจุบันของเดือนนั้น"
--                → "เฉพาะหัวหน้างาน" + "เดือนนี้ + ย้อน 2 เดือน"
--     เปลี่ยนกติกาเดิม 6 พ.ย. 2026 (เดือนที่ปิดแล้วไม่ล็อก · host/recorder แก้ย้อนหลังได้) **เฉพาะ recorder**
--
-- สรุป logic (TH):
--   1. recorder สร้าง / แก้ / ลบ ข้อมูลบริการได้เฉพาะเมื่อ "เดือนของ visit_date" อยู่ในช่วง
--      [เดือนปัจจุบัน − 2, เดือนปัจจุบัน] · เดือนปัจจุบัน = now() AT TIME ZONE 'Asia/Bangkok'
--      (ธ.ค. 2026 → ต.ค./พ.ย./ธ.ค. · 1 ม.ค. 2027 00:00 เวลาไทย ต.ค. ปิดทันที)
--      * เดือนอนาคต (> เดือนปัจจุบัน) = นอกช่วง → recorder ถูกปฏิเสธ · วันอนาคตในเดือนปัจจุบันยังบันทึกได้ (เหมือนเดิม)
--   2. host (owner/OM/PM) ไม่จำกัด · admin ไม่มีทางเขียนข้อมูลบริการอยู่แล้ว (RLS + RPC) ไม่เปลี่ยน
--      service_role / postgres (นำเข้า, ระบบ, cron) ไม่มี auth.uid() → current_app_role() = NULL → ไม่ติด
--   3. ตัดสินว่าเป็น recorder ด้วย current_app_role() (บทบาทของ auth.uid()) ไม่ใช่ current_user
--      → ติดทั้งการเขียนตรงผ่าน REST และการเขียนภายในฟังก์ชัน SECURITY DEFINER ระหว่างที่ recorder เรียก RPC
--   4. INSERT: ตรวจวันที่ใหม่ · UPDATE: ตรวจทั้งวันที่เดิมและวันที่ใหม่ (ย้ายออกนอกช่วง / ย้ายของเก่าเข้าช่วง = ปฏิเสธ)
--      · DELETE: ตรวจวันที่เดิม
--   5. ตารางลูก: หา visit_date ของการเข้าแม่ (visit_id เดิมและใหม่) · หาแม่ไม่เจอ (ระหว่าง ON DELETE CASCADE
--      ที่แม่ถูกลบไปแล้ว — การลบแม่ผ่านด่านมาแล้ว) → ผ่าน
--   6. ข้อยกเว้นค่าที่ระบบคำนวณ (ไม่ใช่การแก้ของผู้ใช้):
--      * station_checks UPDATE ที่เปลี่ยนเฉพาะ follow_up_no → ผ่าน (renumber_station_follow_ups ที่ถูกเรียกจาก
--        station_checks_renumber / visits_renumber / visits_post_term_renumber แก้เลข F ของผลตรวจเก่านอกช่วงได้
--        เมื่อ recorder บันทึกผลตรวจใหม่ในช่วง)
--      * UPDATE ที่ไม่เปลี่ยนค่าใดเลย (no-op) → ผ่าน
--      ค่าอื่น (entered_type, timber_unknown_*, makeup_for_month, post_term_grant_id ฯลฯ) ถูกเขียนเฉพาะบนการเข้าที่กำลัง
--      บันทึก จึงไม่ยกเว้น · ตรวจแล้ว: contracts_post_term_guard / initialize_contract_stations /
--      contracts_return_transferred_stations / move_customer_branch ไม่เขียนตารางบริการ
--   7. ใช้ร่วมกับด่านเดิมทั้งหมด (MS008 เพดานชดเชย · PT004/PT005 หลังหมดสัญญา · SV005 ฯลฯ) — trigger ตั้งชื่อให้
--      เรียงหลังด่านเดิม (BEFORE trigger ทำงานตามลำดับชื่อ) → ด่านเดิมยังได้รหัส error เดิม
--
-- Logic summary (EN):
--   A recorder may INSERT / UPDATE / DELETE service data only when the visit month is within
--   [current Bangkok month − 2, current Bangkok month]. Host unlimited; admin has no write path;
--   service_role / postgres (no auth.uid()) unaffected. Role = current_app_role(), so writes made inside
--   SECURITY DEFINER internals on behalf of a recorder are covered too. UPDATE checks old AND new date.
--   Children resolve the parent visit's date (missing parent during a cascade delete → allow).
--   Exempt: station_checks UPDATEs that change only follow_up_no (system renumbering) and no-op UPDATEs.
--
-- error: RW001 — ข้อความ UI (หมวด 1 เพิ่มใน components/service/errors.ts):
--   "หัวหน้างานแก้ไขย้อนหลังได้ไม่เกิน 3 เดือน (เดือนนี้และ 2 เดือนก่อน) · ติดต่อ PM/OM"
--
-- ตาราง / trigger (BEFORE INSERT OR UPDATE OR DELETE · FOR EACH ROW · ฟังก์ชัน recorder_edit_window_guard()):
--   visits                     → visits_window_guard
--   station_checks             → station_checks_window_guard
--   station_works              → station_works_window_guard
--   visit_teams                → visit_teams_window_guard
--   station_ag_removals        → station_ag_removals_window_guard
--   visit_offstation_findings  → visit_offstation_findings_window_guard
--   ไม่ครอบ: stations (แก้สถานีตรงไม่ผูกการเข้า · กล่องเดิม registered_visit_id สร้างก่อนการเข้า แต่ผลตรวจของกล่อง
--   อยู่ใน station_checks ที่ติดด่านแล้ว) · appointments (ไม่ใช่ข้อมูลบริการ · visit_id ON DELETE SET NULL)
--
-- function ใหม่: recorder_edit_window_ok(date, timestamptz DEFAULT now()) · recorder_edit_window_guard()
-- ไม่แตะ: save_service_visit_points / save_post_term_visit / audit_trigger / RLS policy เดิม (ไม่คลายสิทธิ์)
-- ⚠ ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก
-- migration เพิ่มอย่างเดียว ไม่มี UPDATE / DELETE ข้อมูลเดิม · เทส: supabase/tests/89_recorder_edit_window.test.sql
-- =====================================================================

-- =====================================================================
-- 1. helper: เดือนของวันที่อยู่ในหน้าต่าง [เดือนนี้ − 2, เดือนนี้] (เวลาไทย) หรือไม่
--    p_now ใช้ทดสอบเส้นแบ่งเที่ยงคืน · ใช้งานจริงไม่ต้องส่ง
-- =====================================================================
CREATE FUNCTION public.recorder_edit_window_ok(p_visit_date date, p_now timestamptz DEFAULT now())
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_visit_date >= (date_trunc('month', p_now AT TIME ZONE 'Asia/Bangkok') - interval '2 months')::date
     AND p_visit_date <  (date_trunc('month', p_now AT TIME ZONE 'Asia/Bangkok') + interval '1 month')::date;
$$;

COMMENT ON FUNCTION public.recorder_edit_window_ok(date, timestamptz) IS
  'M72: เดือนของ p_visit_date อยู่ใน [เดือนปัจจุบัน (Asia/Bangkok) − 2, เดือนปัจจุบัน] หรือไม่ — หน้าต่างแก้ไขของหัวหน้างาน';

REVOKE ALL ON FUNCTION public.recorder_edit_window_ok(date, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recorder_edit_window_ok(date, timestamptz) TO authenticated, service_role;

-- =====================================================================
-- 2. trigger function (ใช้ร่วมทุกตาราง)
--    SECURITY DEFINER: อ่าน visits ของแม่ได้เสมอ (ไม่ขึ้นกับ RLS) · ไม่รับค่าจากผู้เรียก ไม่เรียก set_config
-- =====================================================================
CREATE FUNCTION public.recorder_edit_window_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old   jsonb;
  v_new   jsonb;
  v_dates date[] := ARRAY[]::date[];
  v_date  date;
BEGIN
  -- host / admin / viewer / service_role / postgres (ไม่มี auth.uid()) → ไม่ติดด่านนี้
  IF current_app_role() IS DISTINCT FROM 'recorder' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    -- เลข F คำนวณโดยระบบ (renumber_station_follow_ups) — ไม่ใช่การแก้ของผู้ใช้
    IF TG_TABLE_NAME = 'station_checks' THEN
      v_old := v_old - 'follow_up_no';
      v_new := v_new - 'follow_up_no';
    END IF;
    IF v_old = v_new THEN
      RETURN NEW;
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'visits' THEN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      v_dates := v_dates || OLD.visit_date;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      v_dates := v_dates || NEW.visit_date;
    END IF;
  ELSE
    -- ตารางลูกทุกตัวมีคอลัมน์ visit_id · แม่หาไม่เจอ (cascade ที่ลบแม่ไปแล้ว) → ไม่เพิ่มวันที่ = ผ่าน
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      SELECT vi.visit_date INTO v_date FROM visits vi WHERE vi.id = (to_jsonb(OLD) ->> 'visit_id')::uuid;
      IF FOUND THEN
        v_dates := v_dates || v_date;
      END IF;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT vi.visit_date INTO v_date FROM visits vi WHERE vi.id = (to_jsonb(NEW) ->> 'visit_id')::uuid;
      IF FOUND THEN
        v_dates := v_dates || v_date;
      END IF;
    END IF;
  END IF;

  FOREACH v_date IN ARRAY v_dates LOOP
    IF NOT coalesce(recorder_edit_window_ok(v_date), false) THEN
      RAISE EXCEPTION 'recorders can only change service data dated in the current month or the 2 months before (visit date %)', v_date
        USING ERRCODE = 'RW001',
              HINT = 'หัวหน้างานแก้ไขย้อนหลังได้ไม่เกิน 3 เดือน (เดือนนี้และ 2 เดือนก่อน) · ติดต่อ PM/OM';
    END IF;
  END LOOP;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

COMMENT ON FUNCTION public.recorder_edit_window_guard() IS
  'M72: BEFORE trigger — recorder เขียนข้อมูลบริการได้เฉพาะการเข้าที่อยู่ในเดือนนี้ + ย้อน 2 เดือน (RW001)';

-- trigger function ไม่ต้องให้สิทธิ์ EXECUTE ผู้ใช้
REVOKE ALL ON FUNCTION public.recorder_edit_window_guard() FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 3. trigger — ชื่อเรียงหลังด่านเดิมของแต่ละตาราง (BEFORE trigger ทำงานตามลำดับตัวอักษร)
-- =====================================================================
CREATE TRIGGER visits_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.recorder_edit_window_guard();

CREATE TRIGGER station_checks_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.station_checks
  FOR EACH ROW EXECUTE FUNCTION public.recorder_edit_window_guard();

CREATE TRIGGER station_works_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.station_works
  FOR EACH ROW EXECUTE FUNCTION public.recorder_edit_window_guard();

CREATE TRIGGER visit_teams_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.visit_teams
  FOR EACH ROW EXECUTE FUNCTION public.recorder_edit_window_guard();

CREATE TRIGGER station_ag_removals_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.station_ag_removals
  FOR EACH ROW EXECUTE FUNCTION public.recorder_edit_window_guard();

CREATE TRIGGER visit_offstation_findings_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.visit_offstation_findings
  FOR EACH ROW EXECUTE FUNCTION public.recorder_edit_window_guard();

-- =====================================================================
-- M72b (เจ้าของตัดสิน 16 ธ.ค. 2026 ผ่าน HQ#4): หน้าต่างเดียวกันใช้กับ "ตัดสินเดือนที่ตกบริการ" ของหัวหน้างาน
--   * ตัดสิน "ไม่ชดเชย" (resolve_missed_service) / เปิดคืน (reopen_missed_service) → แถว missed_service_resolutions
--     ที่เป็นชนิด 'waived' เท่านั้น (ทั้งค่าเดิมและค่าใหม่) · แถว 'makeup' ที่เกิดจากการเข้าชดเชย ไม่ตรวจที่นี่
--     (การเข้าชดเชยถูกตรวจด้วยวันที่ของการเข้าแล้ว + MS008 เดิม)
--   * หมายเหตุเดือนที่ตก (save_missed_service_note) → missed_service_notes ทุกการเขียน/ลบ
--   * วันที่ที่ตรวจ = missed_month (เดือนที่ตก) · ไม่ใช้กับการแก้สถานีตรง / grant_post_term_service (เจ้าของตัดสิน)
--   * ไม่แทนที่ RPC ใดๆ — BEFORE trigger ตาม current_app_role() เหมือนด่านข้างบน
-- =====================================================================
CREATE FUNCTION public.recorder_missed_window_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_months date[] := ARRAY[]::date[];
  v_month  date;
BEGIN
  IF current_app_role() IS DISTINCT FROM 'recorder' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_TABLE_NAME = 'missed_service_resolutions' THEN
    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.kind = 'waived' THEN
      v_months := v_months || OLD.missed_month;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.kind = 'waived' THEN
      v_months := v_months || NEW.missed_month;
    END IF;
  ELSE   -- missed_service_notes
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      v_months := v_months || OLD.missed_month;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      v_months := v_months || NEW.missed_month;
    END IF;
  END IF;

  FOREACH v_month IN ARRAY v_months LOOP
    IF NOT coalesce(recorder_edit_window_ok(v_month), false) THEN
      RAISE EXCEPTION 'recorders can only decide missed months in the current month or the 2 months before (missed month %)', v_month
        USING ERRCODE = 'RW001',
              HINT = 'หัวหน้างานแก้ไขย้อนหลังได้ไม่เกิน 3 เดือน (เดือนนี้และ 2 เดือนก่อน) · ติดต่อ PM/OM';
    END IF;
  END LOOP;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
COMMENT ON FUNCTION public.recorder_missed_window_guard() IS
  'M72b: BEFORE trigger — recorder ตัดสิน/เปิดคืน "ไม่ชดเชย" และเขียนหมายเหตุ ได้เฉพาะเดือนที่ตกในเดือนนี้ + ย้อน 2 เดือน (RW001)';
REVOKE ALL ON FUNCTION public.recorder_missed_window_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER missed_service_resolutions_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.missed_service_resolutions
  FOR EACH ROW EXECUTE FUNCTION public.recorder_missed_window_guard();

CREATE TRIGGER missed_service_notes_window_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.missed_service_notes
  FOR EACH ROW EXECUTE FUNCTION public.recorder_missed_window_guard();
