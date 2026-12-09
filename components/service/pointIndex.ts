/**
 * ดัชนี "เลขจุดตามการ์ดงานระบบเหยื่อ" ของสัญญา (IG/IC) — pure function
 *
 * Logic summary (แบบง่าย — เจ้าของตัดสิน 9 ธ.ค. 2026 ผ่าน HQ):
 *   * เลขจุด = ตัวระบุสถานี (`stations.point_no`) — ตั้ง IG 2 + IC 5 = จุด 1–7 ทันที · ฝังเพิ่ม = ระบบให้ N+1
 *   * เช็กแค่: เลขจุดอยู่ใน 1..รวม และสถานีของจุดนั้นยังใช้งาน (ชนิดไม่ตรวจ — ตามที่เลือกในแถวทุกครั้ง)
 *   * ⏳ รอ contract ใหม่ของ BE: "รวม" ตอนนี้คิด = เลขจุดสูงสุดของสถานี IG/IC ทุกสถานะ (สถานีหาย/ถอนออกยังกินเลข
 *     เพราะเลขบนการ์ดไม่เปลี่ยน) และชื่อช่อง `point_no` — ถ้า BE กำหนดต่าง แก้ `buildPointModel` ที่เดียว
 *   * แก้การเข้าเดิม: งานซ่อมของการเข้านี้ถูกทำกับสถานีแล้ว → `baselineStations` ย้อนกลับเป็น "ก่อนการเข้านี้"
 *   * ตั้งสถานีครั้งแรก: `plannedStations` = สถานีที่ย้ายมา (Renew · เลขจุดเดิม) + สถานีใหม่เลขจุดต่อท้าย
 *     (⏳ ลำดับ IG ก่อน IC เป็นสมมติฐาน — ใช้แค่ตรวจช่วงเลข ไม่ตรวจชนิด จึงไม่กระทบผลตรวจ)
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
}

const isPointType = (t: string): t is PointType => t === "IG" || t === "IC";

export function buildPointModel(stations: readonly StationRow[]): PointModel {
  const inUse = new Set<number>();
  let total = 0;
  for (const s of stations) {
    if (!isPointType(s.type)) continue;
    const p = s.pointNo ?? null;
    if (p === null) continue;
    if (p > total) total = p;
    if (isInUse(s.status)) inUse.add(p);
  }
  return { total, inUse };
}

/** สถานีในสภาพ "ก่อนการเข้านี้" (แก้การเข้าเดิม) — ย้อนผลงานซ่อม IG/IC ที่การเข้านี้บันทึกไว้ */
export function baselineStations(stations: readonly StationRow[], savedWorks: readonly WorkRowDb[]): StationRow[] {
  const key = (type: string, no: number) => `${type}-${no}`;
  const added = new Set<string>();
  const removed = new Set<string>();
  for (const w of savedWorks) {
    if (!isPointType(w.stationType)) continue;
    for (const n of w.stationNos) {
      if (w.kind === "added") added.add(key(w.stationType, n));
      else if (w.kind === "lost" || w.kind === "withdrawn") removed.add(key(w.stationType, n));
    }
  }
  if (added.size === 0 && removed.size === 0) return [...stations];
  const out: StationRow[] = [];
  for (const s of stations) {
    const k = s.no === null ? null : key(s.type, s.no);
    if (k && isInUse(s.status) && added.has(k)) continue;
    if (k && (s.status === "lost" || s.status === "withdrawn") && removed.has(k)) {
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

/**
 * แปลงงานซ่อม IG/IC ที่บันทึกไว้ (station_nos เลขภายใน) เป็นเลขจุดไว้แสดง
 * null = แปลงไม่ได้ (สถานีไม่มีเลขจุด / เลขภายในชี้ได้หลายสถานีที่เลขจุดต่างกัน) → แถวต้องล็อก
 */
export function savedWorkPoints(stations: readonly StationRow[], work: WorkRowDb): number[] | null {
  if (!isPointType(work.stationType)) return null;
  const points: number[] = [];
  for (const n of work.stationNos) {
    const same = stations.filter((s) => s.type === work.stationType && s.no === n);
    let candidates: StationRow[];
    if (work.kind === "lost" || work.kind === "withdrawn") {
      candidates = same.filter((s) => s.status === "lost" || s.status === "withdrawn");
    } else {
      const used = same.filter((s) => isInUse(s.status));
      candidates = used.length > 0 ? used : same;
    }
    const pts = new Set(candidates.map((s) => s.pointNo ?? null));
    if (pts.size !== 1) return null;
    const p = [...pts][0];
    if (p === null || p === undefined) return null;
    points.push(p);
  }
  return [...new Set(points)].sort((x, y) => x - y);
}
