-- =====================================================================
-- M65 RLS เร็วขึ้น โดยสิทธิ์เท่าเดิมทุกตัว — เจ้าของสั่ง 10 ธ.ค. 2026 "สั่งหมวด 2 เลย" (ค้นหาช้าลง)
--
-- ปัญหา (HQ วัดบน cloud): policy เรียก current_app_role() / is_host() / branch_in_scope(...) ทุกแถว
--   → ค้นลูกค้า 2,632 แถว: ไม่ผ่าน RLS 6.6 ms · ผ่าน RLS (host) 221 ms · advisor: multiple_permissive_policies 44 · auth_rls_initplan 5
--
-- สรุป logic (ไฟล์ส่วน policy สร้างอัตโนมัติจาก scripts/rls-perf/generate_policies.py — อ่าน policy ที่ใช้อยู่จริง
--   ซึ่งตรงกับ cloud 10 ธ.ค. 2026 (md5 544b2d1d… · 89 ตัว) แล้วแปลงแบบกลไก ไม่เขียนเงื่อนไขใหม่ด้วยมือ):
--   1. รวม permissive policy ต่อ (ตาราง, คำสั่ง) เหลือตัวเดียว ชื่อ <ตาราง>_<select|insert|update|delete>
--      * USING = OR ของ USING ทุกตัวที่ใช้กับคำสั่งนั้น (รวม FOR ALL) · WITH CHECK = OR ของ WITH CHECK
--        (ตัวที่ไม่มี WITH CHECK ใช้ USING แทน) — ตรงกับกติกาของ Postgres สำหรับ permissive หลายตัว จึงสิทธิ์เท่าเดิม
--      * แยก *_host_write FOR ALL ออกเป็นรายคำสั่งไปโดยปริยาย
--   2. ห่อฟังก์ชันที่ไม่ขึ้นกับแถวด้วย (SELECT …) → Postgres คำนวณครั้งเดียวต่อคำสั่ง (initplan):
--      current_app_role() · is_host() · auth.uid() · current_setting(...)
--   3. branch_in_scope(X) → COALESCE((X) = ANY ((SELECT scope_branch_ids())::uuid[]), false)
--      * scope_branch_ids() = id สาขาทุกสาขาใน division_scope ของผู้ใช้ (คำนวณครั้งเดียว) · X ว่าง/ไม่มีสาขา = false เหมือนเดิม
--      * contract_in_scope / visit_in_scope / station_in_scope ยังเรียกต่อแถว (ต้องเป็น SECURITY DEFINER กัน RLS วนซ้ำ)
--        แต่ถูกเรียกเฉพาะ admin/recorder เพราะเงื่อนไขตำแหน่ง (ห่อแล้ว) อยู่ข้างหน้า
--   4. ไม่เปลี่ยนตาราง/ข้อมูล/ฟังก์ชันเดิม · ไม่แตะ audit_trigger · เพิ่มฟังก์ชันใหม่ scope_branch_ids() ตัวเดียว
--   * ยืนยันสิทธิ์เท่าเดิม: supabase/tests/82_rls_perf_equivalence.test.sql — นิพจน์เดิม (จาก cloud) เทียบกับ policy ใหม่
--     ทีละผู้ใช้ทดสอบ 9 แบบ × ตาราง × คำสั่ง × USING/WITH CHECK + โครงสร้าง (permissive ≤ 1 · ห่อครบ) + pgTAP เดิมทั้งชุด
--   * วัดเวลา: scripts/rls-perf/bench.sql (ข้อมูลสมมติจำนวนใกล้ cloud · EXPLAIN ANALYZE ในบทบาท authenticated)
-- =====================================================================

CREATE FUNCTION public.scope_branch_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(array_agg(b.id), '{}'::uuid[])
    FROM public.branches b
   WHERE b.division = ANY (public.current_division_scope());
$$;
COMMENT ON FUNCTION public.scope_branch_ids() IS
  'M65: id สาขาในขอบเขต (division_scope) ของผู้ใช้ปัจจุบัน — ใช้ใน policy แทน branch_in_scope(คอลัมน์) ให้คำนวณครั้งเดียวต่อคำสั่ง';
