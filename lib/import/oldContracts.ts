/**
 * นำเข้า "สัญญาเก่าที่หาย 66 สัญญา" จากไฟล์เปิดงาน 2568 + วางแผนผูก Renew (เจ้าของสั่ง "ทำแบบ ก" 1 ธ.ค. 2569)
 * ส่วน pure (ไม่แตะ DB / ไฟล์) · ชั้น DB: oldContractsDb.ts · CLI: scripts/import-old-contracts.ts
 * พื้นหลัง: docs/ตรวจสัญญาเก่าหาย-66-1ธค69.md (64 สัญญา 1 ปีเริ่ม ต.ค. 68 ไม่อยู่ในทะเบียน OCT.26 + 2 สัญญา R2)
 *
 * Logic summary:
 *   1. อ่านแถว (readOldRows): ทุกชีตของไฟล์เปิดงาน 2568 ที่หัวแถว 1 มี "เลขที่สัญญา" · หาคอลัมน์ด้วยป้าย (ชีตก่อน ก.ค. ไม่มี "เบิกด่วน")
 *      ระยะ/มูลค่ากิน 2 คอลัมน์ (เริ่ม/สิ้นสุด · 1 ปี/3 ปี) · เลขสัญญาต้องเจอ "ครั้งเดียว" ทั้งไฟล์ ไม่งั้นหยุด
 *      แปลงค่าแบบไม่เดา: New/Renew ต้องติ๊กช่องเดียว · มูลค่าช่องเดียว (1 ปี = 12 · 3 ปี = 36) · วันเริ่มต้องอ่านได้
 *      วันสิ้นสุดอ่านไม่ได้ = สูตร (กฎ 5) · ทีม normalizeTeams (ทีมหัวหน้างาน/ไม่รู้จัก = ว่าง) · ประเภท normalizeCustomerType
 *      (+ TYPE_PROPOSALS) · ผู้ขาย: ไฟล์ 2568 ไม่มีคอลัมน์ผู้ขาย → ว่าง (sellerLookup "noSellerColumn")
 *   2. จับคู่ลูกค้า (planOldImport) กับภาพในระบบ (OldSystem จาก DB · service_role อ่าน) — ไม่เดา:
 *      - --pair CT25=CT26 (HQ ระบุ) → ใช้ลูกค้าของ CT26 + ผูก CT26 (ยังตรวจกฎทุกข้อ) · --pair CT25=new → ลูกค้าใหม่ ไม่ผูก
 *        · --pair CT25=nolink → ลูกค้าชื่อตรงรายเดียว (ไม่มี = ใหม่) ไม่ผูก
 *      - มีสัญญาต่อในไฟล์ (renewalsInFile): ใช้ได้เมื่อ สัญญาต่อที่อยู่ในระบบเป็นลูกค้า "รายเดียว" ในสาขาเดียวกัน
 *        และชื่อ (name_key) ของลูกค้านั้นตรงชื่อในไฟล์เป๊ะ และไม่มีลูกค้าอื่นในสาขาชื่อตรง → ไม่งั้น = คู่ไม่ชัด
 *      - ไม่มีสัญญาต่อในไฟล์: ลูกค้าในสาขาชื่อตรงเป๊ะ 1 ราย = ใช้รายนั้น · 0 = ลูกค้าใหม่ · มากกว่า 1 = คู่ไม่ชัด
 *        ลูกค้าชื่อตรงมีสัญญาที่ผ่านช่วง 2 เดือน (อาจเป็นสัญญาต่อที่ไม่อยู่ในไฟล์) = คู่ไม่ชัด (ไม่ผูกเอง · เสนอเลขให้ HQ)
 *      - คู่ไม่ชัดแนบ suggest (สัญญาต่อที่เสนอ) + looseName (ชื่อตรงแบบหลวม) เป็นหลักฐานให้ HQ — ไม่ใช้ตัดสินเอง
 *      - NEVER_LINK (HQ ยืนยันคนละลูกค้า): ห้ามเป็นสัญญาต่อ/ห้ามใช้ลูกค้าของสัญญานั้น · --pair ไปหาก็หยุด
 *      - คู่ไม่ชัด = ห้าม apply (เหมือนแถวไม่ผ่าน) จนกว่า HQ จะ --pair หรือ --skip
 *   3. สัญญาต่อที่จะผูก (ต่อสัญญาเก่า 1 ตัว): สัญญาจาก pair / ในไฟล์ / หรือ (ไม่มีในไฟล์) สัญญาบนลูกค้าเดียวกันที่เริ่มหลัง
 *      สัญญาเก่าและผ่านช่วง 2 เดือน (renewalGapOk = AG010) · 0 ตัว = ไม่ต่อ · มากกว่า 1 = คู่ไม่ชัด
 *      ผูกได้เมื่อ: sale_type = renew (AG011) · ยังไม่ผูก (AG014) · ไม่ยกเลิก/ไม่ปิด · ผ่านช่วง 2 เดือน (AG010)
 *      ไม่ผ่าน = ไม่ผูก + เหตุผล (ไม่แก้ประเภทให้เอง) · สัญญาต่อตัวเดียวถูกอ้างจากสัญญาเก่า 2 ตัว = คู่ไม่ชัดทั้งคู่
 *   4. สถานะสัญญาเก่า: วันสิ้นสุดจริง ≥ วันนี้ = active · หมดแล้ว + มีสัญญาต่อ = statusRenewed · หมดแล้วไม่ต่อ = statusUnrenewed
 *      (ค่าเริ่มต้นทั้งคู่ = expired_pending_collection ตาม importStatusOf ของการนำเข้าทะเบียน · เปลี่ยนด้วย flag · HQ ยืนยัน)
 *      closed → closed_at = วันสิ้นสุด (เที่ยงเวลาไทย) · stations_initialized_at ว่าง (ไม่มีสถานี → ไม่เกิดตกบริการ F)
 *   5. กันซ้ำ: เลขสัญญาเก่าที่มีในระบบแล้ว = ข้าม (รันซ้ำ = 0)
 *
 * PDPA: ชื่อลูกค้าอยู่ในหน่วยความจำเท่านั้น — สรุป/รายงานมีแค่ เลขสัญญา · สาขา · จำนวน · ยอด · เหตุผล
 */
import { annualValueForTerm, defaultEndDateForTerm, renewalGapOk, serviceMonthsForTerm, tierOf, type TierRule } from "@/lib/rules";
import { monthOf } from "@/lib/rules/date";

