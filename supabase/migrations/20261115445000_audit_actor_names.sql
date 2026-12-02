-- M50b · admin เห็นชื่อจริง + ตำแหน่งของคนที่แก้ (ประวัติการแก้ไข) (v0.13.0 · เจ้าของสั่ง 2 ธ.ค. 2026)
--
-- Logic summary:
--   * ปัญหา: profiles มีแค่ profiles_select_own + profiles_host_all → admin อ่าน display_name ของ
--     changed_by ใน audit_log (M50) ไม่ได้ · HistoryDialog แสดงชื่อคนแก้ไม่ได้
--   * เลือก RPC SECURITY DEFINER แทน view / policy ใหม่บน profiles เพราะ:
--       - policy บน profiles เปิดได้ทั้งแถว (username / is_active / must_change_password / last_login ฯลฯ)
--         RLS กรองคอลัมน์ไม่ได้
--       - view แบบ definer ต้องคุมสิทธิ์ด้วย WHERE ในตัว view และถูก query ได้ทั้งตาราง (ไล่รายชื่อทุกคน)
--       - RPC คืนเฉพาะ 4 คอลัมน์ และเฉพาะ id ที่ถามมา (ไม่มีทางไล่รายชื่อทั้งหมดโดยไม่รู้ id)
--   * audit_actor_names(p_user_ids uuid[]) → (user_id, display_name, position_code, position_name)
--       - ผู้เรียก: host / admin เท่านั้น · recorder / viewer / บัญชีปิด / ไม่มี profile → 42501
--         (บัญชีปิด: current_app_role() คืน NULL อยู่แล้ว)
--       - position_name = positions.short_name_th (ถ้าว่างใช้ name_th) · ไม่มีตำแหน่ง = NULL
--       - id ซ้ำ / id ที่ไม่มี / NULL ในรายการ → ตัดทิ้ง (1 แถวต่อคน) · รายการว่าง / NULL → 0 แถว
--       - ไม่กรองว่า id ต้องเคยแก้ใน audit_log: ชื่อ + ตำแหน่งพนักงานไม่ใช่ข้อมูลลูกค้า และ admin เห็นใน
--         ผังองค์กร (org_chart_nodes M45) อยู่แล้ว · audit_log ไม่มี index ที่ changed_by (กรองแล้วช้า)
--   * ไม่แตะ profiles policy / audit_trigger · anon ไม่มี EXECUTE

CREATE FUNCTION public.audit_actor_names(p_user_ids uuid[])
RETURNS TABLE (
  user_id       uuid,
  display_name  text,
  position_code text,
  position_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF coalesce(public.current_app_role()::text, '') NOT IN ('host', 'admin') THEN
    RAISE EXCEPTION 'ไม่มีสิทธิ์ดูชื่อผู้แก้ไข'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.user_id,
         p.display_name,
         p.position_code,
         coalesce(pos.short_name_th, pos.name_th)
    FROM public.profiles p
    LEFT JOIN public.positions pos ON pos.code = p.position_code
   WHERE p.user_id = ANY (coalesce(p_user_ids, '{}'::uuid[]));
END;
$$;

COMMENT ON FUNCTION public.audit_actor_names(uuid[]) IS
  'M50b: ชื่อที่แสดง + ตำแหน่งของผู้ใช้ตาม id (ใช้แสดงคนแก้ในประวัติ) · host / admin เท่านั้น · role อื่น 42501 · ไม่คืน username / สถานะบัญชี';

REVOKE ALL ON FUNCTION public.audit_actor_names(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.audit_actor_names(uuid[]) TO authenticated;