REVOKE ALL ON FUNCTION public.scope_branch_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.scope_branch_ids() TO authenticated, service_role;

-- =====================================================================
-- policy (สร้างอัตโนมัติ — ห้ามแก้ด้วยมือ · แก้ที่ generate_policies.py แล้วสร้างใหม่)
-- =====================================================================
-- app_settings: ไม่เปลี่ยน (1 policy ต่อคำสั่ง · ห่อแล้ว)
-- appointments: ไม่เปลี่ยน (1 policy ต่อคำสั่ง · ห่อแล้ว)

-- ---- audit_log ----
DROP POLICY "audit_log_admin_select" ON public.audit_log;
DROP POLICY "audit_log_host_select" ON public.audit_log;
CREATE POLICY "audit_log_select" ON public.audit_log FOR SELECT TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND (table_name = ANY (ARRAY['contracts'::text, 'customers'::text, 'contract_teams'::text, 'customer_phones'::text, 'contract_files'::text])))) OR (( SELECT is_host() AS is_host)));

-- ---- branches ----
DROP POLICY "branches_host_write" ON public.branches;
DROP POLICY "branches_select" ON public.branches;
CREATE POLICY "branches_select" ON public.branches FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "branches_insert" ON public.branches FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "branches_update" ON public.branches FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "branches_delete" ON public.branches FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- contract_files ----
DROP POLICY "contract_files_admin_delete" ON public.contract_files;
DROP POLICY "contract_files_admin_insert" ON public.contract_files;
DROP POLICY "contract_files_admin_update" ON public.contract_files;
DROP POLICY "contract_files_host_write" ON public.contract_files;
DROP POLICY "contract_files_select" ON public.contract_files;
CREATE POLICY "contract_files_select" ON public.contract_files FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "contract_files_insert" ON public.contract_files FOR INSERT TO authenticated
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "contract_files_update" ON public.contract_files FOR UPDATE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)))
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "contract_files_delete" ON public.contract_files FOR DELETE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));

-- ---- contract_pauses ----
DROP POLICY "contract_pauses_select" ON public.contract_pauses;
CREATE POLICY "contract_pauses_select" ON public.contract_pauses FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role])));

-- ---- contract_teams ----
DROP POLICY "contract_teams_admin_delete" ON public.contract_teams;
DROP POLICY "contract_teams_admin_insert" ON public.contract_teams;
DROP POLICY "contract_teams_admin_update" ON public.contract_teams;
DROP POLICY "contract_teams_host_write" ON public.contract_teams;
DROP POLICY "contract_teams_select" ON public.contract_teams;
CREATE POLICY "contract_teams_select" ON public.contract_teams FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "contract_teams_insert" ON public.contract_teams FOR INSERT TO authenticated
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "contract_teams_update" ON public.contract_teams FOR UPDATE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)))
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "contract_teams_delete" ON public.contract_teams FOR DELETE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));

-- ---- contracts ----
DROP POLICY "contracts_admin_delete" ON public.contracts;
DROP POLICY "contracts_admin_insert" ON public.contracts;
DROP POLICY "contracts_admin_update" ON public.contracts;
DROP POLICY "contracts_host_write" ON public.contracts;
DROP POLICY "contracts_select" ON public.contracts;
CREATE POLICY "contracts_select" ON public.contracts FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "contracts_insert" ON public.contracts FOR INSERT TO authenticated
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((( SELECT cu.branch_id
   FROM customers cu
  WHERE (cu.id = contracts.customer_id))) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "contracts_update" ON public.contracts FOR UPDATE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(id))) OR (( SELECT is_host() AS is_host)))
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((( SELECT cu.branch_id
   FROM customers cu
  WHERE (cu.id = contracts.customer_id))) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "contracts_delete" ON public.contracts FOR DELETE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(id))) OR (( SELECT is_host() AS is_host)));
-- customer_name_history: ไม่เปลี่ยน (1 policy ต่อคำสั่ง · ห่อแล้ว)

