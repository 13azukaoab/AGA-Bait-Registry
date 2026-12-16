/**
 * /service — ลงข้อมูลทำบริการประจำเดือน (SPEC §8.1 หน้า 5 · mockup FINAL `docs/mockup/aga-bait-registry-prototype.html#service`)
 *
 * Logic summary:
 *   * สิทธิ์เข้าหน้า = host, recorder (ด่านที่ middleware.ts จากตารางเมนู · ที่นี่เช็กซ้ำเป็นด่านสำรอง)
 *   * server อ่านข้อมูลอ้างอิง (เขต/สาขา/ทีมบริการ+ติดตั้ง(teams.kind)/เกณฑ์ Tier) + รายชื่อสัญญาของเดือน/สาขาที่เลือก (`?zone=&branch=&month=`)
 *     ด้วย Supabase client ของผู้ใช้จริง (RLS ทำงาน · ไม่ใช้ service role) แล้วส่งให้ client component
 *   * อ่านข้อมูลไม่ได้ = หน้าแจ้งข้อผิดพลาดที่บอกชัด ไม่แสดงตัวเลขสมมติ
 *   * `?zone=all` = ทุกเขต (v0.13.3 · v0.13.5 ใช้เป็นค่าเริ่มต้นเมื่อไม่มี ?zone) · `?open=<uuid สัญญา>` = เปิดรายนั้นทันที (จากปุ่มในผลค้นหา / ปุ่มกลับจากหน้าลูกค้า)
 *     ปุ่มในผลค้นหาส่ง zone + branch + month ของรายนั้นเสมอ (searchHits.ts) · `?month=` นอกช่วงที่เลือกได้ (ย้อนหลัง 24 เดือน) = เดือนปัจจุบัน
 *     → ผลค้นหาไม่สร้างปุ่มที่ต้องใช้เดือนแบบนั้น · open ที่ไม่อยู่ในรายชื่อ = หน้าจอแจ้ง "ไม่พบ" ไม่เปิดรายอื่นแทน (ServiceClient)
 *   * โหมดบันทึกบริการชดเชย (DECISIONS 2.96): `?contract=<uuid>&makeup=<YYYY-MM>` — ตรวจที่ server ว่าเดือนที่ตกยังค้างอยู่จริง (list_pending_missed_services)
 *     และบัญชีมีสิทธิ์ (host เสมอ · หัวหน้างานเฉพาะที่ยังไม่เลยเพดาน) ก่อนเปิดฟอร์ม · ไม่ผ่าน = หน้าแจ้งเหตุผล (ไม่ตกไปบันทึกเป็นบริการประจำเดือนธรรมดา)
 *     ค่าใน URL มีแต่ id/เดือน (PDPA) · ไม่มี query ชุดนี้ = หน้าทำงานเหมือนเดิมทุกอย่าง
 *   * M71 โหมดบันทึกบริการหลังหมดสัญญา: `?post_term=<uuid สัญญา>` (ตรวจก่อนโหมดชดเชย · คีย์แยกจาก ?contract=)
 *     server ตรวจครบ (loadPostTermTarget: สิทธิ์บัญชี host/หัวหน้างาน · สัญญาไม่ยกเลิก/ปิด/ต่ออายุ · เลยเดือนบริการสุดท้ายแล้ว ·
 *     ตั้งสถานีแล้ว · มีสิทธิ์ที่ใช้ได้) → ฟอร์มรายเดียวของสัญญานั้น · ไม่ผ่าน = หน้าแจ้งเหตุผล (ไม่เปิดรายอื่นแทน)
 *   * ส่ง role ให้ client เพื่อซ่อน/แสดงปุ่มให้-ยกเลิกสิทธิ์บนการ์ดผลค้นหา (สิทธิ์จริงบังคับที่ฐานข้อมูล)
 *   * รายละเอียดของแต่ละราย (สถานี/การเข้า/ผลตรวจ) โหลดตอนเลือกรายใน client — ดู components/service/ServiceClient.tsx
 *   * M72 หน้าต่างแก้ไขของหัวหน้างาน (lib/service/recorderWindow.ts): หัวหน้างานเลือกเดือนได้เฉพาะเดือนนี้ + 2 เดือนก่อน ·
 *     `?month=` นอกหน้าต่าง (เดือนเก่า/เดือนหน้า) → ใช้เดือนปัจจุบัน + แถบแจ้งเหตุผล (`clampedFrom`) · `?open=` ที่ไม่อยู่ในรายชื่อ
 *     เดือนปัจจุบัน = แจ้ง "ไม่พบ" ตามเดิม (ไม่เปิดรายอื่นแทน) · host / โหมดชดเชย / หลังหมดสัญญา (เดือน = เดือนปัจจุบันอยู่แล้ว) ไม่เปลี่ยน
 */
