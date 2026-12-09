-- =====================================================================
-- M60 นัดหมาย เฟส 1 (สเปค docs/superpowers/specs/2026-12-09-appointments-design.md §6 · §10)
--     เริ่มใช้ 14 ธ.ค. 2026 · เจ้าของ 9 ธ.ค. 2026 "ได้ เริ่มเลย"
--
-- สรุป logic (ทีมอ่านตรงนี้ก่อน · สัญญาข้อมูลให้หน้าจอ: docs/2026-12-09_appointments-data-contract.md):
--   1. ตาราง `appointments` = 1 แถว / สัญญา / รอบเดือน (kind 'routine') + งานพิเศษ (new / renew / complain / follow_up)
--      * routine ซ้ำไม่ได้ (unique บางส่วน contract_id + service_month where kind='routine')
--      * งานพิเศษ มีได้หลายแถวต่อสัญญาต่อเดือน · ต้องอ้างสัญญาที่มีอยู่แล้วเสมอ (M4: ยังไม่เปิดงาน → แอดมินเปิดงานก่อน)
--      * service_month = วันที่ 1 ของรอบเดือน · appt_time ทุก 30 นาที (R6) · ทีม = teams ปัจจุบัน (ไม่แตะ teams)
--      * call_status: pending รอนัด · unreachable ติดต่อไม่ได้ · postponed ขอเลื่อน · issue มีประเด็น
--                     · scheduled นัดสำเร็จ (ต้องมี appt_date) · done ทำแล้ว
--      * done_at / done_by ตั้งเองใน trigger ตาม call_status ('done' ↔ มีค่า) — เฟส 1 Planner กด "ทำบริการเสร็จแล้ว" เอง
--      * คะแนนความพึงพอใจ 1–5 + ความเห็น อยู่ในแถวเดียวกัน (Q13) = **ลูกค้าประเมินบริการเดือนก่อน**
--        (เจ้าของ 9 ธ.ค. 2026 "การให้คะแนนความพึงพอใจ คือการประเมินของลูกค้า เดือนที่แล้ว")
--        · กรอกได้ทุกครั้งที่บันทึกผลโทร ไม่ต้องรอ done · rated_service_month = service_month − 1 เดือน (trigger ตั้งเอง)
--        · สัญญาที่ไม่มีบริการเดือนก่อน (เริ่มเดือนนี้หรือหลังจากนี้ และไม่ใช่สัญญาต่ออายุ) → ให้คะแนนไม่ได้ (AP008)
--      * เผื่อเฟส 2: visit_id (ปิดนัดอัตโนมัติจากผลบริการ) · day_order (ลำดับในวัน) — ยังไม่มีอะไรตั้งให้
--   2. รายชื่อ "ต้องนัด" ไม่สร้างแถวล่วงหน้า — RPC `list_month_appointments(p_month)` คำนวณสด:
--      สัญญาส่วนกลาง (branches.division='central') status active/expired_pending_collection ไม่ยกเลิก
--      และเดือนนั้นอยู่ในช่วง [เดือนเริ่ม, เดือนเริ่ม + term_months − 1] (กติกาเดียวกับ serviceMonthsForTerm / หน้า /service)
--      ไม่นับเดือนที่พักสัญญา (contract_pauses · M29) · LEFT JOIN แถว routine ที่มีแล้ว
--      + รวมแถวนัดทุกแถวของเดือนนั้นที่ไม่อยู่ในชุดข้างบน (งานพิเศษ / สัญญาที่หลุดรอบภายหลัง → is_due = false)
--      แถวจริงสร้างตอนบันทึกครั้งแรกด้วย `ensure_routine_appointment` (idempotent · ON CONFLICT DO NOTHING)
--      → ไม่มีแถวค้างเมื่อสัญญาเปลี่ยน · กดซ้ำ/สองคนกดพร้อมกันได้แถวเดียว
--   3. `record_appointment_call` = บันทึกผลการโทร 1 ครั้ง (ฟอร์มเดียว Q13): call_count +1 · last_called_at = now()
--      ตั้งช่องตามฟอร์มทั้งชุด (ค่า NULL = ล้างช่อง · รวมคะแนน/ความเห็น) · ห้ามตั้ง 'done' ที่นี่ (ใช้ set_appointment_done)
--      · งานที่ done แล้ว: สถานะคงเดิม รับคะแนน/ความเห็น/หมายเหตุ (การโทรครั้งสุดท้าย)
--   4. สิทธิ์ (RLS) — viewer / anon อ่านไม่ได้ (มีชื่อ/เบอร์ลูกค้า · กฎข้อ 2 CLAUDE.md)
--      * อ่าน: host ทุกแถว · admin / recorder เฉพาะสัญญาในขอบเขต (contract_in_scope)
--      * เขียน (insert/update/delete): host ทุกแถว · admin เฉพาะสัญญาในขอบเขต · recorder อ่านอย่างเดียว (ปฏิทิน)
--      * RPC ทุกตัว SECURITY INVOKER → RLS ของผู้เรียกบังคับเหมือนเรียก REST ตรง
--   5. audit: trigger `audit_appointments` เรียก audit_trigger() ทุก insert/update/delete
--      ⚠ **แทนที่ audit_trigger()** (เนื้อล่าสุด 20261115150000_customer_contacts.sql) — คัดลอกทั้งตัว
--        เพิ่มแค่ WHEN 'appointments' → contract_id + month_key = service_month (branch หาจากสัญญาตามเดิม)
--        ตารางอื่นได้ผลเหมือนเดิมทุกตัวอักษร · แก้ audit_trigger รอบหน้า ต้องต่อจากไฟล์นี้
--      · ประวัติการโทรรายครั้ง = แถว audit ของ appointments (ยังไม่มีตาราง appointment_calls ในเฟส 1)
--   6. ด่านใน trigger `appointments_before_write` (SECURITY DEFINER · ถอน EXECUTE) — **กติกาบังคับที่ตาราง**
--      (เจ้าของ 9 ธ.ค. 2026 ล็อกประตูหลัง: admin เขียน REST ตรงได้ ต้องเลี่ยงกติกาใน RPC ไม่ได้):
--      created_by / updated_by / updated_at ตั้งเอง · planner_id ว่างตอนสร้าง + ผู้สร้างเป็น admin → ตัวเอง
--      planner ต้องเป็นบัญชีที่ใช้งานอยู่ role admin/host (AP002) · ทีมต้อง is_active (AP003)
--      · ห้ามเปลี่ยน contract_id / kind / service_month / created_by หลังสร้าง (AP004)
--      · INSERT งาน routine ต้องถึงรอบ (AP001 · helper appointment_contract_due ชุดเดียวกับ ensure_routine_appointment)
--      · เข้า/ออกสถานะ 'done' ได้เฉพาะผ่าน set_appointment_done (AP005)
--      · call_count / last_called_at ตั้งเองเสมอ: INSERT = 0 / NULL · +1 เฉพาะผ่าน record_appointment_call · ทางอื่นคงค่าเดิม
--      · scheduled ต้องมีวันนัด (AP009 · ก่อนถึง CHECK จะได้รหัสที่หน้าจอแปลได้)
--      · คะแนน/ความเห็น → rated_service_month + satisfaction_at ตั้งเอง · ไม่มีบริการเดือนก่อน → AP008
--      RPC บอก trigger ว่า "มาจากปุ่มไหน" ด้วย GUC ระดับ transaction `aga.appt_mode` ('call' / 'done')
--      ตั้งก่อน UPDATE แล้วล้างทันทีหลัง UPDATE · ผู้ใช้ตั้ง GUC เองผ่าน REST ไม่ได้ (set_config ไม่อยู่ใน schema ที่เปิด)
--   * error: AP001 สัญญาไม่ถึงรอบบริการเดือนนี้ · AP002 Planner ไม่ถูกต้อง · AP003 ทีมไม่ใช้งาน
--     · AP004 แก้ช่องตั้งต้นไม่ได้ · AP005 ตั้ง/ยกเลิก 'ทำแล้ว' ต้องใช้ปุ่มทำบริการเสร็จ
--     · AP006 (เลิกใช้ — เดิม "ให้คะแนนได้เมื่อทำแล้ว") · AP007 ไม่พบนัด (หรือไม่มีสิทธิ์)
--     · AP008 ยังไม่มีบริการเดือนก่อน (ให้คะแนนไม่ได้) · AP009 กรุณาใส่วันนัด
--     · 42501 ไม่มีสิทธิ์ · 22023 ค่าไม่ถูกต้อง
--   * ไม่แตะ teams / contracts / RLS ตารางเดิม
--   * เทส: supabase/tests/74_appointments.test.sql
-- =====================================================================

