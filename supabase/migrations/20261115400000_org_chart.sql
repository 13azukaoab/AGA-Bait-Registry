-- M45: สายบังคับบัญชา / ผังองค์กร (DECISIONS 2.126, 2.129 · เจ้าของตัดสิน 29 พ.ย. 2026)
--
-- Logic summary (สำหรับทีม):
--   ชั้นของผัง: ทีม → หัวหน้างาน (supervisor) → PM → OM · แอดมิน (job_admin) → OM · OM ไม่มีผู้บังคับบัญชา
--     * ทีมประเภท `teams.kind = 'supervisor'` (ทีม Sup) **ไม่อยู่ในผังเลย** (เจ้าของ 29 พ.ย.: ทีม Sup จะถูกเลิกใช้)
--       — ไม่แสดงใน org_chart_nodes · ไม่นับใน org_orphans · ผูกสายไม่ได้ (OR009) · เช็กจาก kind ไม่ใช่รหัส 'Sup'
--       · ไม่แตะ schema/function เดิมของ Sup (การเลิกใช้ Sup ทั้งระบบเป็นงานแยก)
--     * "ระดับ PM" = position_code IN ('pm','owner') — เจ้าของทำงานเป็นทั้ง host และ PM (2.129)
--       เจ้าของจึงอยู่ใต้ OM ได้ และหัวหน้างานอยู่ใต้เจ้าของได้ · ไม่แตะ role / ตำแหน่ง / สิทธิ์เดิม
--     * ระดับคำนวณจาก `org_level(position_code)` จุดเดียว: om→'om' · pm,owner→'pm' · supervisor→'supervisor' ·
--       job_admin→'admin' · ตำแหน่งอื่น/ไม่มีตำแหน่ง → NULL = ไม่อยู่ในผัง (เป็นลูกหรือหัวหน้าในผังไม่ได้)
--
--   1. ที่เก็บ: ตารางเส้นสายแยก 2 ตาราง (ไม่ใส่คอลัมน์ใน profiles / teams — ต่างจากร่าง FE · เหตุผลข้อ "ทำไม" ท้ายหัวไฟล์)
--      * `org_person_lines` (id = profiles.user_id ของลูกน้อง · manager_id = หัวหน้าตรง)
--      * `org_team_lines`   (id = teams.id · supervisor_id = หัวหน้างานของทีม · ทีม Sup ไม่มีแถว)
--      * ไม่มีแถว หรือ parent = NULL → "ยังไม่มีสาย" · ลบบัญชีหัวหน้า → parent เป็น NULL (FK SET NULL)
--        ลบบัญชีลูก → แถวหาย (CASCADE) · ลบทีม → trigger teams_org_line_cleanup ลบแถวสายก่อน (FK ของทีมไม่ cascade
--        ตามกฎเดิม เทส 36) · delete_team ลบทีมว่างที่มีหัวหน้าในผังได้เหมือนเดิม
--      * แต่ละแถวเก็บ reason (เหตุผล ไม่บังคับ ≤ 500 ตัว) · updated_by · updated_at → audit_trigger เดิมเก็บลง
--        audit_log.old_data/new_data ให้ครบ (ใครย้ายใคร จากไหนไปไหน เมื่อไร + เหตุผล)
--   2. เขียนได้ทางเดียว: RPC `set_person_manager` / `set_team_supervisor` (SECURITY DEFINER)
--      * ผู้เรียกต้องเป็นบัญชีที่ใช้งานอยู่ ตำแหน่ง om หรือ owner เท่านั้น (เช็ก position_code ไม่ใช่ role —
--        PM คนอื่นก็ role host) → ไม่ผ่าน = 42501
--      * authenticated / anon ไม่มีสิทธิ์ใดๆ ที่ตารางเส้นสาย (REVOKE ALL + RLS ไม่มี policy เขียน) → INSERT/UPDATE
--        ตรง = 42501 · grants ของ profiles / teams ไม่เปลี่ยนเลย → หน้าจัดการผู้ใช้ / เปลี่ยนรหัสครั้งแรก /
--        ตั้งค่าทีม (รวม teams.headcount) ทำงานเหมือนเดิม
--      * ล็อก advisory `public.org_lines` ทุกการเขียนสาย + ด่านเปลี่ยนตำแหน่ง/ประเภททีม → ไม่ชนกันกลางทาง
--   3. ด่านความถูกต้อง (trigger BEFORE INSERT/UPDATE บนตารางเส้นสาย · ทำกับทุกผู้เขียน รวม postgres)
--      ลำดับ: ชี้ตัวเอง (OR001) → วนลูป (OR002) → ลูกไม่อยู่ในผัง (OR003) → OM มีหัวหน้า (OR004) →
--             หัวหน้าไม่พบ/ปิดบัญชี (OR005) → ผิดชั้น (OR006)
--   4. ด่านบนตารางเดิม (trigger ใหม่ ไม่แก้ตัวเดิม):
--      * เปลี่ยนตำแหน่ง (profiles.position_code) จนระดับในผังเปลี่ยน — บล็อก (OR010) ถ้า ① มีลูกน้อง/ทีมอยู่ใต้
--        หรือ ② สายขึ้นของตัวเองจะผิดชั้น (เช่น หัวหน้างานเลื่อนเป็น PM แต่ยังอยู่ใต้ PM) → ให้ OM/เจ้าของย้ายสายก่อน
--        (pm ↔ owner ระดับเดียวกัน ผ่าน)
--      * เปลี่ยนประเภททีมเป็น 'supervisor' ขณะทีมยังมีหัวหน้าในผัง — บล็อก (OR011) · service ↔ install ผ่าน
--      * ปิดบัญชี (is_active = false) ที่ยังมีลูกน้อง — **ไม่บล็อก** (ไม่ให้งานคนลาออกติด) → ลูกน้อง/ทีมขึ้นใน
--        รายการ "ยังไม่มีสาย" ด้วยเหตุ parent_inactive · ตั้งหัวหน้าใหม่ให้ชี้คนที่ปิดบัญชีไม่ได้ (OR005)
--   5. อ่าน (ทีม Sup ไม่อยู่ในผลทุกตัว): RPC `org_chart_nodes()` / `org_orphans()` / `can_edit_org_lines()` (SECURITY DEFINER)
--      * host / admin / recorder ที่ใช้งานอยู่ อ่านได้ · viewer / ไม่มีโปรไฟล์ → 42501 · anon ไม่มี EXECUTE
--      * คืนเฉพาะช่องปลอดภัย (user_id, display_name, ตำแหน่ง, หัวหน้า, is_active · ทีม: รหัส/ชื่อ/ประเภท/จำนวนคน)
--        + ตัวเลขสรุป (จำนวนทีม · คน · สัญญาที่ใช้งาน · สาขาที่ดูแล) — ไม่มีข้อมูลลูกค้า/สัญญารายตัว
--      * ใช้ function DEFINER ไม่ใช่ view security_invoker: RLS ของ profiles ให้ admin/recorder เห็นแค่แถวตัวเอง
--        → view แบบ invoker จะได้ผังว่าง
--      * สัญญาที่ใช้งาน = contracts.status = 'active' (paused / expired_pending_collection ไม่นับ)
--      * สาขาที่ดูแล = สาขาของสัญญาที่ใช้งานซึ่งทีมรับผิดชอบ (contract_teams) ∪ สาขาที่ทีมเข้าบริการใน 12 เดือน
--        ล่าสุด (visit_teams · เวลาไทย) · ตัวเลขของคน = รวมทุกทีมใต้สายลงไป (นับซ้ำไม่ได้ — distinct)
--        นับเฉพาะทีมที่ใช้งานอยู่
--   6. RLS ของ customers / contracts / stations / visits / station_checks ไม่อ้างตารางใหม่ (2.126: ไม่ผูกสิทธิ์)
--   7. audit: trigger `audit_org_person_lines` / `audit_org_team_lines` เรียก `public.audit_trigger()` เดิม
--      **ไม่แทนที่ audit_trigger** · row_id = id (= user_id ของลูกน้อง / team id) · actor_position_code ได้ตามปกติ
--   * error ใหม่ (ข้อความไทยใน MESSAGE · คำแนะนำใน HINT · DETAIL เป็น JSON ให้ FE map ได้):
--     OR001 ชี้ตัวเอง · OR002 วนลูป · OR003 ลูกไม่อยู่ในผัง · OR004 OM มีหัวหน้าไม่ได้ · OR005 หัวหน้าไม่พบ/ปิดบัญชี ·
--     OR006 ผิดชั้น · OR007 ไม่พบคน/ทีม · OR008 เหตุผลยาวเกิน · OR009 ทีม Sup ไม่อยู่ในผัง · OR010 เปลี่ยนตำแหน่งไม่ได้ · OR011 เปลี่ยนประเภททีมไม่ได้
--     · 42501 ไม่มีสิทธิ์
--
-- ทำไมไม่ใช้คอลัมน์ profiles.manager_id / teams.supervisor_id ตามร่าง FE:
--   * `profiles_owner_guard` (M21) ปฏิเสธทุกการแก้แถวของเจ้าของจากเส้นทาง API ยกเว้นเจ้าตัว — แม้ผ่าน RPC
--     SECURITY DEFINER (is_api_session ยังเห็น role authenticated) → OM ตั้ง "เจ้าของอยู่ใต้ OM" ไม่ได้
--   * `audit_profiles_update` เก็บเฉพาะ 6 ช่อง (WHEN) → manager_id ไม่ลง audit ถ้าไม่เพิ่ม trigger
--   * กันเขียนตรงด้วยสิทธิ์ระดับคอลัมน์ ต้องถอน UPDATE ทั้งตารางแล้วให้ทีละคอลัมน์ — คอลัมน์ที่เพิ่มทีหลังจะ
--     หลุดสิทธิ์เงียบๆ · ตารางแยกไม่ต้องแตะ grants เดิมเลย และเก็บ reason ได้โดยไม่ต้องแก้ audit_trigger
--   * teams.headcount มีอยู่แล้วตั้งแต่ M25 (host แก้ได้จากหน้าตั้งค่าทีม) → ไม่เพิ่ม ไม่จำกัดสิทธิ์ (รอเจ้าของตัดสิน)

