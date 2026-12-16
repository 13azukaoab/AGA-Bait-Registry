/**
 * สร้างค่าเริ่มต้นของฟอร์ม (การเข้าใหม่ / แก้การเข้าเดิม) — pure function
 *
 * Logic summary:
 *   * การเข้าใหม่: `visit_id` สร้างฝั่งหน้าจอตั้งแต่เปิดฟอร์ม (crypto.randomUUID) — กดบันทึกซ้ำ = แก้ครั้งเดิม ไม่เกิดรายการซ้ำ
 *     · ทีมเติมจากการเข้าครั้งล่าสุดของสัญญา (ไม่มี = ว่าง ต้องเลือกเอง) · วันที่ = วันนี้ถ้าอยู่ในเดือนที่เลือก ไม่งั้นวันที่ 1
 *   * แก้การเข้าเดิม: โหลดทีม/ผลตรวจ/งานซ่อมของการเข้านั้น — งานซ่อมคง id เดิม
 *       - จุดกล่อง AG = กล่องที่ยังใช้งาน + กล่องที่มีผลตรวจในการเข้านี้อยู่แล้ว (แม้ตอนนี้ถอดแล้ว) เพื่อไม่ให้บันทึกซ้ำ
 *         แล้วผลตรวจถูกลบ (ฐานข้อมูลลบผลตรวจที่ไม่ได้ส่งมา)
 *       - กล่องที่การเข้านี้เป็นคนถอด (`removedStationIds`) = สถานะเลือกได้ (ค่าเริ่มต้น "ถอดแล้ว") เพื่อ "ยกเลิกการถอด"
 *         เปลี่ยนกลับเป็น ติดตามผล/รอถอด ได้ (DECISIONS 2.26 · ฐานข้อมูลย้อนค่าให้ M14) แม้ไม่มีแถวผลตรวจในการเข้านี้
 *       - ผลตรวจ IG/IC → แถว "พบปลวก" (มีชนิดปลวก/เหยื่อ/เคมีผง) และ/หรือ "เปลี่ยนไม้" ตามเลขจุดของการ์ดงาน
 *         ชนิด = coalesce(entered_type, stations.type)
 *       - งานซ่อม IG/IC: by_point = เลขจุด · เลขต่อชนิดเดิม และฝังเพิ่มของการเข้านี้ = แถวล็อก ส่งกลับเหมือนเดิม (`saved`)
 *       - เปลี่ยนไม้ไม่ทราบจุด (ชิ้น) โหลดจาก visits.timber_unknown_ig_pcs/ic_pcs
 *       - "IG / IC ปกติทั้งหมด" (M72) = visits.ig_ic_all_normal === true เท่านั้น · false / null = ยังไม่กด (ไม่เดาจากผลตรวจ)
 *   * เลข F ของ AG: บันทึกแล้ว = ค่าจากฐานข้อมูล · ยังไม่บันทึก = F ถัดไปโดยประมาณ (ระบบนับจริงตอนบันทึก)
 */
import { baitToSelect, eatenToSelect } from "./bait";
import { emptySetup } from "./setup";
import type {
  AgHistory,
  AgPointState,
  AgStatusChoice,
  ContractDetail,
  FindingRow,
  FormState,
  LoadedVisit,
  StationRow,
  TimberRow,
  WorkRow,
} from "./types";
import { isInUse } from "./types";
import { formatStationNumbers } from "@/lib/service/stationNumbers";