-- =====================================================================
-- 1. ตาราง
-- =====================================================================
CREATE TABLE public.appointments (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id          uuid NOT NULL REFERENCES public.contracts (id) ON DELETE CASCADE,
  kind                 text NOT NULL DEFAULT 'routine',
  service_month        date NOT NULL,
  call_status          text NOT NULL DEFAULT 'pending',
  call_count           integer NOT NULL DEFAULT 0,
  last_called_at       timestamptz,
  callback_date        date,
  appt_date            date,
  appt_time            time,
  team_id              uuid REFERENCES public.teams (id),
  planner_id           uuid REFERENCES public.profiles (user_id) ON DELETE SET NULL,
  note                 text,
  satisfaction_score   smallint,
  satisfaction_comment text,
  satisfaction_at      timestamptz,
  rated_service_month  date,                                                     -- เดือนบริการที่ลูกค้าประเมิน (= service_month − 1)
  done_at              timestamptz,
  done_by              uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  visit_id             uuid REFERENCES public.visits (id) ON DELETE SET NULL,   -- เฟส 2: ปิดนัดอัตโนมัติ
  day_order            integer,                                                  -- เฟส 2: ลำดับในวัน
  created_by           uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointments_kind_check
    CHECK (kind IN ('routine', 'new', 'renew', 'complain', 'follow_up')),
  CONSTRAINT appointments_service_month_first_day
    CHECK (service_month = date_trunc('month', service_month)::date),
  CONSTRAINT appointments_call_status_check
    CHECK (call_status IN ('pending', 'unreachable', 'postponed', 'issue', 'scheduled', 'done')),
  CONSTRAINT appointments_call_count_check CHECK (call_count >= 0),
  CONSTRAINT appointments_scheduled_has_date
    CHECK (call_status <> 'scheduled' OR appt_date IS NOT NULL),
  CONSTRAINT appointments_time_half_hour
    CHECK (appt_time IS NULL
           OR (extract(minute FROM appt_time) IN (0, 30) AND extract(second FROM appt_time) = 0)),
  CONSTRAINT appointments_time_needs_date CHECK (appt_time IS NULL OR appt_date IS NOT NULL),
  CONSTRAINT appointments_done_consistent
    CHECK ((call_status = 'done') = (done_at IS NOT NULL)),
  CONSTRAINT appointments_score_range
    CHECK (satisfaction_score IS NULL OR satisfaction_score BETWEEN 1 AND 5),
  CONSTRAINT appointments_note_length CHECK (note IS NULL OR char_length(note) <= 1000),
  CONSTRAINT appointments_comment_length
    CHECK (satisfaction_comment IS NULL OR char_length(satisfaction_comment) <= 1000),
  CONSTRAINT appointments_day_order_check CHECK (day_order IS NULL OR day_order >= 1),
  CONSTRAINT appointments_rated_month_consistent
    CHECK ((satisfaction_score IS NULL AND satisfaction_comment IS NULL) = (rated_service_month IS NULL)
           AND (rated_service_month IS NULL
                OR rated_service_month = (service_month - interval '1 month')::date))
);

