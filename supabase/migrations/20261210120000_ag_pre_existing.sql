-- =====================================================================
-- M63 กล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ) — เจ้าของอนุมัติ 10 ธ.ค. 2026 ("ทำตามนี้ เริ่ม F1 ได้")
--     สัญญาข้อมูล: docs/2026-12-10_ag-pre-existing-contract.md
--
-- ปัญหา: ลูกค้าที่รับงานต่อมา มีกล่อง AG ติดอยู่หน้างานแล้วแต่ระบบไม่มี → หัวหน้างานกรอก "ติดตามผล AG" ไม่ได้
--
-- สรุป logic:
--   1. `stations.pre_existing` (boolean) + `stations.registered_visit_id` (การเข้าที่ลงกล่องนี้เข้าระบบ)
--      * สร้างเป็นสถานี AG ใช้งาน (active) โดยตรง **ไม่ผ่านงานติดตั้ง (station_works 'added')**
--        → ไม่นับเป็นติดตั้งใหม่ (S) ทุกยอด: ยอดเหยื่อติดตั้ง / install_bait_g / v_service_materials (installs มาจากงาน added)
--          installed_at = NULL (ไม่ทราบวันติดตั้งจริง) · ยอดกล่อง AG ที่ใช้งาน (เช่น ag_box_counts) นับรวมตามจริง เพราะกล่องมีอยู่จริง
--      * ไม่อยู่ใน effects.created ของการเข้า → ตรวจผลในการเข้าเดียวกันได้ · follow_up_no คำนวณอัตโนมัติตามเดิม = F1
--        (เจ้าของยอม F1) · SV004 (กล่อง AG ทุกจุดต้องมีแถวผล) บังคับกับกล่องเหล่านี้ด้วย
--      * เลขกล่อง (station_no ของ AG) = เลขถัดไปของสัญญา (นับทุกกล่อง AG รวมที่ถอดแล้ว · ไม่ใช้เลขซ้ำ)
--      * ใช้ได้ทุกประเภทการเข้า (follow_up / routine / problem) — ไม่เปลี่ยน visit_type
--   2. บันทึกผ่าน `save_service_visit_points` คีย์ใหม่ `pre_existing_ag: [{"id": uuid}]` (id หน้าจอสร้างเอง
--      เพื่ออ้างใน checks / station_labels / station_statuses ของ payload เดียวกัน)
--      * มีคีย์ = ชุดทั้งหมดของการเข้านี้ · ไม่มีคีย์ / null = ไม่แตะ
--      * เอากล่องออกจากรายการ (แก้การเข้าเดิม) → ลบสถานี (ผลตรวจของการเข้านี้หายตาม) · มีผลตรวจในการเข้าอื่นแล้ว → SV005
--      * ทำใน `service_pre_existing_ag_sync` (SECURITY DEFINER · หัวหน้างานลบสถานีตรงไม่ได้) — เรียกได้เฉพาะระหว่าง
--        save_service_visit_points (ด่าน GUC aga.service_points = สัญญา · ผู้ใช้ตั้งเองผ่าน API ไม่ได้)
--        ⚠ ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก
--   3. ลบการเข้า (delete_service_visit) → กล่องเดิมที่การเข้านั้นลงไว้หายตาม (trigger visits_pre_existing_ag_guard ลบเอง)
--      · กล่องถูกใช้ในการเข้าอื่นแล้ว (ผลตรวจ / ถอดกล่อง / งานซ่อม-หาย อ้างถึง) → SV005 (ลบ/แก้การเข้าครั้งหลังก่อน)
--      · กล่องที่ย้ายไปสัญญาต่ออายุแล้ว (initialize_contract_stations) → ตัดลิงก์ ไม่ลบ · แก้การเข้าเก่าก็ไม่แตะกล่องที่ย้ายแล้ว
--   * เลขกล่องเดิม = ถัดจากทั้งกล่อง AG ที่มี และเลขที่งานติดกล่องใหม่ (added AG) ใน payload เดียวกันใช้ → ไม่ชน SV002
--   4. กันแก้ธงผ่าน REST: ตั้ง pre_existing / registered_visit_id ตอนสร้าง หรือเปลี่ยนภายหลัง ทำได้เฉพาะในฟังก์ชันระบบ → 42501
--   5. สัญญาที่ยังไม่ตั้งสถานี + การเข้า follow_up: ไม่ต้องแก้ฐานข้อมูล — `initialize_contract_stations` ไม่จำกัดประเภทการเข้า
--      (หน้าจอเรียกก่อนบันทึกเหมือนงานประจำเดือน · ตั้ง IG/IC = 0 ได้) → ไม่ติด SV003 · visit_type คงเป็น follow_up
--   * save_service_visit_points แทนที่ทั้งตัว — เนื้อล่าสุด 20261210110000 (M62 บน cloud) · เพิ่มเฉพาะจุดติดป้าย "M63"
--   * ไม่แตะ audit_trigger (stations มี audit อยู่แล้ว) · RLS ตาราง stations เดิมไม่เปลี่ยน
--   * error: ใช้รหัสเดิม — SV005 (กล่องมีผลตรวจในการเข้าอื่นแล้ว) · 22023 (payload ผิด / id เป็นของสถานีอื่น) · 42501
--   * migration เพิ่มอย่างเดียว ไม่มี UPDATE / DELETE ข้อมูลเดิม · เทส: supabase/tests/79_ag_pre_existing.test.sql
-- =====================================================================

