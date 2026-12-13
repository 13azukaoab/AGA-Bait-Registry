-- =====================================================================
-- M-SEC13 (20261213200000): แก้ข้อค้นพบจากรายงานตรวจความปลอดภัย 13 ธ.ค. 2026
--   (docs/2026-12-13_security-scan.md · เจ้าของอนุมัติ 13 ธ.ค. 2026)
--
-- สรุป logic:
--   1. (S13-01) ถอนสิทธิ์ TRUNCATE / TRIGGER / REFERENCES ของ anon + authenticated
--      บนทุกตารางใน public (TRUNCATE ข้าม RLS และไม่ยิง trigger ราย row → audit_log ไม่บันทึก)
--      + แก้ default privileges ของ role postgres (ผู้สร้างตารางใน migration) ให้ตารางใหม่
--      ไม่ได้ 4 สิทธิ์นี้ (รวม MAINTAIN ของ PG17) อีก · service_role ไม่แตะ
--      แอปไม่ได้ใช้ 3 สิทธิ์นี้ → ผู้ใช้ไม่เห็นความต่าง
--   2. (S13-09) save_tier_rule_set: ด่านต้นฟังก์ชันเปลี่ยน is_host() → is_owner_or_om()
--      + ข้อความ "เฉพาะเจ้าของหรือ OM" · ผลจริงเท่าเดิม (trigger tier_rules_owner_om_guard
--      จาก 20261210160000 กัน PM อยู่แล้ว) แค่ PM ได้ข้อความที่ถูกต้อง
--      ตัวฟังก์ชันคัดลอกจากตัวล่าสุด 20261115390000_tier_xxl.sql ทั้งตัว แก้แค่ด่านแรก
--   3. (S13-06 ทาง ค) health_ping() คืนค่า 1 ให้ /api/health เรียกแทนการอ่าน view
--      (SECURITY INVOKER · ไม่แตะตารางใด · anon + authenticated + service_role เรียกได้)
--   4. (S13-05 ทาง ข) v_paused_branch_summary → security_invoker = true
--      ผลอ่านตาม RLS ของ contracts/customers/contract_pauses ของผู้เรียก
--      → viewer เห็น 0 แถว · host/admin/recorder เห็นเท่าเดิม · anon ยังอ่านไม่ได้ (ไม่มี GRANT)
--      (ตรวจแล้ว: โค้ดแอปไม่มีจุดไหนอ่าน view นี้)
--   5. (S13-06 ทาง ข) v_branch_summary ตัดคอลัมน์ source, value_annual ที่ไม่มีใครใช้
--      (หน้า /summary เลือกเฉพาะคอลัมน์ที่ใช้ · /api/health เลิกใช้ view แล้ว)
--      ต้อง DROP + CREATE (ลบคอลัมน์จาก view ด้วย CREATE OR REPLACE ไม่ได้)
--      คงแบบเดิม: ไม่ใช่ security_invoker (anon อ่านได้ตาม DECISIONS 2.82) · GRANT เดิม
--      (anon, authenticated, service_role SELECT) · ไม่มี COMMENT เดิม
--   complete_password_change: ถอนสิทธิ์อยู่ไฟล์แยก 20261213200100 (ต้อง deploy พร้อมแก้ FE)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ถอนสิทธิ์ที่ไม่ใช้
-- ---------------------------------------------------------------------
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLES FROM anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. save_tier_rule_set — ด่านเจ้าของ/OM
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_tier_rule_set(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_month_txt text := p ->> 'effective_month';
  v_month     date;
  v_reason    text := btrim(coalesce(p ->> 'reason', ''));
  v_keys      text[] := ARRAY['min_m', 'min_l', 'min_xl'];
  v_mins      numeric[] := ARRAY[]::numeric[];
  v_val       numeric;
  v_baseline  date;
  v_go_live   date;   -- M25
  v_xxl       numeric; -- XXL: NULL = ชุดนี้ไม่มี XXL
  k           text;
BEGIN
  IF NOT public.is_owner_or_om() THEN
    RAISE EXCEPTION 'บันทึกเกณฑ์ Tier ได้เฉพาะเจ้าของหรือ OM' USING ERRCODE = '42501';
  END IF;

  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
    RAISE EXCEPTION 'ข้อมูลไม่ถูกต้อง' USING ERRCODE = 'TR001';
  END IF;

  IF v_month_txt IS NULL OR v_month_txt !~ '^\d{4}-(0[1-9]|1[0-2])(-01)?$' THEN
    RAISE EXCEPTION 'เดือนเริ่มใช้ต้องเป็นรูปแบบ YYYY-MM' USING ERRCODE = 'TR001';
  END IF;
  v_month := to_date(left(v_month_txt, 7) || '-01', 'YYYY-MM-DD');

  FOREACH k IN ARRAY v_keys LOOP
    IF jsonb_typeof(p -> k) IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'ต้องระบุ % เป็นตัวเลข', k USING ERRCODE = 'TR001';
    END IF;
    v_val := (p ->> k)::numeric;
    IF v_val <= 0 OR v_val >= 10000000000 THEN
      RAISE EXCEPTION '% ต้องมากกว่า 0 และไม่เกิน 9,999,999,999.99', k USING ERRCODE = 'TR001';
    END IF;
    IF v_val <> round(v_val, 2) THEN
      RAISE EXCEPTION '% มีทศนิยมได้ไม่เกิน 2 ตำแหน่ง', k USING ERRCODE = 'TR001';
    END IF;
    v_mins := v_mins || v_val;
  END LOOP;
  -- ห่างกันอย่างน้อย 0.02 (และ M >= 0.02) — ไม่งั้นปลายช่วง (= จุดเริ่มถัดไป − 0.01) ไม่มากกว่าจุดเริ่มของตัวเอง
  IF NOT (v_mins[1] >= 0.02 AND v_mins[2] - v_mins[1] >= 0.02 AND v_mins[3] - v_mins[2] >= 0.02) THEN
    RAISE EXCEPTION 'จุดเริ่ม M < L < XL ต้องเรียงจากน้อยไปมาก (ห่างกันอย่างน้อย 0.02)' USING ERRCODE = 'TR001';
  END IF;

  -- XXL (2.115): ไม่บังคับ · ไม่ส่ง / null = ไม่มี XXL · มี = ตรวจแบบเดียวกับช่องอื่น + มากกว่า XL อย่างน้อย 0.02
  IF p ? 'min_xxl' AND jsonb_typeof(p -> 'min_xxl') <> 'null' THEN
    IF jsonb_typeof(p -> 'min_xxl') <> 'number' THEN
      RAISE EXCEPTION 'ต้องระบุ min_xxl เป็นตัวเลข' USING ERRCODE = 'TR001';
    END IF;
    v_xxl := (p ->> 'min_xxl')::numeric;
    IF v_xxl <= 0 OR v_xxl >= 10000000000 THEN
      RAISE EXCEPTION 'min_xxl ต้องมากกว่า 0 และไม่เกิน 9,999,999,999.99' USING ERRCODE = 'TR001';
    END IF;
    IF v_xxl <> round(v_xxl, 2) THEN
      RAISE EXCEPTION 'min_xxl มีทศนิยมได้ไม่เกิน 2 ตำแหน่ง' USING ERRCODE = 'TR001';
    END IF;
    IF v_xxl - v_mins[3] < 0.02 THEN
      RAISE EXCEPTION 'จุดเริ่ม XXL ต้องมากกว่า XL (ห่างกันอย่างน้อย 0.02)' USING ERRCODE = 'TR001';
    END IF;
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'ต้องระบุเหตุผลที่แก้เกณฑ์' USING ERRCODE = 'TR003';
  END IF;
  IF length(v_reason) > 500 THEN
    RAISE EXCEPTION 'เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร' USING ERRCODE = 'TR001';
  END IF;

  -- กันบันทึกชนกัน (การล็อก month_closures อยู่ใน trigger guard)
  LOCK TABLE public.tier_rules IN SHARE ROW EXCLUSIVE MODE;

  SELECT min(effective_month) INTO v_baseline FROM tier_rules;
  IF v_baseline IS NOT NULL AND v_month <= v_baseline THEN
    RAISE EXCEPTION 'เดือนเริ่มใช้ต้องหลังชุดตั้งต้น (%)', to_char(v_baseline, 'YYYY-MM') USING ERRCODE = 'TR001';
  END IF;

  -- M25 (M20b · DECISIONS 2.49 ①): ห้ามตั้งเกณฑ์ใหม่ก่อนเดือนเริ่มใช้ระบบ (หลังด่านชุดตั้งต้นของ M20 — TR001 เดิมคงอยู่)
  v_go_live := public.go_live_month();
  IF v_month < v_go_live THEN
    RAISE EXCEPTION 'เกณฑ์ Tier ต้องเริ่มใช้ตั้งแต่เดือนเริ่มใช้ระบบ (%) เป็นต้นไป', to_char(v_go_live, 'YYYY-MM')
      USING ERRCODE = 'TR005';
  END IF;

  -- XXL: การเขียนชุดเกณฑ์มี 2 คำสั่ง (4 แถวหลัก + แถว XXL) ระหว่างคำสั่งชุดยังไม่ต่อกัน
  -- → ตรวจตอนจบ (IMMEDIATE ด้านล่าง) ไม่ใช่ทีละคำสั่ง แม้ transaction นี้เคยตั้ง IMMEDIATE ไว้ก่อน
  SET CONSTRAINTS public.tier_rules_valid_set DEFERRED;

  INSERT INTO tier_rules AS t (effective_month, tier, min_annual, max_annual, change_reason)
  VALUES
    (v_month, 'S',  0,          v_mins[1] - 0.01, v_reason),
    (v_month, 'M',  v_mins[1],  v_mins[2] - 0.01, v_reason),
    (v_month, 'L',  v_mins[2],  v_mins[3] - 0.01, v_reason),
    (v_month, 'XL', v_mins[3],  v_xxl - 0.01,     v_reason)  -- XXL: ไม่มี XXL → NULL (เหมือนเดิม)
  ON CONFLICT (effective_month, tier) DO UPDATE
    SET min_annual    = EXCLUDED.min_annual,
        max_annual    = EXCLUDED.max_annual,
        change_reason = EXCLUDED.change_reason;

  -- XXL: มี → เพิ่ม/แก้แถว XXL · ไม่มี → ลบแถว XXL เดิมของเดือนนี้ (บันทึกเดือนเดิมซ้ำแบบไม่มี XXL)
  IF v_xxl IS NOT NULL THEN
    INSERT INTO tier_rules AS t (effective_month, tier, min_annual, max_annual, change_reason)
    VALUES (v_month, 'XXL', v_xxl, NULL, v_reason)
    ON CONFLICT (effective_month, tier) DO UPDATE
      SET min_annual    = EXCLUDED.min_annual,
          max_annual    = EXCLUDED.max_annual,
          change_reason = EXCLUDED.change_reason;
  ELSE
    DELETE FROM tier_rules WHERE effective_month = v_month AND tier = 'XXL';
  END IF;

  -- ให้ TR004 ขึ้นทันที · หมายเหตุ: มีผลกับส่วนที่เหลือของ transaction ผู้เรียกด้วย
  -- (ผ่าน PostgREST = 1 คำสั่งต่อ transaction ไม่กระทบ)
  SET CONSTRAINTS public.tier_rules_valid_set IMMEDIATE;

  RETURN jsonb_build_object(
    'effective_month', to_char(v_month, 'YYYY-MM-DD'),
    'rules', (SELECT jsonb_agg(jsonb_build_object('tier', tier, 'min_annual', min_annual,
                                                  'max_annual', max_annual) ORDER BY min_annual)
                FROM tier_rules WHERE effective_month = v_month)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_tier_rule_set(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_tier_rule_set(jsonb) TO authenticated;

-- ---------------------------------------------------------------------
-- 3. health_ping — ให้ /api/health เช็กว่าฐานข้อมูลตอบได้ โดยไม่อ่านข้อมูลใด
-- ---------------------------------------------------------------------
CREATE FUNCTION public.health_ping()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$ SELECT 1 $$;

COMMENT ON FUNCTION public.health_ping() IS
  'S13-06: liveness probe for /api/health (anon key). Returns 1, reads no table.';

REVOKE ALL ON FUNCTION public.health_ping() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_ping() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. v_paused_branch_summary อ่านตามสิทธิ์ผู้เรียก (viewer เห็นว่าง)
-- ---------------------------------------------------------------------
ALTER VIEW public.v_paused_branch_summary SET (security_invoker = true);

-- ---------------------------------------------------------------------
-- 5. v_branch_summary ตัดคอลัมน์ที่ไม่ใช้
-- ---------------------------------------------------------------------
DROP VIEW public.v_branch_summary;

-- Public summary view. NO PII: only snapshot numbers + area/branch names.
-- Runs with the owner's rights (NOT security_invoker) so anon can read it
-- without any access to the underlying tables (DECISIONS 2.82).
CREATE VIEW public.v_branch_summary AS
SELECT
  s.month_key,
  z.name     AS zone_name,
  b.name     AS branch_name,
  b.division AS division,
  s.s1, s.s3, s.m1, s.m3, s.l1, s.l3, s.xl1, s.xl3,
  s.cust,
  s."vS", s."vM", s."vL", s."vXL",
  s.value
FROM public.monthly_branch_snapshots s
JOIN public.branches b ON b.id = s.branch_id
JOIN public.zones z    ON z.id = b.zone_id;

REVOKE ALL ON public.v_branch_summary FROM PUBLIC;
GRANT SELECT ON public.v_branch_summary TO anon, authenticated, service_role;