COMMENT ON TABLE public.appointments IS
  'M60 นัดหมาย: 1 แถว/สัญญา/รอบเดือน (routine) + งานพิเศษ · รายชื่อต้องนัดคำนวณสดใน list_month_appointments · ดูหัวไฟล์ 20261209100000';
COMMENT ON COLUMN public.appointments.kind IS 'routine งานประจำเดือน · new · renew · complain · follow_up (ติดตามผล)';
COMMENT ON COLUMN public.appointments.service_month IS 'รอบเดือน (วันที่ 1 ของเดือน)';
COMMENT ON COLUMN public.appointments.call_status IS
  'pending รอนัด · unreachable ติดต่อไม่ได้ · postponed ขอเลื่อน · issue มีประเด็น · scheduled นัดสำเร็จ · done ทำแล้ว';
COMMENT ON COLUMN public.appointments.appt_time IS 'เวลานัด ทุก 30 นาที (R6) · ต้องมี appt_date';
COMMENT ON COLUMN public.appointments.done_at IS 'ตั้งเองใน trigger เมื่อ call_status = done · เฟส 1 Planner กดเอง';
COMMENT ON COLUMN public.appointments.satisfaction_score IS
  'คะแนนที่ลูกค้าประเมินบริการเดือนก่อน (rated_service_month) 1–5 · กรอกตอนโทรนัด ไม่ผูกกับ done';
COMMENT ON COLUMN public.appointments.rated_service_month IS
  'เดือนบริการที่คะแนน/ความเห็นนี้ประเมิน = service_month − 1 เดือน · trigger ตั้งเอง · NULL = ยังไม่มีคะแนน/ความเห็น';
