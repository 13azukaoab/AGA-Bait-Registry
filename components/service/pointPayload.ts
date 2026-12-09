/**
 * ฟอร์มหน้า /service → payload ของ RPC `save_service_visit_points(p jsonb)` — pure function
 *
 * ⏳⏳ รูปแบบ payload ในไฟล์นี้เป็น **แบบชั่วคราว รอ data contract ใหม่ของ BE** (เจ้าของเปลี่ยนเป็น "แบบง่าย" 9 ธ.ค. 2026:
 *     เลขจุด = ตัวระบุสถานี · ชนิดตามแถว (entered_type) · ฝังเพิ่มไม่ส่งเลข ระบบให้ N+1 · ไม่มี warnings/bound)
 *     ชื่อ key ที่ BE ยังไม่ยืนยัน: point_checks / point_no / entered_type / point_nos / count / timber_unknown
 *     — ได้ contract แล้วแก้ไฟล์นี้ + rpc.ts (+ เทสต์ pointPayload.test.ts) เท่านั้น
 *
 * Logic summary:
 *   * ส่วนหัวฟอร์ม / ทีม / กล่อง AG / งาน AG ใช้ `buildPayload` เดิม (ส่งฟอร์มที่ตัด IG/IC ออกแล้ว) — /bait ไม่กระทบ
 *   * IG/IC ใช้ "เลขจุดตามการ์ดงาน":
 *       - พบปลวก + เปลี่ยนไม้ ของจุดเดียวกัน รวมเป็นผลตรวจแถวเดียวต่อจุด (ชนิดในแถวต้องตรงกัน ไม่งั้น error)
 *       - งานซ่อม IG/IC ส่งเลขจุด (AG ยังส่ง `station_nos`) · ฝังเพิ่ม IG/IC ส่งแค่จำนวน
 *       - งานที่โหลดมาจากฐานข้อมูลและไม่ได้แก้ (หรือแถวล็อก) ส่ง `station_nos` เดิมเป๊ะ (ฐานข้อมูลไม่ย้อนผลทำใหม่)
 *   * ผลเดิมที่แปลงเป็นเลขจุดไม่ได้ (legacy) ส่งเป็น `checks` ตาม station_id เหมือนเดิม
 *   * `timber_unknown` (หน่วย "ชิ้น") ส่งเมื่อฟอร์มมีช่องนี้ (หน้า /service ส่งทุกครั้ง แม้เป็น 0 — โหมดแก้จะได้ล้างค่าได้)
 *   * บริการชดเชย (`save_makeup_service_visit`) ยังไม่รองรับเลขจุด → `toLegacyPayload` คืน null ถ้ามีข้อมูลเลขจุด
 *     (ผู้เรียกแสดง MAKEUP_POINTS_UNSUPPORTED · ไม่ส่งไปให้ข้อมูลหายเงียบ) — รอ BE
 */
import { parseStationNumbers } from "@/lib/service/stationNumbers";

import { buildPayload, fillFindingResult, type CheckPayload, type SavePayload } from "./buildPayload";
import { parseAddedCount, parseTimberUnknown, pointLabel, unboundLabel, type PointType } from "./pointText";
import { unchangedSavedNos } from "./savedWork";
import type { FormState, StationRow } from "./types";
import { parseSingleNumber } from "./validate";

