/**
 * พบปลวกนอกสถานี (ในอาคาร / นอกอาคาร) — ตรรกะล้วน (pure function) ทดสอบที่ offstation.test.ts
 * (mockup อนุมัติ 10 ธ.ค. 2026 `docs/mockup/2026-12-10_service-findings-offstation.html` · contract `docs/2026-12-10_offstation-findings-contract.md`)
 *
 * Logic summary:
 *   * แถวพบปลวก (`FindingRow`) เลือก "จุดที่พบ" ได้ 3 ทาง: สถานี IG/IC (ค่าตั้งต้น = เหมือนเดิมทุกอย่าง) · ในอาคาร · นอกอาคาร
 *   * นอกสถานี: ไม่มีเลขจุด/ชนิดสถานี · ตำแหน่ง (ต้นไม้ · รั้ว/ไม้ · วงกบ/ผนัง · อื่นๆ — ชุดเดียวกันทั้งในและนอกอาคาร) + หมายเหตุสั้น ≤ 80
 *     + ชนิดปลวก: ใต้ดิน (ไม่มีเหยื่อ · ปุ่มลัด "ติดตั้งกล่อง AG ที่จุดนี้" ผูกกับงานติดกล่องใหม่ (S) ของการเข้าเดียวกัน)
 *     / สวน (เคมีผง N จุด × 0.3 ก. · รวมเข้ายอดเคมีผงของการเข้า)
 *   * ไม่นับ F · ไม่เข้า snapshot / Dashboard · เก็บในตาราง `visit_offstation_findings` ผ่าน `save_service_visit_points` คีย์ `offstation_findings`
 *     (มีคีย์ = ชุดทั้งหมด → ส่งทุกครั้ง `[]` ได้ · แก้การเข้าเดิมส่ง `id` เดิมกลับ)
 */
import { resolvePowder } from "./bait";
import type { FindingRow, FormState, TermiteGroup } from "./types";

export type LocationKind = "station" | "indoor" | "outdoor";
export type LocationSpot = "tree" | "fence_wood" | "wall_frame" | "other";

export const LOCATION_KIND_LABEL: Record<LocationKind, string> = {
  station: "สถานี IG/IC",
  indoor: "ในอาคาร",
  outdoor: "นอกอาคาร",
};

export const LOCATION_SPOTS: readonly LocationSpot[] = ["tree", "fence_wood", "wall_frame", "other"];

export const LOCATION_SPOT_LABEL: Record<LocationSpot, string> = {
  tree: "ต้นไม้",
  fence_wood: "รั้ว/ไม้",
  wall_frame: "ผนัง/วงกบ",
  other: "อื่นๆ",
};

export const LOCATION_NOTE_MAX = 80;
/** ป้ายจุดของกล่อง AG (stations.point_label) ยาวสุด 40 ตัว */
const AG_LABEL_MAX = 40;

export const kindOf = (f: Pick<FindingRow, "locationKind">): LocationKind => f.locationKind ?? "station";
export const isOffstation = (f: Pick<FindingRow, "locationKind">): boolean => kindOf(f) !== "station";

export const stationFindings = (form: Pick<FormState, "findings">): FindingRow[] => form.findings.filter((f) => !isOffstation(f));
export const offstationFindings = (form: Pick<FormState, "findings">): FindingRow[] => form.findings.filter(isOffstation);

/** แถวพบปลวกนอกสถานีว่าง (ตั้งต้นในอาคาร) */
export function newOffstationRow(key: string, kind: Exclude<LocationKind, "station"> = "indoor"): FindingRow {
  return {
    key,
    type: "IG",
    noText: "",
    group: "",
    baitSelect: "",
    baitCustom: "",
    eaten: "",
    powderText: "",
    locationKind: kind,
    locationSpot: "",
    locationNote: "",
    agWorkId: null,
  };
}

/** เปลี่ยน "จุดที่พบ" ของแถว: ล้างช่องที่ไม่ใช้ของฝั่งตรงข้าม (กันความหมายสลับกัน) */
export function changeLocationKind(f: FindingRow, kind: LocationKind): FindingRow {
  if (kindOf(f) === kind) return f;
  if (kind === "station") {
    return { ...f, locationKind: "station", locationSpot: "", locationNote: "", agWorkId: null };
  }
  // เป็นนอกสถานี: ไม่มีเลขจุด/เหยื่อ/% กิน
  return { ...f, locationKind: kind, noText: "", baitSelect: "", baitCustom: "", eaten: "", locationSpot: f.locationSpot ?? "", locationNote: f.locationNote ?? "" };
}

