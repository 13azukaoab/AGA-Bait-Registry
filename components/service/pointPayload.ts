/**
 * ฟอร์มหน้า /service → payload ของ RPC `save_service_visit_points(p jsonb)` — pure function
 * (data contract docs/2026-12-09_service-point-numbering-contract.md §4 · แบบง่าย เจ้าของตัดสิน 9 ธ.ค. 2026)
 *
 * Logic summary:
 *   * ส่วนหัวฟอร์ม / ทีม / กล่อง AG / งาน AG ใช้ `buildPayload` เดิม (ส่งฟอร์มที่ตัด IG/IC ออกแล้ว) — /bait ไม่กระทบ
 *   * `point_checks`: พบปลวก + เปลี่ยนไม้ของจุดเดียวกัน รวมเป็นแถวเดียวต่อจุด · `{ point_no, type }` (type = ที่เลือกในแถว)
 *     ห้ามมี station_id · ชนิดของจุดเดียวกันในฟอร์มต้องตรงกัน (ไม่งั้น error ไม่ส่ง)
 *   * งาน IG/IC (มี `id` เสมอ):
 *       - งานซ่อม: `point_nos` จากที่กรอก
 *       - ฝังเพิ่มใหม่: กรอกจำนวน → `point_nos` = N+1, N+2, … ต่อกันตามลำดับแถว (N = เลขจุดมากสุดของสัญญา · DB: SP003)
 *       - ฝังเพิ่มเดิมของการเข้านี้ (โหลดมา): ไม่แก้ชนิด/จำนวน → `point_nos` เดิม · แก้แล้ว = นับเป็นแถวใหม่ (DB ลบสถานีเดิมก่อน
 *         แล้วนับ N จากสถานีที่เหลือ → `addedStartTotal`) เช่น เดิมจุด 4 แก้เป็น 2 สถานี → [4,5]
 *       - แถวล็อก: งานเลขต่อชนิดเดิม (by_point = false) → `station_nos` เดิมเป๊ะ
 *       - ไม่ส่ง `point_nos` คู่ `station_nos` ในงานเดียวกัน (DB 22023)
 *   * `timber_unknown: { ig_pcs, ic_pcs }` (ชิ้น) ส่งเมื่อฟอร์มมีช่องนี้ (หน้า /service ส่งทุกครั้ง แม้ 0 — แก้การเข้าเดิมล้างค่าได้)
 *   * บริการชดเชย: payload เดียวกัน + `makeup_for_month` เรียก RPC ตัวเดียวกัน (ดู makeup.ts / rpc.ts)
 *   * `ig_ic_all_normal` (M72 · igIcNormal.ts) ส่งทุกครั้ง: follow_up = null · อื่น = กดปกติแล้วและไม่มีรายการ IG/IC
 *     (มีรายการ = false เสมอ — ด่าน IG001 ตรวจค่าสุดท้าย ไม่ส่ง = คงค่าเดิม → เพิ่มพบปลวกในรายที่เก็บ true แล้วจะติด)
 *     · บริการชดเชย/หลังหมดสัญญาใช้ payload นี้ต่อ (makeup.ts / postTerm.ts คงคีย์ไว้) · ติดตามผล AG ใช้ `followUpPointPayload`
 */
import { parseStationNumbers } from "@/lib/service/stationNumbers";

import { buildPayload, fillFindingResult, type SavePayload } from "./buildPayload";
import { igIcNormalToSend } from "./igIcNormal";
import { buildOffstationPayload, stationFindings, type OffstationPayloadItem } from "./offstation";
import { nextAddedPoints } from "./pointIndex";
import { parseAddedCount, parseTimberUnknown, pointLabel, type PointType } from "./pointText";
import type { FormState, StationRow, WorkRow, WorkRowDb } from "./types";

export interface PointCheckPayload {
  point_no: number;
  type: PointType;
  checked: true;
  termite_group: "subterranean" | "garden" | null;
  termite_caste: null;
  bait_added_g: number | null;
  bait_eaten_pct: number | null;
  powder_points: number | null;
  timber_replaced: boolean;
}

type BaseWork = SavePayload["works"][number];
export type StationNosWork = BaseWork;
export type PointNosWork = Omit<BaseWork, "station_nos" | "installs"> & { point_nos: number[] };
export type PointWorkPayload = StationNosWork | PointNosWork;

export interface PointSavePayload extends Omit<SavePayload, "works"> {
  works: PointWorkPayload[];
  point_checks: PointCheckPayload[];
  timber_unknown?: { ig_pcs: number; ic_pcs: number };
  /** พบปลวกนอกสถานี (M61) — ส่งทุกครั้ง: มีคีย์ = ชุดทั้งหมดของการเข้านี้ · [] = ไม่มี/ลบทั้งหมด */
  offstation_findings: OffstationPayloadItem[];
  /** M72 ยืนยัน IG/IC ปกติทั้งหมด — ส่งทุกครั้ง (true / false · follow_up = null) */
  ig_ic_all_normal: boolean | null;
}

