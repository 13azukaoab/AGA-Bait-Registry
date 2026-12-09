-- เลขจุดตามการ์ดงานระบบเหยื่อ + เปลี่ยนไม้ "ไม่ทราบจุด" (เจ้าของอนุมัติ 9 ธ.ค. 2026 ผ่าน HQ#2)
-- data contract: docs/2026-12-09_service-point-numbering-contract.md · เทส: supabase/tests/75_service_point_numbering.test.sql
--
-- Logic summary:
--   ปัญหา: ตั้งสถานีด้วยจำนวน (IG 2 + IC 5) → ระบบสร้าง IG-1,2 / IC-1..5 (นับแยกชนิด) แต่การ์ดนับเลขจุดต่อกัน 1..7
--   1. `stations.point_no` (IG/IC เท่านั้น · NULL = "สถานีว่าง" ยังไม่รู้ว่าเป็นจุดไหนบนการ์ด)
--      * ไม่ซ้ำต่อสัญญาในสถานีที่ใช้งาน (ข้ามชนิด) · สถานีหาย/ถอนคืนเลขให้ฝังใหม่ใช้ซ้ำได้ (2.20)
--      * station_no เดิมยังอยู่ = เลขภายใน (RPC เดิม: เก็บ IG คืน, Renew, งานซ่อม ใช้ต่อได้ไม่ต้องแก้)
--      * เขียนตรงผ่าน REST ไม่ได้ทุก role → SP005 (trigger `stations_point_no_rpc_only`)
--   2. `visits.timber_unknown_ig / timber_unknown_ic` = จำนวน "จุด" ที่เปลี่ยนไม้แต่ไม่ทราบเลข (ฟอร์ก 1 รอ HQ: จุด/ชิ้น)
--   3. `station_works.point_nos` = เลขจุดที่ผู้ใช้กรอก (ไว้แสดงผล · station_nos เป็นเลขภายใน)
--   4. RPC `save_service_visit_points(p jsonb)` (SECURITY INVOKER) — ห่อ `save_service_visit` เดิม **ไม่แทนที่**
--      * แปลง point_checks / works.point_nos → station_id / station_nos ภายใต้ล็อกต่อสัญญาตัวเดียวกับ save_service_visit
--      * แปลงจุด (p, ชนิดที่กรอก T): ① สถานีที่ผูก p และการเข้านี้อ้างอยู่ (แก้การเข้าเดิม) ② สถานีใช้งานที่ผูก p แล้ว
--        ③ ผูก p แต่หาย/ถอนแล้ว → SV001 ④ p เกิน R → SP001 ⑤ ผูกกับสถานีว่างที่ไม่มีประวัติ ชนิด T ก่อน
--        ไม่มี → ใช้อีกชนิดแล้วเปลี่ยนชนิดเป็น T (retyped) · ไม่เหลือ → SP002
--      * ชนิดที่จำไว้ ≠ ที่กรอก → บันทึกตามที่จำไว้ + คืน warnings (ไม่บล็อก · ฟอร์ก 5)
--      * ฝังเพิ่มด้วยเลขจุด: p ต้องเป็นเลขที่ว่างจริง (เลขของจุดที่หาย/ถอนที่ยังไม่มีใครใช้ หรือ > R) · ≤ R + จำนวนที่ฝังเพิ่ม
--        ไม่งั้น SP003 / SP001 · ระบบจัด station_no ภายในเอง (max+1 ต่อชนิด) แล้วผูก point_no หลังบันทึก
--      * ทุกอย่างใน transaction เดียว — พังที่ไหนย้อนทั้งก้อน (รวมการผูกจุด)
--      * payload มี `makeup_for_month` → เรียก save_makeup_service_visit (บันทึกชดเชย) แทน · กติกาชดเชยเดิมทั้งหมด
--   5. `contract_point_capacity(contract)` = R (จำนวนจุดบนการ์ด) — SECURITY INVOKER (RLS ของ stations)
--   6. view `v_service_materials.timber_pcs` และ `v_contract_monthly_timber` รวมไม้ไม่ทราบจุด ·
--      v_contract_monthly_timber เพิ่มช่องต่อท้าย ig_point_nos / ic_point_nos / unknown_ig_points / unknown_ic_points
--   * ฟังก์ชันภายใน `service_point_resolve` / `service_points_finish` (SECURITY DEFINER) ทำงานได้เฉพาะเมื่อ
--     RPC ตั้ง GUC `aga.service_points` = id สัญญา (transaction-local · ผู้ใช้ตั้งเองผ่าน API ไม่ได้ — แบบเดียวกับ aga.service_visit)
--   * audit: stations (audit_stations) / visits / station_works ใช้ trigger เดิม — **ไม่แทนที่ audit_trigger**
--   * F1–F10 นับต่อ station_id เหมือนเดิม · snapshot / Dashboard ไม่อ่าน stations → ไม่กระทบ
--   * error ใหม่: SP001 เลขจุดเกินช่วง · SP002 ไม่มีสถานีว่างให้ผูก · SP003 ฝังเพิ่มทับเลขจุดที่ใช้อยู่ ·
--     SP004 งานซ่อม 1 แถวมีจุดต่างชนิด · SP005 เขียน point_no ตรง

-- =====================================================================
-- 1. ช่องใหม่
-- =====================================================================
ALTER TABLE public.stations
  ADD COLUMN point_no int,
  ADD CONSTRAINT stations_point_no_ig_ic CHECK (point_no IS NULL OR (point_no > 0 AND type IN ('IG', 'IC')));

CREATE UNIQUE INDEX stations_in_use_point_no_key
  ON public.stations (contract_id, point_no)
  WHERE point_no IS NOT NULL AND status IN ('active', 'eliminated', 'pending_removal');

COMMENT ON COLUMN public.stations.point_no IS
  'เลขจุดตามการ์ดงานระบบเหยื่อ (IG/IC · นับต่อกันทุกชนิด) · NULL = ยังไม่ผูกจุด · เขียนผ่าน save_service_visit_points เท่านั้น';

ALTER TABLE public.visits
  ADD COLUMN timber_unknown_ig int NOT NULL DEFAULT 0
    CONSTRAINT visits_timber_unknown_ig_range CHECK (timber_unknown_ig BETWEEN 0 AND 500),
  ADD COLUMN timber_unknown_ic int NOT NULL DEFAULT 0
    CONSTRAINT visits_timber_unknown_ic_range CHECK (timber_unknown_ic BETWEEN 0 AND 500);

COMMENT ON COLUMN public.visits.timber_unknown_ig IS 'จำนวนจุด IG ที่เปลี่ยนไม้แต่ไม่ทราบเลขจุด (ชิ้น = ×2)';
COMMENT ON COLUMN public.visits.timber_unknown_ic IS 'จำนวนจุด IC ที่เปลี่ยนไม้แต่ไม่ทราบเลขจุด (ชิ้น = ×1)';

ALTER TABLE public.station_works ADD COLUMN point_nos int[];
COMMENT ON COLUMN public.station_works.point_nos IS
  'เลขจุดตามการ์ดที่ผู้ใช้กรอก (ไว้แสดงผล) · station_nos = เลขภายใน · NULL = บันทึกแบบเลขต่อชนิดเดิม';

-- =====================================================================
-- 2. ด่าน REST: เขียน point_no ตรงไม่ได้ทุก role
--    ชื่อ 'stations_po…' เรียงก่อน 'stations_rpc_only_point_label' (เทส 50 ตรวจว่าตัวนั้นเป็น BEFORE trigger ตัวสุดท้าย)
-- =====================================================================
CREATE FUNCTION public.stations_point_no_rpc_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- ระบบ (postgres / service_role / migration) และฟังก์ชัน SECURITY DEFINER ผ่าน
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'UPDATE' AND NEW.point_no IS NOT DISTINCT FROM OLD.point_no)
     OR (TG_OP = 'INSERT' AND NEW.point_no IS NULL) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'แก้เลขจุดตรงไม่ได้ ต้องบันทึกผ่านหน้าบันทึกบริการ' USING ERRCODE = 'SP005';