COMMENT ON COLUMN public.appointments.call_count IS 'จำนวนครั้งที่โทร · trigger ตั้งเอง (+1 เฉพาะผ่าน record_appointment_call)';
COMMENT ON COLUMN public.appointments.visit_id IS 'เฟส 2: ผลบริการที่ปิดนัดนี้ (ยังไม่มีอะไรตั้งให้)';
COMMENT ON COLUMN public.appointments.day_order IS 'เฟส 2: ลำดับงานในวันของทีม';

CREATE UNIQUE INDEX appointments_routine_unique
  ON public.appointments (contract_id, service_month) WHERE kind = 'routine';
CREATE INDEX appointments_month_idx    ON public.appointments (service_month);
CREATE INDEX appointments_date_idx     ON public.appointments (appt_date) WHERE appt_date IS NOT NULL;
CREATE INDEX appointments_team_day_idx ON public.appointments (team_id, appt_date) WHERE team_id IS NOT NULL;
CREATE INDEX appointments_planner_idx  ON public.appointments (planner_id) WHERE planner_id IS NOT NULL;
CREATE INDEX appointments_contract_idx ON public.appointments (contract_id);

-- =====================================================================
-- 2. ด่านก่อนเขียน
-- =====================================================================

-- 2a. สัญญาถึงรอบบริการเดือนนี้ไหม (ใช้ใน trigger + ensure_routine_appointment)
--     ⚠ กติกา "ถึงรอบ" ชุดเดียวกับ CTE due ใน list_month_appointments — แก้ที่หนึ่ง ต้องแก้อีกที่ด้วย
--     INVOKER: เรียกจาก trigger (DEFINER) อ่านได้ทุกสัญญา · เรียกจาก RPC ของผู้ใช้ → ติด RLS (= "ไม่พบ/ไม่มีสิทธิ์")
CREATE FUNCTION public.appointment_contract_due(p_contract_id uuid, p_month date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM contracts ct
      JOIN customers cu ON cu.id = ct.customer_id
      JOIN branches  b  ON b.id = cu.branch_id
     WHERE ct.id = p_contract_id
       AND b.division = 'central'
       AND ct.status IN ('active', 'expired_pending_collection')
       AND ct.cancelled_at IS NULL
       AND date_trunc('month', ct.start_date)::date <= date_trunc('month', p_month)::date
       AND (date_trunc('month', ct.start_date) + make_interval(months => ct.term_months - 1))::date
           >= date_trunc('month', p_month)::date
       AND NOT EXISTS (SELECT 1 FROM contract_pauses p
                        WHERE p.contract_id = ct.id
                          AND p.paused_month <= date_trunc('month', p_month)::date
                          AND (p.resume_month IS NULL OR date_trunc('month', p_month)::date < p.resume_month)))
