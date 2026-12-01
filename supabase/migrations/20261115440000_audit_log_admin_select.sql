-- M50 · admin (job_admin) อ่านประวัติการแก้ไขสัญญา/ลูกค้าได้ (v0.13.0 · เจ้าของตัดสิน 1 ธ.ค. 2026)
--
-- Logic summary:
--   * เดิม audit_log มี policy เดียว `audit_log_host_select` (host อ่านได้ทุกแถว) — คงเดิม ไม่แตะ
--   * เพิ่ม policy SELECT สำหรับ role `admin`:
--       - อ่านได้เฉพาะแถวของตาราง contracts · customers · contract_teams (ข้อ 1 = ก)
--       - ทุกสาขา ไม่กรองด้วย division_scope (ข้อ 2 = ข) เท่ากับที่ admin อ่าน customers/contracts
--         ได้อยู่แล้ว (customers_select / contracts_select) · รองรับ HUB ปี 2027
--       - แถวของ 3 ตารางนี้ที่ branch_id ว่าง (cascade ที่ parent หายก่อน) แสดงได้ — ยังเป็นข้อมูลสัญญา/ลูกค้า
--       - เห็นทั้งแถว old_data / new_data (ข้อ 3 = ก) · เบอร์โทรเก่าอยู่ใน customer_phones ซึ่งไม่อยู่ในชุด
--         → ไม่หลุด · ตารางอื่น (visits / stations / station_checks / month_closures / snapshots /
--         sellers / profiles / org / customer_phones ฯลฯ) admin = 0 แถว
--   * recorder / viewer / anon ไม่เปลี่ยน (0 แถว · anon ไม่มี GRANT)
--   * เขียน audit_log ตรงไม่ได้ทุก role (GRANT authenticated = SELECT อย่างเดียว · แถวมาจาก audit_trigger)
--   * current_app_role() ห่อด้วย (SELECT …) ให้ planner คิดครั้งเดียวต่อ query (initPlan) ไม่ใช่ทุกแถว
--   * งาน FE ที่ตามมา (หมวด 1): แสดงปุ่ม/จำนวน "ประวัติ" ให้ admin ด้วย (data.ts โหลด auditCount เฉพาะ host
--     อยู่) · แก้ข้อความ error "ดูประวัติได้เฉพาะ host" ใน HistoryDialog · จำนวนของ admin นับเฉพาะ
--     3 ตารางนี้ จึงน้อยกว่าของ host (host นับ stations / visits / station_checks ด้วย)

CREATE POLICY audit_log_admin_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_app_role()) = 'admin'
    AND table_name IN ('contracts', 'customers', 'contract_teams')
  );

COMMENT ON POLICY audit_log_admin_select ON public.audit_log IS
  'M50: admin อ่านประวัติของ contracts / customers / contract_teams ได้ทุกสาขา (ทั้งแถว) · ตารางอื่น 0 แถว';