END;
$$;

REVOKE ALL ON FUNCTION public.stations_point_no_rpc_only() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER stations_point_no_rpc_only
  BEFORE INSERT OR UPDATE ON public.stations
  FOR EACH ROW EXECUTE FUNCTION public.stations_point_no_rpc_only();

-- =====================================================================
-- 3. จำนวนจุดบนการ์ด (R)
--    = IG/IC ที่ใช้งาน + IG/IC หาย/ถอนที่ยังไม่ผูกจุด + เลขจุดของที่หาย/ถอน ที่ยังไม่มีสถานีใช้งานมาแทน (เลขไม่ซ้ำ)
-- =====================================================================
CREATE FUNCTION public.contract_point_capacity(p_contract_id uuid)
RETURNS int
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT (
      (SELECT count(*) FROM stations s
        WHERE s.contract_id = p_contract_id AND s.type IN ('IG', 'IC')
          AND s.status IN ('active', 'eliminated', 'pending_removal'))
    + (SELECT count(*) FROM stations s
        WHERE s.contract_id = p_contract_id AND s.type IN ('IG', 'IC')
          AND s.status IN ('lost', 'withdrawn') AND s.point_no IS NULL)
    + (SELECT count(DISTINCT s.point_no) FROM stations s
        WHERE s.contract_id = p_contract_id AND s.type IN ('IG', 'IC')
          AND s.status IN ('lost', 'withdrawn') AND s.point_no IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM stations u
                           WHERE u.contract_id = s.contract_id AND u.point_no = s.point_no
                             AND u.status IN ('active', 'eliminated', 'pending_removal')))
  )::int;
