-- =====================================================================
-- M68 นัดหมาย: บันทึกผลโทรแบบไม่ให้ดาวได้ แต่ต้องมีเหตุผล — เจ้าของ 11 ธ.ค. 2026
--     "สามารถกดแบบไม่ใช้ดาวได้ และหากไม่ให้ดาว ให้ planner พิมพ์เหตุผลมาด้วย" · เลือกตัวเลือก ก:
--     บังคับเฉพาะผลโทร "นัดสำเร็จ" (scheduled) หรือ "ขอเลื่อน" (postponed)
--     สัญญาข้อมูล: docs/2026-12-09_appointments-data-contract.md §9
--
-- สรุป logic:
--   1. appointments 2 คอลัมน์ใหม่
--      * rating_skip_code text ∈ ('customer_declined' ลูกค้าไม่ประเมิน · 'new_customer_no_prev_service' ลูกค้าใหม่
--        ยังไม่มีบริการเดือนก่อน · 'other' อื่นๆ) — ชิปเลือกเร็วบนหน้าจอ
--      * rating_skip_note text ≤ 200 (ตัดช่องว่าง) — บังคับเมื่อ code = 'other'
--      * CHECK: มีคะแนนแล้วต้องไม่มีเหตุผล · note มีได้เมื่อมี code
--   2. กติกาบังคับที่ตาราง (trigger ใหม่ `appointments_rating_skip_guard` BEFORE INSERT/UPDATE · ชื่อเรียงหลัง
--      appointments_before_write จึงเห็นค่าที่ normalize แล้ว · ไม่แทนที่ trigger เดิม) — ตรวจ "สถานะสุดท้ายของแถว":
--      * มีคะแนน (satisfaction_score) → ล้าง code / note เอง
--      * ไม่มีคะแนน + call_status ∈ (scheduled, postponed):
--          - ไม่มี code แต่สัญญาไม่มีบริการเดือนก่อน (appointment_has_prior_service = false · ให้คะแนนไม่ได้อยู่แล้ว AP008)
--            → ใส่ 'new_customer_no_prev_service' ให้เอง (ไม่ error)
--          - ไม่มี code → AP010 · code = 'other' ไม่มี note → AP011
--      * สถานะอื่น → ไม่บังคับ (เก็บตามที่ส่ง)
--      * บังคับเฉพาะ INSERT และ UPDATE ที่แตะ call_status / คะแนน / เหตุผล (แก้ช่องอื่นของแถวเก่าได้ · cloud มีนัด 1 แถว pending)
--   3. record_appointment_call: พารามิเตอร์ใหม่ท้ายสุด p_rating_skip_code / p_rating_skip_note (ส่งทั้งฟอร์ม · NULL = ล้าง)
--      DROP + CREATE (signature เปลี่ยน) · เนื้อเดิม 20261209100000 (md5 ตรง cloud) เพิ่มเฉพาะจุด "M68"
--   4. list_month_appointments: คอลัมน์ใหม่ต่อท้าย rating_skip_code / rating_skip_note · เนื้อเดิม 20261211100000 (M67)
--   * error ใหม่: AP010 กรุณาให้คะแนนความพึงพอใจ หรือเลือกเหตุผลที่ไม่ให้คะแนน · AP011 กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน
--   * ⚠ ขึ้นพร้อมหน้าจอ 0.15.2: หน้าจอเดิมไม่ส่งเหตุผล → บันทึกนัดสำเร็จ/ขอเลื่อนโดยไม่ให้ดาวจะได้ AP010
--   * ⚠ (backlog เฟส 2) ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก (ด่าน aga.appt_mode)
--   * ไม่แตะ audit_trigger / RLS / appointments_before_write · ไม่มี UPDATE / DELETE ข้อมูล
--   * เทส: supabase/tests/85_appointments_rating_skip.test.sql
-- =====================================================================

ALTER TABLE public.appointments
  ADD COLUMN rating_skip_code text,
  ADD COLUMN rating_skip_note text,
  ADD CONSTRAINT appointments_rating_skip_code_check
    CHECK (rating_skip_code IS NULL OR rating_skip_code IN ('customer_declined', 'new_customer_no_prev_service', 'other')),
  ADD CONSTRAINT appointments_rating_skip_note_length
    CHECK (rating_skip_note IS NULL OR char_length(rating_skip_note) BETWEEN 1 AND 200),
  ADD CONSTRAINT appointments_rating_skip_consistent
    CHECK ((satisfaction_score IS NULL OR rating_skip_code IS NULL)
           AND (rating_skip_note IS NULL OR rating_skip_code IS NOT NULL));