-- ---- customer_phones ----
DROP POLICY "customer_phones_admin_delete" ON public.customer_phones;
DROP POLICY "customer_phones_admin_insert" ON public.customer_phones;
DROP POLICY "customer_phones_admin_update" ON public.customer_phones;
DROP POLICY "customer_phones_host_write" ON public.customer_phones;
DROP POLICY "customer_phones_select" ON public.customer_phones;
CREATE POLICY "customer_phones_select" ON public.customer_phones FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "customer_phones_insert" ON public.customer_phones FOR INSERT TO authenticated
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((( SELECT cu.branch_id
   FROM customers cu
  WHERE (cu.id = customer_phones.customer_id))) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "customer_phones_update" ON public.customer_phones FOR UPDATE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((( SELECT cu.branch_id
   FROM customers cu
  WHERE (cu.id = customer_phones.customer_id))) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)))
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((( SELECT cu.branch_id
   FROM customers cu
  WHERE (cu.id = customer_phones.customer_id))) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "customer_phones_delete" ON public.customer_phones FOR DELETE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((( SELECT cu.branch_id
   FROM customers cu
  WHERE (cu.id = customer_phones.customer_id))) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));

-- ---- customer_types ----
DROP POLICY "customer_types_host_write" ON public.customer_types;
DROP POLICY "customer_types_select" ON public.customer_types;
CREATE POLICY "customer_types_select" ON public.customer_types FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "customer_types_insert" ON public.customer_types FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "customer_types_update" ON public.customer_types FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "customer_types_delete" ON public.customer_types FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- customers ----
DROP POLICY "customers_admin_delete" ON public.customers;
DROP POLICY "customers_admin_insert" ON public.customers;
DROP POLICY "customers_admin_update" ON public.customers;
DROP POLICY "customers_host_write" ON public.customers;
DROP POLICY "customers_select" ON public.customers;
CREATE POLICY "customers_select" ON public.customers FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "customers_insert" ON public.customers FOR INSERT TO authenticated
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((branch_id) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "customers_update" ON public.customers FOR UPDATE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((branch_id) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)))
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((branch_id) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));
CREATE POLICY "customers_delete" ON public.customers FOR DELETE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND COALESCE((branch_id) = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false))) OR (( SELECT is_host() AS is_host)));

-- ---- missed_service_notes ----
DROP POLICY "missed_service_notes_select" ON public.missed_service_notes;
CREATE POLICY "missed_service_notes_select" ON public.missed_service_notes FOR SELECT TO authenticated
  USING (((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role])) OR ((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))));

-- ---- missed_service_resolutions ----
DROP POLICY "missed_service_resolutions_select" ON public.missed_service_resolutions;
CREATE POLICY "missed_service_resolutions_select" ON public.missed_service_resolutions FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role])));

-- ---- month_closure_overrides ----
DROP POLICY "month_closure_overrides_host_select" ON public.month_closure_overrides;
CREATE POLICY "month_closure_overrides_select" ON public.month_closure_overrides FOR SELECT TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- month_closures ----
DROP POLICY "month_closures_select" ON public.month_closures;
CREATE POLICY "month_closures_select" ON public.month_closures FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role])));

-- ---- monthly_branch_snapshots ----
DROP POLICY "snapshots_host_write" ON public.monthly_branch_snapshots;
DROP POLICY "snapshots_select_staff" ON public.monthly_branch_snapshots;
CREATE POLICY "monthly_branch_snapshots_select" ON public.monthly_branch_snapshots FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "monthly_branch_snapshots_insert" ON public.monthly_branch_snapshots FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "monthly_branch_snapshots_update" ON public.monthly_branch_snapshots FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "monthly_branch_snapshots_delete" ON public.monthly_branch_snapshots FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- positions ----
DROP POLICY "positions_host_write" ON public.positions;
DROP POLICY "positions_select" ON public.positions;
CREATE POLICY "positions_select" ON public.positions FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "positions_insert" ON public.positions FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "positions_update" ON public.positions FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "positions_delete" ON public.positions FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- profiles ----
DROP POLICY "profiles_host_all" ON public.profiles;
DROP POLICY "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((user_id = ( SELECT auth.uid() AS uid))));
CREATE POLICY "profiles_insert" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "profiles_update" ON public.profiles FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "profiles_delete" ON public.profiles FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- sellers ----
DROP POLICY "sellers_host_delete" ON public.sellers;
DROP POLICY "sellers_host_insert" ON public.sellers;
DROP POLICY "sellers_host_update" ON public.sellers;
DROP POLICY "sellers_select" ON public.sellers;
CREATE POLICY "sellers_select" ON public.sellers FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role])));
CREATE POLICY "sellers_insert" ON public.sellers FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "sellers_update" ON public.sellers FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "sellers_delete" ON public.sellers FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- station_ag_removals ----
DROP POLICY "station_ag_removals_select" ON public.station_ag_removals;
CREATE POLICY "station_ag_removals_select" ON public.station_ag_removals FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role])));