export type PointBuildResult = { ok: true; payload: PointSavePayload } | { ok: false; error: string };

export function isPointNosWork(w: PointWorkPayload): w is PointNosWork {
  return "point_nos" in w;
}

/** แถวฝังเพิ่ม IG/IC ใหม่ (ไม่ใช่แถวล็อกที่โหลดมา) — กรอกเป็นจำนวน */
export function isNewAddedPointRow(w: WorkRow): boolean {
  return w.type !== "AG" && w.kind === "added" && !w.saved?.locked && !isUnchangedSavedAdded(w);
}

/**
 * แถวฝังเพิ่ม IG/IC ที่โหลดจากการเข้าเดิมและยังไม่ถูกแก้ (ชนิด + จำนวนเท่าเดิม) → ส่ง `point_nos` เดิม ฐานข้อมูลไม่ทำซ้ำ
 * แก้ชนิด/จำนวนแล้ว = นับเป็นแถวฝังใหม่ (ฐานข้อมูลลบสถานีเดิมของงานนี้ก่อน แล้วนับเลขถัดไปจากสถานีที่เหลือ)
 */
export function isUnchangedSavedAdded(w: WorkRow): boolean {
  const s = w.saved;
  if (!s || !s.byPoint || s.kind !== "added" || s.type === "AG") return false;
  return w.kind === "added" && w.type === s.type && parseAddedCount(w.noText) === s.stationNos.length;
}

/**
 * N สำหรับนับเลขฝังเพิ่มใหม่ = เลขจุดมากสุดของสถานีที่เหลือ หลังย้อนงานฝังเพิ่มเดิมของการเข้านี้ที่ถูกลบ/แก้
 * (ตรงกับที่ RPC `save_service_visit_points` คิด — เลข 20261209130000)
 */
export function addedStartTotal(
  pointNos: readonly number[],
  works: readonly WorkRow[],
  savedWorks: readonly WorkRowDb[],
): number {
  const kept = new Set(works.filter(isUnchangedSavedAdded).map((w) => w.id));
  const undone = new Set<number>();
  for (const sw of savedWorks) {
    if (sw.kind !== "added" || !sw.byPoint || sw.stationType === "AG" || kept.has(sw.id)) continue;
    for (const n of sw.stationNos) undone.add(n);
  }
  let total = 0;
  for (const n of pointNos) if (!undone.has(n) && n > total) total = n;
  return total;
}

/**
 * @param stations สถานีทั้งหมดของสัญญา (ทุกสถานะ) — ใช้หา N และจับคู่กล่อง AG
 *   (ตัว buildPayload เดิมจับคู่เฉพาะกล่อง AG ที่ใช้งาน/มีผลตรวจในการเข้านี้ จึงกรองให้เองที่นี่)
 * @param agLookup สถานีที่ใช้จับคู่เลขกล่อง AG (ค่าเริ่มต้น = stations)
 */
