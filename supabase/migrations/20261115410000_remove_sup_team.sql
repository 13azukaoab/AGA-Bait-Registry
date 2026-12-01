-- M47: ลบทีมระบบ "Sup" (ทีมหัวหน้างาน · teams.kind = 'supervisor') ออกจากระบบ (DECISIONS 2.130 · 29 พ.ย. 2026)
--   เจ้าของ: "ลบทีม Sup ออกจากระบบ ทีมจะถูกยุบและตั้งชื่อใหม่ทีหลัง" — ชื่อทีมใหม่ไม่อยู่ในงานนี้
--
-- Logic summary (สำหรับทีม):
--   1. ด่านก่อนลบ (ไม่ลบข้อมูลจริงตามกันเด็ดขาด — ไม่มี CASCADE):
--      * LOCK TABLE teams แบบ ACCESS EXCLUSIVE → ระหว่างตรวจ-ลบ ไม่มีใครผูกงานใหม่เข้ามาได้
--      * มีทีมประเภท supervisor อื่นนอกจาก Sup ส่วนกลาง (เช่นทีมที่ host สร้างเอง) → RAISE ให้ผู้ดูแลจัดการเอง
--      * ไล่ FK ทุกตัวที่ชี้ teams (อ่านจาก pg_constraint — รวมตารางที่เพิ่มทีหลัง เช่น stations.collected_team_id,
--        org_team_lines) แล้วนับแถวที่ชี้ทีม supervisor → มี = RAISE พร้อมรายการตาราง/จำนวน
--      * ไม่มีแถว Sup แล้ว (รันซ้ำ) → ข้ามได้ ไม่ error
--   2. ลบแถว Sup · audit_teams (audit_trigger เดิม) เก็บการลบลง audit_log เอง · teams_system_guard ไม่กัน
--      (ตรวจเฉพาะ current_user = 'authenticated' · migration รันเป็น postgres)
--   3. `teams_kind_check` → เหลือ ('service', 'install') — ประเภท 'supervisor' ใช้ไม่ได้อีก (23514)
--   4. ถอดด่านที่มีไว้เฉพาะ supervisor (ตายแล้วหลังข้อ 3 · ถ้าคงไว้ หน้าจอเก่าที่เลือก supervisor จะได้ error
--      ต่างกันแล้วแต่ทีม — ถอดแล้วได้ 23514 เหมือนกันทุกกรณี):
--      * `teams_kind_guard` (TM003 · 20261115170000) — trigger + function
--      * `teams_org_kind_guard` (OR011 · 20261115400000) — trigger + function
--   5. `team_links_guard` (20261115190000 · ไม่มีตัวใหม่กว่า): สร้างใหม่ด้วยเนื้อเดิม ตัดเฉพาะบล็อก TM005 (หัวหน้างาน)
--      → เหลือ TM004 (ทีมปิดเป็นลิงก์ใหม่) เหมือนเดิมทุกตัวอักษร
--   6. คง `teams.is_system` + ด่านทีมระบบไว้ทั้งหมด (teams_system_guard · teams_active_guard · CHECK
--      teams_system_always_active · delete_team / set_team_active TM002) — ไม่มีทีมไหน is_system แล้ว ด่านจึงไม่ทำงาน
--      แต่ **โค้ดเก่าที่ยังรันอยู่ระหว่าง deploy select คอลัมน์ is_system** (settingsData.ts) → ถ้า drop หน้าตั้งค่าทีมพัง
--      · เจ้าของจะจัดโครงทีมใหม่ อาจใช้แนวคิดทีมระบบอีก · ถ้าจะ drop ให้ทำเป็น migration แยกหลังโค้ดใหม่ขึ้นแล้ว
--   7. ไม่สร้างใหม่ (กิ่ง supervisor ที่เหลือ "เข้าไม่ถึง" แล้วหลังข้อ 3 — ไม่คุ้มเสี่ยงก๊อปฟังก์ชันใหญ่):
--      * `save_job_opening` (20261115230000) บล็อก TM005 · `set_team_supervisor` OR009 · ตัวกรอง kind ใน
--        `org_chart_nodes` (20261115405000) · SV006 ใน `save_service_visit` ยังถูกต้อง (รับ service/install)
--   * error ที่หายไป: TM003 · OR011 · TM005 จาก REST ตรง (team_links_guard) — TM005 ใน save_job_opening / OR009
--     ยังอยู่ในโค้ดแต่เกิดไม่ได้แล้ว

-- =====================================================================
-- 1–3. ด่านก่อนลบ + ลบทีม Sup + เปลี่ยน CHECK ประเภททีม — อยู่ใน DO block เดียว (= transaction เดียว:
--      Supabase CLI ไม่ครอบ migration ด้วย BEGIN/COMMIT · LOCK TABLE ใช้นอก transaction ไม่ได้)
-- =====================================================================
DO $$
DECLARE
  v_other  text;
  v_fk     record;
  v_count  bigint;
  v_refs   text := '';
  v_sup_id uuid;