let counter = 0;
/** key ของแถวใน React (ไม่ใช่ข้อมูลที่บันทึก) */
export function rowKey(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

export function newId(): string {
  return crypto.randomUUID();
}

export function defaultVisitDate(month: string, today: string): string {
  return today.slice(0, 7) === month ? today : `${month}-01`;
}

/** F ถัดไปโดยประมาณของกล่อง AG = 1 + จำนวนผลตรวจที่ตรวจจริงก่อนวันที่เข้า (ตามกติกา F ของฐานข้อมูล) */
export function nextFollowUp(history: AgHistory | undefined, visitDate: string): number {
  if (!history || !visitDate) return 1;
  return 1 + history.checks.filter((c) => c.visitDate < visitDate).length;
}

function statusChoiceOf(station: StationRow): AgPointState["statusChoice"] {
  if (station.status === "active") return "active";
  if (station.status === "pending_removal") return "pending_removal";
  return "locked";
}

export function agPointFromStation(station: StationRow): AgPointState {
  return {
    stationId: station.id,
    no: station.no,
    statusDb: station.status,
    statusChoice: statusChoiceOf(station),
    label: station.pointLabel,
    labelDb: station.pointLabel,
    skip: false,
    baitSelect: "",
    baitCustom: "",
    eaten: "",
    caste: "",
    savedFollowUpNo: null,
    removedHere: false,
    removedNoCheck: false,
  };
}

/** กล่อง AG เดิมใหม่ในฟอร์ม (ติดตั้งก่อนเข้าระบบ · id สร้างที่หน้าจอ · ยังไม่มีเลขกล่อง ระบบให้ตอนบันทึก) */
export function newPreExistingPoint(stationId: string): AgPointState {
  return {
    stationId,
    preExisting: true,
    no: null,
    statusDb: "active",
    statusChoice: "active",
    label: "",
    labelDb: "",
    skip: false,
    baitSelect: "",
    baitCustom: "",
    eaten: "",
    caste: "",
    savedFollowUpNo: null,
    removedHere: false,
    removedNoCheck: false,
  };
}

function byNo(a: { no: number | null }, b: { no: number | null }): number {
  return (a.no ?? 0) - (b.no ?? 0);
}

export function newVisitForm(
  detail: ContractDetail,
  month: string,
  today: string,
): FormState {
  // Renew ที่ยังไม่ตั้งสถานี: กล่อง AG ของสัญญาเก่าที่จะย้ายมา ต้องกรอกผลในครั้งนี้ด้วย (กันลืมกล่อง D10)
  const ag = [...detail.stations, ...detail.oldStations]
    .filter((s) => s.type === "AG" && isInUse(s.status))
    .map(agPointFromStation)
    .sort(byNo);
  return {
    visitId: newId(),
    isExisting: false,
    teamIds: [...detail.lastTeamIds],
    visitDate: defaultVisitDate(month, today),
    timeIn: "",
    timeOut: "",
    visitType: "routine",
    internalInspection: null,
    internalInspectionReason: "",
    normal: false,
    findings: [],
    timbers: [],
    works: [],
    ag,
    skipAllAg: false,
    setup: emptySetup(),
    timberUnknownIg: "",
    timberUnknownIc: "",
  };
}

export function formFromVisit(detail: ContractDetail, visit: LoadedVisit): FormState {
  const stationById = new Map(detail.stations.map((s) => [s.id, s]));
  const checkByStation = new Map(visit.checks.map((c) => [c.stationId, c]));

  // ---------- IG / IC: เลขจุดตามการ์ดงาน · ชนิด = ที่กรอกครั้งนั้น (entered_type) ไม่มีก็ใช้ชนิดของสถานี ----------
  const findings: FindingRow[] = [];
  const timberPts: Record<"IG" | "IC", number[]> = { IG: [], IC: [] };
  for (const c of visit.checks) {
    const s = stationById.get(c.stationId);
    if (!s || s.type === "AG" || !c.checked) continue;
    const type = c.enteredType ?? s.type;
    // สถานี IG/IC ทุกตัวมีเลขจุด (migration) · ถ้าไม่มี ปล่อยช่องว่างให้ฟอร์มฟ้อง ไม่เดาเลข
    const noText = s.pointNo != null ? String(s.pointNo) : "";
    if (c.termiteGroup || c.baitAddedG !== null || c.powderPoints !== null) {
      const bait = baitToSelect(c.baitAddedG);
      findings.push({
        key: rowKey("f"),
        type,
        noText,
        group: c.termiteGroup ?? "",
        baitSelect: bait.select,
        baitCustom: bait.custom,
        eaten: eatenToSelect(c.baitEatenPct),
        powderText: c.powderPoints === null ? "" : String(c.powderPoints),
      });
    }
    if (c.timberReplaced && s.pointNo != null) timberPts[type].push(s.pointNo);
  }
  findings.sort((a, b) => Number(a.noText) - Number(b.noText) || a.type.localeCompare(b.type));
  // พบปลวกนอกสถานี (visit_offstation_findings) — ต่อท้ายแถวสถานี · เก็บ id ไว้ส่งกลับตอนแก้
  for (const o of visit.offstationFindings ?? []) {
    findings.push({
      key: rowKey("f"),
      type: "IG",
      noText: "",
      group: o.termiteGroup,
      baitSelect: "",
      baitCustom: "",
      eaten: "",
      powderText: o.powderPoints === null ? "" : String(o.powderPoints),
      locationKind: o.locationKind,
      locationSpot: o.locationSpot,
      locationNote: o.locationNote ?? "",
      agWorkId: o.agWorkId,
      dbId: o.id,
    });
  }
  const timbers: TimberRow[] = (["IG", "IC"] as const)
    .filter((t) => timberPts[t].length > 0)
    .map((t): TimberRow => ({ key: rowKey("t"), type: t, noText: formatStationNumbers(timberPts[t]) }));

  // ---------- AG: ที่ยังใช้งาน + ที่มีผลตรวจในการเข้านี้แล้ว ----------
  // กล่อง AG ที่ติดใหม่ในการเข้านี้ (งาน "ฝังใหม่" AG) ไม่ใช่จุดตรวจ — แสดงเป็นกล่องใหม่ (S) แทน
  const installedNos = new Set(
    visit.works.filter((w) => w.kind === "added" && w.stationType === "AG").flatMap((w) => w.stationNos),
  );
  const removedHere = new Set(visit.removedStationIds);
  const ag: AgPointState[] = detail.stations
    .filter(
      (s) =>
        s.type === "AG" &&
        !(s.no !== null && installedNos.has(s.no) && !checkByStation.has(s.id)) &&
        (isInUse(s.status) || checkByStation.has(s.id) || (s.status === "removed" && removedHere.has(s.id))),
    )
    .map((s) => {
      const point = agPointFromStation(s);
      // กล่องเดิมที่การเข้านี้ลงเข้าระบบ → ส่ง pre_existing_ag กลับตอนบันทึก (ไม่ส่ง = ฐานข้อมูลลบกล่องนี้)
      if (s.preExisting === true && s.registeredVisitId === visit.id) point.preExisting = true;
      const c = checkByStation.get(s.id);
      if (s.status === "removed" && removedHere.has(s.id)) {
        point.statusChoice = "removed";
        point.removedHere = true;
        point.removedNoCheck = !c;
      }
      if (c) {
        if (!c.checked) point.skip = true;
        else {
          const bait = baitToSelect(c.baitAddedG);
          point.baitSelect = bait.select;
          point.baitCustom = bait.custom;
          point.eaten = eatenToSelect(c.baitEatenPct);
          point.caste = c.termiteCaste ?? "none";
          point.savedFollowUpNo = c.followUpNo;
        }
      }
      return point;
    })
    .sort(byNo);

  const works: WorkRow[] = visit.works.map((w) => {
    // IG/IC: by_point = เลขจุด (แก้ได้ · ฝังเพิ่ม = จำนวน) · เลขต่อชนิดเดิม = ล็อก ส่ง station_nos เดิมเป๊ะ
    const isPoint = w.stationType !== "AG";
    const byPoint = w.byPoint === true;
    const locked = isPoint && !byPoint;
    // ฝังเพิ่ม IG/IC (by_point) กรอกเป็น "จำนวน" — แก้จำนวน/ชนิดได้ (ฐานข้อมูลลบสถานีเดิมแล้วนับเลขใหม่)
    const noText = isPoint && byPoint && w.kind === "added" ? String(w.stationNos.length) : formatStationNumbers(w.stationNos);
    const row: WorkRow = {
      id: w.id,
      kind: w.kind,
      type: w.stationType,
      noText,
      detail: w.detail,
      saved: { kind: w.kind, type: w.stationType, stationNos: [...w.stationNos], byPoint, noText, locked },
    };
    if (w.kind === "added" && w.stationType === "AG") {
      // ข้อมูลติดตั้งเดิม (เหยื่อที่ใส่ + ป้ายจุด) จากสถานีที่งานนี้สร้าง — ใช้ค่าของเลขแรกเป็นตัวแทนของแถว
      const first = detail.stations.find((s) => s.type === "AG" && s.no === w.stationNos[0] && isInUse(s.status));
      const bait = baitToSelect(first?.installBaitG ?? null);
      row.baitSelect = bait.select;
      row.baitCustom = bait.custom;
      row.label = first?.pointLabel ?? "";
    }
    return row;
  });

  return {
    visitId: visit.id,
    isExisting: true,
    teamIds: [...visit.teamIds],
    visitDate: visit.visitDate,
    timeIn: visit.startTime,
    timeOut: visit.endTime,
    visitType: visit.visitType,
    internalInspection: visit.internalInspection ?? null,
    internalInspectionReason: visit.internalInspectionSkipReason ?? "",
    savedInspection: { value: visit.internalInspection ?? null, reason: visit.internalInspectionSkipReason ?? "" },
    // M72: ปุ่ม "IG / IC ปกติทั้งหมด" ขึ้น "กดแล้ว ✓" เฉพาะค่าที่เก็บเป็น true · false / null (รายเก่า) = ยังไม่กด (ไม่เดา)
    normal: visit.igIcAllNormal === true,
    findings,
    timbers,
    works,
    ag,
    skipAllAg: false,
    setup: emptySetup(),
    timberUnknownIg: countText(visit.timberUnknownIg),
    timberUnknownIc: countText(visit.timberUnknownIc),
  };
}

/** ค่าจำนวนจากฐานข้อมูล → ข้อความในช่อง (0/ไม่มี = ว่าง) */
function countText(n: number | undefined): string {
  return n && n > 0 ? String(n) : "";
}

/** ป้ายสถานะที่ผู้ใช้เลือกบนจุด AG แปลงจากสถานะในฐานข้อมูล (ใช้แสดงชิป) */
export function statusLabel(choice: AgPointState["statusChoice"], db: AgPointState["statusDb"]): string {
  if (choice === "locked") {
    // DECISIONS 2.34: ไม่ใช้คำว่า "กำจัดแล้ว" (ค่า eliminated เก่าในฐานข้อมูลแสดงเป็น "ไม่ใช้งาน")
    return db === "removed" ? "ถอดแล้ว" : "ไม่ใช้งาน";
  }
  const map: Record<AgStatusChoice, string> = {
    active: "ติดตามผล",
    pending_removal: "รอถอด",
    removed: "ถอดแล้ว",
  };
  return map[choice];
}

/** จุด AG ที่ฟอร์มไม่ต้องกรอกผล: ข้ามทั้งหมด / ไม่ได้ตรวจจุดนี้ / ถอดไว้ในการเข้านี้โดยไม่มีผลตรวจและยังเป็น "ถอดแล้ว" */
export function isAgPointOff(p: AgPointState, skipAllAg: boolean): boolean {
  // กล่อง AG เดิมต้องมีผลตรวจรอบนี้เสมอ (SV004) — ไม่ข้ามได้
  if (p.preExisting) return false;
  return skipAllAg || p.skip || (p.removedNoCheck && p.statusChoice === "removed");
}
