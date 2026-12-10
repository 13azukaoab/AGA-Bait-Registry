-- =====================================================================
-- M62 สาเหตุที่ไม่ได้เข้าตรวจภายใน (งานบริการประจำเดือน) — เจ้าของสั่ง 10 ธ.ค. 2026
--     "ช่องตรวจภายใน (เฉพาะรอบบริการประจำเดือน) บังคับเลือก: เข้าตรวจ = ปกติ · ไม่ได้เข้าตรวจ = ต้องมีสาเหตุ หัวหน้างานพิมพ์"
--     สัญญาข้อมูล: docs/2026-12-10_offstation-findings-contract.md §9
--
-- สรุป logic:
--   1. คอลัมน์ใหม่ `visits.internal_inspection_skip_reason` text (ตัดช่องว่าง · ว่าง = null · ≤ 200)
--      * CHECK ปกติ (validated) 2 ตัว — ข้อมูลเดิมเป็น null ทั้งหมดจึงผ่านแน่นอน:
--        ความยาว 1–200 · มีค่าได้เฉพาะ routine ที่ internal_inspection = false
--   2. กฎ "ไม่ได้เข้าตรวจต้องมีสาเหตุ" บังคับด้วย trigger `visits_skip_reason_guard` (ไม่ใช่ CHECK)
--      เพราะการเข้าเก่าที่ false ไม่มีสาเหตุต้องยังแก้เรื่องอื่นได้ (เช่น ไม้ล่อ) — บังคับเฉพาะ:
--        INSERT · UPDATE ที่เปลี่ยน internal_inspection / visit_type · UPDATE ที่ล้างสาเหตุเดิมทิ้ง
--      * เฉพาะผู้ใช้ที่ล็อกอิน (current_user = 'authenticated') — นำเข้าข้อมูล (postgres / service_role) ไม่ติด
--      * เข้าตรวจ (true) / ไม่ใช่ routine / null → ล้างสาเหตุเป็น null เอง (ไม่ error · หน้าจอสลับไปมาได้)
--      * internal_inspection = null ของ routine ไม่บังคับที่ฐานข้อมูล (หน้าจอบังคับเลือก) · การเข้าเก่าไม่กระทบ
--      * ชื่อ trigger เรียงหลัง visits_point_entry (BEFORE trigger รันตามลำดับชื่อ) · ไม่แตะ trigger เดิม
--   3. `save_service_visit_points` รับคีย์ `internal_inspection_skip_reason` (ไม่มีคีย์ = ไม่แตะค่าเดิม)
--      ส่งค่าให้ trigger ผ่าน GUC transaction `aga.skip_reason` ({visit, reason}) → ตอนสร้างแถวครั้งแรก
--      ค่าใส่พร้อม INSERT (ไม่เกิด audit "แก้ไข" ปลอม) · แก้เฉพาะสาเหตุ → UPDATE หลัง ③ เฉพาะเมื่อค่าต่าง
--      * แทนที่ทั้งตัว — เนื้อล่าสุด 20261210100000 (M61) · เพิ่มเฉพาะจุดติดป้าย "M62" · signature/สิทธิ์เดิม
--      * save_service_visit ตัวเดิมไม่แตะ (เรียกตรงยังได้ · ตั้งสาเหตุผ่านคีย์นี้ไม่ได้ แต่กฎ trigger ยังบังคับ)
--   * audit: visits มี audit_trigger อยู่แล้ว (UPDATE/DELETE) → ไม่แตะ audit_trigger
--   * error ใหม่: VI001 "กรุณาระบุสาเหตุที่ไม่ได้เข้าตรวจภายใน" · 22023 สาเหตุไม่ใช่ข้อความ / ยาวเกิน 200
--   * ⚠ ลำดับขึ้นระบบ: หลัง migration นี้ หน้าจอรุ่นเก่าที่ส่ง internal_inspection = false (ไม่ติ๊ก) โดยไม่มีสาเหตุ
--     จะบันทึกการเข้า routine ใหม่ไม่ได้ (VI001) → ส่ง migration กับหน้าจอใหม่ช่วงเดียวกัน
--   * migration เพิ่มอย่างเดียว ไม่มี UPDATE / DELETE ข้อมูลเดิม · เทส: supabase/tests/78_internal_inspection_skip_reason.test.sql
-- =====================================================================

ALTER TABLE public.visits
  ADD COLUMN internal_inspection_skip_reason text,
  ADD CONSTRAINT visits_skip_reason_length
    CHECK (internal_inspection_skip_reason IS NULL OR char_length(internal_inspection_skip_reason) BETWEEN 1 AND 200),
  ADD CONSTRAINT visits_skip_reason_only_when_skipped
    CHECK (internal_inspection_skip_reason IS NULL
           OR (visit_type = 'routine' AND internal_inspection IS FALSE));

COMMENT ON COLUMN public.visits.internal_inspection_skip_reason IS
  'M62: สาเหตุที่ไม่ได้เข้าตรวจภายใน (routine + internal_inspection = false · หัวหน้างานพิมพ์ ≤ 200) · ดูหัวไฟล์ 20261210110000';

CREATE FUNCTION public.visits_skip_reason_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_g jsonb;
BEGIN
  -- ค่าจาก save_service_visit_points ของการเข้านี้ (GUC ระดับ transaction)
  BEGIN
    v_g := nullif(current_setting('aga.skip_reason', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    v_g := NULL;
  END;
  IF v_g IS NOT NULL AND v_g ->> 'visit' = NEW.id::text THEN
    NEW.internal_inspection_skip_reason := v_g ->> 'reason';
  END IF;

  NEW.internal_inspection_skip_reason := nullif(btrim(NEW.internal_inspection_skip_reason), '');

  IF NEW.visit_type <> 'routine' OR NEW.internal_inspection IS NOT FALSE THEN
    NEW.internal_inspection_skip_reason := NULL;            -- เข้าตรวจ / ไม่ใช่ประจำเดือน → ไม่มีสาเหตุ
  ELSIF NEW.internal_inspection_skip_reason IS NULL
        AND current_user = 'authenticated'
        AND (TG_OP = 'INSERT'
             OR NEW.internal_inspection IS DISTINCT FROM OLD.internal_inspection
             OR NEW.visit_type IS DISTINCT FROM OLD.visit_type
             OR OLD.internal_inspection_skip_reason IS NOT NULL) THEN
    RAISE EXCEPTION 'กรุณาระบุสาเหตุที่ไม่ได้เข้าตรวจภายใน' USING ERRCODE = 'VI001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.visits_skip_reason_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visits_skip_reason_guard() TO authenticated, service_role;

CREATE TRIGGER visits_skip_reason_guard
  BEFORE INSERT OR UPDATE ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.visits_skip_reason_guard();

-- =====================================================================
-- save_service_visit_points — เนื้อเดิม 20261210100000 (M61) · เพิ่มเฉพาะจุด "M62"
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