COMMENT ON COLUMN public.appointments.rating_skip_code IS
  'M68: เหตุผลที่ไม่ให้คะแนน — customer_declined · new_customer_no_prev_service · other (บังคับเมื่อนัดสำเร็จ/ขอเลื่อนแต่ไม่มีคะแนน)';
COMMENT ON COLUMN public.appointments.rating_skip_note IS 'M68: เหตุผลที่พิมพ์ (≤ 200 · บังคับเมื่อ code = other)';

CREATE FUNCTION public.appointments_rating_skip_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.rating_skip_code := nullif(btrim(NEW.rating_skip_code), '');
  NEW.rating_skip_note := nullif(btrim(NEW.rating_skip_note), '');
  IF NEW.rating_skip_code IS NULL THEN
    NEW.rating_skip_note := NULL;                            -- ข้อความไม่มีเหตุผลกำกับ = ไม่เก็บ
  END IF;
  IF char_length(NEW.rating_skip_note) > 200 THEN
    RAISE EXCEPTION 'เหตุผลที่ไม่ให้คะแนนยาวเกิน 200 ตัวอักษร' USING ERRCODE = 'AP011';
  END IF;

  IF NEW.satisfaction_score IS NOT NULL THEN
    NEW.rating_skip_code := NULL;                            -- ให้คะแนนแล้ว → ไม่มีเหตุผล
    NEW.rating_skip_note := NULL;
    RETURN NEW;
  END IF;

  IF NEW.call_status IN ('scheduled', 'postponed')
     AND (TG_OP = 'INSERT'
          OR NEW.call_status IS DISTINCT FROM OLD.call_status
          OR NEW.satisfaction_score IS DISTINCT FROM OLD.satisfaction_score
          OR NEW.rating_skip_code IS DISTINCT FROM OLD.rating_skip_code
          OR NEW.rating_skip_note IS DISTINCT FROM OLD.rating_skip_note
          OR NEW.call_count IS DISTINCT FROM OLD.call_count) THEN      -- บันทึกผลโทรครั้งใหม่ = ตรวจ
    IF NEW.rating_skip_code IS NULL
       AND NOT public.appointment_has_prior_service(NEW.contract_id, NEW.service_month) THEN
      NEW.rating_skip_code := 'new_customer_no_prev_service';
    END IF;
    IF NEW.rating_skip_code IS NULL THEN
      RAISE EXCEPTION 'กรุณาให้คะแนนความพึงพอใจ หรือเลือกเหตุผลที่ไม่ให้คะแนน' USING ERRCODE = 'AP010';
    END IF;
    IF NEW.rating_skip_code = 'other' AND NEW.rating_skip_note IS NULL THEN
      RAISE EXCEPTION 'กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน' USING ERRCODE = 'AP011';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.appointments_rating_skip_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER appointments_rating_skip_guard
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.appointments_rating_skip_guard();

-- =====================================================================
-- record_appointment_call — เนื้อเดิม 20261209100000 · เพิ่ม 2 พารามิเตอร์ (M68)
-- =====================================================================
DROP FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text);