/** เปลี่ยนชนิดปลวก: สวน ตัดการผูกกล่อง AG (ผูกได้เฉพาะปลวกใต้ดิน · OF001) */
export function changeGroup(f: FindingRow, group: TermiteGroup | ""): FindingRow {
  return group === "garden" ? { ...f, group, agWorkId: null } : { ...f, group };
}

export interface OffstationIssue {
  spot?: string;
  group?: string;
  powder?: string;
  note?: string;
}

/** ตรวจแถวนอกสถานี: ตำแหน่ง · ชนิดปลวก · สวน = เคมีผง ≥ 1 · หมายเหตุ ≤ 80 */
export function validateOffstationRow(f: FindingRow): OffstationIssue | null {
  const issue: OffstationIssue = {};
  if (!f.locationSpot) issue.spot = "เลือกตำแหน่งที่พบ (ต้นไม้ / รั้ว-ไม้ / ผนัง-วงกบ / อื่นๆ)";
  if (f.group === "") issue.group = "เลือกชนิดปลวก";
  else if (f.group === "garden" && resolvePowder(f.powderText).status !== "ok") issue.powder = "ใส่จำนวนจุดเคมีผง (อย่างน้อย 1 จุด)";
  if ((f.locationNote ?? "").trim().length > LOCATION_NOTE_MAX) issue.note = `หมายเหตุยาวเกิน ${LOCATION_NOTE_MAX} ตัวอักษร`;
  return Object.keys(issue).length ? issue : null;
}

export interface OffstationPayloadItem {
  id?: string;
  location_kind: "indoor" | "outdoor";
  location_spot: LocationSpot;
  location_note: string | null;
  termite_group: TermiteGroup;
  powder_points: number | null;
  ag_work_id: string | null;
}

/** แถวนอกสถานี → payload (ส่งเมื่อผ่าน validate แล้ว) · `agWorkIds` = id งานติดกล่อง AG ใหม่ที่ยังอยู่ในฟอร์ม */
export function buildOffstationPayload(form: Pick<FormState, "findings">, agWorkIds: ReadonlySet<string>): OffstationPayloadItem[] {
  const out: OffstationPayloadItem[] = [];
  for (const f of offstationFindings(form)) {
    if (!f.group || !f.locationSpot) continue;
    const note = (f.locationNote ?? "").trim();
    const powder = f.group === "garden" ? resolvePowder(f.powderText) : null;
    out.push({
      ...(f.dbId ? { id: f.dbId } : {}),
      location_kind: kindOf(f) as "indoor" | "outdoor",
      location_spot: f.locationSpot,
      location_note: note === "" ? null : note,
      termite_group: f.group,
      powder_points: powder && powder.status === "ok" ? powder.points : null,
      // ผูกกล่อง AG ได้เฉพาะปลวกใต้ดิน และงานนั้นต้องยังอยู่ในฟอร์ม (ไม่งั้น OF002)
      ag_work_id: f.group === "subterranean" && f.agWorkId && agWorkIds.has(f.agWorkId) ? f.agWorkId : null,
    });
  }
  return out;
}

/** ป้ายจุดของกล่อง AG ที่ติดจากปุ่มลัด เช่น "ในอาคาร · ผนัง/วงกบ · วงกบประตูครัว" (≤ 40 ตัว) */
export function agLabelFor(f: Pick<FindingRow, "locationKind" | "locationSpot" | "locationNote">): string {
  const kind = LOCATION_KIND_LABEL[kindOf(f)];
  const spot = f.locationSpot ? LOCATION_SPOT_LABEL[f.locationSpot] : "";
  const note = (f.locationNote ?? "").trim();
  return [kind, spot, note].filter(Boolean).join(" · ").slice(0, AG_LABEL_MAX);
}

/** สรุปแถวหนึ่งเป็นข้อความ เช่น "นอกอาคาร · ต้นไม้ · ปลวกสวน · เคมีผง 3 จุด" (ประวัติ/สรุป) */
export function offstationSummaryText(r: {
  locationKind: "indoor" | "outdoor";
  locationSpot: LocationSpot;
  termiteGroup: TermiteGroup;
  powderPoints: number | null;
  locationNote?: string | null;
}): string {
  const parts = [LOCATION_KIND_LABEL[r.locationKind], LOCATION_SPOT_LABEL[r.locationSpot], r.termiteGroup === "garden" ? "ปลวกสวน" : "ปลวกใต้ดิน"];
  if (r.termiteGroup === "garden" && r.powderPoints) parts.push(`เคมีผง ${r.powderPoints} จุด`);
  const note = (r.locationNote ?? "").trim();
  return note ? `${parts.join(" · ")} (${note})` : parts.join(" · ");
}
