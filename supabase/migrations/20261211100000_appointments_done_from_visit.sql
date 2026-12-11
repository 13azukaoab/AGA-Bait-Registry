-- =====================================================================
-- M67 นัดหมาย: "ทำบริการแล้ว" มาจากผลบริการของหัวหน้างาน ไม่ใช่ปุ่มของ Planner — เจ้าของ 11 ธ.ค. 2026
--     "ไม่ต้อง planner ไม่ต้องกดสิ เพราะหากเดือนนั้นได้ทำบริการ คือ ต้องให้หัวหน้ากรอกข้อมูล"
--     ต้องใช้ก่อน Planner เริ่ม 14 ธ.ค. · ดึงส่วนเล็กของเฟส 2 มาก่อน (คำนวณสด ไม่มี trigger บน visits ไม่เขียน appointments)
--
-- สรุป logic:
--   1. `list_month_appointments` คืนคอลัมน์ใหม่ต่อท้าย `service_done_on date` (NULL = ยังไม่มีผลบริการ)
--      * งานประจำเดือน (routine): วันที่ของผลบริการ visit_type 'routine' ครั้งแรกของสัญญาในรอบเดือนนั้น
--        (การเข้าชดเชยนับเดือนที่ชดเชยให้ = makeup_for_month · ตรงกับการนับ "ตกบริการ")
--      * งานพิเศษ (new / renew / complain / follow_up): การเข้าครั้งแรกของสัญญา ทุกประเภท ตั้งแต่วันนัด
--        (ยังไม่ลงวันนัด = ตั้งแต่วันที่สร้างนัด เวลาไทย) และก่อนสิ้นเดือนถัดไป — เหตุผล: งานพิเศษเกิดหลังโทรนัด
--        · ข้อจำกัด: การเข้าครั้งเดียวอาจทำให้งานพิเศษหลายงานของสัญญาเดียวกันในช่วงนั้นขึ้น "ทำแล้ว" พร้อมกัน (เฟส 2 ผูก visit_id)
--        การเข้าก่อนวันนัดเป็นของงานอื่น · นัดปลายเดือนแล้วทำต้นเดือนถัดไปยังนับได้ · ไม่ผูกประเภทการเข้า
--        เพราะงานพิเศษแต่ละแบบลงผลบริการได้หลายประเภท (problem / follow_up / routine)
--      * เนื้อเดิมจาก 20261209100000 (md5 ตรง cloud ก่อนเขียน) · DROP + CREATE เพราะผลลัพธ์เพิ่มคอลัมน์ (สิทธิ์ตั้งใหม่ตามเดิม)
--      * SECURITY INVOKER เดิม → อ่าน visits ตาม RLS ของผู้เรียก (host/admin/recorder · viewer เรียกฟังก์ชันไม่ได้อยู่แล้ว)
--        ไม่เปิดข้อมูลการเข้าเกินที่ผู้เรียกอ่าน visits ได้เอง · คืนแค่วันที่ ไม่คืนรายละเอียดการเข้า
--   2. ถอนสิทธิ์เรียก `set_appointment_done` จาก authenticated (เก็บฟังก์ชันไว้ใช้เฟส 2) → ตั้ง call_status 'done'
--      ด้วยมือไม่ได้แล้ว (trigger ของตารางกันทางอื่นอยู่แล้ว AP005) · cloud ตอนนี้ไม่มีนัดที่ done → ไม่ต้องย้ายข้อมูล
--      call_status / done_at / done_by คงไว้ในตาราง (เฟส 2: ปิดนัดอัตโนมัติจากผลบริการ + visit_id)
--   * ⚠ (backlog เฟส 2) ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก — กันข้ามด่าน aga.appt_mode
--     ของ appointments_before_write (และ GUC aga.* อื่นที่ด่านใช้)
--   * ไม่แตะ trigger / RLS / audit_trigger · ไม่มี UPDATE / DELETE ข้อมูล · เทส: supabase/tests/84_appointments_done_from_visit.test.sql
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
  service_done_on      date                                  -- M67: วันที่มีผลบริการ (NULL = ยังไม่ทำ)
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
         END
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
  'M60/M67: รายชื่อนัดของรอบเดือน — สัญญาส่วนกลางที่ถึงรอบบริการ (is_due) + นัดที่มีแล้วทุกแถวของเดือน · appointment_id NULL = ยังไม่เคยบันทึก · rated_service_month / has_prior_service = คะแนนเดือนก่อน · service_done_on = วันที่มีผลบริการ (ทำแล้ว) · INVOKER (RLS ผู้เรียก)';
REVOKE ALL ON FUNCTION public.list_month_appointments(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_month_appointments(date) TO authenticated;

-- ปุ่ม "ทำบริการเสร็จแล้ว" เลิกใช้ (เก็บฟังก์ชันไว้เฟส 2)
REVOKE EXECUTE ON FUNCTION public.set_appointment_done(uuid, boolean) FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.set_appointment_done(uuid, boolean) IS
  'M67: ปิดการใช้งาน (ถอน EXECUTE จาก authenticated) — "ทำแล้ว" มาจากผลบริการ (list_month_appointments.service_done_on) · เก็บไว้ให้เฟส 2';