CREATE FUNCTION public.record_appointment_call(
  p_id                   uuid,
  p_call_status          text,
  p_callback_date        date     DEFAULT NULL,
  p_appt_date            date     DEFAULT NULL,
  p_appt_time            time     DEFAULT NULL,
  p_team_id              uuid     DEFAULT NULL,
  p_note                 text     DEFAULT NULL,
  p_satisfaction_score   smallint DEFAULT NULL,
  p_satisfaction_comment text     DEFAULT NULL,
  p_rating_skip_code     text     DEFAULT NULL,             -- M68: เหตุผลที่ไม่ให้คะแนน (ตามฟอร์ม · NULL = ล้าง)
  p_rating_skip_note     text     DEFAULT NULL              -- M68
)
RETURNS public.appointments
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_app_role();
  v_cur  appointments;
  v_row  appointments;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'not allowed to write appointments' USING ERRCODE = '42501';
  END IF;

  SELECT a.* INTO v_cur FROM appointments a WHERE a.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบนัด (หรือไม่มีสิทธิ์)' USING ERRCODE = 'AP007';
  END IF;

  IF v_cur.call_status = 'done' THEN
    -- การโทรครั้งสุดท้ายหลังทำบริการ: สถานะคงเดิม
    IF p_call_status IS NOT NULL AND p_call_status <> 'done' THEN
      RAISE EXCEPTION 'งานนี้ทำแล้ว — กดยกเลิก "ทำบริการเสร็จแล้ว" ก่อนเปลี่ยนสถานะ' USING ERRCODE = 'AP005';
    END IF;
  ELSE
    IF p_call_status = 'done' THEN
      RAISE EXCEPTION 'ตั้ง "ทำแล้ว" ด้วยปุ่มทำบริการเสร็จแล้ว' USING ERRCODE = 'AP005';
    END IF;
    IF p_call_status IS NULL
       OR p_call_status NOT IN ('pending', 'unreachable', 'postponed', 'issue', 'scheduled') THEN
      RAISE EXCEPTION 'สถานะการโทรไม่ถูกต้อง' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- call_count +1 / last_called_at / ด่านวันนัด (AP009) / คะแนนเดือนก่อน (AP008) อยู่ใน trigger
  PERFORM set_config('aga.appt_mode', 'call', true);
  UPDATE appointments a
     SET call_status          = CASE WHEN v_cur.call_status = 'done' THEN 'done' ELSE p_call_status END,
         callback_date        = p_callback_date,
         appt_date            = p_appt_date,
         appt_time            = p_appt_time,
         team_id              = p_team_id,
         note                 = nullif(btrim(p_note), ''),
         satisfaction_score   = p_satisfaction_score,
         satisfaction_comment = nullif(btrim(p_satisfaction_comment), ''),
         rating_skip_code     = nullif(btrim(p_rating_skip_code), ''),     -- M68 (trigger ตรวจ/ล้างตามคะแนน)
         rating_skip_note     = nullif(btrim(p_rating_skip_note), '')      -- M68
   WHERE a.id = p_id
  RETURNING a.* INTO v_row;
  PERFORM set_config('aga.appt_mode', '', true);
  RETURN v_row;
END;
$$;

COMMENT ON FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text, text, text) IS
  'M60/M68: บันทึกผลการโทร 1 ครั้ง (call_count +1) · ช่องทั้งหมดตามฟอร์ม (NULL = ล้าง) · คะแนนเดือนก่อน (AP008) · scheduled ต้องมีวัน (AP009) · นัดสำเร็จ/ขอเลื่อนไม่มีคะแนน → ต้องมีเหตุผล (AP010/AP011) · host/admin';
REVOKE ALL ON FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text, text, text)
  TO authenticated;

-- =====================================================================
-- list_month_appointments — เนื้อเดิม 20261211100000 (M67) · เพิ่ม 2 คอลัมน์ต่อท้าย (M68)
-- =====================================================================
DROP FUNCTION public.list_month_appointments(date);

