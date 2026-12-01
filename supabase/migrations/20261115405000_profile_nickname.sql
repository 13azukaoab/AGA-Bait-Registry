-- M46: ชื่อเล่นของผู้ใช้ `profiles.nickname` (DECISIONS 2.131 · 29 พ.ย. 2026)
--
-- Logic summary (สำหรับทีม):
--   1. คอลัมน์ `profiles.nickname text NULL` — ไม่บังคับ
--      * trigger `profiles_nickname_normalize` (BEFORE INSERT/UPDATE OF nickname): trim ช่องว่างหัวท้าย · ว่าง → NULL
--      * ยาวเกิน 30 ตัวอักษร (หลัง trim · นับตัวอักษร ไม่ใช่ byte) → PF002 (ข้อความไทย)
--      * CHECK `profiles_nickname_format` เป็นด่านสำรอง (1–30 ตัว · ไม่มีช่องว่างหัวท้าย) — ปกติ trigger ตัดก่อนถึง
--   2. สิทธิ์เขียน = เหมือน display_name ทุกอย่าง (ไม่ขยายสิทธิ์ · ไม่แตะ policy / grant):
--      * RLS `profiles_host_all` → เขียนได้เฉพาะ host · `profiles_select_own` ให้คนอื่นอ่านแถวตัวเองเท่านั้น
--        → admin / recorder / viewer แก้ชื่อเล่นของตัวเองหรือคนอื่นไม่ได้ (UPDATE ได้ 0 แถว ไม่ error)
--      * RPC ของผู้ใช้เอง (touch_last_login / complete_onboarding) และ flow เปลี่ยนรหัสครั้งแรก (service role
--        ตั้ง must_change_password) ไม่แตะ nickname
--      * บัญชีเจ้าของ: profiles_owner_guard เดิม (PS001) ใช้กับ nickname ด้วยอัตโนมัติ (แก้ได้เฉพาะเจ้าตัว)
--   3. audit: สร้าง trigger `audit_profiles_update` ใหม่ (DROP + CREATE) ด้วย function `audit_trigger()` เดิม
--      รายการคอลัมน์เดิม 6 ช่อง (20261115120000) + nickname · **ไม่แทนที่ audit_trigger()**
--   4. ผังองค์กร: `org_chart_nodes()` / `org_orphans()` เพิ่มคอลัมน์ `nickname` (คน = profiles.nickname · ทีม = NULL)
--      ต่อจาก `name` · return type เปลี่ยน → DROP + CREATE ด้วยเนื้อล่าสุดจาก 20261115400000 (แก้เฉพาะ nickname)
--      แล้วให้สิทธิ์ REVOKE/GRANT เหมือนเดิมทุกตัว
--   * error ใหม่: PF002 ชื่อเล่นยาวเกิน 30 ตัวอักษร (DETAIL = จำนวนตัวอักษร)

-- =====================================================================
-- 1. คอลัมน์ + ด่าน
-- =====================================================================
ALTER TABLE public.profiles ADD COLUMN nickname text;

ALTER TABLE public.profiles ADD CONSTRAINT profiles_nickname_format
  CHECK (nickname IS NULL OR (char_length(nickname) BETWEEN 1 AND 30 AND nickname = btrim(nickname)));

COMMENT ON COLUMN public.profiles.nickname IS
  'M46 (2.131): ชื่อเล่น ไม่บังคับ · trim แล้วว่าง = NULL · ≤ 30 ตัวอักษร (PF002) · แก้ได้เฉพาะ host เหมือน display_name';

CREATE FUNCTION public.profiles_nickname_normalize()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.nickname := nullif(btrim(NEW.nickname), '');
  IF char_length(NEW.nickname) > 30 THEN
    RAISE EXCEPTION 'ชื่อเล่นยาวได้ไม่เกิน 30 ตัวอักษร'
      USING ERRCODE = 'PF002', DETAIL = char_length(NEW.nickname)::text,
            HINT = 'ย่อชื่อเล่นให้สั้นลง';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_nickname_normalize() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER profiles_nickname_normalize
  BEFORE INSERT OR UPDATE OF nickname ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_nickname_normalize();

