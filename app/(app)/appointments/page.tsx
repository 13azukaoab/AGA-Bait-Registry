/**
 * /appointments — นัดหมาย เฟส 1 (แท็บ "โทรนัด" host+admin · แท็บ "ปฏิทิน" host+admin+recorder อ่านอย่างเดียว)
 *
 * Logic summary:
 *   * สิทธิ์เข้าหน้า = host, admin, recorder (ด่านที่ middleware.ts จากตารางเมนู · ที่นี่เช็กซ้ำเป็นด่านสำรอง · viewer ถูกส่งไปหน้าแรกของตัวเอง)
 *   * server อ่านรายชื่อทีมบริการส่วนกลาง (`teams` ที่ branch_id ว่าง) ด้วย Supabase client ของผู้ใช้จริง (RLS ทำงาน · ไม่ใช้ service role)
 *     แล้วส่งให้ client component · รายชื่อเดือน/ปฏิทินโหลดฝั่ง client (รายการยาวเกิน 1,000 แถวต้องดึงทีละหน้า)
 *   * เขต/สาขา/Planner ของตัวกรอง สร้างจากแถวที่ RPC คืน (เฉพาะที่มีงานจริง) · ชื่อ Planner อ่านผ่าน RPC audit_actor_names
 *   * อ่านทีมไม่ได้ = หน้าแจ้งข้อผิดพลาดชัดเจน ไม่แสดงข้อมูลสมมติ
 */
import { redirect } from "next/navigation";

import { AppointmentsClient } from "@/components/appointments/AppointmentsClient";
import { fetchTeams } from "@/components/appointments/data";
import { Alert } from "@/components/ui";
import { canAccessPath, homeForRole } from "@/lib/auth/access";
import { requireProfile } from "@/lib/auth/session";
import { currentBangkokMonth, todayBangkok } from "@/lib/service/months";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppointmentsPage() {
  const profile = await requireProfile();
  if (!canAccessPath(profile.role, "/appointments")) redirect(homeForRole(profile.role));

  const supabase = await createClient();
  const res = await fetchTeams(supabase);
  if (!res.ok) {
    return (
      <div className="p-4">
        <Alert variant="danger" title="อ่านรายชื่อทีมไม่ได้">
          โหลดรายชื่อทีมบริการไม่สำเร็จ จึงยังเปิดหน้านี้ไม่ได้ ลองรีเฟรชหน้า หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ
        </Alert>
      </div>
    );
  }

  return (
    <div className="p-4 max-[640px]:p-3">
      <AppointmentsClient role={profile.role} teams={res.teams} currentMonth={currentBangkokMonth()} today={todayBangkok()} />
    </div>
  );
}