export function buildServicePayload(
  form: FormState,
  contractId: string,
  stations: readonly StationRow[],
  agLookup: readonly StationRow[] = stations,
  savedWorks: readonly WorkRowDb[] = [],
): PointBuildResult {
  const base = buildPayload(
    { ...form, findings: [], timbers: [], works: form.works.filter((w) => w.type === "AG") },
    contractId,
    agLookup,
  );
  if (!base.ok) return base;

  // ---------- ผลตรวจตามเลขจุด ----------
  const points = new Map<number, PointCheckPayload>();
  const ensurePoint = (p: number, type: PointType): PointCheckPayload | string => {
    let c = points.get(p);
    if (c && c.type !== type) return `จุด ${p} กรอกชนิดไม่ตรงกันในฟอร์มนี้ (${c.type} กับ ${type}) — แก้ให้เป็นชนิดเดียวกัน`;
    if (!c) {
      c = {
        point_no: p,
        type,
        checked: true,
        termite_group: null,
        termite_caste: null,
        bait_added_g: null,
        bait_eaten_pct: null,
        powder_points: null,
        timber_replaced: false,
      };
      points.set(p, c);
    }
    return c;
  };

  for (const f of stationFindings(form)) {
    // 1 แถวพบปลวก = ชนิดเดียว ใส่ได้หลายจุด ("12, 14, 20-22") ทุกจุดได้ค่าเดียวกัน → แตกเป็นผลตรวจแถวต่อจุด
    const parsed = parseStationNumbers(f.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (parsed.numbers.length === 0) return { ok: false, error: `เลขจุด "${f.noText}" ไม่ถูกต้อง` };
    for (const p of parsed.numbers) {
      const c = ensurePoint(p, f.type);
      if (typeof c === "string") return { ok: false, error: c };
      const err = fillFindingResult(c, f, pointLabel(p, f.type));
      if (err) return { ok: false, error: err };
    }
  }

  for (const t of form.timbers) {
    const parsed = parseStationNumbers(t.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    for (const p of parsed.numbers) {
      const c = ensurePoint(p, t.type);
      if (typeof c === "string") return { ok: false, error: c };
      c.timber_replaced = true;
    }
  }

  // ---------- เลขจุดของแถวฝังเพิ่มใหม่ = N+1… ตามลำดับแถว ----------
  const pointNos = stations.flatMap((s) => (s.type !== "AG" && s.pointNo != null ? [s.pointNo] : []));
  const total = addedStartTotal(pointNos, form.works, savedWorks);
  const newAdded = form.works.filter(isNewAddedPointRow);
  const counts: number[] = [];
  for (const w of newAdded) {
    const n = parseAddedCount(w.noText);
    if (n === null) return { ok: false, error: "ฝังเพิ่มมีแถวที่ยังไม่ได้พิมพ์จำนวนสถานี" };
    counts.push(n);
  }
  const assigned = nextAddedPoints(total, counts);
  const addedPoints = new Map(newAdded.map((w, i) => [w.id, assigned[i] as number[]]));

  // ---------- งานซ่อม / ฝังเพิ่ม (คงลำดับฟอร์ม · ไม่ใช่ฝังใหม่ก่อน) ----------
  const agWorks = new Map(base.payload.works.map((w) => [w.id, w]));
  const works: PointWorkPayload[] = [];
  for (const w of form.works) {
    if (w.type === "AG") {
      const item = agWorks.get(w.id);
      if (item) works.push(item);
      continue;
    }
    const detailText = w.detail.trim();
    const detail = detailText === "" ? null : detailText;
    const head = { id: w.id, kind: w.kind, station_type: w.type, detail };
    if (w.saved?.locked) {
      works.push(
        w.saved.byPoint
          ? { ...head, point_nos: [...w.saved.stationNos] }
          : { ...head, kind: w.saved.kind, station_type: w.saved.type, station_nos: [...w.saved.stationNos] },
      );
      continue;
    }
    if (isUnchangedSavedAdded(w) && w.saved) {
      works.push({ ...head, point_nos: [...w.saved.stationNos] });
      continue;
    }
    const added = addedPoints.get(w.id);
    if (added) {
      works.push({ ...head, point_nos: added });
      continue;
    }
    const parsed = parseStationNumbers(w.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (parsed.numbers.length === 0) return { ok: false, error: "งานซ่อมมีแถวที่ยังไม่ได้พิมพ์เลขจุด" };
    works.push({ ...head, point_nos: parsed.numbers });
  }
  works.sort((a, b) => Number(a.kind === "added") - Number(b.kind === "added"));

  // ---------- เปลี่ยนไม้ไม่ทราบจุด (ชิ้น) ----------
  let timberUnknown: PointSavePayload["timber_unknown"];
  if (form.timberUnknownIg !== undefined || form.timberUnknownIc !== undefined) {
    const ig = parseTimberUnknown(form.timberUnknownIg);
    const ic = parseTimberUnknown(form.timberUnknownIc);
    if (ig === null || ic === null) return { ok: false, error: "จำนวนชิ้นไม้ไม่ทราบจุดต้องเป็นจำนวนเต็ม 0–1000" };
    timberUnknown = { ig_pcs: ig, ic_pcs: ic };
  }

  const payload: PointSavePayload = {
    ...base.payload,
    works,
    point_checks: [...points.values()].sort((a, b) => a.point_no - b.point_no),
    offstation_findings: buildOffstationPayload(
      form,
      new Set(works.filter((w) => w.kind === "added" && w.station_type === "AG").map((w) => w.id)),
    ),
    ig_ic_all_normal: igIcNormalToSend(form),
  };
  if (timberUnknown) payload.timber_unknown = timberUnknown;
  return { ok: true, payload };
}

/**
 * payload "ติดตามผล AG อย่างเดียว" ของหน้า /service (สร้างจาก buildBaitPayload) → save_service_visit_points
 * ไม่มีผลตรวจ IG/IC / นอกสถานี · `ig_ic_all_normal` = null เสมอ (DB ตั้ง NULL ให้ follow_up อยู่แล้ว ส่งให้ชัด)
 */
export function followUpPointPayload(base: SavePayload): PointSavePayload {
  return { ...base, point_checks: [], offstation_findings: [], ig_ic_all_normal: null };
}