import Link from "next/link";
import { redirect } from "next/navigation";

import { loadContractList, loadMakeupTarget, loadPostTermTarget, loadServiceMaster } from "@/components/service/data";
import {
  POST_TERM_BLOCK_MESSAGE,
  POST_TERM_PARAM,
  canManagePostTerm,
  parsePostTermParam,
  type PostTermBlockReason,
} from "@/components/service/postTerm";
import { MAKEUP_BLOCK_MESSAGE, canRecordMakeup, parseMakeupParams, type MakeupBlockReason } from "@/components/service/makeup";
import { currentBangkokMonth } from "@/lib/service/months";
import { monthOptionsFor, resolveMonthForRole } from "@/lib/service/recorderWindow";
import { ServiceClient } from "@/components/service/ServiceClient";
import { ALL_ZONES } from "@/components/service/zoneSearch";
import { Alert } from "@/components/ui";
import { canAccessPath, homeForRole } from "@/lib/auth/access";
import { requireProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v);

export default async function ServicePage({
  searchParams,
}: {
  searchParams: Promise<{ zone?: Param; branch?: Param; month?: Param; contract?: Param; makeup?: Param; open?: Param; [POST_TERM_PARAM]?: Param }>;
}) {
  const profile = await requireProfile();
  if (!canAccessPath(profile.role, "/service")) redirect(homeForRole(profile.role));

  const params = await searchParams;
  const currentMonth = currentBangkokMonth();
  const { month, clampedFrom } = resolveMonthForRole(first(params.month), currentMonth, profile.role);

  const supabase = await createClient();
  const { master, error } = await loadServiceMaster(supabase);

  if (!master || error) {
    return (
      <div className="p-4">
        <Alert variant="danger" title="อ่านข้อมูลอ้างอิงไม่ได้">
          โหลดรายชื่อเขต/สาขา/ทีม/เกณฑ์ Tier ไม่สำเร็จ จึงยังเปิดหน้านี้ไม่ได้ ลองรีเฟรชหน้า หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ
        </Alert>
      </div>
    );
  }
  if (master.zones.length === 0 || master.branches.length === 0 || master.tierRules.length === 0) {
    return (
      <div className="p-4">
        <Alert variant="danger" title="ข้อมูลอ้างอิงยังไม่ครบ">
          ไม่พบเขต สาขา หรือเกณฑ์ Tier ในระบบ — แจ้งผู้ดูแลระบบให้ตรวจตาราง zones / branches / tier_rules
        </Alert>
      </div>
    );
  }

  // ---------- โหมดบันทึกบริการหลังหมดสัญญา (M71) — ตรวจก่อนโหมดชดเชย ----------
  if (params[POST_TERM_PARAM] !== undefined) {
    if (!canManagePostTerm(profile.role)) return <PostTermBlocked reason="forbidden" />;
    const contractId = parsePostTermParam(first(params[POST_TERM_PARAM]));
    if (!contractId) return <PostTermBlocked reason="not_found" />;
    const r = await loadPostTermTarget(supabase, contractId, currentMonth, master.zones, master.branches, master.tierRules);
    if (!r.ok) return <PostTermBlocked reason={r.reason} />;
    return (
      <div className="p-4 max-[640px]:p-3">
        <ServiceClient
          key={`post_term|${contractId}`}
          master={master}
          role={profile.role}
          zoneId={r.zoneId}
          branchId={r.item.branchId}
          month={currentMonth}
          currentMonth={currentMonth}
          initialItems={[r.item]}
          truncated={false}
          postTerm={{ grant: r.grant, lastServiceMonth: r.lastServiceMonth }}
        />
      </div>
    );
  }

  // ---------- โหมดบันทึกบริการชดเชย ----------
  if (params.contract !== undefined || params.makeup !== undefined) {
    const target = parseMakeupParams(first(params.contract), first(params.makeup));
    if (!target) return <MakeupBlocked reason="not_found" />;
    const r = await loadMakeupTarget(supabase, target.contractId, target.missedMonth, currentMonth, master.zones, master.branches, master.tierRules);
    if (!r.ok) return <MakeupBlocked reason={r.reason} />;
    if (!canRecordMakeup(profile.role, r.pastDeadline)) return <MakeupBlocked reason="past_deadline" />;
    return (
      <div className="p-4 max-[640px]:p-3">
        <ServiceClient
          key={`makeup|${target.contractId}|${target.missedMonth}`}
          master={master}
          role={profile.role}
          zoneId={r.zoneId}
          branchId={r.item.branchId}
          month={currentMonth}
          currentMonth={currentMonth}
          initialItems={[r.item]}
          truncated={false}
          makeup={{ missedMonth: target.missedMonth, deadlineMonth: r.deadlineMonth, pastDeadline: r.pastDeadline }}
        />
      </div>
    );
  }

  // v0.13.5: ไม่มี ?zone (หรือ id ไม่ตรงเขตใด) = เริ่มที่ "ทุกเขต" · ?zone=<id> ที่ถูกต้อง = เขตนั้นเหมือนเดิม
  const zoneParam = first(params.zone);
  const zone = zoneParam && zoneParam !== ALL_ZONES ? (master.zones.find((z) => z.id === zoneParam) ?? null) : null;
  const zoneId = zone ? zone.id : ALL_ZONES;
  const zoneBranches = zone ? master.branches.filter((b) => b.zoneId === zone.id) : master.branches;
  const openId = first(params.open) ?? "";
  const branchParam = first(params.branch);
  const branch = zoneBranches.find((b) => b.id === branchParam);

  const list = await loadContractList(
    supabase,
    month,
    (branch ? [branch] : zoneBranches).map((b) => b.id),
    master.tierRules,
  );
  if (list.error) {
    return (
      <div className="p-4">
        <Alert variant="danger" title="อ่านรายชื่อสัญญาไม่ได้">
          โหลดสัญญาของเดือนนี้ไม่สำเร็จ ลองรีเฟรชหน้า หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ
        </Alert>
      </div>
    );
  }

  return (
    <div className="p-4 max-[640px]:p-3">
      <ServiceClient
        key={`${zoneId}|${branch?.id ?? ""}|${month}|${openId}`}
        master={master}
        role={profile.role}
        zoneId={zoneId}
        initialOpenId={openId}
        userId={profile.userId}
        userName={profile.displayName}
        branchId={branch?.id ?? ""}
        month={month}
        currentMonth={currentMonth}
        monthOptions={monthOptionsFor(profile.role, currentMonth)}
        clampedFrom={clampedFrom}
        initialItems={list.items}
        truncated={list.truncated}
      />
    </div>
  );
}

