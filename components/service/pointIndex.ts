/**
 * ดัชนี "เลขจุดตามการ์ดงานระบบเหยื่อ" ของสัญญา (IG/IC) — pure function
 * (data contract docs/2026-12-09_service-point-numbering-contract.md · แบบง่าย เจ้าของตัดสิน 9 ธ.ค. 2026)
 *
 * Logic summary:
 *   * เลขจุด = ตัวระบุสถานี (`stations.point_no`) ระบบให้เลขเอง ไม่ซ้ำในสัญญาทุกสถานะ · ตั้ง IG 2 + IC 5 = IG จุด 1–2, IC จุด 3–7
 *   * N (`total`) = เลขจุดมากสุดของสัญญาทุกสถานะ (สูตรเดียวกับ RPC contract_point_capacity) · กรอกได้ 1..N
 *   * กรอกผล/งานซ่อมได้เฉพาะจุดที่สถานียังใช้งาน (`inUse`) — จุดหาย/ถอนค้างเลขไว้บนการ์ด (DB: SV001)
 *   * ฝังเพิ่ม = เลขถัดไปเสมอ N+1, N+2, … (ไม่ใช้เลขซ้ำ) — `nextAddedPoints`
 *   * แก้การเข้าเดิม: `baselineStations` ย้อนงานซ่อมของการเข้านี้เป็น "ก่อนการเข้านี้" (ตัดสถานีที่ฝังในการเข้านี้ ·
 *     คืนสถานีที่การเข้านี้ทำหาย/ถอน) ใช้กับ `inUse` เท่านั้น · N ใช้สถานีปัจจุบัน (ตรงกับที่ RPC ใช้)
 *   * ตั้งสถานีครั้งแรก: `plannedStations` = สถานีที่ย้ายมา (Renew · เลขจุดเดิม) + สถานีใหม่เลขต่อท้าย (IG ก่อน IC)
 */
import type { InitPlan } from "./setup";
import type { PointType } from "./pointText";
import type { StationRow, WorkRowDb } from "./types";
import { isInUse } from "./types";

export interface PointModel {
  /** "รวม" = เลขจุดสูงสุดบนการ์ด (จุดที่กรอกได้ 1..total) */
  total: number;
  /** เลขจุดของสถานี IG/IC ที่ยังใช้งาน */
  inUse: Set<number>;
  /** เลขจุด IG/IC ของสถานีปัจจุบันทุกสถานะ (ไว้คำนวณเลขฝังเพิ่มหลังย้อนงานฝังเพิ่มเดิม · ไม่ส่ง = ใช้ `total`) */
  allPointNos?: readonly number[];
}

const isPointType = (t: string): t is PointType => t === "IG" || t === "IC";

export function buildPointModel(stations: readonly StationRow[], baseline: readonly StationRow[] = stations): PointModel {
  let total = 0;
  const allPointNos: number[] = [];
  for (const s of stations) {
    if (!isPointType(s.type) || s.pointNo == null) continue;
    allPointNos.push(s.pointNo);
    if (s.pointNo > total) total = s.pointNo;
  }
  const inUse = new Set<number>();
  for (const s of baseline) {
    if (!isPointType(s.type) || s.pointNo == null) continue;
    if (s.pointNo > total) total = s.pointNo;
    if (isInUse(s.status)) inUse.add(s.pointNo);
  }
  return { total, inUse, allPointNos };
}

/** เลขจุดของแถวฝังเพิ่มใหม่ในการบันทึกนี้: ต่อจาก N ตามลำดับแถว (แถวละ `count` จุด) */
export function nextAddedPoints(total: number, counts: readonly number[]): number[][] {
  let next = total;
  return counts.map((c) => Array.from({ length: c }, () => (next += 1)));
}

/** สถานีในสภาพ "ก่อนการเข้านี้" (แก้การเข้าเดิม) — ย้อนผลงานซ่อม IG/IC ที่การเข้านี้บันทึกไว้ */
export function baselineStations(stations: readonly StationRow[], savedWorks: readonly WorkRowDb[]): StationRow[] {
  const key = (type: string, no: number) => `${type}-${no}`;
  const added = new Set<string>();
  const removed = new Set<string>();
  for (const w of savedWorks) {
    if (!isPointType(w.stationType)) continue;
    for (const n of w.stationNos) {
      const k = w.byPoint ? `P-${n}` : key(w.stationType, n);
      if (w.kind === "added") added.add(k);
      else if (w.kind === "lost" || w.kind === "withdrawn") removed.add(k);
    }
  }
  if (added.size === 0 && removed.size === 0) return [...stations];
  const out: StationRow[] = [];
  for (const s of stations) {
    const k = s.no === null ? null : key(s.type, s.no);
    const kp = s.pointNo == null ? null : `P-${s.pointNo}`;
    const hit = (set: Set<string>) => (k !== null && set.has(k)) || (kp !== null && set.has(kp));
    if (isInUse(s.status) && hit(added)) continue;
    if ((s.status === "lost" || s.status === "withdrawn") && hit(removed)) {
      out.push({ ...s, status: "active" });
      continue;
    }
    out.push(s);
  }
  return out;
}

/** สถานีที่ "จะมี" หลังตั้งสถานีครั้งแรก — สถานีที่ย้ายมาคงเลขจุดเดิม · สถานีใหม่เลขจุดต่อท้าย (IG ก่อน IC) */
export function plannedStations(plan: InitPlan, oldStations: readonly StationRow[]): StationRow[] {
  const transfer = new Set(plan.transferIds);
  const moved = oldStations.filter((s) => transfer.has(s.id));
  let next = buildPointModel(moved).total;
  const fresh = (type: PointType, no: number): StationRow => {
    next += 1;
    return {
      id: `planned-${type}-${no}`,
      type,
      no,
      status: "active",
      pointLabel: "",
      installBaitG: null,
      installedAt: null,
      pointNo: next,
    };
  };
  return [...moved, ...plan.igNos.map((n) => fresh("IG", n)), ...plan.icNos.map((n) => fresh("IC", n))];
}
