-- เลขจุดตามการ์ดงานระบบเหยื่อ — "แบบง่าย" (เจ้าของยืนยัน 9 ธ.ค. 2026 ผ่าน HQ#2)
-- data contract: docs/2026-12-09_service-point-numbering-contract.md · เทส: supabase/tests/75_service_point_numbering.test.sql
--
-- Logic summary:
--   ปัญหา: ตั้งสถานีด้วยจำนวน (IG 2 + IC 5) → ระบบสร้าง IG-1,2 / IC-1..5 (นับแยกชนิด) แต่การ์ดนับเลขจุดต่อกัน 1..7
--   คำตัดสินเจ้าของ (แบบง่าย): เลขจุด = ตัวระบุสถานี · ไม่จำชนิดของจุด (กรอก IG/IC ตามการ์ดแต่ละครั้ง · ไม่เตือน) ·
--   ฝังเพิ่มได้เลขถัดไปเสมอ (ไม่ใช้เลขซ้ำ) · ไม้ไม่ทราบจุดกรอกเป็นชิ้น · ไม่มีปุ่มแก้ · เช็กแค่เลขจุด ≤ จำนวนจุด · F นับต่อจุด
--
--   1. `stations.point_no` — สถานี IG/IC ทุกตัวมีเลขจุด (CHECK) · AG ไม่มี (ใช้ station_no + point_label เดิม)
--      * ไม่ซ้ำต่อสัญญา **ทุกสถานะ** (หาย/ถอนแล้วเลขค้างไว้ ไม่ใช้ซ้ำ) — unique index `stations_point_no_key`
--      * trigger `stations_point_no_assign` (BEFORE INSERT / UPDATE OF contract_id, type, point_no):
--          - ผู้ใช้ผ่าน API (authenticated) ตั้ง/แก้ point_no เองไม่ได้ → SP005 (ระบบ / SECURITY DEFINER ผ่าน)
--          - สถานี IG/IC ใหม่ที่ไม่ระบุเลข → เลขถัดไป = max(point_no ทุกสถานะของสัญญา) + 1
--            (ตั้งสถานี initialize_contract_stations ส่ง IG ก่อน IC → การ์ด IG 2 + IC 5 = IG 1–2 · IC 3–7 · ไม่ต้องแทนที่ฟังก์ชันนั้น)
--          - ย้ายสัญญา (Renew / คืนสถานี) แล้วเลขชนกับสถานีในสัญญาปลายทาง → ให้เลขถัดไป
--          - ล็อกต่อสัญญา (advisory) กันเพิ่มพร้อมกันได้เลขซ้ำ
--      * ข้อมูลเดิม: backfill ต่อสัญญา IG ก่อน IC เรียงตาม station_no (ทุกสถานะ) — เจ้าของไม่ให้แก้มือ 4 สถานีที่มีประวัติ
--      * station_no เดิมยังอยู่ = เลขภายในต่อชนิด (RPC เดิม: เก็บ IG คืน / Renew / หน้าจอเก่า ใช้ต่อได้)
--   2. `station_checks.entered_type` — ชนิดที่ผู้กรอกเลือกในครั้งนั้น (IG/IC) · NULL = ใช้ชนิดของสถานี (ข้อมูลเดิม/หน้าจอเก่า)
--      ชิ้นไม้คิดจาก coalesce(entered_type, stations.type) — IG 2 ชิ้น · IC 1 ชิ้น
--   3. `visits.timber_unknown_ig_pcs / timber_unknown_ic_pcs` — **ชิ้น**ไม้ที่เปลี่ยนแต่ไม่ทราบเลขจุด (0–1000) · ไม่ผูกสถานี ไม่นับ F
--   4. `station_works.by_point` — true = station_nos ของแถวนี้เป็นเลขจุด (บันทึกผ่าน RPC ใหม่) · false = เลขต่อชนิดแบบเดิม
--   5. `service_work_apply` — **แทนที่ (เนื้อเดิม 20261112150000 ทั้งตัว)** เพิ่มเฉพาะโหมดเลขจุด:
--      เมื่อ RPC ใหม่ตั้ง GUC `aga.service_points` = สัญญานี้ และงานเป็น IG/IC → หาสถานีด้วย point_no (ไม่สนชนิด) ·
--      ฝังเพิ่ม = สร้างสถานีชนิดที่กรอก point_no = เลขที่ส่งมา + station_no ภายในถัดไปของชนิดนั้น · บันทึก by_point = true
--      (เรียกผ่าน save_service_visit เดิมเท่านั้น — ไม่แทนที่ save_service_visit)
--   6. RPC `save_service_visit_points(p jsonb)` (SECURITY INVOKER) — ห่อ save_service_visit / save_makeup_service_visit
--      * point_checks [{point_no, type, ...ผลตรวจ}] → checks (station_id) · works ที่มี point_nos → station_nos = เลขจุด
--      * เช็กเบา: เลขจุด 1..N (N = เลขจุดมากสุดของสัญญา) → SP001 · จุดหาย/ถอนแล้ว → SV001 (เว้นแก้ผลเดิมของการเข้านี้)
--      * ฝังเพิ่ม: เลขต้องเป็น N+1, N+2, … ต่อกันตามลำดับในการบันทึกนี้ (งานเดิมของการเข้านี้ใช้เลขเดิมได้) → ไม่งั้น SP003
--      * entered_type / ชิ้นไม้ไม่ทราบจุด ใส่ตอนสร้างแถวผ่าน GUC aga.point_entry + trigger (การกรอกครั้งแรกไม่ลง audit
--        เป็น "แก้ไข" ปลอม · M3) · แก้การเข้าเดิมที่ค่าเปลี่ยน → service_points_finish / UPDATE visits (= การแก้จริง)
--      * มี makeup_for_month → save_makeup_service_visit (บันทึกชดเชย · กติกาเดิมทั้งหมด)
--      * ทุกอย่างใน transaction เดียว
--   7. `contract_point_capacity(contract)` = N · view วัสดุ/ไม้รายเดือนรวมชนิดที่กรอก + ชิ้นไม้ไม่ทราบจุด
--   * audit: stations / station_checks / visits / station_works ใช้ trigger เดิม — **ไม่แทนที่ audit_trigger**
--   * snapshot / Dashboard ไม่อ่าน stations → ไม่กระทบ · F1–F10 นับต่อ station_id (= ต่อจุด) เหมือนเดิม
--   * error ใหม่: SP001 เลขจุดเกินจำนวนจุด · SP003 ฝังเพิ่มไม่ใช่เลขถัดไป · SP005 แก้เลขจุดตรง

-- =====================================================================
-- 1. ช่องใหม่
-- =====================================================================
ALTER TABLE public.stations ADD COLUMN point_no int;
ALTER TABLE public.station_checks ADD COLUMN entered_type public.station_type
  CONSTRAINT station_checks_entered_type_ig_ic CHECK (entered_type IS NULL OR entered_type IN ('IG', 'IC'));
ALTER TABLE public.visits
  ADD COLUMN timber_unknown_ig_pcs int NOT NULL DEFAULT 0
    CONSTRAINT visits_timber_unknown_ig_pcs_range CHECK (timber_unknown_ig_pcs BETWEEN 0 AND 1000),
  ADD COLUMN timber_unknown_ic_pcs int NOT NULL DEFAULT 0
    CONSTRAINT visits_timber_unknown_ic_pcs_range CHECK (timber_unknown_ic_pcs BETWEEN 0 AND 1000);
ALTER TABLE public.station_works ADD COLUMN by_point boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.stations.point_no IS
  'เลขจุดตามการ์ดงานระบบเหยื่อ (IG/IC · นับต่อกันทุกชนิด · ไม่ใช้เลขซ้ำ) · ระบบให้เลขเอง แก้ตรงไม่ได้';
COMMENT ON COLUMN public.station_checks.entered_type IS
  'ชนิดที่ผู้กรอกเลือกตามการ์ดในครั้งนั้น (IG/IC) · NULL = ใช้ชนิดของสถานี';
COMMENT ON COLUMN public.visits.timber_unknown_ig_pcs IS 'ชิ้นไม้ IG ที่เปลี่ยนแต่ไม่ทราบเลขจุด';
COMMENT ON COLUMN public.visits.timber_unknown_ic_pcs IS 'ชิ้นไม้ IC ที่เปลี่ยนแต่ไม่ทราบเลขจุด';
COMMENT ON COLUMN public.station_works.by_point IS
  'true = station_nos เป็นเลขจุดตามการ์ด (save_service_visit_points) · false = เลขต่อชนิดแบบเดิม';

-- =====================================================================
-- 2. backfill ข้อมูลเดิม: ต่อสัญญา IG ก่อน IC เรียงตาม station_no (ทุกสถานะ)
-- =====================================================================
UPDATE public.stations s SET point_no = o.rn
  FROM (SELECT st.id,
               row_number() OVER (PARTITION BY st.contract_id
                                  ORDER BY (st.type = 'IC'), st.station_no NULLS LAST, st.created_at, st.id) AS rn
          FROM public.stations st
         WHERE st.type IN ('IG', 'IC')) o
 WHERE s.id = o.id;

ALTER TABLE public.stations
  ADD CONSTRAINT stations_point_no_ig_ic CHECK (
    (type IN ('IG', 'IC') AND point_no > 0) OR (type NOT IN ('IG', 'IC') AND point_no IS NULL));

CREATE UNIQUE INDEX stations_point_no_key ON public.stations (contract_id, point_no) WHERE point_no IS NOT NULL;

-- =====================================================================
-- 3. trigger: ให้เลขจุดเอง + ปิดการแก้ตรง
--    ชื่อ 'stations_po…' เรียงก่อน 'stations_rpc_only_point_label' (เทส 50: ตัวนั้นต้องเป็น BEFORE trigger ตัวสุดท้าย)
-- =====================================================================
CREATE FUNCTION public.stations_point_no_assign()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clash boolean;
BEGIN
  -- ผู้ใช้ผ่าน API ตั้ง/แก้เลขจุดเองไม่ได้ (ระบบ / SECURITY DEFINER ผ่าน)
  IF current_user = 'authenticated'
     AND ((TG_OP = 'INSERT' AND NEW.point_no IS NOT NULL)
       OR (TG_OP = 'UPDATE' AND NEW.point_no IS DISTINCT FROM OLD.point_no)) THEN
    RAISE EXCEPTION 'แก้เลขจุดตรงไม่ได้ ระบบให้เลขเอง' USING ERRCODE = 'SP005';
  END IF;

  IF NEW.type NOT IN ('IG', 'IC') THEN
    NEW.point_no := NULL;
    RETURN NEW;
  END IF;

  -- ไม่ต้องคิดเลขใหม่: แก้ช่องอื่นของสถานีเดิมในสัญญาเดิม
  IF TG_OP = 'UPDATE' AND NEW.contract_id = OLD.contract_id AND NEW.point_no IS NOT NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('public.stations_point_no:' || NEW.contract_id::text, 0));
  IF NEW.point_no IS NOT NULL THEN
    SELECT EXISTS (SELECT 1 FROM stations s
                    WHERE s.contract_id = NEW.contract_id AND s.point_no = NEW.point_no AND s.id <> NEW.id)
      INTO v_clash;
    IF NOT v_clash THEN
      RETURN NEW;                 -- ระบบระบุเลขมาเอง (ฝังเพิ่ม) / ย้ายสัญญาแล้วไม่ชน → คงเลขเดิม
    END IF;
  END IF;
  SELECT coalesce(max(s.point_no), 0) + 1 INTO NEW.point_no
    FROM stations s WHERE s.contract_id = NEW.contract_id AND s.id <> NEW.id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.stations_point_no_assign() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER stations_point_no_assign
  BEFORE INSERT OR UPDATE OF contract_id, type, point_no ON public.stations
  FOR EACH ROW EXECUTE FUNCTION public.stations_point_no_assign();

