-- แก้ข้อพบระดับต่ำจากการตรวจ Opus ของเลขจุดแบบง่าย (หลังขึ้น cloud 9 ธ.ค. 2026 · HQ#2)
-- ไฟล์เดิม 20261209120000_service_point_numbering.sql ขึ้น cloud แล้ว ห้ามแก้ → แทนที่ด้วย OR REPLACE ทั้งตัว (คัดลอกเนื้อล่าสุด)
-- เทส: supabase/tests/76_service_point_numbering_fixes.test.sql
--
-- Logic summary:
--   (2) trigger `stations_point_no_assign`: สร้างสถานี (INSERT) โดยระบุเลขจุดที่มีอยู่แล้วในสัญญา → SP003
--       (เดิมเปลี่ยนเป็น max+1 เงียบๆ) · ย้ายสัญญา (Renew / คืนสถานี) ที่เลขชน ยังให้เลขถัดไปเหมือนเดิม
--       เพราะ initialize_contract_stations / คืนสถานี กำหนดเลขปลายทางเองไม่ได้ · ไม่ระบุเลข = เลขถัดไปเหมือนเดิม
--   (3) view `v_contract_monthly_timber`: จุดเดียวเปลี่ยนไม้หลายครั้งในเดือนเดียว กรอกชนิดต่างกัน เดิมนับทั้ง IG และ IC
--       (total_points เกินจำนวนจุดจริง) → นับ 1 จุดต่อเดือน ชนิดตามการเข้าครั้งล่าสุดของเดือน · ช่อง/ชื่อเดิมทั้งหมด
--   (6) `save_service_visit_points`: แก้งานฝังเพิ่มเดิม (เพิ่ม/ลดจำนวน/เปลี่ยนชนิด) เดิมติด SP003 เพราะเลขถัดไปนับรวม
--       สถานีของงานเดิมที่กำลังจะถูกย้อน → นับเลขถัดไปจากสถานีที่เหลือหลังย้อน (สถานีที่ย้อนถูกลบ ไม่มีประวัติ เลขว่างจริง)
--       · เปลี่ยนชนิดของงานเดิม = ทำใหม่ (ต้องผ่านด่านเลขถัดไป)
--   * ไม่แตะ audit_trigger / save_service_visit / service_work_apply · สิทธิ์เดิมคงอยู่ (OR REPLACE)

-- =====================================================================
-- (2) trigger เลขจุด — เนื้อเดิม 20261209120000 ทั้งตัว + RAISE ตอน INSERT ที่ชน
-- =====================================================================
CREATE OR REPLACE FUNCTION public.stations_point_no_assign()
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
    -- (แก้ 2) ระบุเลขมาเองตอนสร้างแล้วชน = บั๊กของผู้เรียก → แจ้ง ไม่เปลี่ยนเลขเงียบๆ
    -- (ย้ายสัญญา Renew / คืนสถานี ยังให้เลขถัดไป — RPC เดิมกำหนดเลขปลายทางเองไม่ได้)
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'เลขจุด % มีสถานีอยู่แล้ว', NEW.point_no
        USING ERRCODE = 'SP003', DETAIL = NEW.point_no::text;
    END IF;
  END IF;
  SELECT coalesce(max(s.point_no), 0) + 1 INTO NEW.point_no
    FROM stations s WHERE s.contract_id = NEW.contract_id AND s.id <> NEW.id;
  RETURN NEW;
END;
$$;

-- =====================================================================
-- (3) ไม้รายเดือน — เนื้อเดิม 20261209120000 ทั้งตัว · แก้เฉพาะ CTE d
-- =====================================================================
CREATE OR REPLACE VIEW public.v_contract_monthly_timber
WITH (security_invoker = true) AS
WITH d AS (
  -- (แก้ 3) 1 จุดนับครั้งเดียวต่อ (สัญญา, เดือน) · ชนิด = ที่กรอกในการเข้าครั้งล่าสุดของเดือน
  SELECT DISTINCT ON (v.contract_id, date_trunc('month', v.visit_date), s.id)
         v.contract_id, date_trunc('month', v.visit_date)::date AS month,
         s.id AS station_id, coalesce(sc.entered_type, s.type) AS type, s.station_no, s.point_no
    FROM public.station_checks sc
    JOIN public.visits v   ON v.id = sc.visit_id
    JOIN public.stations s ON s.id = sc.station_id
   WHERE sc.timber_replaced AND sc.checked AND s.type IN ('IG', 'IC')
   ORDER BY v.contract_id, date_trunc('month', v.visit_date), s.id,
            v.visit_date DESC, v.start_time DESC NULLS LAST, v.created_at DESC, v.id DESC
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

REVOKE ALL ON public.v_contract_monthly_timber FROM anon;

-- =====================================================================
-- (6) RPC หลัก — เนื้อเดิม 20261209120000 ทั้งตัว · แก้เฉพาะการนับเลขถัดไปของงานฝังเพิ่ม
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

  PERFORM set_config('aga.point_entry', '', true);
  PERFORM set_config('aga.service_points', '', true);
  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.save_service_visit_points(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_service_visit_points(jsonb) TO authenticated;
