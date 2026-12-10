-- =====================================================================
-- M61 พบปลวกนอกสถานี (ในอาคาร / นอกอาคาร) — เจ้าของอนุมัติ mockup 10 ธ.ค. 2026 ("ผ่าน")
--     mockup: docs/mockup/2026-12-10_service-findings-offstation.html · สัญญาข้อมูล: docs/2026-12-10_offstation-findings-contract.md
--
-- สรุป logic (ทีมอ่านตรงนี้ก่อน):
--   1. ตารางใหม่ `visit_offstation_findings` = จุดที่พบปลวกแต่ไม่ใช่สถานี (ต้นไม้ / รั้วไม้ / วงกบ / อื่นๆ)
--      * แยกจาก station_checks (station_id ไม่ว่าง) → การนับ F / Dashboard / monthly_branch_snapshots ไม่เปลี่ยนเลย
--      * ไม่มีเหยื่อ / % กิน · ปลวกสวน = เคมีผงเป็นจำนวนจุด (ไม่บังคับ · ≥ 1) · ปลวกใต้ดิน = ผูกงานติดกล่อง AG ใหม่ (S)
--        ของการเข้าเดียวกันได้ (ag_work_id · ไม่บังคับ — เจ้าของยืนยันว่าบันทึกได้แม้ยังไม่ติด AG)
--   2. เคมีผงนอกสถานี รวมเข้ายอดเคมีผงของการเข้าใน `v_service_materials.powder_points / powder_g`
--      (→ material_usage_summary / หน้า /material ได้เอง) + คอลัมน์ใหม่ต่อท้าย `powder_points_offstation`
--      * ไม่ใช้ visits.powder_chemical (ช่องเก่า ไม่มีใครอ่านในยอดวัสดุ) · ข้อมูลเดิมไม่มีแถวนอกสถานี → ยอดเก่าเท่าเดิมทุกตัว
--   3. บันทึกผ่าน `save_service_visit_points` เท่านั้น (คีย์ใหม่ `offstation_findings`)
--      * มีคีย์ = ชุดทั้งหมดของการเข้านี้ (แถวที่ไม่อยู่ในรายการถูกลบ · id เดิม = แก้ · ไม่มี id = เพิ่ม)
--      * ไม่มีคีย์ = ไม่แตะของเดิม (หน้าจอรุ่นเก่ายังบันทึกได้ ไม่ลบข้อมูลนอกสถานีทิ้ง)
--      * แก้เฉพาะแถวที่ค่าเปลี่ยนจริง (audit ไม่มีแถว "แก้ไข" ปลอม)
--      * เขียนตรงผ่าน REST ไม่ได้ — policy เขียนต้องมี GUC transaction `aga.offstation_visit` = visit_id ที่ RPC ตั้ง
--        (ผู้ใช้ตั้ง GUC เองผ่าน REST ไม่ได้ · ⚠ ห้ามมี function ที่ expose แล้วเรียก set_config ด้วยค่าจากผู้เรียก)
--   4. สิทธิ์ (RLS) — แบบเดียวกับ station_checks แต่อ่านตามขอบเขต:
--      * อ่าน: host ทุกแถว · admin / recorder เฉพาะการเข้าในขอบเขต (visit_in_scope) · viewer / anon ไม่ได้ (PDPA กฎข้อ 2)
--      * เขียน: host / recorder (การเข้าในขอบเขต) ระหว่าง RPC เท่านั้น · admin อ่านอย่างเดียว (เหมือนผลบริการ)
--      * ลบการเข้า → แถวนอกสถานีหายตาม (CASCADE · ลบการเข้าได้ทางเดียวคือ delete_service_visit)
--      * งานติดกล่องที่ผูกถูกย้อน (แก้การเข้าเอางานออก) → ag_work_id = NULL (แถวพบปลวกคงอยู่)
--   5. audit: AFTER UPDATE OR DELETE (เหมือน station_checks · กรอกครั้งแรกไม่ลง audit · created_by/at ตั้งโดย stamp_created_by)
--      ⚠ **แทนที่ audit_trigger()** (เนื้อล่าสุด 20261209100000_appointments.sql) — คัดลอกทั้งตัว
--        เพิ่มแค่ 'visit_offstation_findings' เข้ากลุ่มเดียวกับ station_checks (contract + เดือนจากการเข้า)
--        แก้ audit_trigger รอบหน้า ต้องต่อจากไฟล์นี้
--   6. save_service_visit_points แทนที่ทั้งตัว (เนื้อล่าสุด 20261209130000 · signature/สิทธิ์เดิม) — เพิ่มเฉพาะจุดติดป้าย "M61"
--   * error ใหม่: OF001 รายการนอกสถานีไม่ครบ/ไม่ถูกต้อง (DETAIL = ลำดับรายการ เริ่ม 1)
--                 OF002 กล่อง AG ที่ผูกไม่ใช่งานติดกล่องใหม่ (S) ของการเข้านี้ (DETAIL = ลำดับรายการ)
--   * migration เพิ่มอย่างเดียว ไม่มี UPDATE / DELETE ข้อมูลเดิม
--   * เทส: supabase/tests/77_offstation_findings.test.sql
-- =====================================================================