-- =====================================================================
-- 2. audit: รายการคอลัมน์เดิม (20261115120000) + nickname
-- =====================================================================
DROP TRIGGER audit_profiles_update ON public.profiles;
CREATE TRIGGER audit_profiles_update
  AFTER UPDATE ON public.profiles
  FOR EACH ROW
  WHEN (OLD.position_code  IS DISTINCT FROM NEW.position_code
     OR OLD.role           IS DISTINCT FROM NEW.role
     OR OLD.is_active      IS DISTINCT FROM NEW.is_active
     OR OLD.division_scope IS DISTINCT FROM NEW.division_scope
     OR OLD.display_name   IS DISTINCT FROM NEW.display_name
     OR OLD.username       IS DISTINCT FROM NEW.username
     OR OLD.nickname       IS DISTINCT FROM NEW.nickname)
  EXECUTE FUNCTION public.audit_trigger();

-- =====================================================================
-- 3. ผังองค์กร: เพิ่ม nickname (เนื้อเดิมจาก 20261115400000 · แก้เฉพาะจุด "M46")
-- =====================================================================
DROP FUNCTION public.org_orphans();
DROP FUNCTION public.org_chart_nodes();

-- 1 แถวต่อโหนด (คนในผัง + ทีมทุกทีมยกเว้นทีม Sup) · FE ประกอบต้นไม้จาก parent_id
--   ตัวเลขของทีม = ของทีมเอง (ถ้าทีมใช้งานอยู่) · ของคน = รวมทุกทีมที่ใช้งานอยู่ใต้สายลงไป (distinct)
CREATE FUNCTION public.org_chart_nodes()
RETURNS TABLE (
  node_type        text,      -- 'person' | 'team'
  node_id          uuid,      -- profiles.user_id | teams.id
  parent_id        uuid,      -- หัวหน้า (profiles.user_id) · NULL = ไม่มีสาย
  name             text,      -- display_name | teams.name
  nickname         text,      -- M46: profiles.nickname (เฉพาะคน · ทีม = NULL)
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
    SELECT p.user_id, p.display_name, p.nickname, p.position_code, pos.short_name_th, p.is_active,   -- M46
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
  SELECT 'person'::text, pe.user_id, pe.manager_id, pe.display_name, pe.nickname, NULL::text, NULL::text,  -- M46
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
  SELECT 'team'::text, t.id, t.supervisor_id, t.name, NULL::text, t.code, t.kind,                          -- M46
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
  'M45: ผังองค์กร 1 แถวต่อคน/ทีม + ตัวเลขสรุป (host/admin/recorder · viewer = 42501) — ไม่มีข้อมูลลูกค้า/สัญญารายตัว · M46: + nickname';

-- รายการ "ยังไม่มีสาย" (คน/ทีมที่ใช้งานอยู่ ไม่มีหัวหน้า หรือหัวหน้าปิดบัญชีแล้ว · OM / ทีมปิดใช้งาน / ทีม Sup ไม่นับ)
CREATE FUNCTION public.org_orphans()
RETURNS TABLE (
  node_type     text,
  node_id       uuid,
  name          text,
  nickname      text,      -- M46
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
  SELECT n.node_type, n.node_id, n.name, n.nickname, n.team_code, n.team_kind, n.position_code, n.position_name,
         n.org_level, n.parent_id, n.orphan_reason
    FROM public.org_chart_nodes() n
   WHERE n.orphan_reason IS NOT NULL
   ORDER BY n.node_type, n.org_level, n.name
$$;

COMMENT ON FUNCTION public.org_orphans() IS
  'M45: คน/ทีมที่ยังไม่มีสาย (no_parent / parent_inactive) — สิทธิ์เดียวกับ org_chart_nodes · M46: + nickname';

-- สิทธิ์เหมือน 20261115400000 ทุกตัว
REVOKE ALL ON FUNCTION public.org_chart_nodes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_orphans()     FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_chart_nodes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_orphans()     TO authenticated;