-- =====================================================================
-- 1. คอลัมน์
-- =====================================================================
ALTER TABLE public.stations
  ADD COLUMN pre_existing boolean NOT NULL DEFAULT false,
  ADD COLUMN registered_visit_id uuid
    REFERENCES public.visits (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,   -- การเข้าใหม่ถูกสร้างใน ③ หลังสร้างกล่อง
  ADD CONSTRAINT stations_pre_existing_ag_only
    CHECK (NOT pre_existing OR type = 'AG'),            -- ลิงก์การเข้าถูกล้างได้เมื่อกล่องย้ายไปสัญญาต่ออายุ
  ADD CONSTRAINT stations_registered_visit_pre_existing
    CHECK (registered_visit_id IS NULL OR pre_existing);

COMMENT ON COLUMN public.stations.pre_existing IS
  'M63: กล่อง AG ที่ติดตั้งก่อนเข้าระบบ (ลงทะเบียนตอนติดตามผล) · ไม่นับเป็นติดตั้งใหม่ (S)';
COMMENT ON COLUMN public.stations.registered_visit_id IS
  'M63: การเข้าที่ลงกล่องเดิมนี้เข้าระบบ · ลบการเข้า → กล่องหายตาม';

CREATE INDEX stations_registered_visit_idx ON public.stations (registered_visit_id)
  WHERE registered_visit_id IS NOT NULL;

-- =====================================================================
-- 2. กันตั้ง/เปลี่ยนธงผ่าน REST (ฟังก์ชันระบบแบบ SECURITY DEFINER ผ่าน)
-- =====================================================================
CREATE FUNCTION public.stations_pre_existing_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user = 'authenticated'
     AND ((TG_OP = 'INSERT' AND (NEW.pre_existing OR NEW.registered_visit_id IS NOT NULL))
          OR (TG_OP = 'UPDATE' AND (NEW.pre_existing IS DISTINCT FROM OLD.pre_existing
                                    OR NEW.registered_visit_id IS DISTINCT FROM OLD.registered_visit_id))) THEN
    RAISE EXCEPTION 'pre-existing AG boxes are recorded through save_service_visit_points' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.stations_pre_existing_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stations_pre_existing_guard() TO authenticated, service_role;

CREATE TRIGGER stations_pre_existing_guard
  BEFORE INSERT OR UPDATE ON public.stations
  FOR EACH ROW EXECUTE FUNCTION public.stations_pre_existing_guard();

-- =====================================================================
-- 3. กล่องเดิมถูกใช้ในการเข้าอื่นแล้วหรือยัง (ผลตรวจ / งานซ่อม-ถอน-หาย / ถอดกล่อง)
-- =====================================================================
CREATE FUNCTION public.pre_existing_box_used_elsewhere(p_station_id uuid, p_visit_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM station_checks sc WHERE sc.station_id = p_station_id AND sc.visit_id <> p_visit_id)
      OR EXISTS (SELECT 1 FROM station_ag_removals ar WHERE ar.station_id = p_station_id AND ar.visit_id <> p_visit_id)
      OR EXISTS (SELECT 1 FROM station_works sw
                  WHERE sw.visit_id <> p_visit_id
                    AND sw.effects::text LIKE '%' || p_station_id::text || '%')   -- created / prev ของงานอื่น
$$;
REVOKE ALL ON FUNCTION public.pre_existing_box_used_elsewhere(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ลบการเข้าที่ลงกล่องเดิม: ใช้ในการเข้าอื่นแล้ว → SV005 · ไม่ใช่ → ลบผลของการเข้านี้ + กล่อง (ไม่พึ่งลำดับ FK cascade)
-- กล่องที่ย้ายไปสัญญาต่ออายุแล้ว (contract_id ต่างจากการเข้า) → ตัดลิงก์ ไม่ลบ
CREATE FUNCTION public.visits_pre_existing_ag_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE stations s SET registered_visit_id = NULL
   WHERE s.registered_visit_id = OLD.id AND s.contract_id <> OLD.contract_id;
  IF EXISTS (SELECT 1 FROM stations s
              WHERE s.registered_visit_id = OLD.id
                AND pre_existing_box_used_elsewhere(s.id, OLD.id)) THEN
    RAISE EXCEPTION 'กล่อง AG เดิมที่การเข้านี้ลงไว้ ถูกใช้ในการเข้าครั้งอื่นแล้ว — ลบ/แก้การเข้าครั้งหลังก่อน'
      USING ERRCODE = 'SV005';
  END IF;
  DELETE FROM station_checks sc USING stations s
   WHERE sc.station_id = s.id AND sc.visit_id = OLD.id AND s.registered_visit_id = OLD.id;
  DELETE FROM stations s WHERE s.registered_visit_id = OLD.id;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.visits_pre_existing_ag_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER visits_pre_existing_ag_guard
  BEFORE DELETE ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.visits_pre_existing_ag_guard();

-- =====================================================================
-- 4. สร้าง/ลบกล่องเดิมของการเข้า (เรียกจาก save_service_visit_points เท่านั้น)
--    p_reserved = เลข AG สูงสุดที่งานติดกล่องใหม่ (added AG) ใน payload เดียวกันจะใช้ → เลขกล่องเดิมเริ่มหลังจากนั้น
-- =====================================================================
CREATE FUNCTION public.service_pre_existing_ag_sync(p_visit uuid, p_contract uuid, p_ids uuid[], p_reserved int DEFAULT 0)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids  uuid[] := coalesce(p_ids, '{}');
  v_next int;
BEGIN
  -- ด่าน: ต้องอยู่ใน save_service_visit_points ของสัญญานี้ (GUC transaction · ผู้ใช้ตั้งเองไม่ได้)
  IF p_visit IS NULL OR p_contract IS NULL
     OR coalesce(current_setting('aga.service_points', true), '') <> p_contract::text THEN
    RAISE EXCEPTION 'pre-existing AG boxes are saved through save_service_visit_points' USING ERRCODE = '42501';
  END IF;
  -- function นี้ข้าม RLS จึงตรวจสิทธิ์ซ้ำ (ตรงกับ save_service_visit)
  IF NOT (is_host() OR (current_app_role() = 'recorder' AND contract_in_scope(p_contract))) THEN
    RAISE EXCEPTION 'not allowed to record service for this contract' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM visits v WHERE v.id = p_visit AND v.contract_id <> p_contract) THEN
    RAISE EXCEPTION 'this visit belongs to another contract' USING ERRCODE = '22023';
  END IF;

  -- id ที่เป็นสถานีอื่นอยู่แล้ว (ไม่ใช่กล่องเดิมที่การเข้านี้ลงไว้) → ไม่ยอม
  -- (กล่องของการเข้านี้ที่ย้ายไปสัญญาต่ออายุแล้ว ส่งกลับมาได้ — ข้าม ไม่แตะ)
  IF EXISTS (SELECT 1 FROM stations s
              WHERE s.id = ANY (v_ids) AND s.registered_visit_id IS DISTINCT FROM p_visit) THEN
    RAISE EXCEPTION 'a pre-existing AG box id belongs to another station' USING ERRCODE = '22023';
  END IF;

  -- เอาออกจากรายการ (เฉพาะกล่องที่ยังอยู่สัญญานี้): ใช้ในการเข้าอื่นแล้ว → SV005 · ไม่ใช่ → ลบ (ผลของการเข้านี้หายตาม)
  IF EXISTS (SELECT 1 FROM stations s
              WHERE s.registered_visit_id = p_visit AND s.contract_id = p_contract AND NOT (s.id = ANY (v_ids))
                AND pre_existing_box_used_elsewhere(s.id, p_visit)) THEN
    RAISE EXCEPTION 'กล่อง AG เดิมนี้ถูกใช้ในการเข้าครั้งอื่นแล้ว — เอาออกไม่ได้' USING ERRCODE = 'SV005';
  END IF;
  DELETE FROM station_checks sc
   USING stations s
   WHERE sc.station_id = s.id AND sc.visit_id = p_visit
     AND s.registered_visit_id = p_visit AND s.contract_id = p_contract
     AND NOT (s.id = ANY (v_ids));                         -- FK ผลตรวจไม่ cascade → ลบผลของการเข้านี้ก่อน
  DELETE FROM stations s
   WHERE s.registered_visit_id = p_visit AND s.contract_id = p_contract AND NOT (s.id = ANY (v_ids));

  -- ใหม่: กล่อง AG ใช้งาน เลขถัดไปของสัญญา (นับทุกกล่อง AG รวมที่ถอดแล้ว และเลขที่งานติดกล่องใหม่ใน payload จองไว้)
  SELECT greatest(coalesce(max(s.station_no), 0), coalesce(p_reserved, 0)) INTO v_next
    FROM stations s WHERE s.contract_id = p_contract AND s.type = 'AG';
  INSERT INTO stations (id, contract_id, type, station_no, status, pre_existing, registered_visit_id)
  SELECT u.i, p_contract, 'AG'::public.station_type, v_next + row_number() OVER (ORDER BY u.ord),
         'active'::public.station_status, true, p_visit
    FROM unnest(v_ids) WITH ORDINALITY AS u(i, ord)
   WHERE NOT EXISTS (SELECT 1 FROM stations s WHERE s.id = u.i);
END;
$$;
REVOKE ALL ON FUNCTION public.service_pre_existing_ag_sync(uuid, uuid, uuid[], int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_pre_existing_ag_sync(uuid, uuid, uuid[], int) TO authenticated;   -- ด่าน GUC ข้างใน

-- =====================================================================
-- 5. save_service_visit_points — เนื้อเดิม 20261210110000 (M62) · เพิ่มเฉพาะจุด "M63"
-- =====================================================================
CREATE OR REPLACE FUNCTION public.save_service_visit_points(p jsonb)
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
  v_undo_ids    uuid[];                                   -- (แก้ 6) สถานีของงานฝังเพิ่มเดิมที่จะถูกย้อน
  v_off         jsonb := nullif(p -> 'offstation_findings', 'null'::jsonb);   -- M61: พบปลวกนอกสถานี (ไม่มีคีย์/null = ไม่แตะ)
  v_off_rows    jsonb := '[]'::jsonb;                     -- M61: รายการที่ตรวจแล้ว (มี id ครบ)
  v_i           int;                                      -- M61
  v_bad         int;                                      -- M61
  v_skip        text;                                     -- M62: สาเหตุที่ไม่ได้เข้าตรวจภายใน (ตัดช่องว่างแล้ว)
  v_pre         jsonb := nullif(p -> 'pre_existing_ag', 'null'::jsonb);   -- M63: กล่อง AG เดิม (ไม่มีคีย์/null = ไม่แตะ)
  v_pre_ids     uuid[];                                   -- M63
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

  -- ---------- M61: ตรวจรายการพบปลวกนอกสถานี (ก่อนบันทึกอะไร) ----------
  IF v_off IS NOT NULL THEN
    IF jsonb_typeof(v_off) <> 'array' OR jsonb_array_length(v_off) > 200 THEN
      RAISE EXCEPTION 'offstation_findings must be an array (max 200)' USING ERRCODE = '22023';
    END IF;
    v_i := 0;
    FOR e IN SELECT x FROM jsonb_array_elements(v_off) x LOOP
      v_i := v_i + 1;
      IF jsonb_typeof(e) <> 'object'
         OR coalesce(e ->> 'location_kind', '') NOT IN ('indoor', 'outdoor')
         OR coalesce(e ->> 'location_spot', '') NOT IN ('tree', 'fence_wood', 'wall_frame', 'other')
         OR coalesce(e ->> 'termite_group', '') NOT IN ('subterranean', 'garden')
         OR coalesce(jsonb_typeof(e -> 'location_note'), 'null') NOT IN ('string', 'null')
         OR char_length(btrim(coalesce(e ->> 'location_note', ''))) > 80
         OR coalesce(jsonb_typeof(e -> 'id'), 'null') NOT IN ('string', 'null')
         OR coalesce(jsonb_typeof(e -> 'ag_work_id'), 'null') NOT IN ('string', 'null')
         OR coalesce(nullif(e ->> 'id', ''), '00000000-0000-0000-0000-000000000000')
              !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR coalesce(nullif(e ->> 'ag_work_id', ''), '00000000-0000-0000-0000-000000000000')
              !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR coalesce(jsonb_typeof(e -> 'powder_points'), 'null') NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'รายการพบปลวกนอกสถานีที่ % ไม่ครบหรือไม่ถูกต้อง (ในอาคาร/นอกอาคาร · ตำแหน่ง · ชนิดปลวก · หมายเหตุไม่เกิน 80 ตัว)', v_i
          USING ERRCODE = 'OF001', DETAIL = v_i::text;
      END IF;
      IF e ->> 'powder_points' IS NOT NULL AND (
           e ->> 'termite_group' <> 'garden'
           OR (e ->> 'powder_points')::numeric <> trunc((e ->> 'powder_points')::numeric)
           OR (e ->> 'powder_points')::numeric NOT BETWEEN 1 AND 1000) THEN
        RAISE EXCEPTION 'รายการพบปลวกนอกสถานีที่ %: เคมีผงใส่ได้เฉพาะปลวกสวน เป็นจำนวนจุด 1–1000', v_i
          USING ERRCODE = 'OF001', DETAIL = v_i::text;
      END IF;
      IF e ->> 'ag_work_id' IS NOT NULL AND e ->> 'termite_group' <> 'subterranean' THEN
        RAISE EXCEPTION 'รายการพบปลวกนอกสถานีที่ %: ผูกกล่อง AG ได้เฉพาะปลวกใต้ดิน', v_i
          USING ERRCODE = 'OF001', DETAIL = v_i::text;
      END IF;
      v_off_rows := v_off_rows || jsonb_build_array(jsonb_build_object(
        'id',            coalesce(nullif(e ->> 'id', '')::uuid, gen_random_uuid()),
        'location_kind', e ->> 'location_kind',
        'location_spot', e ->> 'location_spot',
        'location_note', nullif(btrim(e ->> 'location_note'), ''),
        'termite_group', e ->> 'termite_group',
        'powder_points', (e ->> 'powder_points')::int,
        'ag_work_id',    nullif(e ->> 'ag_work_id', '')::uuid));
    END LOOP;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_off_rows) x GROUP BY x ->> 'id' HAVING count(*) > 1) THEN
      RAISE EXCEPTION 'the same offstation finding id appears more than once' USING ERRCODE = '22023';
    END IF;
    -- id ของการเข้าอื่น → ไม่ยอม (กันย้ายแถวข้ามการเข้า)
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_off_rows) x
                JOIN visit_offstation_findings f ON f.id = (x ->> 'id')::uuid
               WHERE f.visit_id <> v_visit) THEN
      RAISE EXCEPTION 'an offstation finding id belongs to another visit' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- ---------- M62: สาเหตุที่ไม่ได้เข้าตรวจภายใน (ไม่มีคีย์ = ไม่แตะ) ----------
  IF p ? 'internal_inspection_skip_reason' THEN
    IF coalesce(jsonb_typeof(p -> 'internal_inspection_skip_reason'), 'null') NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'internal_inspection_skip_reason must be text' USING ERRCODE = '22023';
    END IF;
    v_skip := nullif(btrim(p ->> 'internal_inspection_skip_reason'), '');
    IF char_length(v_skip) > 200 THEN
      RAISE EXCEPTION 'สาเหตุที่ไม่ได้เข้าตรวจภายในยาวเกิน 200 ตัวอักษร' USING ERRCODE = '22023';
    END IF;
    -- trigger visits_skip_reason_guard ใช้ค่านี้ตอน INSERT/UPDATE แถวของการเข้านี้ใน ③ (ก่อนตรวจกฎ)
    PERFORM set_config('aga.skip_reason', jsonb_build_object('visit', v_visit, 'reason', v_skip)::text, true);
  END IF;

  -- ---------- M63: ตรวจรายการกล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ) ----------
  IF v_pre IS NOT NULL THEN
    IF jsonb_typeof(v_pre) <> 'array' OR jsonb_array_length(v_pre) > 50
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_pre) x
                   WHERE jsonb_typeof(x) <> 'object'
                      OR coalesce(x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
      RAISE EXCEPTION 'pre_existing_ag must be an array (max 50) of {"id": uuid}' USING ERRCODE = '22023';
    END IF;
    v_pre_ids := ARRAY(SELECT (x ->> 'id')::uuid FROM jsonb_array_elements(v_pre) x);
    IF cardinality(v_pre_ids) <> (SELECT count(DISTINCT i) FROM unnest(v_pre_ids) i) THEN
      RAISE EXCEPTION 'the same pre-existing AG box id appears more than once' USING ERRCODE = '22023';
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
  -- (แก้ 6) งานฝังเพิ่มเดิม (เลขจุด) ของการเข้านี้ที่ payload เอาออกหรือเปลี่ยนเลข → save_service_visit ย้อน (ลบสถานี)
  -- ก่อนทำงานใหม่ → เลขของสถานีพวกนั้นว่าง เลขถัดไปนับจากสถานีที่เหลือ (แก้จำนวนฝังเพิ่มเดิมไม่ติด SP003)
  v_undo_ids := ARRAY(
    SELECT e2::uuid
      FROM station_works sw
      CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(sw.effects -> 'created', '[]')) e2
     WHERE sw.visit_id = v_visit AND sw.kind = 'added' AND sw.by_point
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(coalesce(p -> 'works', '[]')) x
          WHERE nullif(x ->> 'id', '')::uuid = sw.id AND x ->> 'kind' = 'added'
            AND x ->> 'station_type' = sw.station_type::text
            AND jsonb_typeof(x -> 'point_nos') = 'array'
            AND ARRAY(SELECT DISTINCT n::int FROM jsonb_array_elements_text(x -> 'point_nos') n ORDER BY 1) = sw.station_nos));
  SELECT coalesce(max(s.point_no), 0) INTO v_next
    FROM stations s WHERE s.contract_id = v_contract AND NOT (s.id = ANY (v_undo_ids));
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
      IF v_own IS DISTINCT FROM v_points
         OR NOT EXISTS (SELECT 1 FROM station_works sw WHERE sw.id = (w ->> 'id')::uuid AND sw.visit_id = v_visit
                           AND sw.station_type::text = w ->> 'station_type') THEN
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

  -- ---------- M63: สร้าง/ลบกล่อง AG เดิมของการเข้านี้ ก่อน ③ → ③ ตรวจผลกล่องพวกนี้ได้เหมือนกล่องปกติ ----------
  -- (ไม่ใช่งานติดตั้ง S · ไม่อยู่ใน effects.created → ผลตรวจรอบนี้ได้ F1 เอง และ SV004 บังคับต้องมีแถวผล)
  IF v_pre IS NOT NULL THEN
    PERFORM service_pre_existing_ag_sync(v_visit, v_contract, v_pre_ids, (
      SELECT max(n::int)
        FROM jsonb_array_elements(coalesce(p -> 'works', '[]')) x
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(x -> 'station_nos') = 'array' THEN x -> 'station_nos' ELSE '[]' END) n
       WHERE x ->> 'kind' = 'added' AND x ->> 'station_type' = 'AG' AND n ~ '^[0-9]{1,6}$'));
  END IF;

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

  -- ---------- M62: แก้เฉพาะสาเหตุ (แถว visits ไม่ถูก UPDATE ใน ③) — trigger ล้างเองถ้าเข้าตรวจ/ไม่ใช่ routine ----------
  IF p ? 'internal_inspection_skip_reason' THEN
    UPDATE visits vi SET internal_inspection_skip_reason = v_skip
     WHERE vi.id = v_visit
       AND vi.internal_inspection_skip_reason IS DISTINCT FROM
           CASE WHEN vi.visit_type = 'routine' AND vi.internal_inspection IS FALSE THEN v_skip END;
    PERFORM set_config('aga.skip_reason', '', true);
  END IF;

  -- ---------- ⑤ M61: พบปลวกนอกสถานี — ชุดใน payload คือชุดทั้งหมดของการเข้านี้ (ไม่มีคีย์ = ไม่แตะ) ----------
  IF v_off IS NOT NULL THEN
    -- กล่อง AG ที่ผูก ต้องเป็นงาน "ติดกล่องใหม่ (S)" ของการเข้านี้ (หลัง ③ งานใน payload ถูกสร้างแล้ว)
    SELECT min(o.ord) INTO v_bad
      FROM jsonb_array_elements(v_off_rows) WITH ORDINALITY AS o(x, ord)
     WHERE o.x ->> 'ag_work_id' IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM station_works sw
                        WHERE sw.id = (o.x ->> 'ag_work_id')::uuid AND sw.visit_id = v_visit
                          AND sw.kind = 'added' AND sw.station_type = 'AG');
    IF v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'รายการพบปลวกนอกสถานีที่ %: กล่อง AG ที่ผูกต้องเป็นงานติดกล่องใหม่ (S) ในการเข้านี้', v_bad
        USING ERRCODE = 'OF002', DETAIL = v_bad::text;
    END IF;

    PERFORM set_config('aga.offstation_visit', v_visit::text, true);   -- ด่านเขียนตาราง (policy)
    DELETE FROM visit_offstation_findings f
     WHERE f.visit_id = v_visit
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_off_rows) x WHERE (x ->> 'id')::uuid = f.id);
    INSERT INTO visit_offstation_findings AS f
           (id, visit_id, location_kind, location_spot, location_note, termite_group, powder_points, ag_work_id)
    SELECT (x ->> 'id')::uuid, v_visit, x ->> 'location_kind', x ->> 'location_spot', x ->> 'location_note',
           (x ->> 'termite_group')::public.termite_group, (x ->> 'powder_points')::int, (x ->> 'ag_work_id')::uuid
      FROM jsonb_array_elements(v_off_rows) x
    ON CONFLICT (id) DO UPDATE SET
      location_kind = EXCLUDED.location_kind, location_spot = EXCLUDED.location_spot,
      location_note = EXCLUDED.location_note, termite_group = EXCLUDED.termite_group,
      powder_points = EXCLUDED.powder_points, ag_work_id = EXCLUDED.ag_work_id
    WHERE f.visit_id = v_visit                                   -- กันชน id ของการเข้าอื่น (ตรวจแล้วข้างบน)
      AND (f.location_kind, f.location_spot, f.location_note, f.termite_group, f.powder_points, f.ag_work_id)
          IS DISTINCT FROM
          (EXCLUDED.location_kind, EXCLUDED.location_spot, EXCLUDED.location_note, EXCLUDED.termite_group,
           EXCLUDED.powder_points, EXCLUDED.ag_work_id);       -- แก้เฉพาะแถวที่เปลี่ยนจริง (audit ไม่พอง)
    -- id ที่เป็นของการเข้านอกขอบเขต (RLS ซ่อนไว้จากด่านข้างบน) ถูก ON CONFLICT ข้ามเงียบ → ไม่ยอม
    IF (SELECT count(*) FROM visit_offstation_findings f WHERE f.visit_id = v_visit) <> jsonb_array_length(v_off_rows) THEN
      RAISE EXCEPTION 'an offstation finding id belongs to another visit' USING ERRCODE = '22023';
    END IF;
    PERFORM set_config('aga.offstation_visit', '', true);
  END IF;

  PERFORM set_config('aga.point_entry', '', true);
  PERFORM set_config('aga.service_points', '', true);
  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.save_service_visit_points(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_service_visit_points(jsonb) TO authenticated;