-- =====================================================================
-- 4. จำนวนจุดบนการ์ด (N) = เลขจุดมากสุดของสัญญา (ทุกสถานะ · เลขไม่ใช้ซ้ำ)
-- =====================================================================
CREATE FUNCTION public.contract_point_capacity(p_contract_id uuid)
RETURNS int
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT coalesce(max(s.point_no), 0)::int FROM stations s WHERE s.contract_id = p_contract_id;
$$;

REVOKE ALL ON FUNCTION public.contract_point_capacity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contract_point_capacity(uuid) TO authenticated;

-- =====================================================================
-- 5. service_work_apply — เนื้อเดิม 20261112150000 ทั้งตัว · เพิ่มเฉพาะส่วนติดป้าย "เลขจุด"
--    (signature เดิม → CREATE OR REPLACE คงสิทธิ์เดิม · ไม่มี migration อื่นแทนที่ตัวนี้)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.service_work_apply(
  p_visit_id     uuid,
  p_work_id      uuid,
  p_kind         public.station_work_kind,
  p_station_type public.station_type,
  p_station_nos  int[],
  p_detail       text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contract uuid := service_work_gate(p_visit_id);
  v_date     date;
  v_nos      int[] := ARRAY(SELECT DISTINCT n FROM unnest(coalesce(p_station_nos, '{}')) n ORDER BY n);
  v_ids      uuid[];
  v_effects  jsonb;
  -- เลขจุด: เรียกจาก save_service_visit_points ของสัญญานี้ และเป็นงาน IG/IC → v_nos คือเลขจุดตามการ์ด
  v_by_point boolean := p_station_type IN ('IG', 'IC')
                        AND coalesce(current_setting('aga.service_points', true), '') = v_contract::text;
  v_base     int;
BEGIN
  SELECT vi.visit_date INTO v_date FROM visits vi WHERE vi.id = p_visit_id;

  IF p_kind = 'added' THEN
    IF v_by_point THEN
      -- เลขจุด: ห้ามชนเลขจุดใดๆ ของสัญญา (ไม่ใช้เลขซ้ำ) · station_no ภายใน = ถัดไปของชนิดนั้น
      IF EXISTS (SELECT 1 FROM stations s WHERE s.contract_id = v_contract AND s.point_no = ANY (v_nos)) THEN
        RAISE EXCEPTION 'a new station number is already in use' USING ERRCODE = 'SV002';
      END IF;
      SELECT coalesce(max(s.station_no), 0) INTO v_base
        FROM stations s WHERE s.contract_id = v_contract AND s.type = p_station_type;
      WITH ins AS (
        INSERT INTO stations (contract_id, type, station_no, point_no, status, installed_at)
        SELECT v_contract, p_station_type, v_base + o.i::int, o.n, 'active', v_date
          FROM unnest(v_nos) WITH ORDINALITY AS o(n, i)
        RETURNING id
      )
      SELECT jsonb_build_object('created', coalesce(jsonb_agg(ins.id), '[]')) INTO v_effects FROM ins;
    ELSE
      IF EXISTS (SELECT 1 FROM stations s
                  WHERE s.contract_id = v_contract AND s.type = p_station_type
                    AND s.station_no = ANY (v_nos)
                    AND s.status IN ('active', 'eliminated', 'pending_removal')) THEN
        RAISE EXCEPTION 'a new station number is already in use' USING ERRCODE = 'SV002';
      END IF;
      WITH ins AS (
        INSERT INTO stations (contract_id, type, station_no, status, installed_at)
        SELECT v_contract, p_station_type, n, 'active', v_date FROM unnest(v_nos) n
        RETURNING id
      )
      SELECT jsonb_build_object('created', coalesce(jsonb_agg(ins.id), '[]')) INTO v_effects FROM ins;
    END IF;
  ELSE
    IF v_by_point THEN
      -- เลขจุด: หาด้วย point_no ไม่สนชนิด (แบบง่าย — ระบบไม่จำชนิดของจุด)
      v_ids := ARRAY(SELECT s.id FROM stations s
                      WHERE s.contract_id = v_contract AND s.type IN ('IG', 'IC')
                        AND s.point_no = ANY (v_nos)
                        AND s.status IN ('active', 'eliminated', 'pending_removal'));
    ELSE
      v_ids := ARRAY(SELECT s.id FROM stations s
                      WHERE s.contract_id = v_contract AND s.type = p_station_type
                        AND s.station_no = ANY (v_nos)
                        AND s.status IN ('active', 'eliminated', 'pending_removal'));
    END IF;
    IF cardinality(v_ids) <> cardinality(v_nos) THEN
      RAISE EXCEPTION 'station number does not exist or is not in use' USING ERRCODE = 'SV001';
    END IF;
    IF p_kind IN ('lost', 'withdrawn') THEN
      SELECT jsonb_build_object('prev', jsonb_object_agg(s.id, s.status)) INTO v_effects
        FROM stations s WHERE s.id = ANY (v_ids);
      UPDATE stations s
         SET status     = (CASE WHEN p_kind = 'lost' THEN 'lost' ELSE 'withdrawn' END)::public.station_status,
             removed_at = CASE WHEN p_kind = 'withdrawn' THEN now() END,
             updated_at = now()
       WHERE s.id = ANY (v_ids);
    ELSE
      v_effects := '{}'::jsonb;
    END IF;
  END IF;

  INSERT INTO station_works (id, visit_id, kind, station_type, station_nos, detail, effects, created_by, by_point)
  VALUES (coalesce(p_work_id, gen_random_uuid()), p_visit_id, p_kind, p_station_type, v_nos,
          nullif(btrim(p_detail), ''), v_effects, auth.uid(), v_by_point);
END;
$$;

-- =====================================================================
-- 5b. ใส่ชนิดที่กรอก / ชิ้นไม้ไม่ทราบจุด "ตอนสร้างแถว" (ไม่ใช่ UPDATE ตามหลัง)
--     เหตุผล: audit ของ visits / station_checks เก็บเฉพาะ UPDATE/DELETE (M3) — ถ้า UPDATE หลังบันทึก
--     หน้าประวัติจะเห็น "แก้ไข" ปลอมทุกครั้งที่กรอกครั้งแรก
--     RPC ตั้ง GUC `aga.point_entry` = {"visit": id, "types": {station_id: IG|IC}, "tu_ig": n, "tu_ic": n}
--     (transaction-local · ผู้ใช้ตั้งเองผ่าน API ไม่ได้) · trigger อ่านเฉพาะแถวของการเข้านั้น
--     ON CONFLICT DO UPDATE ของ save_service_visit (แถวเดิมที่ค่าเปลี่ยน) ก็ได้ค่าในการแก้ครั้งเดียวกัน
-- =====================================================================
CREATE FUNCTION public.station_checks_point_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb := nullif(current_setting('aga.point_entry', true), '')::jsonb;
  t text;
BEGIN
  IF v IS NULL OR v ->> 'visit' IS DISTINCT FROM NEW.visit_id::text THEN
    RETURN NEW;
  END IF;
  t := v -> 'types' ->> NEW.station_id::text;
  IF t IS NOT NULL THEN
    NEW.entered_type := t::public.station_type;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.station_checks_point_entry() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER station_checks_point_entry
  BEFORE INSERT OR UPDATE ON public.station_checks
  FOR EACH ROW EXECUTE FUNCTION public.station_checks_point_entry();

CREATE FUNCTION public.visits_point_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb := nullif(current_setting('aga.point_entry', true), '')::jsonb;
BEGIN
  IF v IS NULL OR v ->> 'visit' IS DISTINCT FROM NEW.id::text OR NOT (v ? 'tu_ig') THEN
    RETURN NEW;
  END IF;
  NEW.timber_unknown_ig_pcs := (v ->> 'tu_ig')::int;
  NEW.timber_unknown_ic_pcs := (v ->> 'tu_ic')::int;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.visits_point_entry() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER visits_point_entry
  BEFORE INSERT ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.visits_point_entry();

-- =====================================================================
-- 6. หลังบันทึก: ชนิดที่กรอกของผลตรวจ (ฟังก์ชันภายใน · ทำงานได้เฉพาะใน save_service_visit_points)
--    p_types = [{ "station_id": uuid, "type": "IG"|"IC" }]
-- =====================================================================
CREATE FUNCTION public.service_points_finish(p_contract_id uuid, p_visit_id uuid, p_types jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_contract_id IS NULL
     OR coalesce(current_setting('aga.service_points', true), '') <> p_contract_id::text THEN
    RAISE EXCEPTION 'point entries can only be saved through save_service_visit_points' USING ERRCODE = '42501';
  END IF;
  IF NOT (is_host() OR (current_app_role() = 'recorder' AND contract_in_scope(p_contract_id))) THEN
    RAISE EXCEPTION 'not allowed to record service for this contract' USING ERRCODE = '42501';
  END IF;

  UPDATE station_checks sc SET entered_type = x.type
    FROM jsonb_to_recordset(coalesce(p_types, '[]'::jsonb)) AS x(station_id uuid, type public.station_type)
    JOIN visits vi ON vi.id = p_visit_id AND vi.contract_id = p_contract_id
   WHERE sc.visit_id = p_visit_id AND sc.station_id = x.station_id
     AND sc.entered_type IS DISTINCT FROM x.type;
END;
$$;

REVOKE ALL ON FUNCTION public.service_points_finish(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_points_finish(uuid, uuid, jsonb) TO authenticated;

-- =====================================================================
-- 7. RPC หลัก
-- =====================================================================
CREATE FUNCTION public.save_service_visit_points(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_visit       uuid := nullif(p ->> 'visit_id', '')::uuid;
  v_contract    uuid := nullif(p ->> 'contract_id', '')::uuid;
  v_initialized timestamptz;
  v_cap         int;
  v_next        int;
  v_checks      jsonb := '[]'::jsonb;
  v_types       jsonb := '[]'::jsonb;
  v_works       jsonb := '[]'::jsonb;
  v_res         jsonb;
  v_tu          jsonb := p -> 'timber_unknown';
  v_tu_ig       numeric;
  v_tu_ic       numeric;
  e             jsonb;
  w             jsonb;
  v_type        text;
  v_n           int;
  v_sid         uuid;
  v_points      int[];
  v_own         int[];
BEGIN
  IF v_visit IS NULL OR v_contract IS NULL THEN
    RAISE EXCEPTION 'visit_id and contract_id are required' USING ERRCODE = '22004';
  END IF;
  IF jsonb_typeof(coalesce(p -> 'point_checks', '[]')) <> 'array'
     OR jsonb_typeof(coalesce(p -> 'works', '[]')) <> 'array'
     OR jsonb_array_length(coalesce(p -> 'point_checks', '[]')) > 2000 THEN
    RAISE EXCEPTION 'point_checks / works must be arrays (max 2000 point checks)' USING ERRCODE = '22023';
  END IF;

  -- ตำแหน่งก่อนถือ lock (แบบเดียวกับ save_service_visit)
  IF NOT (is_host() OR current_app_role() = 'recorder') THEN
    RAISE EXCEPTION 'not allowed to record service' USING ERRCODE = '42501';
  END IF;
  -- ล็อกเดียวกับ save_service_visit (ล็อกซ้ำใน transaction เดียวกันได้)
  PERFORM pg_advisory_xact_lock(hashtextextended('public.save_service_visit:' || v_contract::text, 0));

  SELECT ct.stations_initialized_at INTO v_initialized FROM contracts ct WHERE ct.id = v_contract;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract not found' USING ERRCODE = 'AG004';
  END IF;
  IF NOT (is_host() OR (current_app_role() = 'recorder' AND contract_in_scope(v_contract))) THEN
    RAISE EXCEPTION 'not allowed to record service for this contract' USING ERRCODE = '42501';
  END IF;
  IF v_initialized IS NULL THEN
    RAISE EXCEPTION 'stations of this contract are not set up yet' USING ERRCODE = 'SV003';
  END IF;
  IF EXISTS (SELECT 1 FROM visits vi WHERE vi.id = v_visit AND vi.contract_id <> v_contract) THEN
    RAISE EXCEPTION 'this visit belongs to another contract' USING ERRCODE = '22023';
  END IF;

  -- ชิ้นไม้ไม่ทราบจุด: จำนวนเต็ม 0–1000
  IF v_tu IS NOT NULL THEN
    IF jsonb_typeof(v_tu) <> 'object'
       OR coalesce(jsonb_typeof(v_tu -> 'ig_pcs'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(v_tu -> 'ic_pcs'), 'null') NOT IN ('number', 'null') THEN
      RAISE EXCEPTION 'timber_unknown must be {"ig_pcs": int, "ic_pcs": int}' USING ERRCODE = '22023';
    END IF;
    v_tu_ig := coalesce((v_tu ->> 'ig_pcs')::numeric, 0);
    v_tu_ic := coalesce((v_tu ->> 'ic_pcs')::numeric, 0);
    IF v_tu_ig <> trunc(v_tu_ig) OR v_tu_ic <> trunc(v_tu_ic)
       OR v_tu_ig NOT BETWEEN 0 AND 1000 OR v_tu_ic NOT BETWEEN 0 AND 1000 THEN
      RAISE EXCEPTION 'timber_unknown pieces must be whole numbers 0–1000' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_cap := contract_point_capacity(v_contract);
  PERFORM set_config('aga.service_points', v_contract::text, true);

  -- ---------- ① ผลตรวจตามเลขจุด ----------
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p -> 'point_checks', '[]')) x
              GROUP BY (x ->> 'point_no') HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'the same point appears more than once in point_checks' USING ERRCODE = '22023';
  END IF;

  FOR e IN SELECT x FROM jsonb_array_elements(coalesce(p -> 'point_checks', '[]')) x LOOP
    v_type := e ->> 'type';
    IF jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'point_no') IS DISTINCT FROM 'number'
       OR v_type IS NULL OR v_type NOT IN ('IG', 'IC') OR e ? 'station_id' THEN
      RAISE EXCEPTION 'each point check needs point_no and type IG or IC (no station_id)' USING ERRCODE = '22023';
    END IF;
    v_n := (e ->> 'point_no')::int;
    IF v_n < 1 OR v_n > v_cap THEN
      RAISE EXCEPTION 'เลขจุดเกินจำนวนจุดบนการ์ด (มี % จุด)', v_cap USING ERRCODE = 'SP001', DETAIL = v_cap::text;
    END IF;
    -- จุดที่ใช้งาน หรือจุดที่การเข้านี้มีผลเดิมอยู่แล้ว (แก้ผลเดิมได้แม้จุดหาย/ถอนภายหลัง)
    SELECT s.id INTO v_sid FROM stations s
     WHERE s.contract_id = v_contract AND s.point_no = v_n
       AND (s.status IN ('active', 'eliminated', 'pending_removal')
            OR EXISTS (SELECT 1 FROM station_checks sc WHERE sc.visit_id = v_visit AND sc.station_id = s.id));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'station does not exist or is not in use' USING ERRCODE = 'SV001',
        DETAIL = 'จุด ' || v_n || ' หายหรือถอนออกแล้ว';
    END IF;
    v_checks := v_checks || jsonb_build_array((e - 'point_no' - 'type') || jsonb_build_object('station_id', v_sid));
    v_types  := v_types  || jsonb_build_object('station_id', v_sid, 'type', v_type);
  END LOOP;

  -- ---------- ② งานซ่อม / ฝังเพิ่มตามเลขจุด ----------
  v_next := v_cap;
  FOR w IN SELECT x FROM jsonb_array_elements(coalesce(p -> 'works', '[]')) x LOOP
    IF NOT (w ? 'point_nos') THEN
      -- งาน IG/IC แบบเลขต่อชนิด ส่งผ่านได้เฉพาะงานเดิมของการเข้านี้ที่ไม่เปลี่ยน (แก้การเข้าเก่า)
      -- เพราะใน RPC นี้ service_work_apply อ่าน station_nos ของ IG/IC เป็นเลขจุดเสมอ
      IF coalesce(w ->> 'station_type', '') IN ('IG', 'IC')
         AND NOT EXISTS (
           SELECT 1 FROM station_works sw
            WHERE sw.id = nullif(w ->> 'id', '')::uuid AND sw.visit_id = v_visit AND NOT sw.by_point
              AND sw.kind::text = w ->> 'kind' AND sw.station_type::text = w ->> 'station_type'
              AND sw.station_nos = ARRAY(SELECT DISTINCT n::int FROM jsonb_array_elements_text(w -> 'station_nos') n ORDER BY 1)) THEN
        RAISE EXCEPTION 'IG/IC works must use point_nos' USING ERRCODE = '22023';
      END IF;
      v_works := v_works || jsonb_build_array(w);          -- AG / งานเดิมแบบเลขต่อชนิด ส่งผ่าน
      CONTINUE;
    END IF;
    IF w ? 'station_nos' OR jsonb_typeof(w -> 'point_nos') <> 'array'
       OR nullif(w ->> 'id', '') IS NULL
       OR coalesce(w ->> 'station_type', '') NOT IN ('IG', 'IC') THEN
      RAISE EXCEPTION 'a work with point_nos needs an id, station_type IG or IC and no station_nos'
        USING ERRCODE = '22023';
    END IF;
    v_points := ARRAY(SELECT DISTINCT n::int FROM jsonb_array_elements_text(w -> 'point_nos') n ORDER BY 1);
    IF cardinality(v_points) = 0 OR cardinality(v_points) > 500
       OR cardinality(v_points) <> jsonb_array_length(w -> 'point_nos') THEN
      RAISE EXCEPTION 'point_nos must be 1–500 distinct numbers' USING ERRCODE = '22023';
    END IF;

    IF w ->> 'kind' = 'added' THEN
      -- งานเดิมของการเข้านี้ (id เดียวกัน) เลขเท่าเดิม → ผ่าน (save_service_visit จะไม่ทำซ้ำ)
      v_own := NULL;
      SELECT sw.station_nos INTO v_own FROM station_works sw
       WHERE sw.id = (w ->> 'id')::uuid AND sw.visit_id = v_visit AND sw.kind = 'added' AND sw.by_point;
      IF v_own IS DISTINCT FROM v_points THEN
        -- ใหม่: ต้องเป็นเลขถัดไปต่อกัน N+1, N+2, … (ไม่ใช้เลขซ้ำ)
        IF v_points <> ARRAY(SELECT v_next + i FROM generate_series(1, cardinality(v_points)) i) THEN
          RAISE EXCEPTION 'ฝังเพิ่มต้องใช้เลขจุดถัดไป (เริ่มที่ %)', v_next + 1
            USING ERRCODE = 'SP003', DETAIL = (v_next + 1)::text;
        END IF;
        v_next := v_next + cardinality(v_points);
      END IF;
    ELSE
      IF v_points[1] < 1 OR v_points[cardinality(v_points)] > v_cap THEN
        RAISE EXCEPTION 'เลขจุดเกินจำนวนจุดบนการ์ด (มี % จุด)', v_cap USING ERRCODE = 'SP001', DETAIL = v_cap::text;
      END IF;
    END IF;

    v_works := v_works || jsonb_build_array((w - 'point_nos') || jsonb_build_object('station_nos', to_jsonb(v_points)));
  END LOOP;

  -- ---------- ③ บันทึกด้วย RPC เดิม (มี makeup_for_month = บันทึกชดเชย) ----------
  -- ค่าใส่ตอนสร้างแถว (trigger 5b) → การกรอกครั้งแรกไม่เกิดแถว audit "แก้ไข"
  PERFORM set_config('aga.point_entry', (jsonb_build_object(
    'visit', v_visit,
    'types', coalesce((SELECT jsonb_object_agg(x ->> 'station_id', x ->> 'type') FROM jsonb_array_elements(v_types) x), '{}'::jsonb))
    || CASE WHEN v_tu IS NOT NULL THEN jsonb_build_object('tu_ig', v_tu_ig::int, 'tu_ic', v_tu_ic::int) ELSE '{}'::jsonb END
    )::text, true);
  v_res := (p - 'point_checks' - 'timber_unknown')
           || jsonb_build_object('checks', coalesce(p -> 'checks', '[]'::jsonb) || v_checks, 'works', v_works);
  IF p ? 'makeup_for_month' THEN
    v_res := save_makeup_service_visit(v_res);
  ELSE
    v_res := save_service_visit(v_res);
  END IF;

  -- ---------- ④ แก้การเข้าเดิมที่เปลี่ยนแค่ชนิด/ชิ้นไม้ (แถวไม่ถูก UPDATE ใน ③) — UPDATE เฉพาะค่าที่ต่าง = การแก้จริง ----------
  PERFORM service_points_finish(v_contract, v_visit, v_types);
  IF v_tu IS NOT NULL THEN
    UPDATE visits vi SET timber_unknown_ig_pcs = v_tu_ig::int, timber_unknown_ic_pcs = v_tu_ic::int
     WHERE vi.id = v_visit
       AND (vi.timber_unknown_ig_pcs, vi.timber_unknown_ic_pcs) IS DISTINCT FROM (v_tu_ig::int, v_tu_ic::int);
  END IF;

  PERFORM set_config('aga.point_entry', '', true);
  PERFORM set_config('aga.service_points', '', true);
  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.save_service_visit_points(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_service_visit_points(jsonb) TO authenticated;

-- =====================================================================
-- 8. สรุปวัสดุ: ชิ้นไม้ตามชนิดที่กรอก + ชิ้นไม้ไม่ทราบจุด — เนื้อเดิม 20261112160000 · แก้เฉพาะ timber_pcs
-- =====================================================================
CREATE OR REPLACE VIEW public.v_service_materials WITH (security_invoker = true) AS
WITH installs AS (
  SELECT sw.visit_id, sum(s.install_bait_g)::int AS install_bait_g
    FROM public.station_works sw
    CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(sw.effects -> 'created', '[]')) AS c(station_id)
    JOIN public.stations s ON s.id = c.station_id::uuid
   WHERE sw.kind = 'added' AND sw.station_type = 'AG'
   GROUP BY sw.visit_id
)
SELECT v.id          AS visit_id,
       v.contract_id,
       v.visit_date,
       v.visit_type,
       coalesce(sum(sc.bait_added_g) FILTER (WHERE s.type IN ('IG', 'IC')), 0)::int AS bait_outside_g,
       (coalesce(sum(sc.bait_added_g) FILTER (WHERE s.type = 'AG'), 0)
          + coalesce(max(i.install_bait_g), 0))::int                                AS bait_inside_g,
       coalesce(sum(sc.powder_points), 0)::int                                       AS powder_points,
       round(coalesce(sum(sc.powder_points), 0) * 0.3, 1)                            AS powder_g,
       (coalesce(sum(CASE WHEN sc.timber_replaced AND coalesce(sc.entered_type, s.type) = 'IG' THEN 2
                          WHEN sc.timber_replaced AND coalesce(sc.entered_type, s.type) = 'IC' THEN 1
                          ELSE 0 END), 0)
          + v.timber_unknown_ig_pcs + v.timber_unknown_ic_pcs)::int                  AS timber_pcs,
       coalesce(max(i.install_bait_g), 0)::int                                       AS install_bait_g
  FROM public.visits v
  LEFT JOIN public.station_checks sc ON sc.visit_id = v.id
  LEFT JOIN public.stations s ON s.id = sc.station_id
  LEFT JOIN installs i ON i.visit_id = v.id
 GROUP BY v.id, v.contract_id, v.visit_date, v.visit_type;

REVOKE ALL ON public.v_service_materials FROM anon;

-- =====================================================================
-- 9. เปลี่ยนไม้รายเดือนรายสัญญา — ช่องเดิมคงชื่อ/ชนิด · ชนิดตามที่กรอก · ชิ้นรวมไม้ไม่ทราบจุด · เพิ่มช่องต่อท้าย 4 ช่อง
-- =====================================================================
CREATE OR REPLACE VIEW public.v_contract_monthly_timber
WITH (security_invoker = true) AS
WITH d AS (
  -- จุดไม่ซ้ำต่อ (สัญญา, เดือน, ชนิดที่กรอก)
  SELECT DISTINCT v.contract_id, date_trunc('month', v.visit_date)::date AS month,
         s.id AS station_id, coalesce(sc.entered_type, s.type) AS type, s.station_no, s.point_no
    FROM public.station_checks sc
    JOIN public.visits v   ON v.id = sc.visit_id
    JOIN public.stations s ON s.id = sc.station_id
   WHERE sc.timber_replaced AND sc.checked AND s.type IN ('IG', 'IC')
), dk AS (
  SELECT d.contract_id, d.month,
         count(*) FILTER (WHERE d.type = 'IG')::int AS ig,
         count(*) FILTER (WHERE d.type = 'IC')::int AS ic,
         coalesce(array_agg(d.station_no ORDER BY d.station_no)
                    FILTER (WHERE d.type = 'IG' AND d.station_no IS NOT NULL), '{}') AS ig_station_nos,
         coalesce(array_agg(d.station_no ORDER BY d.station_no)
                    FILTER (WHERE d.type = 'IC' AND d.station_no IS NOT NULL), '{}') AS ic_station_nos,
         coalesce(array_agg(d.point_no ORDER BY d.point_no)
                    FILTER (WHERE d.type = 'IG' AND d.point_no IS NOT NULL), '{}')   AS ig_point_nos,
         coalesce(array_agg(d.point_no ORDER BY d.point_no)
                    FILTER (WHERE d.type = 'IC' AND d.point_no IS NOT NULL), '{}')   AS ic_point_nos
    FROM d
   GROUP BY d.contract_id, d.month
), u AS (
  SELECT v.contract_id, date_trunc('month', v.visit_date)::date AS month,
         sum(v.timber_unknown_ig_pcs)::int AS ig_pcs, sum(v.timber_unknown_ic_pcs)::int AS ic_pcs
    FROM public.visits v
   WHERE v.timber_unknown_ig_pcs > 0 OR v.timber_unknown_ic_pcs > 0
   GROUP BY 1, 2
)
SELECT
  coalesce(dk.contract_id, u.contract_id)                                   AS contract_id,
  coalesce(dk.month, u.month)                                               AS month,
  coalesce(dk.ig, 0)::int                                                   AS ig_points,
  coalesce(dk.ic, 0)::int                                                   AS ic_points,
  (coalesce(dk.ig, 0) + coalesce(dk.ic, 0))::int                            AS total_points,
  (2 * coalesce(dk.ig, 0) + coalesce(dk.ic, 0) + coalesce(u.ig_pcs, 0) + coalesce(u.ic_pcs, 0))::int AS timber_pieces,
  coalesce(dk.ig_station_nos, '{}')                                         AS ig_station_nos,
  coalesce(dk.ic_station_nos, '{}')                                         AS ic_station_nos,
  coalesce(dk.ig_point_nos, '{}')                                           AS ig_point_nos,
  coalesce(dk.ic_point_nos, '{}')                                           AS ic_point_nos,
  coalesce(u.ig_pcs, 0)::int                                                AS unknown_ig_pcs,
  coalesce(u.ic_pcs, 0)::int                                                AS unknown_ic_pcs
FROM dk
FULL JOIN u ON u.contract_id = dk.contract_id AND u.month = dk.month;

COMMENT ON VIEW public.v_contract_monthly_timber IS
  'M19b + เลขจุดแบบง่าย (9 ธ.ค. 2026): เปลี่ยนไม้รายเดือนรายสัญญา (จุด = สถานีไม่ซ้ำในเดือน ตามชนิดที่กรอก · ชิ้น = IG×2 + IC×1 + ชิ้นไม้ไม่ทราบจุด) · *_point_nos = เลขจุดตามการ์ด · security_invoker';

REVOKE ALL ON public.v_contract_monthly_timber FROM anon;