CREATE FUNCTION public.list_month_appointments(p_month date)
RETURNS TABLE (
  appointment_id       uuid,
  kind                 text,
  is_due               boolean,
  service_month        date,
  contract_id          uuid,
  contract_no          text,
  contract_status      public.contract_status,
  start_date           date,
  term_months          integer,
  last_service_month   date,
  customer_id          uuid,
  customer_name        text,
  contact_name         text,
  customer_address     text,
  customer_phone       text,
  phones               text[],
  branch_id            uuid,
  branch_name          text,
  zone_id              uuid,
  zone_name            text,
  zone_sort            integer,
  contract_team_ids    uuid[],
  call_status          text,
  call_count           integer,
  last_called_at       timestamptz,
  callback_date        date,
  appt_date            date,
  appt_time            time,
  team_id              uuid,
  planner_id           uuid,
  note                 text,
  satisfaction_score   smallint,
  satisfaction_comment text,
  rated_service_month  date,
  has_prior_service    boolean,
  done_at              timestamptz,
  updated_at           timestamptz,
  service_done_on      date,                                 -- M67: วันที่มีผลบริการ (NULL = ยังไม่ทำ)
  rating_skip_code     text,                                 -- M68: เหตุผลที่ไม่ให้คะแนน
  rating_skip_note     text                                  -- M68
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_role  text := current_app_role();
  v_month date := date_trunc('month', p_month)::date;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin', 'recorder') THEN
    RAISE EXCEPTION 'not allowed to read appointments' USING ERRCODE = '42501';
  END IF;
  IF v_month IS NULL THEN
    RAISE EXCEPTION 'p_month is required' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT ct.id AS contract_id
      FROM contracts ct
      JOIN customers cu ON cu.id = ct.customer_id
      JOIN branches  b  ON b.id = cu.branch_id
     WHERE b.division = 'central'
       AND ct.status IN ('active', 'expired_pending_collection')
       AND ct.cancelled_at IS NULL
       AND date_trunc('month', ct.start_date)::date <= v_month
       AND (date_trunc('month', ct.start_date) + make_interval(months => ct.term_months - 1))::date >= v_month
       AND NOT EXISTS (SELECT 1 FROM contract_pauses p
                        WHERE p.contract_id = ct.id
                          AND p.paused_month <= v_month
                          AND (p.resume_month IS NULL OR v_month < p.resume_month))
  ), lst AS (
    -- ต้องนัด (+ แถว routine ถ้ามีแล้ว)
    SELECT d.contract_id, a.id AS appointment_id, 'routine'::text AS kind, true AS is_due
      FROM due d
      LEFT JOIN appointments a
        ON a.contract_id = d.contract_id AND a.service_month = v_month AND a.kind = 'routine'
    UNION ALL
    -- นัดอื่นของเดือนนี้: งานพิเศษ + routine ที่สัญญาหลุดรอบภายหลัง
    SELECT a.contract_id, a.id, a.kind, false
      FROM appointments a
     WHERE a.service_month = v_month
       AND (a.kind <> 'routine' OR NOT EXISTS (SELECT 1 FROM due d WHERE d.contract_id = a.contract_id))
  )
  SELECT r.appointment_id, r.kind, r.is_due, v_month,
         ct.id, ct.contract_no, ct.status, ct.start_date, ct.term_months::int,
         (date_trunc('month', ct.start_date) + make_interval(months => ct.term_months - 1))::date,
         cu.id, cu.name, cu.contact_name, cu.address, cu.phone,
         coalesce((SELECT array_agg(ph.phone ORDER BY ph.sort_order, ph.created_at)
                     FROM customer_phones ph WHERE ph.customer_id = cu.id), '{}'),
         b.id, b.name, z.id, z.name, z.sort_order,
         coalesce((SELECT array_agg(t.team_id ORDER BY t.team_id)
                     FROM contract_teams t WHERE t.contract_id = ct.id), '{}'),
         coalesce(a.call_status, 'pending'), coalesce(a.call_count, 0), a.last_called_at, a.callback_date,
         a.appt_date, a.appt_time, a.team_id, a.planner_id, a.note,
         a.satisfaction_score, a.satisfaction_comment,
         (v_month - interval '1 month')::date,                          -- เดือนที่คะแนนของแถวนี้ประเมิน
         (date_trunc('month', ct.start_date)::date < v_month             -- = appointment_has_prior_service
          OR ct.renewed_from_contract_id IS NOT NULL),
         a.done_at, a.updated_at,
         CASE WHEN r.kind = 'routine' THEN
                -- งานประจำเดือน: ผลบริการ routine ครั้งแรกของสัญญาในรอบเดือน (การเข้าชดเชยนับเดือนที่ชดเชยให้)
                (SELECT min(v.visit_date) FROM visits v
                  WHERE v.contract_id = ct.id AND v.visit_type = 'routine'
                    AND coalesce(v.makeup_for_month, date_trunc('month', v.visit_date)::date) = v_month)
              ELSE
                -- งานพิเศษ: การเข้าครั้งแรกของสัญญา (ทุกประเภท) ตั้งแต่วันนัด (ยังไม่ลงวันนัด = วันที่สร้างนัด
                -- เวลาไทย · การเข้าก่อนมีงานนี้ไม่นับ) ถึงสิ้นเดือนถัดไป
                (SELECT min(v.visit_date) FROM visits v
                  WHERE v.contract_id = ct.id
                    AND v.visit_date >= coalesce(a.appt_date, (a.created_at AT TIME ZONE 'Asia/Bangkok')::date)
                    AND v.visit_date < (v_month + interval '2 months')::date)
         END,
         a.rating_skip_code, a.rating_skip_note                -- M68
    FROM lst r
    JOIN contracts ct ON ct.id = r.contract_id
    JOIN customers cu ON cu.id = ct.customer_id
    JOIN branches  b  ON b.id = cu.branch_id
    JOIN zones     z  ON z.id = b.zone_id
    LEFT JOIN appointments a ON a.id = r.appointment_id
   ORDER BY z.sort_order, b.name, cu.name, ct.contract_no, r.kind, a.created_at, r.appointment_id;
END;
$$;

COMMENT ON FUNCTION public.list_month_appointments(date) IS
  'M60/M67/M68: รายชื่อนัดของรอบเดือน — สัญญาส่วนกลางที่ถึงรอบบริการ (is_due) + นัดที่มีแล้วทุกแถวของเดือน · service_done_on = วันที่มีผลบริการ · rating_skip_code/note = เหตุผลที่ไม่ให้คะแนน · INVOKER (RLS ผู้เรียก)';
REVOKE ALL ON FUNCTION public.list_month_appointments(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_month_appointments(date) TO authenticated;