import { normalizeCustomerType } from "./customerTypes";
import { normalizeContractNo, normalizeTeams } from "./fields";
import { parseJobDate, parseJobTime } from "./jobOpeningServiceDates";
import { centralBranchOptions } from "./jobOpeningImport";
import { resolveBranch } from "@/components/customers-new/branchMatch";
import { customerNameKey } from "./registryImportPlan";
import type { CellValue } from "./registrySheet";

// ---------------------------------------------------------------------
// ค่าคงที่ (เลขสัญญาไม่ใช่ข้อมูลส่วนบุคคล)
// ---------------------------------------------------------------------

export const OLD_IMPORT_BATCH = "old-2568-missing66";
const OLD_BATCH_RE = /^old-[A-Za-z0-9._-]{1,60}$/;
export const OLD_SOURCE_FILE = "รายชื่อลูกค้าเปิดงาน ปี2568.xlsx";
/** เหตุผลของสัญญาเก่าที่เป็น Renew (สัญญาก่อนหน้าปี 2567 ไม่อยู่ในระบบ · CHECK contracts_renew_unlinked_reason_check) */
export const OLD_UNLINKED_REASON = "ไม่พบสัญญาเดิมในระบบ";
/** HQ ยืนยัน 1 ธ.ค. 2569: คนละลูกค้า ห้ามผูก/ห้ามใช้ลูกค้าของสัญญานี้ */
export const NEVER_LINK: readonly string[] = ["CT26-0028381"];
/** สัญญา 3 ปีที่อาจขาด — รายงานอย่างเดียว ไม่นำเข้า */
export const REPORT_ONLY_3Y: readonly string[] = ["CT25-0017846", "CT25-0023594", "CT25-0029117"];
/** ประเภทนอกตารางแปลง → ค่าเสนอ (รายงานไว้ให้ HQ ดู) */
export const TYPE_PROPOSALS: Readonly<Record<string, string>> = { ทาวน์เฮ้าส์: "ทาวน์โฮม / ตึกแถว" };

export interface Old66Entry {
  contractNo: string;
  branch: string;
  /** สัญญาต่อที่จับได้จากไฟล์ (ชื่อ+สาขา · docs/ตรวจสัญญาเก่าหาย-66) */
  renewalsInFile: readonly string[];
}

const e = (contractNo: string, branch: string, renewals = ""): Old66Entry => ({
  contractNo,
  branch,
  renewalsInFile: renewals ? renewals.split(";") : [],
});

/** 66 เลข (ตรงกับ fixtures/ตรวจสัญญาเก่าหาย-66-1ธค69.xlsx และ check-missing66.sql) */
export const OLD66: readonly Old66Entry[] = [
  e("CT25-0019573", "พุทธมณฑล", "CT26-0025879"),
  e("CT25-0019576", "พุทธมณฑล"),
  e("CT25-0019580", "พุทธมณฑล", "CT26-0025490"),
  e("CT25-0020449", "พัฒนาการ", "CT26-0023226"),
  e("CT25-0020580", "ปากช่อง"),
  e("CT25-0021361", "พระราม 2"),
  e("CT25-0021362", "พระราม 2"),
  e("CT25-0021363", "พระราม 2"),
  e("CT25-0021390", "สุขุมวิท", "CT26-0020501"),
  e("CT25-0021534", "ประชาชื่น", "CT26-0024131;CT26-0024149"),
  e("CT25-0021763", "ประชาชื่น", "CT26-0024131;CT26-0024149"),
  e("CT25-0021764", "ประชาชื่น", "CT26-0024131;CT26-0024149"),
  e("CT25-0021973", "รามอินทรา", "CT26-0024123;CT26-0022248;CT26-0022244"),
  e("CT25-0021975", "รามอินทรา", "CT26-0022249"),
  e("CT25-0021976", "รามอินทรา", "CT26-0022251"),
  e("CT25-0022001", "รามอินทรา", "CT26-0022246"),
  e("CT25-0022002", "รามอินทรา", "CT26-0024123;CT26-0022248;CT26-0022244"),
  e("CT25-0022065", "พัฒนาการ", "CT26-0023483"),
  e("CT25-0022075", "พัฒนาการ", "CT26-0023489"),
  e("CT25-0022088", "พัฒนาการ"),
  e("CT25-0022332", "ลาดพร้าว", "CT26-0024878"),
  e("CT25-0022807", "สมุทรปราการ", "CT26-0023439"),
  e("CT25-0023981", "ลาดพร้าว", "CT26-0024950;CT26-0024951"),
  e("CT25-0023984", "ลาดพร้าว", "CT26-0024953"),
  e("CT25-0023985", "ลาดพร้าว", "CT26-0024956"),
  e("CT25-0025041", "รามอินทรา"),
  e("CT25-0025122", "ปราจีนบุรี", "CT26-0029621"),
  e("CT25-0025304", "สมุทรปราการ", "CT26-0023468"),
  e("CT25-0025847", "ปราจีนบุรี", "CT26-0028356"),
  e("CT25-0025869", "ปราจีนบุรี"),
  e("CT25-0026167", "ปากน้ำ"),
  e("CT25-0026605", "พุทธมณฑล", "CT26-0026373;CT26-0026372"),
  e("CT25-0026606", "พุทธมณฑล", "CT26-0026373;CT26-0026372"),
  e("CT25-0026609", "พุทธมณฑล"),
  e("CT25-0026751", "พัฒนาการ"),
  e("CT25-0026810", "พุทธมณฑล", "CT26-0027323"),
  e("CT25-0026893", "นนทบุรี"),
  e("CT25-0026920", "พัฒนาการ", "CT26-0021796"),
  e("CT25-0026973", "สระบุรี", "CT26-0020934"),
  e("CT25-0026988", "รามอินทรา"),
  e("CT25-0027160", "ปากช่อง"),
  e("CT25-0027229", "สระบุรี", "CT26-0025889"),
  e("CT25-0027232", "สมุทรปราการ", "CT26-0021813"),
  e("CT25-0027479", "พัฒนาการ", "CT26-0021806"),
  e("CT25-0027495", "พัทยา", "CT26-0024578"),
  e("CT25-0027556", "นนทบุรี"),
  e("CT25-0027602", "ปราจีนบุรี"),
  e("CT25-0027676", "พุทธมณฑล"),
  e("CT25-0027731", "รามอินทรา"),
  e("CT25-0027752", "นนทบุรี"),
  e("CT25-0027771", "พัฒนาการ", "CT26-0023595"),
  e("CT25-0027794", "ปากช่อง"),
  e("CT25-0027812", "สุวินทวงศ์"),
  e("CT25-0027816", "สุวินทวงศ์"),
  e("CT25-0027829", "ชลบุรี"),
  e("CT25-0027830", "ปราจีนบุรี"),
  e("CT25-0027833", "สมุทรปราการ"),
  e("CT25-0027867", "สุขุมวิท", "CT26-0025451"),
  e("CT25-0027897", "นนทบุรี"),
  e("CT25-0027903", "สุขุมวิท", "CT26-0020526"),
  e("CT25-0027926", "ปทุมธานี"),
  e("CT25-0028074", "นครปฐม", "CT26-0025126"),
  e("CT25-0028141", "พระราม 2"),
  e("CT25-0028249", "ประชาชื่น", "CT26-0023450"),
  e("CT25-0028511", "พัทยา", "CT26-0028956"),
  e("CT25-0030135", "สุขุมวิท"),
];