$$;
REVOKE ALL ON FUNCTION public.appointment_contract_due(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.appointment_contract_due(uuid, date) TO authenticated;

-- 2b. สัญญามีบริการเดือนก่อน p_month ไหม (ให้คะแนนความพึงพอใจได้ไหม · เจ้าของ 9 ธ.ค. 2026)
--     มี = เดือนเริ่มสัญญาอยู่ก่อนเดือนนี้ · หรือเป็นสัญญาต่ออายุ (renewed_from_contract_id → บริการเดือนก่อนมาจากสัญญาเดิม)
--     ไม่ดูเดือนพักสัญญา (เดือนก่อนพัก = ลูกค้ายังประเมินบริการครั้งล่าสุดได้)
CREATE FUNCTION public.appointment_has_prior_service(p_contract_id uuid, p_month date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM contracts ct
     WHERE ct.id = p_contract_id
       AND (date_trunc('month', ct.start_date)::date < date_trunc('month', p_month)::date
            OR ct.renewed_from_contract_id IS NOT NULL))
$$;
REVOKE ALL ON FUNCTION public.appointment_has_prior_service(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.appointment_has_prior_service(uuid, date) TO authenticated;

-- 2c. trigger ก่อนเขียน — กติกาทั้งหมดบังคับที่นี่ (REST ตรง / RPC ได้ผลเหมือนกัน)
CREATE FUNCTION public.appointments_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_role      text;
  v_mode      text := coalesce(current_setting('aga.appt_mode', true), '');   -- 'call' / 'done' จาก RPC
  v_was_done  boolean := (TG_OP = 'UPDATE' AND OLD.call_status = 'done');
  v_rate_chg  boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(v_uid, NEW.created_by);
    NEW.created_at := clock_timestamp();
    IF NEW.planner_id IS NULL AND v_uid IS NOT NULL THEN
      SELECT p.role::text INTO v_role FROM profiles p WHERE p.user_id = v_uid AND p.is_active;
      IF v_role = 'admin' THEN NEW.planner_id := v_uid; END IF;
    END IF;
    -- งานประจำเดือนต้องถึงรอบ (กัน INSERT ตรงข้าม ensure_routine_appointment)
    IF NEW.kind = 'routine' AND NOT public.appointment_contract_due(NEW.contract_id, NEW.service_month) THEN
      RAISE EXCEPTION 'สัญญานี้ไม่ถึงรอบบริการเดือนนี้ — ใช้ "+ งานพิเศษ" แทน' USING ERRCODE = 'AP001';
    END IF;
  ELSE
    IF NEW.contract_id IS DISTINCT FROM OLD.contract_id
       OR NEW.kind IS DISTINCT FROM OLD.kind
       OR NEW.service_month IS DISTINCT FROM OLD.service_month
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'แก้สัญญา / ประเภทงาน / รอบเดือน / ผู้สร้าง ของนัดไม่ได้ — ลบแล้วสร้างใหม่'
        USING ERRCODE = 'AP004';
    END IF;
  END IF;

  NEW.updated_by := coalesce(v_uid, NEW.updated_by);
  NEW.updated_at := clock_timestamp();

  -- จำนวนครั้งที่โทร: ระบบนับเอง (+1 เฉพาะผ่าน record_appointment_call)
  IF TG_OP = 'INSERT' THEN
    NEW.call_count     := 0;
    NEW.last_called_at := NULL;
  ELSIF v_mode = 'call' THEN
    NEW.call_count     := OLD.call_count + 1;
    NEW.last_called_at := clock_timestamp();
  ELSE
    NEW.call_count     := OLD.call_count;
    NEW.last_called_at := OLD.last_called_at;
  END IF;

  -- Planner ต้องเป็นบัญชีที่ใช้งานอยู่ ตำแหน่ง admin / host
  IF NEW.planner_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.planner_id IS DISTINCT FROM OLD.planner_id)
     AND NOT EXISTS (SELECT 1 FROM profiles p
                      WHERE p.user_id = NEW.planner_id AND p.is_active AND p.role IN ('admin', 'host')) THEN
    RAISE EXCEPTION 'Planner ต้องเป็นบัญชีแอดมินหรือ PM ที่ใช้งานอยู่' USING ERRCODE = 'AP002';
  END IF;

  -- ทีมต้องใช้งานอยู่ (ตรวจเฉพาะตอนตั้ง/เปลี่ยน · ทีมที่ถูกพักภายหลังไม่ทำให้แถวเดิมแก้ไม่ได้)
  IF NEW.team_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.team_id IS DISTINCT FROM OLD.team_id)
     AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.id = NEW.team_id AND t.is_active) THEN
    RAISE EXCEPTION 'ทีมนี้ไม่ได้ใช้งานอยู่' USING ERRCODE = 'AP003';
  END IF;

  -- นัดสำเร็จต้องมีวันนัด (ก่อน CHECK appointments_scheduled_has_date → ได้รหัสที่หน้าจอแปลได้)
  IF NEW.call_status = 'scheduled' AND NEW.appt_date IS NULL THEN
    RAISE EXCEPTION 'กรุณาใส่วันนัด' USING ERRCODE = 'AP009';
  END IF;

  -- เข้า/ออก "ทำแล้ว" ได้เฉพาะปุ่มทำบริการเสร็จแล้ว (set_appointment_done)
  IF (NEW.call_status = 'done') <> v_was_done AND v_mode <> 'done' THEN
    RAISE EXCEPTION 'ตั้งหรือยกเลิก "ทำแล้ว" ด้วยปุ่มทำบริการเสร็จแล้ว' USING ERRCODE = 'AP005';
  END IF;

  -- ทำแล้ว ↔ done_at
  IF NEW.call_status = 'done' THEN
    IF NOT v_was_done THEN
      NEW.done_at := clock_timestamp();
      NEW.done_by := v_uid;
    ELSE
      NEW.done_at := OLD.done_at;
      NEW.done_by := OLD.done_by;
    END IF;
  ELSE
    NEW.done_at := NULL;
    NEW.done_by := NULL;
  END IF;

  -- คะแนนความพึงพอใจ = ลูกค้าประเมินบริการเดือนก่อน (ไม่ผูกกับ done)
  NEW.satisfaction_comment := nullif(btrim(NEW.satisfaction_comment), '');
  IF NEW.satisfaction_score IS NULL AND NEW.satisfaction_comment IS NULL THEN
    NEW.satisfaction_at     := NULL;
    NEW.rated_service_month := NULL;
  ELSE
    NEW.rated_service_month := (NEW.service_month - interval '1 month')::date;
    v_rate_chg := TG_OP = 'INSERT'
                  OR NEW.satisfaction_score   IS DISTINCT FROM OLD.satisfaction_score
                  OR NEW.satisfaction_comment IS DISTINCT FROM OLD.satisfaction_comment;
    IF v_rate_chg THEN
      IF NOT public.appointment_has_prior_service(NEW.contract_id, NEW.service_month) THEN
        RAISE EXCEPTION 'ยังไม่มีบริการเดือนก่อน — ให้คะแนนความพึงพอใจไม่ได้' USING ERRCODE = 'AP008';
      END IF;
      NEW.satisfaction_at := clock_timestamp();
    ELSE
      NEW.satisfaction_at := OLD.satisfaction_at;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER appointments_before_write
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.appointments_before_write();

