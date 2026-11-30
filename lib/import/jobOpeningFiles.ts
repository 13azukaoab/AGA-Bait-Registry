/**
 * อ่านไฟล์ของการนำเข้างานเปิดใหม่ (ฝั่ง fs · ตรรกะอยู่ที่ jobOpeningImport.ts)
 *
 * - readJobImportFiles: ชีต "คีย์เข้าระบบ" (HQ) + ชีต "ต้องแก้" + (ถ้ามี) ชีต "แก้ระยะและราคา" → แถวเข้า
 * - loadOfflineSystem: ภาพ "ในระบบ" แบบไม่ต่อ DB สำหรับ dry-run = แผนนำเข้าทะเบียน OCT.26 (2,369 · loadRegistryBackfillContext)
 *   + แถวแบบฟอร์ม fix1 ที่ แก้แล้ว = ใช่ (88 · readManualRowsForm) = 2,457 เท่ากับบน cloud (HQ ยืนยัน 30 พ.ย.)
 *   จำนวนไม่ตรง = หยุด (ไฟล์/โค้ดเปลี่ยน)
 * ⚠ ไฟล์ทั้งหมดมีข้อมูลลูกค้าจริง — อยู่ในหน่วยความจำเท่านั้น
 */
import { join } from "node:path";

import { loadCentralRegistry, loadSellerIndex } from "./centralRegistryFiles";
import {
  readJobInputRows,
  readTermPriceRows,
  type JobInputRow,
  type SystemContract,
} from "./jobOpeningImport";
import { loadRegistryBackfillContext } from "./jobOpeningBackfillFiles";
import { buildManualFormRows, manualRowKey, readManualRowsForm } from "./manualRowsForm";
import { customerNameKey } from "./registryImportPlan";
import { readXlsx } from "./xlsx/readXlsx";

export const JOB_IMPORT_FILES_1DEC = {
  hq: "รายการให้แอดมินคีย์-1ธค69.xlsx",
  fix: "แบบฟอร์มแอดมินแก้-เฉพาะที่ต้องแก้-1ธค69.xlsx",
  term: "แอดมินแก้ระยะสัญญาและราคา-1ธค69.xlsx",
  fix1Form: "แบบฟอร์มกรอกแถวที่นำเข้าไม่ได้-OCT26-HQ-เติมแล้ว.xlsx",
} as const;

export const OFFLINE_SYSTEM_CONTRACTS = 2457;
const FIX1_ACCEPTED = 88;

function sheetOf(path: string, name: string) {
  const s = readXlsx(path).find((x) => x.name === name);
  if (!s) throw new Error(`ไม่พบชีต "${name}" ในไฟล์ ${path.split(/[\\/]/).pop()} — หยุด`);
  return s.rows;
}

export interface JobImportFilePaths {
  hq: string;
  fix: string;
  /** ไม่ส่ง = ไม่รวมชุดแก้ระยะ/ราคา */
  term?: string;
}

export function readJobImportFiles(p: JobImportFilePaths): JobInputRow[] {
  const fixGrid = sheetOf(p.fix, "ต้องแก้");
  const rows = readJobInputRows(sheetOf(p.hq, "คีย์เข้าระบบ"), fixGrid);
  if (p.term) rows.push(...readTermPriceRows(sheetOf(p.term, "แก้ระยะและราคา"), fixGrid));
  return rows;
}

/** โหมด --input: ไฟล์เดียว ชีต "คีย์เข้าระบบ" (หัวตารางเหมือนไฟล์ HQ) · ไม่มีชีตต้องแก้/แก้ระยะ */
export function readJobInputSheet(path: string): JobInputRow[] {
  return readJobInputRows(sheetOf(path, "คีย์เข้าระบบ"), null, []);
}

export interface OfflineSystem {
  system: Map<string, SystemContract>;
  nameKeys: Map<string, Map<string, number>>;
}

/** ภาพ "ในระบบ" จาก fixtures (ไม่ต่อ DB) */
export function loadOfflineSystem(dir: string): OfflineSystem {
  const system = new Map<string, SystemContract>();
  const nameKeys = new Map<string, Map<string, number>>();
  const add = (c: SystemContract & { nameKey: string }, batch: string) => {
    if (system.has(c.contractNo)) throw new Error(`เลขสัญญาซ้ำในภาพในระบบ (${c.contractNo}) — หยุด`);
    system.set(c.contractNo, { ...c, importBatch: batch });
    const m = nameKeys.get(c.branch) ?? new Map<string, number>();
    m.set(c.nameKey, (m.get(c.nameKey) ?? 0) + 1);
    nameKeys.set(c.branch, m);
  };

  const ctx = loadRegistryBackfillContext(dir);
  for (const b of ctx.plan.branches) {
    for (const c of b.contracts) {
      add(
        { contractNo: c.contractNo, branch: b.branch, startDate: c.startDate, endDate: c.endDate, termMonths: c.termMonths, nameKey: customerNameKey(c.customerName) },
        "registry-OCT26",
      );
    }
  }

  const central = loadCentralRegistry(dir);
  const manual = buildManualFormRows(
    central.sheets.map((s) => ({ file: s.spec.file, sheet: s.sheet, branch: s.branch, grid: s.grid, parsed: s.parsed, holdRows: central.holds.get(s.branch), excludeRows: s.excludeRows })),
  );
  const knownRows = new Set(manual.map((r) => manualRowKey(r.branch, Number(r.excelRow))));
  const read = readManualRowsForm(sheetOf(join(dir, JOB_IMPORT_FILES_1DEC.fix1Form), "แบบฟอร์ม"), { knownRows, sellerIndex: loadSellerIndex(dir) });
  if (read.accepted.length !== FIX1_ACCEPTED) throw new Error(`แบบฟอร์ม fix1 ผ่าน ${read.accepted.length} ≠ ${FIX1_ACCEPTED} — หยุด`);
  for (const a of read.accepted) {
    const c = a.cleaned;
    add(
      { contractNo: c.contractNo, branch: a.branch, startDate: c.startDate, endDate: c.endDate, termMonths: c.termMonths, nameKey: customerNameKey(c.customerName) },
      "registry-OCT26-fix1",
    );
  }
  if (system.size !== OFFLINE_SYSTEM_CONTRACTS) throw new Error(`ภาพในระบบ ${system.size} ≠ ${OFFLINE_SYSTEM_CONTRACTS} — หยุด`);
  return { system, nameKeys };
}