BEGIN
  LOCK TABLE public.teams IN ACCESS EXCLUSIVE MODE;

  SELECT string_agg(t.code || coalesce(' (สาขา ' || t.branch_id || ')', ''), ', ' ORDER BY t.code) INTO v_other
    FROM public.teams t
   WHERE t.kind = 'supervisor' AND NOT (t.code = 'Sup' AND t.branch_id IS NULL);
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'M47: มีทีมหัวหน้างานอื่นนอกจาก Sup: % — เปลี่ยนประเภทหรือลบทีมเหล่านี้ด้วยมือก่อนรัน migration นี้', v_other;
  END IF;

  SELECT t.id INTO v_sup_id FROM public.teams t WHERE t.code = 'Sup' AND t.branch_id IS NULL AND t.kind = 'supervisor';
  IF v_sup_id IS NULL THEN
    RAISE NOTICE 'M47: ไม่มีทีม Sup แล้ว — ข้ามการลบ';
  ELSE
    -- ทุก FK ที่ชี้ teams (คอลัมน์เดียว ชี้ teams.id)
    FOR v_fk IN
      SELECT c.conrelid::regclass AS tbl, a.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.confrelid = 'public.teams'::regclass
    LOOP
      EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', v_fk.tbl, v_fk.col) INTO v_count USING v_sup_id;
      IF v_count > 0 THEN
        v_refs := v_refs || format('%s.%s = %s แถว; ', v_fk.tbl, v_fk.col, v_count);
      END IF;
    END LOOP;
    IF v_refs <> '' THEN
      RAISE EXCEPTION 'M47: ลบทีม Sup ไม่ได้ เพราะยังมีข้อมูลผูกอยู่: % — ย้ายข้อมูลไปทีมอื่นก่อน (ไม่ลบตามกัน)', v_refs;
    END IF;

    DELETE FROM public.teams t WHERE t.id = v_sup_id;
  END IF;

  -- ประเภททีมเหลือ service / install
  ALTER TABLE public.teams DROP CONSTRAINT teams_kind_check;
  ALTER TABLE public.teams ADD CONSTRAINT teams_kind_check CHECK (kind IN ('service', 'install'));
END;
$$;

COMMENT ON COLUMN public.teams.kind IS
  'ประเภททีม: service = ทีมบริการ · install = ทีมติดตั้ง (M22 · M47 ถอด supervisor) — save_service_visit รับ service/install';
COMMENT ON COLUMN public.teams.is_system IS
  'ทีมระบบ — ลบ/ปิด/เปลี่ยนรหัส/ประเภท/สาขาไม่ได้ (teams_system_guard · M22) · M47: ไม่มีทีมระบบแล้ว (ลบ Sup) — คงคอลัมน์ไว้ให้โค้ดเก่า/โครงทีมใหม่';

-- =====================================================================
-- 4. ถอดด่านที่มีไว้เฉพาะ supervisor
-- =====================================================================
DROP TRIGGER teams_kind_guard ON public.teams;
DROP FUNCTION public.teams_kind_guard();
DROP TRIGGER teams_org_kind_guard ON public.teams;
DROP FUNCTION public.teams_org_kind_guard();

-- =====================================================================
-- 5. team_links_guard (เนื้อเดิมจาก 20261115190000 · ตัดบล็อก TM005 ออกอย่างเดียว · ป้าย "M47")
--    CREATE OR REPLACE → trigger ทั้ง 2 ตัว (contract_teams / visit_teams) ใช้เนื้อใหม่ทันที · สิทธิ์เดิมคงอยู่
-- =====================================================================
CREATE OR REPLACE FUNCTION public.team_links_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active boolean;
  v_code   text;
  v_exists boolean;
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  -- คู่เดิม (UPDATE ที่ไม่เปลี่ยนคู่ / INSERT ซ้ำคู่ที่มีอยู่แล้ว) = ไม่ใช่ลิงก์ใหม่ → ผ่าน
  IF TG_TABLE_NAME = 'contract_teams' THEN
    IF TG_OP = 'UPDATE' AND (NEW.contract_id, NEW.team_id) IS NOT DISTINCT FROM (OLD.contract_id, OLD.team_id) THEN
      RETURN NEW;
    END IF;
    SELECT EXISTS (SELECT 1 FROM public.contract_teams ct
                    WHERE ct.contract_id = NEW.contract_id AND ct.team_id = NEW.team_id) INTO v_exists;
  ELSE
    IF TG_OP = 'UPDATE' AND (NEW.visit_id, NEW.team_id) IS NOT DISTINCT FROM (OLD.visit_id, OLD.team_id) THEN
      RETURN NEW;
    END IF;
    SELECT EXISTS (SELECT 1 FROM public.visit_teams vt
                    WHERE vt.visit_id = NEW.visit_id AND vt.team_id = NEW.team_id) INTO v_exists;
  END IF;
  IF v_exists THEN
    RETURN NEW;
  END IF;

  -- M47: ตัดด่าน TM005 (ทีมหัวหน้างาน) — ไม่มีประเภท supervisor แล้ว
  SELECT t.is_active, t.code INTO v_active, v_code FROM public.teams t WHERE t.id = NEW.team_id;
  IF NOT FOUND THEN
    RETURN NEW;   -- ไม่มีทีมนี้ → FK (23503) ปฏิเสธเอง
  END IF;
  IF NOT v_active THEN
    RAISE EXCEPTION 'ทีม % ปิดใช้งานอยู่ เลือกให้งานใหม่ไม่ได้', v_code
      USING ERRCODE = 'TM004', DETAIL = v_code;
  END IF;
  RETURN NEW;
END;
$$;
