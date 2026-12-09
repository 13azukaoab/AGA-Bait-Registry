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
 *       - แถวล็อกที่โหลดมา: ฝังเพิ่มของการเข้านี้ → `point_nos` เดิม · งานเลขต่อชนิดเดิม (by_point = false) → `station_nos` เดิมเป๊ะ
 *       - ไม่ส่ง `point_nos` คู่ `station_nos` ในงานเดียวกัน (DB 22023)
 *   * `timber_unknown: { ig_pcs, ic_pcs }` (ชิ้น) ส่งเมื่อฟอร์มมีช่องนี้ (หน้า /service ส่งทุกครั้ง แม้ 0 — แก้การเข้าเดิมล้างค่าได้)
 *   * บริการชดเชย: payload เดียวกัน + `makeup_for_month` เรียก RPC ตัวเดียวกัน (ดู makeup.ts / rpc.ts)
 */
import { parseStationNumbers } from "@/lib/service/stationNumbers";

import { buildPayload, fillFindingResult, type SavePayload } from "./buildPayload";
import { nextAddedPoints } from "./pointIndex";
import { parseAddedCount, parseTimberUnknown, pointLabel, type PointType } from "./pointText";
import type { FormState, StationRow, WorkRow } from "./types";
import { parseSingleNumber } from "./validate";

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
}

export type PointBuildResult = { ok: true; payload: PointSavePayload } | { ok: false; error: string };

export function isPointNosWork(w: PointWorkPayload): w is PointNosWork {
  return "point_nos" in w;
}

/** แถวฝังเพิ่ม IG/IC ใหม่ (ไม่ใช่แถวล็อกที่โหลดมา) — กรอกเป็นจำนวน */
export function isNewAddedPointRow(w: WorkRow): boolean {
  return w.type !== "AG" && w.kind === "added" && !w.saved?.locked;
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

  for (const f of form.findings) {
    const p = parseSingleNumber(f.noText);
    if (p === null) return { ok: false, error: `เลขจุด "${f.noText}" ไม่ถูกต้อง` };
    const c = ensurePoint(p, f.type);
    if (typeof c === "string") return { ok: false, error: c };
    const err = fillFindingResult(c, f, pointLabel(p, f.type));
    if (err) return { ok: false, error: err };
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
  let total = 0;
  for (const s of stations) if (s.type !== "AG" && s.pointNo != null && s.pointNo > total) total = s.pointNo;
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
  };
  if (timberUnknown) payload.timber_unknown = timberUnknown;
  return { ok: true, payload };
}