REVOKE ALL ON FUNCTION public.appointments_before_write() FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 3. RLS + GRANT
-- =====================================================================
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

CREATE POLICY appointments_select ON public.appointments FOR SELECT TO authenticated
  USING ((SELECT public.is_host())
         OR ((SELECT public.current_app_role()) IN ('admin', 'recorder')
             AND public.contract_in_scope(contract_id)));

CREATE POLICY appointments_insert ON public.appointments FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_host())
              OR ((SELECT public.current_app_role()) = 'admin' AND public.contract_in_scope(contract_id)));

CREATE POLICY appointments_update ON public.appointments FOR UPDATE TO authenticated
  USING ((SELECT public.is_host())
         OR ((SELECT public.current_app_role()) = 'admin' AND public.contract_in_scope(contract_id)))
  WITH CHECK ((SELECT public.is_host())
              OR ((SELECT public.current_app_role()) = 'admin' AND public.contract_in_scope(contract_id)));

CREATE POLICY appointments_delete ON public.appointments FOR DELETE TO authenticated
  USING ((SELECT public.is_host())
         OR ((SELECT public.current_app_role()) = 'admin' AND public.contract_in_scope(contract_id)));

REVOKE ALL ON public.appointments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.appointments TO authenticated;
GRANT ALL ON public.appointments TO service_role;