-- =====================================================================
-- 1. ตาราง
-- =====================================================================
CREATE TABLE public.visit_offstation_findings (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      uuid NOT NULL REFERENCES public.visits (id) ON DELETE CASCADE,
  location_kind text NOT NULL,
  location_spot text NOT NULL,
  location_note text,
  termite_group public.termite_group NOT NULL,
  powder_points int,
  ag_work_id    uuid REFERENCES public.station_works (id) ON DELETE SET NULL,
  created_by    uuid REFERENCES auth.users (id) DEFAULT auth.uid(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT visit_offstation_findings_kind_check  CHECK (location_kind IN ('indoor', 'outdoor')),
  CONSTRAINT visit_offstation_findings_spot_check
    CHECK (location_spot IN ('tree', 'fence_wood', 'wall_frame', 'other')),
  CONSTRAINT visit_offstation_findings_note_check
    CHECK (location_note IS NULL OR (char_length(location_note) BETWEEN 1 AND 80)),
  CONSTRAINT visit_offstation_findings_powder_check
    CHECK (powder_points IS NULL OR (termite_group = 'garden' AND powder_points BETWEEN 1 AND 1000)),
  CONSTRAINT visit_offstation_findings_ag_check
    CHECK (ag_work_id IS NULL OR termite_group = 'subterranean')
);

COMMENT ON TABLE public.visit_offstation_findings IS
  'M61 พบปลวกนอกสถานี (ในอาคาร/นอกอาคาร) ต่อการเข้า · ไม่นับ F · ไม่เข้า snapshot/Dashboard · เคมีผงรวมใน v_service_materials · ดูหัวไฟล์ 20261210100000';
COMMENT ON COLUMN public.visit_offstation_findings.location_kind IS 'indoor ในอาคาร · outdoor นอกอาคาร';
COMMENT ON COLUMN public.visit_offstation_findings.location_spot IS 'tree ต้นไม้ · fence_wood รั้ว/ไม้ · wall_frame วงกบ/ผนัง · other อื่นๆ';
COMMENT ON COLUMN public.visit_offstation_findings.location_note IS 'หมายเหตุตำแหน่ง ≤ 80 ตัว (ไม่บังคับ)';
COMMENT ON COLUMN public.visit_offstation_findings.powder_points IS 'เคมีผง (จุด · 0.3 ก./จุด) เฉพาะปลวกสวน';
COMMENT ON COLUMN public.visit_offstation_findings.ag_work_id IS 'งานติดกล่อง AG ใหม่ (S) ของการเข้าเดียวกัน (เฉพาะปลวกใต้ดิน · ไม่บังคับ)';

CREATE INDEX visit_offstation_findings_visit_idx ON public.visit_offstation_findings (visit_id);
CREATE INDEX visit_offstation_findings_ag_work_idx ON public.visit_offstation_findings (ag_work_id)
  WHERE ag_work_id IS NOT NULL;

CREATE TRIGGER stamp_created_by
  BEFORE INSERT OR UPDATE ON public.visit_offstation_findings
  FOR EACH ROW EXECUTE FUNCTION public.stamp_created_by();

-- =====================================================================
-- 2. RLS + GRANT
-- =====================================================================
ALTER TABLE public.visit_offstation_findings ENABLE ROW LEVEL SECURITY;

CREATE POLICY visit_offstation_findings_select ON public.visit_offstation_findings FOR SELECT TO authenticated
  USING ((SELECT public.is_host())
         OR ((SELECT public.current_app_role()) IN ('admin', 'recorder') AND public.visit_in_scope(visit_id)));

-- เขียนได้เฉพาะระหว่าง save_service_visit_points (GUC aga.offstation_visit = การเข้านี้)
CREATE POLICY visit_offstation_findings_insert ON public.visit_offstation_findings FOR INSERT TO authenticated
  WITH CHECK (visit_id::text = current_setting('aga.offstation_visit', true)
              AND ((SELECT public.is_host())
                   OR ((SELECT public.current_app_role()) = 'recorder' AND public.visit_in_scope(visit_id))));
CREATE POLICY visit_offstation_findings_update ON public.visit_offstation_findings FOR UPDATE TO authenticated
  USING (visit_id::text = current_setting('aga.offstation_visit', true)
         AND ((SELECT public.is_host())
              OR ((SELECT public.current_app_role()) = 'recorder' AND public.visit_in_scope(visit_id))))
  WITH CHECK (visit_id::text = current_setting('aga.offstation_visit', true)
              AND ((SELECT public.is_host())
                   OR ((SELECT public.current_app_role()) = 'recorder' AND public.visit_in_scope(visit_id))));
CREATE POLICY visit_offstation_findings_delete ON public.visit_offstation_findings FOR DELETE TO authenticated
  USING (visit_id::text = current_setting('aga.offstation_visit', true)
         AND ((SELECT public.is_host())
              OR ((SELECT public.current_app_role()) = 'recorder' AND public.visit_in_scope(visit_id))));

REVOKE ALL ON public.visit_offstation_findings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.visit_offstation_findings TO authenticated;
GRANT ALL ON public.visit_offstation_findings TO service_role;

-- =====================================================================
-- 3. audit — แทนที่ audit_trigger() (ต่อจาก 20261209100000_appointments.sql · เพิ่ม 'visit_offstation_findings')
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
    WHEN 'station_checks', 'visit_teams', 'station_works',
         'visit_offstation_findings' THEN       -- M61: พบปลวกนอกสถานี → สัญญา/เดือนจากการเข้า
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

CREATE TRIGGER audit_visit_offstation_findings
  AFTER UPDATE OR DELETE ON public.visit_offstation_findings
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

-- =====================================================================
-- 4. ยอดวัสดุ: เคมีผงนอกสถานีรวมเข้ายอดของการเข้า (คอลัมน์เดิมลำดับเดิม + powder_points_offstation ต่อท้าย)
--    เนื้อเดิม 20261209120000 · ต่างแค่ CTE offs + powder_points / powder_g บวกนอกสถานี
-- =====================================================================
CREATE OR REPLACE VIEW public.v_service_materials WITH (security_invoker = true) AS
WITH installs AS (
  SELECT sw.visit_id, sum(s.install_bait_g)::int AS install_bait_g
    FROM public.station_works sw
    CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(sw.effects -> 'created', '[]')) AS c(station_id)
    JOIN public.stations s ON s.id = c.station_id::uuid
   WHERE sw.kind = 'added' AND sw.station_type = 'AG'
   GROUP BY sw.visit_id
), offs AS (                                                                    -- M61
  SELECT f.visit_id, sum(f.powder_points)::int AS powder_points
    FROM public.visit_offstation_findings f
   WHERE f.powder_points IS NOT NULL
   GROUP BY f.visit_id
)
SELECT v.id          AS visit_id,
       v.contract_id,
       v.visit_date,
       v.visit_type,
       coalesce(sum(sc.bait_added_g) FILTER (WHERE s.type IN ('IG', 'IC')), 0)::int AS bait_outside_g,
       (coalesce(sum(sc.bait_added_g) FILTER (WHERE s.type = 'AG'), 0)
          + coalesce(max(i.install_bait_g), 0))::int                                AS bait_inside_g,
       (coalesce(sum(sc.powder_points), 0) + coalesce(max(o.powder_points), 0))::int AS powder_points,
       round((coalesce(sum(sc.powder_points), 0) + coalesce(max(o.powder_points), 0)) * 0.3, 1) AS powder_g,
       (coalesce(sum(CASE WHEN sc.timber_replaced AND coalesce(sc.entered_type, s.type) = 'IG' THEN 2
                          WHEN sc.timber_replaced AND coalesce(sc.entered_type, s.type) = 'IC' THEN 1
                          ELSE 0 END), 0)
          + v.timber_unknown_ig_pcs + v.timber_unknown_ic_pcs)::int                  AS timber_pcs,
       coalesce(max(i.install_bait_g), 0)::int                                       AS install_bait_g,
       coalesce(max(o.powder_points), 0)::int                                        AS powder_points_offstation
  FROM public.visits v
  LEFT JOIN public.station_checks sc ON sc.visit_id = v.id
  LEFT JOIN public.stations s ON s.id = sc.station_id
  LEFT JOIN installs i ON i.visit_id = v.id
  LEFT JOIN offs o ON o.visit_id = v.id
 GROUP BY v.id, v.contract_id, v.visit_date, v.visit_type;

COMMENT ON COLUMN public.v_service_materials.powder_points IS
  'เคมีผง (จุด) ของการเข้า = สถานี + นอกสถานี (M61)';
COMMENT ON COLUMN public.v_service_materials.powder_points_offstation IS
  'M61: ส่วนของเคมีผงที่ใช้นอกสถานี (รวมอยู่ใน powder_points แล้ว)';

-- =====================================================================
-- 5. save_service_visit_points — เนื้อเดิม 20261209130000 · เพิ่มเฉพาะจุด "M61"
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