/** หน้าแจ้งเหตุผลที่เปิดโหมดชดเชยไม่ได้ + ทางกลับ */
function MakeupBlocked({ reason }: { reason: MakeupBlockReason }) {
  const m = MAKEUP_BLOCK_MESSAGE[reason];
  return (
    <div className="p-4 max-[640px]:p-3">
      <Alert variant="warn" title={m.title}>
        {m.body}
      </Alert>
      <p className="mt-3">
        <Link
          href="/todo"
          className="inline-flex min-h-11 items-center rounded-md border border-border-strong bg-surface px-3 text-[13px] text-fg no-underline hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          กลับไปสถานะทะเบียนบริการ
        </Link>
      </p>
    </div>
  );
}

/** หน้าแจ้งเหตุผลที่เปิดโหมดบริการหลังหมดสัญญาไม่ได้ + ทางกลับ */
function PostTermBlocked({ reason }: { reason: PostTermBlockReason }) {
  const m = POST_TERM_BLOCK_MESSAGE[reason];
  return (
    <div className="p-4 max-[640px]:p-3">
      <Alert variant="warn" title={m.title}>
        {m.body}
      </Alert>
      <p className="mt-3">
        <Link
          href="/service"
          className="inline-flex min-h-11 items-center rounded-md border border-border-strong bg-surface px-3 text-[13px] text-fg no-underline hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          กลับไปหน้าลงข้อมูลทำบริการ
        </Link>
      </p>
    </div>
  );
}