$$;

REVOKE ALL ON FUNCTION public.contract_point_capacity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contract_point_capacity(uuid) TO authenticated;

-- =====================================================================
-- 4. ด่านของฟังก์ชันภายใน (ต้องอยู่ใน save_service_visit_points ของสัญญาเดียวกัน + สิทธิ์บันทึกบริการ)
-- =====================================================================
CREATE FUNCTION public.service_points_gate(p_contract_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF p_contract_id IS NULL
     OR coalesce(current_setting('aga.service_points', true), '') <> p_contract_id::text THEN
    RAISE EXCEPTION 'point numbers can only be changed through save_service_visit_points'
      USING ERRCODE = '42501';
  END IF;
  IF NOT (is_host() OR (current_app_role() = 'recorder' AND contract_in_scope(p_contract_id))) THEN
    RAISE EXCEPTION 'not allowed to record service for this contract' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.service_points_gate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_points_gate(uuid) TO authenticated;

-- =====================================================================
-- 5. แปลงเลขจุด → สถานี (ผูกจุดถ้ายังไม่ผูก)
-- =====================================================================
CREATE FUNCTION public.service_point_resolve(
  p_contract_id uuid,
  p_visit_id    uuid,
  p_type        public.station_type,
  p_point_no    int,
  p_capacity    int
)
RETURNS TABLE (o_station_id uuid, o_type public.station_type, o_station_no int, o_bound boolean, o_retyped boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id   uuid;
  v_type public.station_type;
  v_no   int;
BEGIN
  PERFORM service_points_gate(p_contract_id);
  IF p_type IS NULL OR p_type NOT IN ('IG', 'IC') OR p_point_no IS NULL THEN
    RAISE EXCEPTION 'point entries need a point number and type IG or IC' USING ERRCODE = '22023';
  END IF;
  IF p_point_no < 1 THEN
    RAISE EXCEPTION 'เลขจุดเกินจำนวนจุดบนการ์ด (มี % จุด)', p_capacity
      USING ERRCODE = 'SP001', DETAIL = p_capacity::text;
  END IF;

  -- ① ผูกเลขนี้ และการเข้านี้อ้างอยู่ (แก้การเข้าเดิม: ผลตรวจเดิม / งานหาย-ถอนของการเข้านี้)
  --    มาก่อน ② เสมอ: เลขของจุดที่หายถูกสถานีใหม่ใช้ซ้ำได้ (2.20) → แก้การเข้าเก่าต้องยังชี้สถานีเดิม ไม่ย้ายประวัติ
  SELECT s.id, s.type, s.station_no INTO v_id, v_type, v_no
    FROM stations s
   WHERE s.contract_id = p_contract_id AND s.point_no = p_point_no
     AND (EXISTS (SELECT 1 FROM station_checks sc WHERE sc.visit_id = p_visit_id AND sc.station_id = s.id)
          OR EXISTS (SELECT 1 FROM station_works sw
                      WHERE sw.visit_id = p_visit_id AND coalesce(sw.effects -> 'prev', '{}'::jsonb) ? s.id::text))
   ORDER BY s.created_at DESC
   LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, v_type, v_no, false, false;
    RETURN;
  END IF;

  -- ② สถานีใช้งานที่ผูกเลขนี้แล้ว
  SELECT s.id, s.type, s.station_no INTO v_id, v_type, v_no
    FROM stations s
   WHERE s.contract_id = p_contract_id AND s.point_no = p_point_no
     AND s.status IN ('active', 'eliminated', 'pending_removal');
  IF FOUND THEN
    RETURN QUERY SELECT v_id, v_type, v_no, false, false;
    RETURN;
  END IF;

  -- ③ ผูกเลขนี้แต่หาย/ถอนแล้ว
  IF EXISTS (SELECT 1 FROM stations s WHERE s.contract_id = p_contract_id AND s.point_no = p_point_no) THEN
    RAISE EXCEPTION 'station does not exist or is not in use' USING ERRCODE = 'SV001',
      DETAIL = 'จุด ' || p_point_no || ' หายหรือถอนออกแล้ว';
  END IF;

  -- ④ เลขเกินการ์ด
  IF p_point_no > p_capacity THEN
    RAISE EXCEPTION 'เลขจุดเกินจำนวนจุดบนการ์ด (มี % จุด)', p_capacity
      USING ERRCODE = 'SP001', DETAIL = p_capacity::text;
  END IF;

  -- ⑤ ผูกกับสถานีว่างที่ไม่มีประวัติ — ชนิดที่กรอกก่อน แล้วค่อยอีกชนิด (เปลี่ยนชนิดตามการ์ด)
  SELECT s.id, s.type INTO v_id, v_type
    FROM stations s
   WHERE s.contract_id = p_contract_id AND s.type IN ('IG', 'IC') AND s.point_no IS NULL
     AND s.status IN ('active', 'eliminated', 'pending_removal')
     AND NOT EXISTS (SELECT 1 FROM station_checks sc WHERE sc.station_id = s.id)
     AND NOT EXISTS (SELECT 1 FROM station_transfers st WHERE st.station_id = s.id)
     AND NOT EXISTS (SELECT 1 FROM station_works sw
                      WHERE sw.kind = 'added' AND coalesce(sw.effects -> 'created', '[]'::jsonb) ? s.id::text)
   ORDER BY (s.type = p_type) DESC, s.station_no NULLS LAST, s.created_at, s.id
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ผูกเลขจุด % ไม่ได้ — ไม่มีสถานีว่างที่ยังไม่มีประวัติ แจ้งศูนย์กลางแก้ข้อมูลสถานี', p_point_no
      USING ERRCODE = 'SP002', DETAIL = p_point_no::text;
  END IF;

  IF v_type = p_type THEN
    UPDATE stations s SET point_no = p_point_no, updated_at = now()
     WHERE s.id = v_id RETURNING s.station_no INTO v_no;
    RETURN QUERY SELECT v_id, p_type, v_no, true, false;
  ELSE
    -- เปลี่ยนชนิด: เลขภายในใหม่ = มากสุดของชนิดใหม่ (ทุกสถานะ) + 1 → ไม่ชน unique index เดิม
    SELECT coalesce(max(s.station_no), 0) + 1 INTO v_no
      FROM stations s WHERE s.contract_id = p_contract_id AND s.type = p_type;
    UPDATE stations s SET type = p_type, station_no = v_no, point_no = p_point_no, updated_at = now()
     WHERE s.id = v_id;
    RETURN QUERY SELECT v_id, p_type, v_no, true, true;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.service_point_resolve(uuid, uuid, public.station_type, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_point_resolve(uuid, uuid, public.station_type, int, int) TO authenticated;

-- =====================================================================
-- 6. หลังบันทึก: ผูกเลขจุดให้สถานีที่ฝังเพิ่ม + เก็บเลขจุดของงานซ่อม
--    p_works = [{ "work_id": uuid, "kind": text, "points": [int] }]
-- =====================================================================
CREATE FUNCTION public.service_points_finish(p_contract_id uuid, p_visit_id uuid, p_works jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w   record;
  v_points int[];
BEGIN
  PERFORM service_points_gate(p_contract_id);

  FOR w IN
    SELECT x.work_id, x.kind, x.points
      FROM jsonb_to_recordset(coalesce(p_works, '[]'::jsonb)) AS x(work_id uuid, kind text, points int[])
  LOOP
    v_points := ARRAY(SELECT DISTINCT n FROM unnest(w.points) n ORDER BY n);

    IF w.kind = 'added' THEN
      -- สถานีที่งานนี้สร้าง เรียงตามเลขภายใน ↔ เลขจุดเรียงน้อยไปมาก (เลขภายในจัดเรียงตามจุดตอนแปลง)
      UPDATE stations s SET point_no = m.point_no, updated_at = now()
        FROM (SELECT c.id, row_number() OVER (ORDER BY st.station_no, st.id) AS rn
                FROM station_works sw
                CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(sw.effects -> 'created', '[]')) AS e(sid)
                JOIN stations st ON st.id = e.sid::uuid
                CROSS JOIN LATERAL (SELECT st.id) AS c(id)
               WHERE sw.id = w.work_id AND sw.visit_id = p_visit_id) k
        JOIN (SELECT n AS point_no, row_number() OVER (ORDER BY n) AS rn FROM unnest(v_points) n) m
          ON m.rn = k.rn
       WHERE s.id = k.id AND s.contract_id = p_contract_id
         AND s.point_no IS DISTINCT FROM m.point_no;
    END IF;

    UPDATE station_works sw SET point_nos = v_points
     WHERE sw.id = w.work_id AND sw.visit_id = p_visit_id
       AND sw.point_nos IS DISTINCT FROM v_points;
  END LOOP;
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
  v_add_total   int;
  v_checks      jsonb := '[]'::jsonb;
  v_works       jsonb := '[]'::jsonb;
  v_finish      jsonb := '[]'::jsonb;
  v_bound       jsonb := '[]'::jsonb;
  v_warn        jsonb := '[]'::jsonb;
  v_res         jsonb;
  v_tu          jsonb := p -> 'timber_unknown';
  v_tu_ig       int;
  v_tu_ic       int;
  v_alloc       jsonb := '{}'::jsonb;          -- เลขภายในที่จัดไปแล้วในรอบนี้ ต่อชนิด
  e             jsonb;
  w             jsonb;
  r             record;
  v_type        public.station_type;
  v_learned     public.station_type;
  v_points      int[];
  v_nos         int[];
  v_types       public.station_type[];
  v_own         uuid[];
  v_freed       int[];
  v_base        int;
  v_n           int;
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

  -- ล็อกเดียวกับ save_service_visit (ล็อกซ้ำใน transaction เดียวกันได้) → แปลง/ผูกจุดกับบันทึกเป็นคิวเดียว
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

  -- ไม้ไม่ทราบจุด: จำนวนเต็ม 0–500
  IF v_tu IS NOT NULL THEN
    IF jsonb_typeof(v_tu) <> 'object'
       OR coalesce(jsonb_typeof(v_tu -> 'ig'), 'number') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(v_tu -> 'ic'), 'number') NOT IN ('number', 'null') THEN
      RAISE EXCEPTION 'timber_unknown must be {"ig": int, "ic": int}' USING ERRCODE = '22023';
    END IF;
    v_tu_ig := coalesce((v_tu ->> 'ig')::numeric, 0);
    v_tu_ic := coalesce((v_tu ->> 'ic')::numeric, 0);
    IF (v_tu ->> 'ig')::numeric <> v_tu_ig OR (v_tu ->> 'ic')::numeric <> v_tu_ic
       OR v_tu_ig NOT BETWEEN 0 AND 500 OR v_tu_ic NOT BETWEEN 0 AND 500 THEN
      RAISE EXCEPTION 'timber_unknown counts must be whole numbers 0–500' USING ERRCODE = '22023';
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
    IF jsonb_typeof(e) <> 'object' OR NOT (e ? 'point_no' AND e ? 'type') OR e ? 'station_id' THEN
      RAISE EXCEPTION 'each point check needs point_no and type (no station_id)' USING ERRCODE = '22023';
    END IF;
    v_type := (e ->> 'type')::public.station_type;
    SELECT * INTO r FROM service_point_resolve(v_contract, v_visit, v_type, (e ->> 'point_no')::int, v_cap);
    IF r.o_bound THEN
      v_bound := v_bound || jsonb_build_object('point_no', (e ->> 'point_no')::int, 'station_id', r.o_station_id,
                                               'type', r.o_type, 'retyped', r.o_retyped);
    ELSIF r.o_type <> v_type THEN
      v_warn := v_warn || jsonb_build_object('code', 'type_mismatch', 'point_no', (e ->> 'point_no')::int,
                                             'entered_type', v_type, 'learned_type', r.o_type);
    END IF;
    v_checks := v_checks || jsonb_build_array((e - 'point_no' - 'type') || jsonb_build_object('station_id', r.o_station_id));
  END LOOP;

  -- ---------- ② งานซ่อม / ฝังเพิ่มตามเลขจุด ----------
  -- จำนวนจุดที่ฝังเพิ่มทั้งหมดในการบันทึกนี้ (ขยายเพดานเลขจุดของงานฝังเพิ่ม)
  SELECT coalesce(sum(jsonb_array_length(x -> 'point_nos')), 0)::int INTO v_add_total
    FROM jsonb_array_elements(coalesce(p -> 'works', '[]')) x
   WHERE x ? 'point_nos' AND x ->> 'kind' = 'added' AND jsonb_typeof(x -> 'point_nos') = 'array';

  -- เลขจุดที่ "ว่างจริง" (ของสถานีหาย/ถอน ที่ยังไม่มีสถานีใช้งานมาแทน)
  v_freed := ARRAY(SELECT DISTINCT s.point_no FROM stations s
                    WHERE s.contract_id = v_contract AND s.point_no IS NOT NULL
                      AND s.status IN ('lost', 'withdrawn')
                      AND NOT EXISTS (SELECT 1 FROM stations u
                                       WHERE u.contract_id = v_contract AND u.point_no = s.point_no
                                         AND u.status IN ('active', 'eliminated', 'pending_removal')));

  FOR w IN SELECT x FROM jsonb_array_elements(coalesce(p -> 'works', '[]')) x LOOP
    IF NOT (w ? 'point_nos') THEN
      v_works := v_works || jsonb_build_array(w);          -- งานแบบเดิม (AG / เลขต่อชนิด) ส่งผ่าน
      CONTINUE;
    END IF;
    IF w ? 'station_nos' OR jsonb_typeof(w -> 'point_nos') <> 'array'
       OR nullif(w ->> 'id', '') IS NULL
       OR (w ->> 'station_type') NOT IN ('IG', 'IC') THEN
      RAISE EXCEPTION 'a work with point_nos needs an id, station_type IG or IC and no station_nos'
        USING ERRCODE = '22023';
    END IF;
    v_type := (w ->> 'station_type')::public.station_type;
    v_points := ARRAY(SELECT DISTINCT n::int FROM jsonb_array_elements_text(w -> 'point_nos') n ORDER BY 1);
    IF cardinality(v_points) = 0 OR cardinality(v_points) > 500
       OR cardinality(v_points) <> jsonb_array_length(w -> 'point_nos') THEN
      RAISE EXCEPTION 'point_nos must be 1–500 distinct numbers' USING ERRCODE = '22023';
    END IF;

    IF w ->> 'kind' = 'added' THEN
      -- สถานีที่งานเดิม (id เดียวกัน) ของการเข้านี้สร้างไว้ — เลขของมันเองไม่นับว่าชน
      v_own := ARRAY(SELECT e2::uuid FROM station_works sw
                       CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(sw.effects -> 'created', '[]')) e2
                      WHERE sw.id = (w ->> 'id')::uuid AND sw.visit_id = v_visit AND sw.kind = 'added');
      FOREACH v_n IN ARRAY v_points LOOP
        IF v_n < 1 OR v_n > v_cap + v_add_total THEN
          RAISE EXCEPTION 'เลขจุดเกินจำนวนจุดบนการ์ด (มี % จุด)', v_cap
            USING ERRCODE = 'SP001', DETAIL = v_cap::text;
        END IF;
        IF EXISTS (SELECT 1 FROM stations s
                    WHERE s.contract_id = v_contract AND s.point_no = v_n
                      AND s.status IN ('active', 'eliminated', 'pending_removal')
                      AND NOT (s.id = ANY (v_own)))
           OR (v_n <= v_cap AND NOT (v_n = ANY (v_freed))
               AND NOT EXISTS (SELECT 1 FROM stations s WHERE s.id = ANY (v_own) AND s.point_no = v_n)) THEN
          RAISE EXCEPTION 'เลขจุด % มีสถานีอยู่แล้ว', v_n USING ERRCODE = 'SP003', DETAIL = v_n::text;
        END IF;
      END LOOP;

      -- งานเดิมชุดเลขจุดเท่าเดิม → ใช้เลขภายในเดิม (save_service_visit จะไม่ทำซ้ำ) · ไม่งั้นจัดเลขภายในใหม่
      SELECT sw.station_nos INTO v_nos FROM station_works sw
       WHERE sw.id = (w ->> 'id')::uuid AND sw.visit_id = v_visit AND sw.kind = 'added'
         AND sw.station_type = v_type AND sw.point_nos = v_points;
      IF NOT FOUND THEN
        SELECT coalesce(max(s.station_no), 0) INTO v_base
          FROM stations s WHERE s.contract_id = v_contract AND s.type = v_type;
        v_base := greatest(v_base, coalesce((v_alloc ->> v_type::text)::int, 0));
        v_nos := ARRAY(SELECT v_base + i FROM generate_series(1, cardinality(v_points)) i);
        v_alloc := v_alloc || jsonb_build_object(v_type::text, v_base + cardinality(v_points));
      END IF;
    ELSE
      v_nos := '{}';
      v_types := '{}';
      FOREACH v_n IN ARRAY v_points LOOP
        SELECT * INTO r FROM service_point_resolve(v_contract, v_visit, v_type, v_n, v_cap);
        v_nos := v_nos || r.o_station_no;
        v_types := v_types || r.o_type;
        IF r.o_bound THEN
          v_bound := v_bound || jsonb_build_object('point_no', v_n, 'station_id', r.o_station_id,
                                                   'type', r.o_type, 'retyped', r.o_retyped);
        ELSIF r.o_type <> v_type THEN
          v_warn := v_warn || jsonb_build_object('code', 'type_mismatch', 'point_no', v_n,
                                                 'entered_type', v_type, 'learned_type', r.o_type);
        END IF;
      END LOOP;
      IF (SELECT count(DISTINCT t) FROM unnest(v_types) t) > 1 THEN
        RAISE EXCEPTION 'จุดในแถวงานซ่อมเดียวกันเป็นคนละชนิด (IG/IC) — แยกเป็น 2 แถว'
          USING ERRCODE = 'SP004';
      END IF;
      v_type := v_types[1];
      v_nos := ARRAY(SELECT n FROM unnest(v_nos) n ORDER BY n);
    END IF;

    v_works := v_works || jsonb_build_array(
      (w - 'point_nos') || jsonb_build_object('station_type', v_type, 'station_nos', to_jsonb(v_nos)));
    v_finish := v_finish || jsonb_build_object('work_id', w ->> 'id', 'kind', w ->> 'kind',
                                               'points', to_jsonb(v_points));
  END LOOP;

  -- ---------- ③ บันทึกด้วย RPC เดิม (มี makeup_for_month = บันทึกชดเชย → save_makeup_service_visit · M18 / 2.96) ----------
  v_res := (p - 'point_checks' - 'timber_unknown')
           || jsonb_build_object('checks', coalesce(p -> 'checks', '[]'::jsonb) || v_checks,
                                 'works', v_works);
  IF p ? 'makeup_for_month' THEN
    v_res := save_makeup_service_visit(v_res);
  ELSE
    v_res := save_service_visit(v_res);
  END IF;

  -- ---------- ④ ไม้ไม่ทราบจุด (ไม่ส่ง = คงค่าเดิม · การเข้าใหม่ = 0) ----------
  IF v_tu IS NOT NULL THEN
    UPDATE visits vi SET timber_unknown_ig = v_tu_ig, timber_unknown_ic = v_tu_ic
     WHERE vi.id = v_visit
       AND (vi.timber_unknown_ig, vi.timber_unknown_ic) IS DISTINCT FROM (v_tu_ig, v_tu_ic);
  END IF;

  -- ---------- ⑤ ผูกเลขจุดสถานีที่ฝังเพิ่ม + เก็บเลขจุดของงาน ----------
  PERFORM service_points_finish(v_contract, v_visit, v_finish);

  PERFORM set_config('aga.service_points', '', true);
  RETURN v_res || jsonb_build_object('bound', v_bound, 'warnings', v_warn);
END;
$$;

REVOKE ALL ON FUNCTION public.save_service_visit_points(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_service_visit_points(jsonb) TO authenticated;

-- =====================================================================
-- 8. สรุปวัสดุ: ชิ้นไม้รวมไม้ไม่ทราบจุด (IG ×2 · IC ×1) — เนื้อเดิม 20261112160000 · แก้เฉพาะ timber_pcs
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
       (coalesce(sum(CASE WHEN sc.timber_replaced AND s.type = 'IG' THEN 2
                          WHEN sc.timber_replaced AND s.type = 'IC' THEN 1
                          ELSE 0 END), 0)
          + 2 * v.timber_unknown_ig + v.timber_unknown_ic)::int                      AS timber_pcs,
       coalesce(max(i.install_bait_g), 0)::int                                       AS install_bait_g
  FROM public.visits v
  LEFT JOIN public.station_checks sc ON sc.visit_id = v.id
  LEFT JOIN public.stations s ON s.id = sc.station_id
  LEFT JOIN installs i ON i.visit_id = v.id
 GROUP BY v.id, v.contract_id, v.visit_date, v.visit_type;

REVOKE ALL ON public.v_service_materials FROM anon;

-- =====================================================================
-- 9. เปลี่ยนไม้รายเดือนรายสัญญา — ช่องเดิมคงชื่อ/ชนิด · รวมไม้ไม่ทราบจุด · เพิ่มช่องต่อท้าย 4 ช่อง
-- =====================================================================
CREATE OR REPLACE VIEW public.v_contract_monthly_timber
WITH (security_invoker = true) AS
WITH d AS (
  -- สถานีไม่ซ้ำต่อ (สัญญา, เดือน)
  SELECT DISTINCT v.contract_id, date_trunc('month', v.visit_date)::date AS month,
         s.id AS station_id, s.type, s.station_no, s.point_no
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
         sum(v.timber_unknown_ig)::int AS ig, sum(v.timber_unknown_ic)::int AS ic
    FROM public.visits v
   WHERE v.timber_unknown_ig > 0 OR v.timber_unknown_ic > 0
   GROUP BY 1, 2
)
SELECT
  coalesce(dk.contract_id, u.contract_id)                                  AS contract_id,
  coalesce(dk.month, u.month)                                              AS month,
  (coalesce(dk.ig, 0) + coalesce(u.ig, 0))::int                            AS ig_points,
  (coalesce(dk.ic, 0) + coalesce(u.ic, 0))::int                            AS ic_points,
  (coalesce(dk.ig, 0) + coalesce(u.ig, 0) + coalesce(dk.ic, 0) + coalesce(u.ic, 0))::int AS total_points,
  (2 * (coalesce(dk.ig, 0) + coalesce(u.ig, 0)) + coalesce(dk.ic, 0) + coalesce(u.ic, 0))::int AS timber_pieces,
  coalesce(dk.ig_station_nos, '{}')                                        AS ig_station_nos,
  coalesce(dk.ic_station_nos, '{}')                                        AS ic_station_nos,
  coalesce(dk.ig_point_nos, '{}')                                          AS ig_point_nos,
  coalesce(dk.ic_point_nos, '{}')                                          AS ic_point_nos,
  coalesce(u.ig, 0)::int                                                   AS unknown_ig_points,
  coalesce(u.ic, 0)::int                                                   AS unknown_ic_points
FROM dk
FULL JOIN u ON u.contract_id = dk.contract_id AND u.month = dk.month;

COMMENT ON VIEW public.v_contract_monthly_timber IS
  'M19b + เลขจุด (9 ธ.ค. 2026): เปลี่ยนไม้รายเดือนรายสัญญา (จุด = สถานีไม่ซ้ำในเดือน + ไม้ไม่ทราบจุด · ชิ้น = IG×2 + IC×1) · *_point_nos = เลขจุดตามการ์ด · security_invoker';

REVOKE ALL ON public.v_contract_monthly_timber FROM anon;
