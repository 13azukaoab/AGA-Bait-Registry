/**
 * แผนนำเข้างานเปิดใหม่จากไฟล์จริง (ไม่ต่อ DB · ภาพในระบบจาก fixtures 2,457)
 * - ไฟล์จริงอยู่ใน fixtures/ (ไม่ commit · มีข้อมูลลูกค้า) → ไม่ครบ = skip เอง (CI ไม่มีไฟล์) · ตั้ง AGA_FIXTURES_DIR ได้
 * - ⚠ assert เฉพาะจำนวน/เลขสัญญา ห้าม toEqual กับค่าที่มาจากแถวลูกค้า
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { hasAllCentralFiles } from "./centralRegistryFiles";
import { JOB_IMPORT_FILES_1DEC, loadOfflineSystem, readJobImportFiles } from "./jobOpeningFiles";
import { planJobOpeningImport, summarizeJobPlan } from "./jobOpeningImport";

const DIR = process.env.AGA_FIXTURES_DIR ?? resolve(process.cwd(), "fixtures");
const HAS_FILES = hasAllCentralFiles(DIR) && Object.values(JOB_IMPORT_FILES_1DEC).every((f) => existsSync(join(DIR, f)));

describe.skipIf(!HAS_FILES)("นำเข้างานเปิดใหม่ 1 ธ.ค. (ไฟล์จริง · ไม่ต่อ DB)", () => {
  it("140 แถวชุดหลักพร้อมทั้งหมด · ชุดแก้ระยะ/ราคา 14 แถว ไม่ผ่าน 1 (ไม่มีชื่อผู้ขาย) · ไม่ซ้ำกับในระบบ", () => {
    const rows = readJobImportFiles({ hq: join(DIR, JOB_IMPORT_FILES_1DEC.hq), fix: join(DIR, JOB_IMPORT_FILES_1DEC.fix), term: join(DIR, JOB_IMPORT_FILES_1DEC.term) });
    const sys = loadOfflineSystem(DIR);
    const plan = planJobOpeningImport(rows, { system: sys.system, systemNameKeys: sys.nameKeys, unlinkedOpen: true });
    const s = summarizeJobPlan(plan, rows.length);
    expect(rows).toHaveLength(154);
    expect(s.bySource["hq+fix (ชุด 140)"]?.contracts).toBe(140);
    expect(s.bySource["term (แก้ระยะ/ราคา)"]?.contracts).toBe(13);
    expect(plan.rejected.map((r) => r.contractNo)).toEqual(["CT26-0004171"]);
    expect(s.skippedExisting).toBe(0);
    expect(s.newCount + s.renewLinked + s.renewUnlinked).toBe(s.ready);
    // ทุกแถว Renew ไม่ผูกมีเหตุผล · ทุกแถวที่มีเวลาบริการต้องมีวันที่บริการ (CHECK ของ DB)
    expect(plan.ready.filter((p) => p.saleType === "renew" && !p.renewedFromContractNo).every((p) => p.renewUnlinkedReason)).toBe(true);
    expect(plan.ready.every((p) => !p.firstServiceTime || p.firstServiceDate)).toBe(true);
  });
});