/** --batch: old-<…> เท่านั้น (ผ่าน CHECK contracts_import_batch_format ด้วย) */
export function assertOldBatch(batch: string | undefined): string {
  if (batch === undefined || !OLD_BATCH_RE.test(batch)) {
    throw new Error(`หยุด: --batch ต้องขึ้นต้นด้วย old- (A–Z a–z 0–9 . _ - · ไม่เกิน 64 ตัว) เช่น ${OLD_IMPORT_BATCH}`);
  }
  return batch;
}

// ---------------------------------------------------------------------
// อ่านแถวจากไฟล์เปิดงาน 2568
// ---------------------------------------------------------------------

export interface OldRow {
  contractNo: string;
  sheet: string;
  excelRow: number;
  branch: string;
  /** อยู่ในหน่วยความจำเท่านั้น */
  customerName: string;
  nameKey: string;
  saleType: "new" | "renew";
  isUrgent: boolean;
  startDate: string;
  endDate: string;
  /** วันสิ้นสุดคิดจากสูตร (ช่องในไฟล์อ่านไม่ได้) */
  endFromFormula: boolean;
  termMonths: number;
  valueTotal: number;
  mailReceivedDate: string | null;
  firstServiceDate: string | null;
  firstServiceTime: string | null;
  teamCodes: string[];
  /** ป้ายใน master (null = ว่าง) */
  customerTypeLabel: string | null;
  note: string | null;
  /** สิ่งที่แปลง/เว้น (ไม่มีชื่อลูกค้า) */
  fixes: string[];
}

export interface OldSheet {
  name: string;
  rows: readonly (readonly CellValue[])[];
}

const txt = (v: CellValue | undefined): string => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());
const CONTRACT_YEARS = { minYear: 2020, maxYear: 2032 };
const TIME_SLOT_RE = /^(0[89]|1[0-7]):(00|30)$/;

