/**
 * ตัวกรอง "เขต / สาขา / ทีม" ของแท็บปฏิทิน (/customers/new?tab=calendar) — pure function ไม่ผูก UI
 *
 * Logic summary:
 *   * ค่าว่าง "" = ทั้งหมด · เก็บใน URL เป็น id: `?zone=<id>&branch=<id>&team=<id>` (ไม่ใส่เมื่อเป็นทั้งหมด)
 *   * id ที่ไม่รู้จัก (เช่น ลิงก์เก่า) = ทั้งหมด · สาขาที่ไม่อยู่ในเขตที่เลือก = ทั้งหมด (`normalizeLocationFilter`)
 *   * เปลี่ยนเขต = ล้างสาขา (เหมือน FilterBar ของตาราง) · รายการสาขาแคบลงตามเขต (`branchChoicesForZone`)
 *   * ทีม: งานมีได้หลายทีม — ตรงทีมใดทีมหนึ่งก็ผ่าน · งานที่ไม่มีทีมเลยจะหายเฉพาะตอนเลือกทีม
 *   * รายการทีม = ทีมที่เปิดใช้งาน + ทีมปิดแล้วที่ยังมีงานในเดือนนี้ผูกอยู่ (ไม่ให้ทีมเดิมหายเงียบๆ)
 *   * ตัวกรองนี้แยกจาก FilterBar ของแท็บตารางโดยสิ้นเชิง
 */
import { isTeamAssignableToContract, sortTeamsByKind, TEAM_KIND_LABEL } from "@/lib/service/teamKind";

import type { CalendarJob } from "./calendar";
import type { BranchOption } from "./branchMatch";
import type { TeamOption } from "./types";

export interface LocationFilter {
  zoneId: string;
  branchId: string;
  teamId: string;
}

export const EMPTY_LOCATION_FILTER: LocationFilter = { zoneId: "", branchId: "", teamId: "" };

/** ชื่อพารามิเตอร์ใน URL */
export const LOCATION_PARAM = { zoneId: "zone", branchId: "branch", teamId: "team" } as const;

export interface LocationMaster {
  zones: readonly { id: string; name: string }[];
  branches: readonly BranchOption[];
  teams: readonly TeamOption[];
}

/** อ่านตัวกรองจาก query string (ยังไม่ตรวจว่า id มีจริง — ผ่าน `normalizeLocationFilter` ต่อ) */
export function parseLocationFilter(search: string | URLSearchParams): LocationFilter {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  return {
    zoneId: p.get(LOCATION_PARAM.zoneId) ?? "",
    branchId: p.get(LOCATION_PARAM.branchId) ?? "",
    teamId: p.get(LOCATION_PARAM.teamId) ?? "",
  };
}

/** id ที่ไม่รู้จัก = ทั้งหมด · สาขานอกเขตที่เลือก = ทั้งหมด */
export function normalizeLocationFilter(f: LocationFilter, master: LocationMaster): LocationFilter {
  const zoneId = master.zones.some((z) => z.id === f.zoneId) ? f.zoneId : "";
  const branch = master.branches.find((b) => b.id === f.branchId);
  const branchId = branch && (!zoneId || branch.zoneId === zoneId) ? branch.id : "";
  const teamId = master.teams.some((t) => t.id === f.teamId) ? f.teamId : "";
  return { zoneId, branchId, teamId };
}

/** ใช้การเปลี่ยนค่า 1 ช่อง · เปลี่ยนเขตแล้วล้างสาขา */
export function applyLocationChange(current: LocationFilter, change: Partial<LocationFilter>): LocationFilter {
  const next = { ...current, ...change };
  if (change.zoneId !== undefined && change.zoneId !== current.zoneId && change.branchId === undefined) {
    next.branchId = "";
  }
  return next;
}

export function isLocationFilterActive(f: LocationFilter): boolean {
  return f.zoneId !== "" || f.branchId !== "" || f.teamId !== "";
}

/** สาขาที่เลือกได้ — แคบลงตามเขต (ไม่เลือกเขต = ทุกสาขา) */
export function branchChoicesForZone<B extends { zoneId: string }>(branches: readonly B[], zoneId: string): B[] {
  return zoneId ? branches.filter((b) => b.zoneId === zoneId) : [...branches];
}

/**
 * ตัวเลือกทีม: ทีมที่เปิดใช้งาน + ทีมปิดแล้วที่ยังมีงานผูกอยู่ · เรียงตามประเภทแล้วรหัส
 * ป้าย = รหัสทีม + ประเภท (ตาราง teams ยังไม่มีชื่อทีม — ใช้ประเภทแทน) เช่น "A · ทีมบริการ"
 */
export function teamFilterOptions(
  teams: readonly TeamOption[],
  jobs: readonly Pick<CalendarJob, "teamIds">[],
): { id: string; label: string }[] {
  const used = new Set<string>();
  for (const j of jobs) for (const id of j.teamIds) used.add(id);
  return sortTeamsByKind(teams.filter((t) => isTeamAssignableToContract(t) || used.has(t.id))).map((t) => ({
    id: t.id,
    label: `${t.code} · ${TEAM_KIND_LABEL[t.kind]}${t.isActive ? "" : " (ปิดใช้งาน)"}`,
  }));
}

/** กรองงานตามเขต/สาขา/ทีม (ทีม = ตรงทีมใดทีมหนึ่ง) */
export function filterJobsByLocation<J extends Pick<CalendarJob, "zoneId" | "branchId" | "teamIds">>(
  jobs: readonly J[],
  f: LocationFilter,
): J[] {
  if (!isLocationFilterActive(f)) return [...jobs];
  return jobs.filter(
    (j) =>
      (!f.zoneId || j.zoneId === f.zoneId) &&
      (!f.branchId || j.branchId === f.branchId) &&
      (!f.teamId || j.teamIds.includes(f.teamId)),
  );
}