-- ---- station_checks ----
DROP POLICY "station_checks_host_write" ON public.station_checks;
DROP POLICY "station_checks_recorder_delete" ON public.station_checks;
DROP POLICY "station_checks_recorder_insert" ON public.station_checks;
DROP POLICY "station_checks_recorder_update" ON public.station_checks;
DROP POLICY "station_checks_select" ON public.station_checks;
CREATE POLICY "station_checks_select" ON public.station_checks FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "station_checks_insert" ON public.station_checks FOR INSERT TO authenticated
  WITH CHECK ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id) AND station_in_scope(station_id))));
CREATE POLICY "station_checks_update" ON public.station_checks FOR UPDATE TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id))))
  WITH CHECK ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id) AND station_in_scope(station_id))));
CREATE POLICY "station_checks_delete" ON public.station_checks FOR DELETE TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id))));

-- ---- station_transfers ----
DROP POLICY "station_transfers_select" ON public.station_transfers;
CREATE POLICY "station_transfers_select" ON public.station_transfers FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role])));

-- ---- station_works ----
DROP POLICY "station_works_select" ON public.station_works;
CREATE POLICY "station_works_select" ON public.station_works FOR SELECT TO authenticated
  USING ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role])));

-- ---- stations ----
DROP POLICY "stations_admin_delete" ON public.stations;
DROP POLICY "stations_admin_insert" ON public.stations;
DROP POLICY "stations_admin_update" ON public.stations;
DROP POLICY "stations_host_write" ON public.stations;
DROP POLICY "stations_recorder_insert" ON public.stations;
DROP POLICY "stations_recorder_update" ON public.stations;
DROP POLICY "stations_select" ON public.stations;
CREATE POLICY "stations_select" ON public.stations FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "stations_insert" ON public.stations FOR INSERT TO authenticated
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))));
CREATE POLICY "stations_update" ON public.stations FOR UPDATE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))))
  WITH CHECK ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))));
CREATE POLICY "stations_delete" ON public.stations FOR DELETE TO authenticated
  USING ((((( SELECT current_app_role() AS current_app_role) = 'admin'::user_role) AND contract_in_scope(contract_id))) OR (( SELECT is_host() AS is_host)));

-- ---- storage_deletion_queue ----
DROP POLICY "storage_deletion_queue_host_read" ON public.storage_deletion_queue;
CREATE POLICY "storage_deletion_queue_select" ON public.storage_deletion_queue FOR SELECT TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- sync_logs ----
DROP POLICY "sync_logs_host_select" ON public.sync_logs;
CREATE POLICY "sync_logs_select" ON public.sync_logs FOR SELECT TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- teams ----
DROP POLICY "teams_host_write" ON public.teams;
DROP POLICY "teams_select" ON public.teams;
CREATE POLICY "teams_select" ON public.teams FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "teams_insert" ON public.teams FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "teams_update" ON public.teams FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "teams_delete" ON public.teams FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- tier_rules ----
DROP POLICY "tier_rules_host_write" ON public.tier_rules;
DROP POLICY "tier_rules_select" ON public.tier_rules;
CREATE POLICY "tier_rules_select" ON public.tier_rules FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "tier_rules_insert" ON public.tier_rules FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "tier_rules_update" ON public.tier_rules FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "tier_rules_delete" ON public.tier_rules FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));

-- ---- user_notifications ----
DROP POLICY "user_notifications_select_own" ON public.user_notifications;
CREATE POLICY "user_notifications_select" ON public.user_notifications FOR SELECT TO authenticated
  USING ((user_id = ( SELECT auth.uid() AS uid)));