function money(v: CellValue | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(txt(v).replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const ticked = (v: CellValue | undefined): boolean => v === true || /^(true|\/|✓|✔|x|1)$/i.test(txt(v));

/**
 * แถวของเลขที่ต้องการจากทุกชีต (ดู Logic summary ข้อ 1) · ปัญหาใดๆ = throw (ไม่เดา)
 * คืนตามลำดับ wantNos
 */
export function readOldRows(sheets: readonly OldSheet[], wantNos: readonly string[]): OldRow[] {
  const want = new Set(wantNos);
  const found = new Map<string, OldRow[]>();
  const problems: string[] = [];
  const branches = centralBranchOptions();
  for (const s of sheets) {
    const h = (s.rows[0] ?? []).map((c) => txt(c));
    const cNo = h.indexOf("เลขที่สัญญา");
    if (cNo < 0) continue;
    const at = (n: string) => h.indexOf(n);
    const c = {
      name: at("รายชื่อ"),
      urgent: at("เบิกด่วน"),
      nw: at("New"),
      rn: at("Renew"),
      branch: at("สาขา"),
      mail: at("วันที่รับ Mail"),
      svc: at("วันที่บริการ"),
      time: at("เวลาบริการ"),
      team: h.findIndex((x) => x.startsWith("ทีมที่เข้า")),
      type: at("ประเภท"),
      term: at("ระยะสัญญา"),
      val: at("มูลค่า"),
      note: at("หมายเหตุ"),
    };
    const sub = (s.rows[1] ?? []).map((x) => txt(x));
    const missing = Object.entries(c).filter(([k, i]) => i < 0 && k !== "urgent").map(([k]) => k);
    if (missing.length || sub[c.term] !== "เริ่ม" || sub[c.term + 1] !== "สิ้นสุด" || sub[c.val] !== "1 ปี" || sub[c.val + 1] !== "3 ปี") {
      if (s.rows.some((r) => want.has(normalizeContractNo(txt(r?.[cNo])).value))) {
        problems.push(`ชีต ${s.name}: หัวตารางไม่ครบ (${missing.join(", ") || "เริ่ม/สิ้นสุด/1 ปี/3 ปี"})`);
      }
      continue;
    }
    for (let r = 2; r < s.rows.length; r++) {
      const row = s.rows[r];
      if (!row) continue;
      const no = normalizeContractNo(txt(row[cNo])).value;
      if (!want.has(no)) continue;
      const where = `${no} (ชีต ${s.name} แถว ${r + 1})`;
      const fixes: string[] = [];
      const bad: string[] = [];
      const br = resolveBranch(txt(row[c.branch]), branches);
      if (!br) bad.push("สาขาไม่รู้จัก");
      const name = txt(row[c.name]);
      if (!name) bad.push("ชื่อลูกค้าว่าง");
      const isNew = ticked(row[c.nw]);
      const isRenew = ticked(row[c.rn]);
      if (isNew === isRenew) bad.push("New/Renew ต้องติ๊กช่องเดียว");
      const start = parseJobDate(row[c.term], CONTRACT_YEARS);
      if (!start.iso) bad.push("วันเริ่มอ่านไม่ได้");
      const v1 = money(row[c.val]);
      const v3 = money(row[c.val + 1]);
      if ((v1 === null) === (v3 === null)) bad.push("มูลค่าต้องมีช่องเดียว (1 ปี หรือ 3 ปี)");
      const termMonths = v3 !== null ? 36 : 12;
      let endDate = parseJobDate(row[c.term + 1], CONTRACT_YEARS).iso;
      let endFromFormula = false;
      if (!endDate && start.iso) {
        endDate = defaultEndDateForTerm(start.iso, termMonths);
        endFromFormula = true;
        fixes.push("วันสิ้นสุดอ่านไม่ได้ → สูตร");
      }
      const mail = parseJobDate(row[c.mail]);
      if (mail.problem) fixes.push("วันที่รับ Mail อ่านไม่ได้ → ว่าง");
      const svc = parseJobDate(row[c.svc]);
      if (svc.problem) fixes.push("วันที่บริการอ่านไม่ได้ → ว่าง");
      const tm = parseJobTime(row[c.time]);
      let time = tm.value;
      if (time && !svc.iso) {
        time = null;
        fixes.push("เวลาบริการไม่มีวันที่บริการ → ว่าง");
      } else if (time && !TIME_SLOT_RE.test(time)) {
        time = null;
        fixes.push("เวลาบริการไม่อยู่ในช่องเลือก 08:00–17:30 → ว่าง");
      } else if (tm.problem) fixes.push("เวลาบริการอ่านไม่ได้ → ว่าง");
      const teams = normalizeTeams(txt(row[c.team]));
      for (const w of teams.warnings) fixes.push(`ทีม: ${w}`);
      const rawType = txt(row[c.type]);
      let typeLabel: string | null = null;
      if (rawType) {
        const t = normalizeCustomerType(rawType);
        if (t.value) typeLabel = t.value;
        else if (TYPE_PROPOSALS[rawType]) {
          typeLabel = TYPE_PROPOSALS[rawType]!;
          fixes.push(`ประเภท "${rawType}" → ${typeLabel} (ค่าเสนอ)`);
        } else fixes.push(`ประเภท "${rawType}" ไม่รู้จัก → ว่าง`);
      }
      if (bad.length) {
        problems.push(`${where}: ${bad.join(" · ")}`);
        continue;
      }
      const list = found.get(no) ?? [];
      list.push({
        contractNo: no,
        sheet: s.name,
        excelRow: r + 1,
        branch: br!.name,
        customerName: name,
        nameKey: customerNameKey(name),
        saleType: isRenew ? "renew" : "new",
        isUrgent: c.urgent >= 0 && ticked(row[c.urgent]),
        startDate: start.iso!,
        endDate: endDate!,
        endFromFormula,
        termMonths,
        valueTotal: (v1 ?? v3)!,
        mailReceivedDate: mail.iso,
        firstServiceDate: svc.iso,
        firstServiceTime: time,
        teamCodes: teams.teams,
        customerTypeLabel: typeLabel,
        note: txt(row[c.note]) || null,
        fixes,
      });
      found.set(no, list);
    }
  }
  for (const no of wantNos) {
    const n = found.get(no)?.length ?? 0;
    if (n !== 1 && !problems.some((p) => p.startsWith(no))) problems.push(`${no}: เจอ ${n} แถวในไฟล์ (ต้อง 1)`);
  }
  if (problems.length) throw new Error(`ไฟล์เปิดงาน 2568: ${problems.join(" · ")} — หยุด`);
  return wantNos.map((no) => found.get(no)![0]!);
}

// ---------------------------------------------------------------------
// ภาพในระบบ + แผน
// ---------------------------------------------------------------------

export type ContractStatus = "active" | "expired_pending_collection" | "closed" | "cancelled" | "paused";
export const OLD_STATUS_CHOICES = ["expired_pending_collection", "closed"] as const;
export type OldEndedStatus = (typeof OLD_STATUS_CHOICES)[number];

export interface SysContract {
  id: string;
  contractNo: string;
  customerId: string;
  branch: string;
  startDate: string;
  endDate: string | null;
  termMonths: number;
  saleType: string | null;
  renewedFromId: string | null;
  status: string;
  cancelledAt: string | null;
  importBatch: string | null;
  renewUnlinkedReason: string | null;
}

export interface SysCustomer {
  id: string;
  branch: string;
  nameKey: string;
}

export interface OldSystem {
  contracts: readonly SysContract[];
  /** ลูกค้าของสาขาเป้าหมาย (ครบทุกรายของสาขาเหล่านั้น) */
  customers: readonly SysCustomer[];
}

export interface OldPlanOptions {
  /** CT25 → CT26 หรือ "new" */
  pairs?: ReadonlyMap<string, string>;
  skip?: ReadonlySet<string>;
  statusRenewed?: OldEndedStatus;
  statusUnrenewed?: OldEndedStatus;
  /** 'YYYY-MM-DD' เวลาไทย */
  today: string;
}

export type LinkState =
  | { kind: "link"; renewalNo: string; renewalId: string }
  | { kind: "notLinkable"; renewalNo: string; reason: string }
  | { kind: "none" };

export interface PlannedOld {
  row: OldRow;
  /** reuse = ใช้ลูกค้าในระบบ · new = สร้างใหม่ */
  customer: { kind: "reuse"; id: string; via: string } | { kind: "new" };
  link: LinkState;
  status: "active" | OldEndedStatus;
  renewUnlinkedReason: string | null;
}

export interface AmbiguousOld {
  contractNo: string;
  branch: string;
  reason: string;
  /** สัญญาต่อที่เสนอให้ HQ ใช้ใน --pair (มีตัวเดียว) */
  suggest?: string;
  /** ชื่อตรงแบบหลวม (ตัดคำนำหน้า/วงเล็บ/จำกัด/ช่องว่าง) — หลักฐานประกอบ ไม่ใช้ตัดสินเอง */
  looseName?: boolean;
}

/** ชื่อแบบหลวม (ใช้รายงานเท่านั้น) — รับ name_key */
export function looseNameKey(nameKey: string): string {
  return nameKey
    .replace(/\(.*?\)/g, "")
    .replace(/^(บริษัท|บจก\.?|บ\.|หจก\.?|คุณ|นางสาว|นาย|นาง|น\.ส\.|ร้าน|โรงเรียน|หมู่บ้าน|คอนโด|นิติบุคคลอาคารชุด|นิติบุคคลหมู่บ้านจัดสรร|นิติบุคคล)\s*/, "")
    .replace(/(จำกัด(\s*มหาชน)?|จก\.?|สำนักงานใหญ่|สาขาที่\s*[0-9]+)/g, "")
    .replace(/\s+/g, "");
}

export interface OldImportPlan {
  ready: PlannedOld[];
  /** คู่ไม่ชัด — ห้าม apply */
  ambiguous: AmbiguousOld[];
  /** มีในระบบแล้ว (รันซ้ำ) */
  skippedExisting: string[];
  /** HQ สั่งข้าม */
  skipped: string[];
}

/** วันสิ้นสุดจริง (ตรง contract_effective_end_date) */
const effEnd = (c: { startDate: string; endDate: string | null; termMonths: number }) => c.endDate ?? defaultEndDateForTerm(c.startDate, c.termMonths);

/** ตรวจ flag --pair (เลขผิดรูป/ซ้ำ/ไม่อยู่ใน 66/ชี้ NEVER_LINK = หยุด) */
export function parsePairs(text: string | undefined, oldNos: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (text ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(CT\d{2}-\d{4,7})=(CT\d{2}-\d{4,7}|new|nolink)$/.exec(part);
    if (!m) throw new Error(`--pair "${part}" ผิดรูป (CT25-…=CT26-… · =new · =nolink) — หยุด`);
    const [, oldNo, target] = m as unknown as [string, string, string];
    if (!oldNos.has(oldNo)) throw new Error(`--pair: ${oldNo} ไม่อยู่ในชุดสัญญาเก่า — หยุด`);
    if (out.has(oldNo)) throw new Error(`--pair: ${oldNo} ซ้ำ — หยุด`);
    if (NEVER_LINK.includes(target)) throw new Error(`--pair: ${target} อยู่ในรายการห้ามผูก (HQ ยืนยันคนละลูกค้า) — หยุด`);
    out.set(oldNo, target);
  }
  return out;
}

export function parseNoList(text: string | undefined, oldNos: ReadonlySet<string>, label: string): Set<string> {
  const out = new Set<string>();
  for (const no of (text ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    if (!oldNos.has(no)) throw new Error(`${label}: ${no} ไม่อยู่ในชุดสัญญาเก่า — หยุด`);
    out.add(no);
  }
  return out;
}

export function parseStatus(v: string | undefined, label: string): OldEndedStatus {
  const s = v ?? "expired_pending_collection";
  if (!(OLD_STATUS_CHOICES as readonly string[]).includes(s)) throw new Error(`${label} ต้องเป็น ${OLD_STATUS_CHOICES.join(" / ")} — หยุด`);
  return s as OldEndedStatus;
}

function judgeLink(old: OldRow, r: SysContract): LinkState {
  const why: string[] = [];
  if (r.saleType !== "renew") why.push(`ประเภทขายของสัญญาต่อ = ${r.saleType ?? "ว่าง"} ไม่ใช่ Renew (AG011)`);
  if (r.renewedFromId) why.push("สัญญาต่อผูกสัญญาเก่าอื่นอยู่แล้ว (AG014)");
  if (r.status === "cancelled" || r.cancelledAt) why.push("สัญญาต่อถูกยกเลิก");
  if (r.status === "closed") why.push("สัญญาต่อปิดแล้ว");
  if (!renewalGapOk({ startDate: old.startDate, endDate: old.endDate, termMonths: old.termMonths }, r.startDate)) why.push("เริ่มเกินช่วง 2 เดือนหลังสัญญาเก่าจบ / ก่อนสัญญาเก่าเริ่ม (AG010)");
  return why.length ? { kind: "notLinkable", renewalNo: r.contractNo, reason: why.join(" · ") } : { kind: "link", renewalNo: r.contractNo, renewalId: r.id };
}

/** ภาพในระบบ "ก่อน" batch นี้ (ใช้ตอน --verify-only / --link หลังนำเข้า): ตัดสัญญาของ batch · ลูกค้าที่มีแต่สัญญาของ batch · ล้างลิงก์ที่ชี้เข้า batch */
export function systemWithoutBatch(sys: OldSystem, batch: string): OldSystem {
  const mine = new Set(sys.contracts.filter((c) => c.importBatch === batch).map((c) => c.id));
  const keep = sys.contracts.filter((c) => !mine.has(c.id)).map((c) => (c.renewedFromId && mine.has(c.renewedFromId) ? { ...c, renewedFromId: null } : c));
  const custWithOther = new Set(keep.map((c) => c.customerId));
  const custOfMine = new Set(sys.contracts.filter((c) => mine.has(c.id)).map((c) => c.customerId));
  return { contracts: keep, customers: sys.customers.filter((c) => !custOfMine.has(c.id) || custWithOther.has(c.id)) };
}

/** วางแผน (ดู Logic summary ข้อ 2–5) */
export function planOldImport(rows: readonly OldRow[], sys: OldSystem, opts: OldPlanOptions): OldImportPlan {
  const pairs = opts.pairs ?? new Map<string, string>();
  const skip = opts.skip ?? new Set<string>();
  const byNo = new Map(sys.contracts.map((c) => [c.contractNo, c]));
  const byCustomer = new Map<string, SysContract[]>();
  for (const c of sys.contracts) byCustomer.set(c.customerId, [...(byCustomer.get(c.customerId) ?? []), c]);
  const banned = new Set(NEVER_LINK.map((n) => byNo.get(n)?.customerId).filter((x): x is string => !!x));
  const entry = new Map(OLD66.map((o) => [o.contractNo, o]));

  const plan: OldImportPlan = { ready: [], ambiguous: [], skippedExisting: [], skipped: [] };
  const pending: PlannedOld[] = [];
  const amb = (row: OldRow, reason: string, extra: Partial<AmbiguousOld> = {}) => plan.ambiguous.push({ contractNo: row.contractNo, branch: row.branch, reason, ...extra });
  const custKey = new Map(sys.customers.map((c) => [c.id, c.nameKey]));
  const loose = (row: OldRow, customerId: string) => {
    const k = custKey.get(customerId);
    return k === undefined ? undefined : looseNameKey(k) === looseNameKey(row.nameKey);
  };
  const gapOk = (row: OldRow, c: SysContract) => renewalGapOk({ startDate: row.startDate, endDate: row.endDate, termMonths: row.termMonths }, c.startDate);

  for (const row of rows) {
    if (byNo.has(row.contractNo)) {
      plan.skippedExisting.push(row.contractNo);
      continue;
    }
    if (skip.has(row.contractNo)) {
      plan.skipped.push(row.contractNo);
      continue;
    }
    const nameMatches = sys.customers.filter((c) => c.branch === row.branch && c.nameKey === row.nameKey && !banned.has(c.id));
    let customer: PlannedOld["customer"];
    let candidates: SysContract[];
    const pair = pairs.get(row.contractNo);
    if (pair === "new") {
      customer = { kind: "new" };
      candidates = [];
    } else if (pair === "nolink") {
      // HQ: ใช้ลูกค้าชื่อตรง (ถ้ามีรายเดียว) แต่ไม่ผูกสัญญาต่อ
      if (nameMatches.length > 1) {
        amb(row, `nolink: ชื่อตรงลูกค้าในสาขา ${nameMatches.length} ราย — ระบุ --pair`);
        continue;
      }
      customer = nameMatches.length === 1 ? { kind: "reuse", id: nameMatches[0]!.id, via: "ชื่อ+สาขาตรงลูกค้าเดียว (nolink)" } : { kind: "new" };
      candidates = [];
    } else if (pair) {
      const t = byNo.get(pair);
      if (!t) {
        amb(row, `--pair ${pair} ไม่อยู่ในระบบ`);
        continue;
      }
      if (t.branch !== row.branch) {
        amb(row, `--pair ${pair} อยู่สาขา ${t.branch}`);
        continue;
      }
      customer = { kind: "reuse", id: t.customerId, via: `pair ${pair}` };
      candidates = [t];
    } else {
      const hints = (entry.get(row.contractNo)?.renewalsInFile ?? []).filter((n) => !NEVER_LINK.includes(n));
      const hinted = hints.map((n) => byNo.get(n)).filter((c): c is SysContract => !!c);
      if (hints.length) {
        const custs = new Set(hinted.map((c) => c.customerId));
        if (hinted.length === 0) {
          amb(row, `สัญญาต่อในไฟล์ (${hints.join("/")}) ไม่อยู่ในระบบ`);
          continue;
        }
        if (custs.size !== 1 || hinted.some((c) => c.branch !== row.branch)) {
          amb(row, `สัญญาต่อในไฟล์ ${hints.join("/")} เป็นลูกค้าหลายราย/ต่างสาขา — ระบุ --pair`);
          continue;
        }
        const cid = [...custs][0]!;
        if (nameMatches.length !== 1 || nameMatches[0]!.id !== cid) {
          amb(
            row,
            nameMatches.length === 0
              ? `ชื่อลูกค้าของ ${hinted.map((c) => c.contractNo).join("/")} ไม่ตรงชื่อในไฟล์ — ระบุ --pair`
              : `ชื่อตรงลูกค้าอื่นในสาขา ${nameMatches.length} ราย ไม่ตรงลูกค้าของสัญญาต่อ — ระบุ --pair`,
            hinted.length === 1 ? { suggest: hinted[0]!.contractNo, looseName: loose(row, cid) } : {},
          );
          continue;
        }
        customer = { kind: "reuse", id: cid, via: `สัญญาต่อในไฟล์ ${hinted.map((c) => c.contractNo).join("/")}` };
        candidates = hinted;
      } else if (nameMatches.length > 1) {
        amb(row, `ชื่อตรงลูกค้าในสาขา ${nameMatches.length} ราย — ระบุ --pair`);
        continue;
      } else if (nameMatches.length === 1) {
        const cid = nameMatches[0]!.id;
        // สัญญาบนลูกค้านี้ที่อาจเป็นสัญญาต่อแต่ไม่อยู่ในไฟล์ → ไม่ผูกเอง (HQ --pair เลขนั้น หรือ =nolink)
        const maybe = (byCustomer.get(cid) ?? []).filter((c) => !NEVER_LINK.includes(c.contractNo) && gapOk(row, c));
        if (maybe.length) {
          amb(row, `ลูกค้าชื่อตรงมีสัญญาที่อาจเป็นสัญญาต่อ ${maybe.map((c) => c.contractNo).join("/")} (ไม่อยู่ในไฟล์) — ระบุ --pair เลขนั้น หรือ =nolink`, maybe.length === 1 ? { suggest: maybe[0]!.contractNo } : {});
          continue;
        }
        customer = { kind: "reuse", id: cid, via: "ชื่อ+สาขาตรงลูกค้าเดียว" };
        candidates = [];
      } else {
        customer = { kind: "new" };
        candidates = [];
      }
    }
    if (candidates.length > 1) {
      amb(row, `สัญญาต่อที่เป็นไปได้ ${candidates.length} ตัว (${candidates.map((c) => c.contractNo).join("/")}) — ระบุ --pair`);
      continue;
    }
    const link: LinkState = candidates.length === 1 ? judgeLink(row, candidates[0]!) : { kind: "none" };
    const ended = effEnd(row) < opts.today;
    const renewed = link.kind !== "none";
    pending.push({
      row,
      customer,
      link,
      status: !ended ? "active" : renewed ? (opts.statusRenewed ?? "expired_pending_collection") : (opts.statusUnrenewed ?? "expired_pending_collection"),
      renewUnlinkedReason: row.saleType === "renew" ? OLD_UNLINKED_REASON : null,
    });
  }

  // สัญญาต่อตัวเดียวถูกอ้างจากสัญญาเก่าหลายตัว = คู่ไม่ชัดทั้งหมด
  const useCount = new Map<string, number>();
  for (const p of pending) if (p.link.kind !== "none") useCount.set(p.link.renewalNo, (useCount.get(p.link.renewalNo) ?? 0) + 1);
  for (const p of pending) {
    if (p.link.kind !== "none" && (useCount.get(p.link.renewalNo) ?? 0) > 1) amb(p.row, `สัญญาต่อ ${p.link.renewalNo} ถูกอ้างจากสัญญาเก่าหลายตัว — ระบุ --pair`);
    else plan.ready.push(p);
  }
  return plan;
}

// ---------------------------------------------------------------------
// สรุป (ไม่มีชื่อลูกค้า)
// ---------------------------------------------------------------------

export interface OldPlanSummary {
  rows: number;
  ready: number;
  value: number;
  reuseCustomer: number;
  newCustomer: number;
  link: number;
  notLinkable: number;
  noRenewal: number;
  ambiguous: number;
  skippedExisting: number;
  skipped: number;
  status: Record<string, number>;
  /** เลขเก่า → ผลตัดสิน (ใช้ทำ hash เทียบ cloud กับซ้อม) */
  decisions: string[];
  notLinkableRows: { contractNo: string; renewalNo: string; reason: string }[];
  ambiguousRows: OldImportPlan["ambiguous"];
  fixes: { contractNo: string; fixes: string[] }[];
  /** ลูกค้าใหม่ที่ชื่อซ้ำกันเองในชุด (สาขา + เลขสัญญา) — แต่ละสัญญาเป็นลูกค้าแยก (2.103) */
  newSameName: string[][];
}

export function decisionLine(p: PlannedOld): string {
  const cust = p.customer.kind === "new" ? "new" : `reuse(${p.customer.via})`;
  const link = p.link.kind === "link" ? `link ${p.link.renewalNo}` : p.link.kind === "notLinkable" ? `nolink ${p.link.renewalNo}` : "none";
  return `${p.row.contractNo}|${cust}|${link}|${p.status}`;
}

export function summarizeOldPlan(plan: OldImportPlan, rows: number): OldPlanSummary {
  const status: Record<string, number> = {};
  for (const p of plan.ready) status[p.status] = (status[p.status] ?? 0) + 1;
  const groups = new Map<string, string[]>();
  for (const p of plan.ready) {
    if (p.customer.kind !== "new") continue;
    const k = `${p.row.branch}\u0000${p.row.nameKey}`;
    groups.set(k, [...(groups.get(k) ?? []), p.row.contractNo]);
  }
  return {
    rows,
    ready: plan.ready.length,
    value: Math.round(plan.ready.reduce((s, p) => s + Math.round(p.row.valueTotal * 100), 0)) / 100,
    reuseCustomer: plan.ready.filter((p) => p.customer.kind === "reuse").length,
    newCustomer: plan.ready.filter((p) => p.customer.kind === "new").length,
    link: plan.ready.filter((p) => p.link.kind === "link").length,
    notLinkable: plan.ready.filter((p) => p.link.kind === "notLinkable").length,
    noRenewal: plan.ready.filter((p) => p.link.kind === "none").length,
    ambiguous: plan.ambiguous.length,
    skippedExisting: plan.skippedExisting.length,
    skipped: plan.skipped.length,
    status,
    decisions: plan.ready.map(decisionLine).sort(),
    notLinkableRows: plan.ready.flatMap((p) => (p.link.kind === "notLinkable" ? [{ contractNo: p.row.contractNo, renewalNo: p.link.renewalNo, reason: p.link.reason }] : [])),
    ambiguousRows: plan.ambiguous,
    fixes: plan.ready.filter((p) => p.row.fixes.length).map((p) => ({ contractNo: p.row.contractNo, fixes: p.row.fixes })),
    newSameName: [...groups.values()].filter((g) => g.length > 1).map((g) => [plan.ready.find((p) => p.row.contractNo === g[0])!.row.branch, ...g]),
  };
}

/** closed → closed_at = วันสิ้นสุด เที่ยงเวลาไทย (UI ตัด 10 ตัวแรกแล้วได้วันเดียวกัน) */
export function closedAtFor(p: PlannedOld): string | null {
  return p.status === "closed" ? `${effEnd(p.row)}T12:00:00+07:00` : null;
}

// ---------------------------------------------------------------------
// โหมด "นำเข้าแบบไม่จับคู่" (--no-pair · เจ้าของเปลี่ยนคำตัดสิน 9 ธ.ค. 2569 ผ่าน HQ: "นำเข้าแบบไม่จับคู่ กันไว้ก่อน")
//
// Logic summary — planOldImportNoPair (pure):
//   * นำเข้าเป็นประวัติอย่างเดียว: ไม่ดูสัญญาต่อ/คู่ใดๆ (link = none เสมอ · renewed_from ว่าง)
//   * สถานะ: วันสิ้นสุดจริง < วันนี้ → closed (closed_at = วันสิ้นสุด เที่ยงเวลาไทย · closedAtFor)
//     ยังอยู่ในเดือนบริการ (วันสิ้นสุดจริง ≥ วันนี้) → **ไม่ตัดสินเอง**: เข้ารายการ proposeActive (ไม่นำเข้ารอบนี้)
//     เว้นแต่ระบุใน --active → นำเข้าเป็น active · --active ชี้ใบที่หมดแล้ว = หยุด (กันพิมพ์ผิด)
//   * ลูกค้า (ห้ามสร้างซ้ำ): ชื่อ (name_key ตัวเดียวกับตัวนำเข้าทะเบียน) + สาขาตรงลูกค้าในระบบ
//     1 ราย = ใช้รายนั้น · 0 = สร้างใหม่ · มากกว่า 1 = พักใบนั้น (parked) + รายงาน (ไม่เดา · ไม่บล็อกใบอื่น)
//     ลูกค้าของ NEVER_LINK (HQ ยืนยันคนละราย) ไม่นับเป็นชื่อตรง
//     ลูกค้าใหม่ที่ "ชื่อตรงแบบหลวม" กับลูกค้าในสาขา → รายงาน looseNameNew (ข้อมูลประกอบ ไม่ใช้ตัดสิน)
//   * กันซ้ำ: เลขที่มีในระบบแล้ว = skippedExisting · --skip = skipped
//   * renew_unlinked_reason = OLD_UNLINKED_REASON สำหรับแถว Renew (CHECK contracts_renew_unlinked_reason_check)
// ---------------------------------------------------------------------

export const OLD_NOPAIR_BATCH = "old-2568-missing66-nopair";

export interface NoPairOptions {
  /** 'YYYY-MM-DD' เวลาไทย */
  today: string;
  /** ใบที่ยังอยู่ในเดือนบริการที่เจ้าของสั่งให้นำเข้าเป็น active */
  active?: ReadonlySet<string>;
  skip?: ReadonlySet<string>;
}

export interface ProposeActiveOld {
  contractNo: string;
  branch: string;
  startDate: string;
  endDate: string;
  termMonths: number;
}

export interface ParkedOld {
  contractNo: string;
  branch: string;
  reason: string;
}

export interface OldNoPairPlan extends OldImportPlan {
  /** ยังอยู่ในเดือนบริการ — เสนอเจ้าของ (ไม่นำเข้ารอบนี้) */
  proposeActive: ProposeActiveOld[];
  /** พัก (ลูกค้าหลายรายชื่อตรง ฯลฯ) — ไม่นำเข้ารอบนี้ · ไม่บล็อกใบอื่น */
  parked: ParkedOld[];
  /** ลูกค้าใหม่ที่ชื่อตรงแบบหลวมกับลูกค้าในสาขา (ข้อมูลประกอบ) */
  looseNameNew: string[];
}

export function planOldImportNoPair(rows: readonly OldRow[], sys: OldSystem, opts: NoPairOptions): OldNoPairPlan {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.today)) throw new Error("today ต้องเป็น YYYY-MM-DD");
  const active = opts.active ?? new Set<string>();
  const skip = opts.skip ?? new Set<string>();
  const byNo = new Map(sys.contracts.map((c) => [c.contractNo, c]));
  const banned = new Set(NEVER_LINK.map((n) => byNo.get(n)?.customerId).filter((x): x is string => !!x));
  const rowNos = new Set(rows.map((r) => r.contractNo));
  for (const no of active) {
    if (!rowNos.has(no)) throw new Error(`--active: ${no} ไม่อยู่ในแถวที่อ่าน — หยุด`);
    if (skip.has(no)) throw new Error(`--active: ${no} อยู่ใน --skip ด้วย — หยุด`);
  }

  const plan: OldNoPairPlan = { ready: [], ambiguous: [], skippedExisting: [], skipped: [], proposeActive: [], parked: [], looseNameNew: [] };
  for (const row of rows) {
    if (byNo.has(row.contractNo)) {
      plan.skippedExisting.push(row.contractNo);
      continue;
    }
    if (skip.has(row.contractNo)) {
      plan.skipped.push(row.contractNo);
      continue;
    }
    const ended = effEnd(row) < opts.today;
    if (!ended && !active.has(row.contractNo)) {
      plan.proposeActive.push({ contractNo: row.contractNo, branch: row.branch, startDate: row.startDate, endDate: effEnd(row), termMonths: row.termMonths });
      continue;
    }
    if (ended && active.has(row.contractNo)) throw new Error(`--active: ${row.contractNo} หมดสัญญาแล้ว (${effEnd(row)}) ไม่ใช่ใบที่ยังอยู่ในเดือนบริการ — หยุด`);
    const inBranch = sys.customers.filter((c) => c.branch === row.branch && !banned.has(c.id));
    const matches = inBranch.filter((c) => c.nameKey === row.nameKey);
    if (matches.length > 1) {
      plan.parked.push({ contractNo: row.contractNo, branch: row.branch, reason: `ชื่อตรงลูกค้าในสาขา ${matches.length} ราย — ไม่เดา (พักไว้)` });
      continue;
    }
    let customer: PlannedOld["customer"];
    if (matches.length === 1) customer = { kind: "reuse", id: matches[0]!.id, via: "ชื่อ+สาขาตรงลูกค้าเดียว (no-pair)" };
    else {
      customer = { kind: "new" };
      const lk = looseNameKey(row.nameKey);
      if (lk && inBranch.some((c) => looseNameKey(c.nameKey) === lk)) plan.looseNameNew.push(row.contractNo);
    }
    plan.ready.push({
      row,
      customer,
      link: { kind: "none" },
      status: ended ? "closed" : "active",
      renewUnlinkedReason: row.saleType === "renew" ? OLD_UNLINKED_REASON : null,
    });
  }
  return plan;
}

export interface NoPairSample {
  contractNo: string;
  branch: string;
  startDate: string;
  endDate: string;
  termMonths: number;
  /** null = อ่านเกณฑ์ไม่ได้ (ไม่ได้ส่ง rules / เกณฑ์ใช้กับเดือนนั้นไม่ได้) */
  tier: string | null;
}

export interface NoPairSummary extends OldPlanSummary {
  proposeActive: ProposeActiveOld[];
  parked: ParkedOld[];
  looseNameNew: string[];
  samples: NoPairSample[];
  /** ผลกระทบ /sales: สัญญานำเข้าจัดเดือนด้วย start_date เสมอ (salesData.resolveSalesDate) · key 'YYYY-MM' */
  salesByStartMonth: Record<string, { count: number; value: number; new: number; renew: number }>;
  /** เดือนบริการสุดท้ายของใบที่จะนำเข้า (สูงสุด) 'YYYY-MM' — เทียบ go_live_month (Dashboard) */
  lastServiceMonth: string | null;
}

/** สรุป no-pair (ไม่มีชื่อลูกค้า) · rules = tier_rules จาก DB (ห้าม hardcode) · ไม่ส่ง = tier null */
export function summarizeNoPairPlan(plan: OldNoPairPlan, rows: number, rules?: readonly TierRule[]): NoPairSummary {
  const base = summarizeOldPlan(plan, rows);
  const tierFor = (p: PlannedOld): string | null => {
    if (!rules || rules.length === 0) return null;
    try {
      return `${tierOf(annualValueForTerm(p.row.valueTotal, p.row.termMonths), [...rules], monthOf(p.row.startDate))}${p.row.termMonths >= 36 ? 3 : 1}`;
    } catch {
      return null;
    }
  };
  const sorted = [...plan.ready].sort((a, b) => a.row.contractNo.localeCompare(b.row.contractNo));
  const sales: NoPairSummary["salesByStartMonth"] = {};
  let last: string | null = null;
  for (const p of sorted) {
    const m = monthOf(p.row.startDate);
    const s = (sales[m] ??= { count: 0, value: 0, new: 0, renew: 0 });
    s.count++;
    s.value = Math.round(s.value * 100 + Math.round(p.row.valueTotal * 100)) / 100;
    s[p.row.saleType]++;
    const months = serviceMonthsForTerm(p.row.startDate, p.row.termMonths);
    const lm = months[months.length - 1] ?? null;
    if (lm && (last === null || lm > last)) last = lm;
  }
  return {
    ...base,
    proposeActive: plan.proposeActive,
    parked: plan.parked,
    looseNameNew: plan.looseNameNew,
    samples: sorted.slice(0, 5).map((p) => ({
      contractNo: p.row.contractNo,
      branch: p.row.branch,
      startDate: p.row.startDate,
      endDate: effEnd(p.row),
      termMonths: p.row.termMonths,
      tier: tierFor(p),
    })),
    salesByStartMonth: Object.fromEntries(Object.entries(sales).sort(([a], [b]) => a.localeCompare(b))),
    lastServiceMonth: last,
  };
}