-- =====================================================================
-- 4. audit — แทนที่ audit_trigger() (ต่อจาก 20261115150000_customer_contacts.sql · เพิ่ม WHEN 'appointments')
-- =====================================================================
CREATE OR REPLACE FUNCTION public.audit_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old        jsonb;
  v_new        jsonb;
  v_rec        jsonb;
  v_row_id     uuid;
  v_branch     uuid;
  v_contract   uuid;
  v_month      text;
  v_visit_date date;
  v_actor_pos  text;   -- M21
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN v_old := to_jsonb(OLD); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN v_new := to_jsonb(NEW); END IF;

  -- เลข F ที่ระบบคำนวณใหม่ ไม่ใช่การแก้ของคน → ไม่ลง (กัน "แก้หลังปิดเดือน" พอง)
  IF TG_TABLE_NAME = 'station_checks' AND TG_OP = 'UPDATE'
     AND (v_old - 'follow_up_no') = (v_new - 'follow_up_no') THEN
    RETURN NULL;
  END IF;

  v_rec := COALESCE(v_new, v_old);

  -- tables without an "id" column (contract_teams, visit_teams, snapshots, closures) yield NULL
  v_row_id := NULLIF(v_rec ->> 'id', '')::uuid;

  CASE TG_TABLE_NAME
    WHEN 'customers' THEN
      v_branch := (v_rec ->> 'branch_id')::uuid;
    WHEN 'contracts' THEN
      v_contract := v_row_id;
      SELECT cu.branch_id INTO v_branch
        FROM public.customers cu WHERE cu.id = (v_rec ->> 'customer_id')::uuid;
    WHEN 'contract_teams', 'stations', 'contract_files' THEN
      v_contract := (v_rec ->> 'contract_id')::uuid;
    WHEN 'visits' THEN
      v_contract := (v_rec ->> 'contract_id')::uuid;
      v_month    := to_char((v_rec ->> 'visit_date')::date, 'YYYY-MM');
    WHEN 'missed_service_resolutions' THEN   -- M18: ค้นตามสัญญา + เดือนที่ตก
      v_contract := (v_rec ->> 'contract_id')::uuid;
      v_month    := to_char((v_rec ->> 'missed_month')::date, 'YYYY-MM');
    WHEN 'station_checks', 'visit_teams', 'station_works' THEN
      SELECT v.contract_id, v.visit_date INTO v_contract, v_visit_date
        FROM public.visits v WHERE v.id = (v_rec ->> 'visit_id')::uuid;
      v_month := to_char(v_visit_date, 'YYYY-MM');
    WHEN 'monthly_branch_snapshots' THEN
      v_branch := (v_rec ->> 'branch_id')::uuid;
      v_month  := public.normalize_month_key(v_rec ->> 'month_key');
    WHEN 'month_closures' THEN
      v_month := public.normalize_month_key(v_rec ->> 'month_key');
    WHEN 'profiles' THEN                     -- M21: row_id = user_id ของบัญชีที่ถูกแก้
      v_row_id := NULLIF(v_rec ->> 'user_id', '')::uuid;
    WHEN 'customer_phones' THEN              -- M19a: เบอร์โทรลูกค้า → สาขาของลูกค้า
      SELECT cu.branch_id INTO v_branch
        FROM public.customers cu WHERE cu.id = (v_rec ->> 'customer_id')::uuid;
    WHEN 'missed_service_notes' THEN         -- M19a (คำขอ M24): ค้นตามสัญญา + เดือนที่ตก
      v_contract := (v_rec ->> 'contract_id')::uuid;
      v_month    := to_char((v_rec ->> 'missed_month')::date, 'YYYY-MM');
    WHEN 'appointments' THEN                 -- M60: นัดหมาย → สัญญา + รอบเดือน
      v_contract := (v_rec ->> 'contract_id')::uuid;
      v_month    := to_char((v_rec ->> 'service_month')::date, 'YYYY-MM');
    ELSE
      NULL;
  END CASE;

  IF v_branch IS NULL AND v_contract IS NOT NULL THEN
    SELECT cu.branch_id INTO v_branch
      FROM public.contracts c
      JOIN public.customers cu ON cu.id = c.customer_id
     WHERE c.id = v_contract;
  END IF;

  -- M21: ตำแหน่งของผู้แก้ ณ ตอนนี้ (ไม่มีผู้ใช้ → NULL)
  IF auth.uid() IS NOT NULL THEN
    SELECT p.position_code INTO v_actor_pos FROM public.profiles p WHERE p.user_id = auth.uid();
  END IF;

  INSERT INTO public.audit_log
    (table_name, row_id, action, old_data, new_data, changed_by, branch_id, contract_id, month_key,
     actor_position_code)                                                         -- M21
  VALUES
    (TG_TABLE_NAME, v_row_id, lower(TG_OP)::public.audit_action, v_old, v_new, auth.uid(),
     v_branch, v_contract, v_month,
     v_actor_pos);                                                                -- M21

  RETURN NULL; -- AFTER trigger: return value ignored
END;
$$;

REVOKE ALL ON FUNCTION public.audit_trigger() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER audit_appointments
  AFTER INSERT OR UPDATE OR DELETE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

-- =====================================================================
-- 5. RPC
-- =====================================================================

-- 5a. รายชื่อของรอบเดือน (ต้องนัด + นัดที่มีแล้ว) — คำนวณสด ไม่สร้างแถว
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
  updated_at           timestamptz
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
         a.done_at, a.updated_at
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
  'M60: รายชื่อนัดของรอบเดือน — สัญญาส่วนกลางที่ถึงรอบบริการ (is_due) + นัดที่มีแล้วทุกแถวของเดือน · appointment_id NULL = ยังไม่เคยบันทึก · rated_service_month = เดือนที่คะแนนประเมิน · has_prior_service = ให้คะแนนได้ · INVOKER (RLS ผู้เรียก)';