-- =====================================================================
-- 0. ระดับในผัง (จุดเดียว)
-- =====================================================================
CREATE FUNCTION public.org_level(p_position_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_position_code
           WHEN 'om'         THEN 'om'
           WHEN 'pm'         THEN 'pm'
           WHEN 'owner'      THEN 'pm'          -- เจ้าของ = ระดับ PM ในผัง (2.129)
           WHEN 'supervisor' THEN 'supervisor'
           WHEN 'job_admin'  THEN 'admin'
           ELSE NULL
         END
$$;

-- ระดับของหัวหน้าที่ถูกต้องของ "คน" ระดับนี้ · om → NULL (ไม่มีหัวหน้า)
CREATE FUNCTION public.org_parent_level(p_child_level text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_child_level
           WHEN 'supervisor' THEN 'pm'
           WHEN 'pm'         THEN 'om'
           WHEN 'admin'      THEN 'om'
           ELSE NULL
         END
$$;

-- ชื่อระดับภาษาไทย (ใช้ในข้อความ error)
CREATE FUNCTION public.org_level_label(p_level text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_level
           WHEN 'om'         THEN 'OM'
           WHEN 'pm'         THEN 'PM (หรือเจ้าของ)'
           WHEN 'supervisor' THEN 'หัวหน้างาน'
           WHEN 'admin'      THEN 'แอดมิน'
           ELSE coalesce(p_level, 'ไม่อยู่ในผัง')
         END
$$;

-- =====================================================================
-- 1. ตารางเส้นสาย
-- =====================================================================
CREATE TABLE public.org_person_lines (
  id         uuid PRIMARY KEY REFERENCES public.profiles (user_id) ON DELETE CASCADE,
  manager_id uuid REFERENCES public.profiles (user_id) ON DELETE SET NULL,
  reason     text CONSTRAINT org_person_lines_reason_len CHECK (char_length(reason) <= 500),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX org_person_lines_manager_idx ON public.org_person_lines (manager_id);

COMMENT ON TABLE public.org_person_lines IS
  'M45: หัวหน้าตรงของแต่ละคน (id = profiles.user_id ของลูกน้อง) · เขียนผ่าน set_person_manager เท่านั้น · ไม่มีแถว/NULL = ยังไม่มีสาย';

CREATE TABLE public.org_team_lines (
  -- ไม่ใช้ ON DELETE CASCADE: คงกฎเดิม "ไม่มี FK ไหนที่ cascade ลบตาม teams" (เทส 36) → ลบแถวสายด้วย trigger
  -- teams_org_line_cleanup ก่อนลบทีมแทน (ลง audit_log ด้วย)
  id            uuid PRIMARY KEY REFERENCES public.teams (id),
  supervisor_id uuid REFERENCES public.profiles (user_id) ON DELETE SET NULL,
  reason        text CONSTRAINT org_team_lines_reason_len CHECK (char_length(reason) <= 500),
  updated_by    uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX org_team_lines_supervisor_idx ON public.org_team_lines (supervisor_id);

COMMENT ON TABLE public.org_team_lines IS
  'M45: หัวหน้างานของแต่ละทีม (id = teams.id) · ทีม Sup (kind supervisor) ผูกไม่ได้ · เขียนผ่าน set_team_supervisor เท่านั้น';

-- RLS เปิด ไม่มี policy → API อ่าน/เขียนตรงไม่ได้ (อ่านผ่าน org_chart_nodes) · ถอนสิทธิ์ที่ local reset แถมมา
ALTER TABLE public.org_person_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_team_lines   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.org_person_lines, public.org_team_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_person_lines, public.org_team_lines TO service_role;

-- =====================================================================
-- 2. ด่านความถูกต้องของเส้นสาย (ทุกผู้เขียน)
-- =====================================================================
CREATE FUNCTION public.org_person_lines_validate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_child_pos    text;
  v_child_level  text;
  v_parent_pos   text;
  v_parent_level text;
  v_parent_ok    boolean;
  v_expected     text;
  v_cycle        boolean;
BEGIN
  IF NEW.manager_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.manager_id = NEW.id THEN
    RAISE EXCEPTION 'ตั้งตัวเองเป็นหัวหน้าของตัวเองไม่ได้'
      USING ERRCODE = 'OR001', HINT = 'เลือกหัวหน้าเป็นคนอื่น';
  END IF;

  -- เดินขึ้นจากหัวหน้าใหม่ ถ้าเจอตัวลูก = วนลูป (จำกัด 20 ชั้น กันค้าง)
  WITH RECURSIVE up (uid, depth) AS (
    SELECT NEW.manager_id, 1
    UNION
    SELECT l.manager_id, up.depth + 1
      FROM up JOIN org_person_lines l ON l.id = up.uid
     WHERE l.manager_id IS NOT NULL AND up.depth < 20
  )
  SELECT EXISTS (SELECT 1 FROM up WHERE uid = NEW.id) INTO v_cycle;
  IF v_cycle THEN
    RAISE EXCEPTION 'ตั้งสายนี้ไม่ได้ เพราะจะวนกลับมาหาตัวเอง (หัวหน้าที่เลือกอยู่ใต้คนนี้)'
      USING ERRCODE = 'OR002', HINT = 'ย้ายหัวหน้าที่เลือกออกจากใต้สายของคนนี้ก่อน';
  END IF;

  SELECT p.position_code INTO v_child_pos FROM profiles p WHERE p.user_id = NEW.id;
  v_child_level := org_level(v_child_pos);
  IF v_child_level IS NULL THEN
    RAISE EXCEPTION 'ตำแหน่งของคนนี้ไม่อยู่ในผังองค์กร ตั้งหัวหน้าไม่ได้'
      USING ERRCODE = 'OR003',
            HINT    = 'ผังองค์กรมีเฉพาะ OM · PM · เจ้าของ · หัวหน้างาน · แอดมิน',
            DETAIL  = jsonb_build_object('position_code', v_child_pos)::text;
  END IF;

  v_expected := org_parent_level(v_child_level);
  IF v_expected IS NULL THEN
    RAISE EXCEPTION 'OM อยู่บนสุดของผัง ไม่มีหัวหน้า'
      USING ERRCODE = 'OR004', HINT = 'ล้างหัวหน้าของ OM ให้ว่าง';
  END IF;

  SELECT p.position_code, p.is_active INTO v_parent_pos, v_parent_ok
    FROM profiles p WHERE p.user_id = NEW.manager_id;
  IF NOT FOUND OR NOT v_parent_ok THEN
    RAISE EXCEPTION 'ไม่พบหัวหน้าที่เลือก หรือบัญชีถูกปิดใช้งานแล้ว'
      USING ERRCODE = 'OR005', HINT = 'เลือกหัวหน้าที่ยังใช้งานอยู่';
  END IF;

  v_parent_level := org_level(v_parent_pos);
  IF v_parent_level IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION '% ต้องอยู่ใต้ % เท่านั้น (ที่เลือกเป็น %)',
                    org_level_label(v_child_level), org_level_label(v_expected), org_level_label(v_parent_level)
      USING ERRCODE = 'OR006',
            HINT    = 'เลือกหัวหน้าที่ตำแหน่ง ' || org_level_label(v_expected),
            DETAIL  = jsonb_build_object('child_level', v_child_level, 'expected_parent_level', v_expected,
                                         'parent_level', v_parent_level)::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER org_person_lines_validate
  BEFORE INSERT OR UPDATE ON public.org_person_lines
  FOR EACH ROW EXECUTE FUNCTION public.org_person_lines_validate();

CREATE FUNCTION public.org_team_lines_validate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kind         text;
  v_parent_pos   text;
  v_parent_ok    boolean;
  v_parent_level text;
BEGIN
  SELECT t.kind INTO v_kind FROM teams t WHERE t.id = NEW.id;
  -- ทีม Sup ไม่อยู่ในผัง: ห้ามมีแถวเส้นสายเลย (แม้ parent = NULL)
  IF v_kind = 'supervisor' THEN
    RAISE EXCEPTION 'ทีมหัวหน้างาน (Sup) ไม่อยู่ในผังองค์กร ผูกสายงานไม่ได้'
      USING ERRCODE = 'OR009', HINT = 'ผูกสายงานได้เฉพาะทีมบริการและทีมติดตั้ง';
  END IF;

  IF NEW.supervisor_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.position_code, p.is_active INTO v_parent_pos, v_parent_ok
    FROM profiles p WHERE p.user_id = NEW.supervisor_id;
  IF NOT FOUND OR NOT v_parent_ok THEN
    RAISE EXCEPTION 'ไม่พบหัวหน้าที่เลือก หรือบัญชีถูกปิดใช้งานแล้ว'
      USING ERRCODE = 'OR005', HINT = 'เลือกหัวหน้าที่ยังใช้งานอยู่';
  END IF;

  v_parent_level := org_level(v_parent_pos);
  IF v_parent_level IS DISTINCT FROM 'supervisor' THEN
    RAISE EXCEPTION 'ทีมต้องอยู่ใต้หัวหน้างานเท่านั้น (ที่เลือกเป็น %)', org_level_label(v_parent_level)
      USING ERRCODE = 'OR006',
            HINT    = 'เลือกหัวหน้าที่ตำแหน่ง หัวหน้างาน',
            DETAIL  = jsonb_build_object('child_level', 'team', 'team_kind', v_kind,
                                         'expected_parent_level', 'supervisor',
                                         'parent_level', v_parent_level)::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER org_team_lines_validate
  BEFORE INSERT OR UPDATE ON public.org_team_lines
  FOR EACH ROW EXECUTE FUNCTION public.org_team_lines_validate();

-- =====================================================================
-- 3. ด่านบนตารางเดิม (trigger ใหม่ · ไม่แก้ trigger/function เดิม)
-- =====================================================================
-- เปลี่ยนตำแหน่งจนระดับในผังเปลี่ยน: บล็อกถ้ามีลูกน้อง/ทีม หรือสายขึ้นของตัวเองจะผิดชั้น
CREATE FUNCTION public.profiles_org_position_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old_level    text := org_level(OLD.position_code);
  v_new_level    text := org_level(NEW.position_code);
  v_reports      int;
  v_teams        int;
  v_manager      uuid;
  v_manager_lvl  text;
  v_bad_upward   boolean := false;
BEGIN
  IF v_old_level IS NOT DISTINCT FROM v_new_level THEN
    RETURN NEW;   -- เช่น pm ↔ owner ระดับเดียวกัน
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.org_lines'));

  SELECT count(*) INTO v_reports FROM org_person_lines l WHERE l.manager_id = OLD.user_id;
  SELECT count(*) INTO v_teams   FROM org_team_lines   l WHERE l.supervisor_id = OLD.user_id;

  SELECT l.manager_id INTO v_manager FROM org_person_lines l WHERE l.id = OLD.user_id;
  IF v_manager IS NOT NULL THEN
    SELECT org_level(p.position_code) INTO v_manager_lvl FROM profiles p WHERE p.user_id = v_manager;
    v_bad_upward := org_parent_level(v_new_level) IS DISTINCT FROM v_manager_lvl;
  END IF;

  IF v_reports > 0 OR v_teams > 0 OR v_bad_upward THEN
    RAISE EXCEPTION 'เปลี่ยนตำแหน่งไม่ได้ เพราะสายงานในผังองค์กรจะผิดชั้น (ลูกน้อง % คน · ทีม % ทีม%)',
                    v_reports, v_teams, CASE WHEN v_bad_upward THEN ' · หัวหน้าเดิมไม่ตรงตำแหน่งใหม่' ELSE '' END
      USING ERRCODE = 'OR010',
            HINT    = 'ให้ OM หรือเจ้าของย้ายสายงานในหน้า "สายงานและผังองค์กร" ก่อน แล้วค่อยเปลี่ยนตำแหน่ง',
            DETAIL  = jsonb_build_object('reports', v_reports, 'teams', v_teams,
                                         'manager_mismatch', v_bad_upward)::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_org_position_guard
  BEFORE UPDATE OF position_code ON public.profiles
  FOR EACH ROW WHEN (OLD.position_code IS DISTINCT FROM NEW.position_code)
  EXECUTE FUNCTION public.profiles_org_position_guard();

-- เปลี่ยนประเภททีมเป็น 'supervisor' (ทีม Sup ไม่อยู่ในผัง) ขณะยังมีหัวหน้าในผัง → บล็อก
CREATE FUNCTION public.teams_org_kind_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM 'supervisor' THEN
    RETURN NEW;   -- service ↔ install / ออกจาก supervisor: ไม่กระทบผัง
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.org_lines'));

  IF EXISTS (SELECT 1 FROM org_team_lines l WHERE l.id = OLD.id AND l.supervisor_id IS NOT NULL) THEN
    RAISE EXCEPTION 'เปลี่ยนทีม % เป็นทีมหัวหน้างานไม่ได้ เพราะทีมยังมีหัวหน้าในผังองค์กร', OLD.code
      USING ERRCODE = 'OR011',
            HINT    = 'ให้ OM หรือเจ้าของล้างหัวหน้าของทีมนี้ในหน้า "สายงานและผังองค์กร" ก่อน',
            DETAIL  = jsonb_build_object('team_id', OLD.id, 'old_kind', OLD.kind, 'new_kind', NEW.kind)::text;
  END IF;
  -- แถวที่ล้างหัวหน้าแล้ว (supervisor_id NULL) ลบทิ้ง ให้ทีม Sup ไม่มีแถวเส้นสายเหลือ
  DELETE FROM org_team_lines l WHERE l.id = OLD.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER teams_org_kind_guard
  BEFORE UPDATE OF kind ON public.teams
  FOR EACH ROW WHEN (OLD.kind IS DISTINCT FROM NEW.kind)
  EXECUTE FUNCTION public.teams_org_kind_guard();

-- ลบทีม (delete_team / host ลบตรง): ลบแถวเส้นสายก่อน ไม่งั้น FK ไม่ให้ลบ · ลง audit ผ่าน audit_org_team_lines
CREATE FUNCTION public.teams_org_line_cleanup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM org_team_lines l WHERE l.id = OLD.id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER teams_org_line_cleanup
  BEFORE DELETE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.teams_org_line_cleanup();

-- =====================================================================
-- 4. audit (audit_trigger เดิม ไม่แทนที่)
-- =====================================================================
CREATE TRIGGER audit_org_person_lines
  AFTER INSERT OR UPDATE OR DELETE ON public.org_person_lines
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();
CREATE TRIGGER audit_org_team_lines
  AFTER INSERT OR UPDATE OR DELETE ON public.org_team_lines
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

-- =====================================================================
-- 5. RPC เขียน (เฉพาะ om / owner ที่ใช้งานอยู่)
-- =====================================================================
CREATE FUNCTION public.can_edit_org_lines()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT p.position_code IN ('om', 'owner') AND p.role = 'host'
      FROM profiles p
     WHERE p.user_id = auth.uid() AND p.is_active), false)
$$;

COMMENT ON FUNCTION public.can_edit_org_lines() IS
  'M45: ผู้ใช้ที่ล็อกอินอยู่จัดสายงานได้ไหม (ตำแหน่ง om / owner) — ใช้แสดงแท็บจัดสายงาน · ด่านจริงอยู่ใน set_*';

-- เหตุผล: ตัดช่องว่าง · ว่าง → NULL · > 500 ตัว → OR008
CREATE FUNCTION public.org_clean_reason(p_reason text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v text := nullif(btrim(p_reason, E' \t\r\n ​'), '');
BEGIN
  IF char_length(v) > 500 THEN
    RAISE EXCEPTION 'เหตุผลยาวเกิน 500 ตัวอักษร' USING ERRCODE = 'OR008';
  END IF;
  RETURN v;
END;
$$;

-- p_manager_id = NULL → ล้างสาย ("ยังไม่มีสาย")
CREATE FUNCTION public.set_person_manager(p_user_id uuid, p_manager_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reason text;
BEGIN
  IF NOT can_edit_org_lines() THEN
    RAISE EXCEPTION 'เฉพาะ OM หรือเจ้าของเท่านั้นที่จัดสายงานได้'
      USING ERRCODE = '42501';
  END IF;
  v_reason := org_clean_reason(p_reason);

  PERFORM pg_advisory_xact_lock(hashtext('public.org_lines'));

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = p_user_id) THEN
    RAISE EXCEPTION 'ไม่พบผู้ใช้ที่เลือก' USING ERRCODE = 'OR007';
  END IF;

  INSERT INTO org_person_lines (id, manager_id, reason, updated_by, updated_at)
  VALUES (p_user_id, p_manager_id, v_reason, auth.uid(), now())
  ON CONFLICT (id) DO UPDATE
    SET manager_id = EXCLUDED.manager_id,
        reason     = EXCLUDED.reason,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at
    WHERE org_person_lines.manager_id IS DISTINCT FROM EXCLUDED.manager_id
       OR org_person_lines.reason     IS DISTINCT FROM EXCLUDED.reason;
END;
$$;

COMMENT ON FUNCTION public.set_person_manager(uuid, uuid, text) IS
  'M45: ตั้ง/ล้างหัวหน้าตรงของคน (om/owner เท่านั้น) — 42501, OR001–OR008';

CREATE FUNCTION public.set_team_supervisor(p_team_id uuid, p_supervisor_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reason text;
BEGIN
  IF NOT can_edit_org_lines() THEN
    RAISE EXCEPTION 'เฉพาะ OM หรือเจ้าของเท่านั้นที่จัดสายงานได้'
      USING ERRCODE = '42501';
  END IF;
  v_reason := org_clean_reason(p_reason);

  PERFORM pg_advisory_xact_lock(hashtext('public.org_lines'));

  IF p_team_id IS NULL OR NOT EXISTS (SELECT 1 FROM teams t WHERE t.id = p_team_id) THEN
    RAISE EXCEPTION 'ไม่พบทีมที่เลือก' USING ERRCODE = 'OR007';
  END IF;

  INSERT INTO org_team_lines (id, supervisor_id, reason, updated_by, updated_at)
  VALUES (p_team_id, p_supervisor_id, v_reason, auth.uid(), now())
  ON CONFLICT (id) DO UPDATE
    SET supervisor_id = EXCLUDED.supervisor_id,
        reason        = EXCLUDED.reason,
        updated_by    = EXCLUDED.updated_by,
        updated_at    = EXCLUDED.updated_at
    WHERE org_team_lines.supervisor_id IS DISTINCT FROM EXCLUDED.supervisor_id
       OR org_team_lines.reason        IS DISTINCT FROM EXCLUDED.reason;
END;
$$;

COMMENT ON FUNCTION public.set_team_supervisor(uuid, uuid, text) IS
  'M45: ตั้ง/ล้างหัวหน้างานของทีม (om/owner เท่านั้น) · ทีม Sup ผูกไม่ได้ — 42501, OR005–OR009';

-- =====================================================================
-- 6. RPC อ่าน (host / admin / recorder ที่ใช้งานอยู่)
-- =====================================================================
-- 1 แถวต่อโหนด (คนในผัง + ทีมทุกทีมยกเว้นทีม Sup) · FE ประกอบต้นไม้จาก parent_id
--   ตัวเลขของทีม = ของทีมเอง (ถ้าทีมใช้งานอยู่) · ของคน = รวมทุกทีมที่ใช้งานอยู่ใต้สายลงไป (distinct)
CREATE FUNCTION public.org_chart_nodes()
RETURNS TABLE (
  node_type        text,      -- 'person' | 'team'
  node_id          uuid,      -- profiles.user_id | teams.id
  parent_id        uuid,      -- หัวหน้า (profiles.user_id) · NULL = ไม่มีสาย
  name             text,      -- display_name | teams.name
  team_code        text,
  team_kind        text,      -- service | install (เฉพาะทีม · ทีม Sup ไม่อยู่ในผล)
  position_code    text,      -- เฉพาะคน
  position_name    text,      -- positions.short_name_th
  org_level        text,      -- om | pm | supervisor | admin | team
  is_active        boolean,
  parent_is_active boolean,
  team_count       int,
  headcount        int,
  active_contracts int,
  branch_count     int,
  branch_names     text[],
  orphan_reason    text       -- NULL | 'no_parent' | 'parent_inactive' (เฉพาะโหนดที่ใช้งานอยู่ · OM ไม่นับ)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_since date := (date_trunc('month', (now() AT TIME ZONE 'Asia/Bangkok')) - interval '11 months')::date;
BEGIN
  IF current_app_role() IS NULL OR current_app_role() NOT IN ('host', 'admin', 'recorder') THEN
    RAISE EXCEPTION 'ไม่มีสิทธิ์ดูผังองค์กร' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH RECURSIVE
  people AS (
    SELECT p.user_id, p.display_name, p.position_code, pos.short_name_th, p.is_active,
           public.org_level(p.position_code) AS lvl, l.manager_id
      FROM profiles p
      LEFT JOIN positions pos ON pos.code = p.position_code
      LEFT JOIN org_person_lines l ON l.id = p.user_id
     WHERE public.org_level(p.position_code) IS NOT NULL
  ),
  tms AS (
    SELECT t.id, t.code, t.name, t.kind, t.is_active, t.headcount, l.supervisor_id
      FROM teams t
      LEFT JOIN org_team_lines l ON l.id = t.id
     WHERE t.kind IS DISTINCT FROM 'supervisor'      -- ทีม Sup ไม่อยู่ในผัง
  ),
  team_contracts AS (       -- สัญญาที่ใช้งานของทีม
    SELECT ct.team_id, c.id AS contract_id, cu.branch_id
      FROM contract_teams ct
      JOIN contracts c  ON c.id = ct.contract_id AND c.status = 'active'
      JOIN customers cu ON cu.id = c.customer_id
  ),
  team_branches AS (        -- สาขาที่ดูแล = สัญญาที่ใช้งาน ∪ เข้าบริการ 12 เดือนล่าสุด
    SELECT tc.team_id, tc.branch_id FROM team_contracts tc
    UNION
    SELECT vt.team_id, cu.branch_id
      FROM visit_teams vt
      JOIN visits v     ON v.id = vt.visit_id AND v.visit_date >= v_since
      JOIN contracts c  ON c.id = v.contract_id
      JOIN customers cu ON cu.id = c.customer_id
  ),
  -- ทีม → ทุกคนที่อยู่เหนือทีมในสาย (จำกัด 10 ชั้น)
  anc (team_id, person_id, depth) AS (
    SELECT t.id, t.supervisor_id, 1 FROM tms t WHERE t.supervisor_id IS NOT NULL
    UNION
    SELECT a.team_id, l.manager_id, a.depth + 1
      FROM anc a JOIN org_person_lines l ON l.id = a.person_id
     WHERE l.manager_id IS NOT NULL AND a.depth < 10
  ),
  -- ทีมที่ใช้งานอยู่ ผูกกับตัวเอง (โหนดทีม) และกับทุกคนเหนือ (โหนดคน)
  owner_team AS (
    SELECT t.id AS node, t.id AS team_id FROM tms t WHERE t.is_active
    UNION
    SELECT a.person_id, a.team_id FROM anc a JOIN tms t ON t.id = a.team_id AND t.is_active
  ),
  metrics AS (
    SELECT o.node,
           count(DISTINCT o.team_id)::int                         AS team_count,
           (SELECT coalesce(sum(t.headcount), 0)::int FROM tms t
             WHERE t.id IN (SELECT o2.team_id FROM owner_team o2 WHERE o2.node = o.node)) AS headcount,
           (SELECT count(DISTINCT tc.contract_id)::int FROM team_contracts tc
             WHERE tc.team_id IN (SELECT o2.team_id FROM owner_team o2 WHERE o2.node = o.node)) AS active_contracts,
           (SELECT array_agg(DISTINCT b.name ORDER BY b.name) FROM team_branches tb JOIN branches b ON b.id = tb.branch_id
             WHERE tb.team_id IN (SELECT o2.team_id FROM owner_team o2 WHERE o2.node = o.node)) AS branch_names
      FROM owner_team o
     GROUP BY o.node
  )
  SELECT 'person'::text, pe.user_id, pe.manager_id, pe.display_name, NULL::text, NULL::text,
         pe.position_code, pe.short_name_th, pe.lvl, pe.is_active, mp.is_active,
         coalesce(m.team_count, 0), coalesce(m.headcount, 0), coalesce(m.active_contracts, 0),
         coalesce(cardinality(m.branch_names), 0), coalesce(m.branch_names, '{}'::text[]),
         CASE WHEN NOT pe.is_active OR pe.lvl = 'om' THEN NULL
              WHEN pe.manager_id IS NULL THEN 'no_parent'
              WHEN NOT mp.is_active THEN 'parent_inactive' END
    FROM people pe
    LEFT JOIN profiles mp ON mp.user_id = pe.manager_id
    LEFT JOIN metrics m   ON m.node = pe.user_id
  UNION ALL
  SELECT 'team'::text, t.id, t.supervisor_id, t.name, t.code, t.kind,
         NULL::text, NULL::text, 'team'::text, t.is_active, sp.is_active,
         CASE WHEN t.is_active THEN 1 ELSE 0 END, coalesce(m.headcount, 0), coalesce(m.active_contracts, 0),
         coalesce(cardinality(m.branch_names), 0), coalesce(m.branch_names, '{}'::text[]),
         CASE WHEN NOT t.is_active THEN NULL
              WHEN t.supervisor_id IS NULL THEN 'no_parent'
              WHEN NOT sp.is_active THEN 'parent_inactive' END
    FROM tms t
    LEFT JOIN profiles sp ON sp.user_id = t.supervisor_id
    LEFT JOIN metrics m   ON m.node = t.id;
END;
$$;

COMMENT ON FUNCTION public.org_chart_nodes() IS
  'M45: ผังองค์กร 1 แถวต่อคน/ทีม + ตัวเลขสรุป (host/admin/recorder · viewer = 42501) — ไม่มีข้อมูลลูกค้า/สัญญารายตัว';

-- รายการ "ยังไม่มีสาย" (คน/ทีมที่ใช้งานอยู่ ไม่มีหัวหน้า หรือหัวหน้าปิดบัญชีแล้ว · OM / ทีมปิดใช้งาน / ทีม Sup ไม่นับ)
CREATE FUNCTION public.org_orphans()
RETURNS TABLE (
  node_type     text,
  node_id       uuid,
  name          text,
  team_code     text,
  team_kind     text,
  position_code text,
  position_name text,
  org_level     text,
  parent_id     uuid,
  orphan_reason text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT n.node_type, n.node_id, n.name, n.team_code, n.team_kind, n.position_code, n.position_name,
         n.org_level, n.parent_id, n.orphan_reason
    FROM public.org_chart_nodes() n
   WHERE n.orphan_reason IS NOT NULL
   ORDER BY n.node_type, n.org_level, n.name
$$;

COMMENT ON FUNCTION public.org_orphans() IS
  'M45: คน/ทีมที่ยังไม่มีสาย (no_parent / parent_inactive) — สิทธิ์เดียวกับ org_chart_nodes';

-- =====================================================================
-- 7. สิทธิ์ function
-- =====================================================================
REVOKE ALL ON FUNCTION public.org_level(text)                   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.org_parent_level(text)            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.org_level_label(text)             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.org_clean_reason(text)            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.org_person_lines_validate()       FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.org_team_lines_validate()         FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.profiles_org_position_guard()     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.teams_org_kind_guard()            FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.teams_org_line_cleanup()          FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_edit_org_lines()                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_person_manager(uuid, uuid, text)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_team_supervisor(uuid, uuid, text)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_chart_nodes()                       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_orphans()                           FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_org_lines()                  TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_person_manager(uuid, uuid, text)  TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_team_supervisor(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_chart_nodes()                     TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_orphans()                         TO authenticated;