export interface PointCheckPayload {
  point_no: number;
  /** ชนิดตามที่เลือกในแถว (แบบง่าย: ระบบไม่จำ/ไม่เตือน) */
  entered_type: PointType;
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
/** ฝังเพิ่ม IG/IC: ส่งแค่จำนวน (ระบบให้เลขจุด N+1 เอง) */
export type AddedCountWork = Omit<BaseWork, "station_nos" | "installs"> & { count: number };
export type PointWorkPayload = StationNosWork | PointNosWork | AddedCountWork;

export interface PointSavePayload extends Omit<SavePayload, "works"> {
  works: PointWorkPayload[];
  point_checks: PointCheckPayload[];
  timber_unknown?: { ig: number; ic: number };
}

export type PointBuildResult = { ok: true; payload: PointSavePayload } | { ok: false; error: string };

export function isPointNosWork(w: PointWorkPayload): w is PointNosWork {
  return "point_nos" in w;
}

export function isAddedCountWork(w: PointWorkPayload): w is AddedCountWork {
  return "count" in w;
}

export function buildServicePayload(
  form: FormState,
  contractId: string,
  stations: readonly StationRow[],
): PointBuildResult {
  const base = buildPayload(
    { ...form, findings: [], timbers: [], works: form.works.filter((w) => w.type === "AG") },
    contractId,
    stations,
  );
  if (!base.ok) return base;

  // ---------- ผลตรวจเดิมของสถานีว่าง (ตาม station_id) ----------
  const legacy = new Map<string, CheckPayload>();
  const ensureLegacy = (id: string): CheckPayload => {
    let c = legacy.get(id);
    if (!c) {
      c = {
        station_id: id,
        checked: true,
        termite_group: null,
        termite_caste: null,
        bait_added_g: null,
        bait_eaten_pct: null,
        powder_points: null,
        timber_replaced: false,
      };
      legacy.set(id, c);
    }
    return c;
  };

  // ---------- ผลตรวจตามเลขจุด ----------
  const points = new Map<number, PointCheckPayload>();
  const ensurePoint = (p: number, type: PointType): PointCheckPayload | string => {
    let c = points.get(p);
    if (c && c.entered_type !== type) return `จุด ${p} กรอกชนิดไม่ตรงกันในฟอร์มนี้ (${c.entered_type} กับ ${type}) — แก้ให้เป็นชนิดเดียวกัน`;
    if (!c) {
      c = {
        point_no: p,
        entered_type: type,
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
    if (f.legacyStationId) {
      const err = fillFindingResult(ensureLegacy(f.legacyStationId), f, unboundLabel(f.type));
      if (err) return { ok: false, error: err };
      continue;
    }
    const p = parseSingleNumber(f.noText);
    if (p === null) return { ok: false, error: `เลขจุด "${f.noText}" ไม่ถูกต้อง` };
    const c = ensurePoint(p, f.type);
    if (typeof c === "string") return { ok: false, error: c };
    const err = fillFindingResult(c, f, pointLabel(p, f.type));
    if (err) return { ok: false, error: err };
  }

  for (const t of form.timbers) {
    if (t.legacyStationIds) {
      for (const id of t.legacyStationIds) ensureLegacy(id).timber_replaced = true;
      continue;
    }
    const parsed = parseStationNumbers(t.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    for (const p of parsed.numbers) {
      const c = ensurePoint(p, t.type);
      if (typeof c === "string") return { ok: false, error: c };
      c.timber_replaced = true;
    }
  }

  // ---------- งานซ่อม / ฝังเพิ่ม (คงลำดับฟอร์ม · ไม่ใช่ฝังใหม่ก่อน) · ⏳ รูปแบบรอ contract ใหม่ ----------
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
    const savedNos = unchangedSavedNos(w);
    if (savedNos) {
      works.push({ id: w.id, kind: w.kind, station_type: w.type, station_nos: savedNos, detail });
      continue;
    }
    if (w.kind === "added") {
      const count = parseAddedCount(w.noText);
      if (count === null) return { ok: false, error: "ฝังเพิ่มมีแถวที่ยังไม่ได้พิมพ์จำนวนสถานี" };
      works.push({ id: w.id, kind: w.kind, station_type: w.type, count, detail });
      continue;
    }
    const parsed = parseStationNumbers(w.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (parsed.numbers.length === 0) return { ok: false, error: "งานซ่อมมีแถวที่ยังไม่ได้พิมพ์เลขจุด" };
    works.push({ id: w.id, kind: w.kind, station_type: w.type, point_nos: parsed.numbers, detail });
  }
  works.sort((a, b) => Number(a.kind === "added") - Number(b.kind === "added"));

  // ---------- เปลี่ยนไม้ไม่ทราบจุด ----------
  let timberUnknown: PointSavePayload["timber_unknown"];
  if (form.timberUnknownIg !== undefined || form.timberUnknownIc !== undefined) {
    const ig = parseTimberUnknown(form.timberUnknownIg);
    const ic = parseTimberUnknown(form.timberUnknownIc);
    if (ig === null || ic === null) return { ok: false, error: "จำนวนเปลี่ยนไม้ไม่ทราบจุดต้องเป็นจำนวนเต็ม 0–500" };
    timberUnknown = { ig, ic };
  }

  const payload: PointSavePayload = {
    ...base.payload,
    checks: [...base.payload.checks, ...legacy.values()],
    works,
    point_checks: [...points.values()].sort((a, b) => a.point_no - b.point_no),
  };
  if (timberUnknown) payload.timber_unknown = timberUnknown;
  return { ok: true, payload };
}

// ───────────────────────── บริการชดเชย (ยังไม่รองรับเลขจุด) ─────────────────────────

export const MAKEUP_POINTS_UNSUPPORTED =
  "บริการชดเชยยังบันทึกผล IG/IC แบบเลขจุดตามการ์ดงานไม่ได้ (ระบบกำลังปรับ) — บันทึกเฉพาะกล่อง AG/หัวฟอร์มได้ ส่วนพบปลวก/เปลี่ยนไม้/งานซ่อม IG/IC ให้ลบออกก่อน แล้วแจ้งศูนย์กลาง";

/** payload มีข้อมูลที่ต้องใช้ RPC เลขจุดไหม */
export function hasPointData(p: PointSavePayload): boolean {
  return (
    p.point_checks.length > 0 ||
    p.works.some((w) => isPointNosWork(w) || isAddedCountWork(w)) ||
    (p.timber_unknown !== undefined && (p.timber_unknown.ig > 0 || p.timber_unknown.ic > 0))
  );
}

/** แปลงเป็น payload ของ save_service_visit เดิม (ใช้กับบริการชดเชย) · มีข้อมูลเลขจุด = null */
export function toLegacyPayload(p: PointSavePayload): SavePayload | null {
  if (hasPointData(p)) return null;
  const { point_checks: _pc, timber_unknown: _tu, works, ...rest } = p;
  void _pc;
  void _tu;
  return { ...rest, works: works.filter((w): w is StationNosWork => !isPointNosWork(w) && !isAddedCountWork(w)) };
}