REVOKE ALL ON FUNCTION public.list_month_appointments(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_month_appointments(date) TO authenticated;

-- 5b. สร้างแถว routine ของสัญญา + เดือน (idempotent) แล้วคืนแถว
CREATE FUNCTION public.ensure_routine_appointment(p_contract_id uuid, p_month date)
RETURNS public.appointments
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role  text := current_app_role();
  v_month date := date_trunc('month', p_month)::date;
  v_row   appointments;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'not allowed to write appointments' USING ERRCODE = '42501';
  END IF;
  IF p_contract_id IS NULL OR v_month IS NULL THEN
    RAISE EXCEPTION 'contract and month are required' USING ERRCODE = '22023';
  END IF;

  -- ด่านเดียวกับ trigger (เรียกแบบ INVOKER → สัญญานอกขอบเขต = ไม่พบ) · ข้อความบอก "หรือไม่มีสิทธิ์" ด้วย
  IF NOT public.appointment_contract_due(p_contract_id, v_month) THEN
    RAISE EXCEPTION 'สัญญานี้ไม่ถึงรอบบริการเดือนนี้ (หรือไม่พบ/ไม่มีสิทธิ์) — ใช้ "+ งานพิเศษ" แทน'
      USING ERRCODE = 'AP001';
  END IF;

  INSERT INTO appointments (contract_id, kind, service_month)
  VALUES (p_contract_id, 'routine', v_month)
  ON CONFLICT (contract_id, service_month) WHERE kind = 'routine' DO NOTHING;

  SELECT a.* INTO v_row FROM appointments a
   WHERE a.contract_id = p_contract_id AND a.service_month = v_month AND a.kind = 'routine';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบนัด (หรือไม่มีสิทธิ์)' USING ERRCODE = 'AP007';
  END IF;
  RETURN v_row;
END;
$$;

COMMENT ON FUNCTION public.ensure_routine_appointment(uuid, date) IS
  'M60: สร้างแถวนัดประจำเดือนถ้ายังไม่มี (ON CONFLICT DO NOTHING) แล้วคืนแถว · host/admin · AP001 สัญญาไม่ถึงรอบ';
REVOKE ALL ON FUNCTION public.ensure_routine_appointment(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_routine_appointment(uuid, date) TO authenticated;

-- 5c. บันทึกผลการโทร 1 ครั้ง (ฟอร์มเดียว · ค่าทุกช่องตามฟอร์ม · NULL = ล้าง)
CREATE FUNCTION public.record_appointment_call(
  p_id                   uuid,
  p_call_status          text,
  p_callback_date        date     DEFAULT NULL,
  p_appt_date            date     DEFAULT NULL,
  p_appt_time            time     DEFAULT NULL,
  p_team_id              uuid     DEFAULT NULL,
  p_note                 text     DEFAULT NULL,
  p_satisfaction_score   smallint DEFAULT NULL,
  p_satisfaction_comment text     DEFAULT NULL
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
         satisfaction_comment = nullif(btrim(p_satisfaction_comment), '')
   WHERE a.id = p_id
  RETURNING a.* INTO v_row;
  PERFORM set_config('aga.appt_mode', '', true);
  RETURN v_row;
END;
$$;

COMMENT ON FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text) IS
  'M60: บันทึกผลการโทร 1 ครั้ง (call_count +1) · ช่องทั้งหมดตามฟอร์ม (NULL = ล้าง) · คะแนน = ลูกค้าประเมินบริการเดือนก่อน (AP008 ถ้าไม่มี) · scheduled ต้องมีวัน (AP009) · host/admin';
REVOKE ALL ON FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_appointment_call(uuid, text, date, date, time, uuid, text, smallint, text)
  TO authenticated;

-- 5d. ปุ่ม "ทำบริการเสร็จแล้ว" (เฟส 1 · Planner กดเอง) / ยกเลิก
CREATE FUNCTION public.set_appointment_done(p_id uuid, p_done boolean DEFAULT true)
RETURNS public.appointments
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_app_role();
  v_row  appointments;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'not allowed to write appointments' USING ERRCODE = '42501';
  END IF;

  -- ยกเลิกทำแล้ว → กลับเป็น "นัดสำเร็จ" ถ้ามีวันนัด ไม่งั้น "รอนัด" (คะแนนที่ให้ไว้คงอยู่)
  -- aga.appt_mode = 'done' → trigger ยอมให้เข้า/ออกสถานะ done (ทางอื่นได้ AP005)
  PERFORM set_config('aga.appt_mode', 'done', true);
  UPDATE appointments a
     SET call_status = CASE WHEN coalesce(p_done, true) THEN 'done'
                            WHEN a.call_status <> 'done' THEN a.call_status
                            WHEN a.appt_date IS NOT NULL THEN 'scheduled'
                            ELSE 'pending' END
   WHERE a.id = p_id
  RETURNING a.* INTO v_row;
  PERFORM set_config('aga.appt_mode', '', true);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบนัด (หรือไม่มีสิทธิ์)' USING ERRCODE = 'AP007';
  END IF;
  RETURN v_row;
END;
$$;

COMMENT ON FUNCTION public.set_appointment_done(uuid, boolean) IS
  'M60: ทำบริการเสร็จแล้ว (true) / ยกเลิก (false → scheduled ถ้ามีวันนัด ไม่งั้น pending) · host/admin · เฟส 2 จะปิดเองจากผลบริการ';
REVOKE ALL ON FUNCTION public.set_appointment_done(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_appointment_done(uuid, boolean) TO authenticated;