-- ---- visit_offstation_findings ----
DROP POLICY "visit_offstation_findings_delete" ON public.visit_offstation_findings;
DROP POLICY "visit_offstation_findings_insert" ON public.visit_offstation_findings;
DROP POLICY "visit_offstation_findings_select" ON public.visit_offstation_findings;
DROP POLICY "visit_offstation_findings_update" ON public.visit_offstation_findings;
CREATE POLICY "visit_offstation_findings_select" ON public.visit_offstation_findings FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['admin'::user_role, 'recorder'::user_role])) AND visit_in_scope(visit_id))));
CREATE POLICY "visit_offstation_findings_insert" ON public.visit_offstation_findings FOR INSERT TO authenticated
  WITH CHECK ((((visit_id)::text = ( SELECT current_setting('aga.offstation_visit'::text, true) AS current_setting)) AND (( SELECT is_host() AS is_host) OR ((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id)))));
CREATE POLICY "visit_offstation_findings_update" ON public.visit_offstation_findings FOR UPDATE TO authenticated
  USING ((((visit_id)::text = ( SELECT current_setting('aga.offstation_visit'::text, true) AS current_setting)) AND (( SELECT is_host() AS is_host) OR ((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id)))))
  WITH CHECK ((((visit_id)::text = ( SELECT current_setting('aga.offstation_visit'::text, true) AS current_setting)) AND (( SELECT is_host() AS is_host) OR ((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id)))));
CREATE POLICY "visit_offstation_findings_delete" ON public.visit_offstation_findings FOR DELETE TO authenticated
  USING ((((visit_id)::text = ( SELECT current_setting('aga.offstation_visit'::text, true) AS current_setting)) AND (( SELECT is_host() AS is_host) OR ((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id)))));

-- ---- visit_teams ----
DROP POLICY "visit_teams_host_write" ON public.visit_teams;
DROP POLICY "visit_teams_recorder_delete" ON public.visit_teams;
DROP POLICY "visit_teams_recorder_insert" ON public.visit_teams;
DROP POLICY "visit_teams_select" ON public.visit_teams;
CREATE POLICY "visit_teams_select" ON public.visit_teams FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "visit_teams_insert" ON public.visit_teams FOR INSERT TO authenticated
  WITH CHECK ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id))));
CREATE POLICY "visit_teams_update" ON public.visit_teams FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "visit_teams_delete" ON public.visit_teams FOR DELETE TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND visit_in_scope(visit_id))));

-- ---- visits ----
DROP POLICY "visits_host_write" ON public.visits;
DROP POLICY "visits_recorder_delete" ON public.visits;
DROP POLICY "visits_recorder_insert" ON public.visits;
DROP POLICY "visits_recorder_update" ON public.visits;
DROP POLICY "visits_select" ON public.visits;
CREATE POLICY "visits_select" ON public.visits FOR SELECT TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR ((( SELECT current_app_role() AS current_app_role) = ANY (ARRAY['host'::user_role, 'admin'::user_role, 'recorder'::user_role]))));
CREATE POLICY "visits_insert" ON public.visits FOR INSERT TO authenticated
  WITH CHECK ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))));
CREATE POLICY "visits_update" ON public.visits FOR UPDATE TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))))
  WITH CHECK ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))));
CREATE POLICY "visits_delete" ON public.visits FOR DELETE TO authenticated
  USING ((( SELECT is_host() AS is_host)) OR (((( SELECT current_app_role() AS current_app_role) = 'recorder'::user_role) AND contract_in_scope(contract_id))));

-- ---- zones ----
DROP POLICY "zones_host_write" ON public.zones;
DROP POLICY "zones_select" ON public.zones;
CREATE POLICY "zones_select" ON public.zones FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "zones_insert" ON public.zones FOR INSERT TO authenticated
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "zones_update" ON public.zones FOR UPDATE TO authenticated
  USING (( SELECT is_host() AS is_host))
  WITH CHECK (( SELECT is_host() AS is_host));
CREATE POLICY "zones_delete" ON public.zones FOR DELETE TO authenticated
  USING (( SELECT is_host() AS is_host));
