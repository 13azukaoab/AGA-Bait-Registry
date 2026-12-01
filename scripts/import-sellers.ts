/**
 * นำเข้ารายชื่อผู้ขาย (AM / Sale) → ตาราง sellers (DECISIONS 2.143 · ตารางจากหมวด 2 migration 20261115420000)
 * (ตรรกะ: lib/import/sellerList.ts = อ่านไฟล์/map สาขา · sellerImport.ts = แผน + เขียน · sellerImportDb.ts = PostgREST
 *  · lib/import/cloudGuard.ts = ด่าน cloud)
 *
 * วิธีรัน (PowerShell):
 *   0) ตรวจไฟล์อย่างเดียว ไม่ต่อ DB (สมมติว่า DB ยังไม่มี sellers · id สาขาเป็นค่าสมมติ):
 *      npx vite-node --config vitest.config.ts scripts/import-sellers.ts -- --offline --fixtures "<fixtures>" --out "<นอก repo>\sellers-report.json"
 *   1) DB ในเครื่อง (ต้องได้คิว DB ก่อน · env ชี้ localhost):
 *      ตรวจอย่างเดียว (ค่าเริ่มต้น · อ่าน branches + sellers ที่มี): ... -- --fixtures "<fixtures>" --out "<...>"
 *      เขียนจริง: เพิ่ม --apply (มีแถวค้างตัดสิน/flag ผิด = หยุด ไม่เขียนสักแถว)
 *   2) cloud (**เฉพาะวันที่เจ้าของสั่ง**): เพิ่ม --target cloud --project-ref <ref> --log-dir "<นอก repo>"
 *      --apply บน cloud: dry-run ก่อน แล้วต้องพิมพ์ `นำเข้า <จำนวนแถวใหม่>` ตรงตัว
 *
 * ตัวเลือก:
 *   --file <xlsx>                  ค่าเริ่มต้น sellers-2026-12-01.xlsx (path สัมพัทธ์ = ใน --fixtures) · อ่านชีตแรก
 *   --allow-null-branch <ชื่อ,…>    แถวที่ map สาขาไม่ได้และเจ้าของยอมให้ลง branch_id = null (ระบุชื่อชัด · ซ้ำหลายแถวใช้ ชื่อ@แถว)
 *                                  ชื่อที่ map สาขาได้อยู่แล้ว / ไม่อยู่ในไฟล์ = หยุด
 *   --exclude-seller <ชื่อ,…>       แถวที่เจ้าของสั่งตัด (ชื่อ หรือ ชื่อ@แถว) · ไม่อยู่ในไฟล์ = หยุด
 *   --out <json>                   เขียนรายงาน (มีชื่อผู้ขาย = ข้อมูลพนักงาน · เก็บนอก repo)
 *
 * idempotent: อ่าน sellers ที่มีก่อน → เทียบชื่อ normalize + branch_id → insert เฉพาะที่ขาด · ชน 23505 ระหว่างเขียน = นับเป็นมีแล้ว
 * env (ตั้งในเทอร์มินัลเท่านั้น ห้าม commit · ไม่ต้องใช้ตอน --offline): NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY
 *   · (cloud) AGA_CLOUD_PROJECT_REF · AGA_IMPORT_LOG_DIR หรือ --log-dir
 * ห้ามใช้ .env.local ของ checkout หลัก (ชี้ production) · ต่อผ่าน PostgREST ด้วย service_role เท่านั้น
 * log ไฟล์: ตัวเลข + เลขแถวเท่านั้น
 */
import { writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { runGuarded } from "../lib/import/cloudGuard";
import { BRANCHES } from "../lib/import/branches";
import {
  planSellerImport,
  sellerPlanBlockers,
  splitSellerList,
  summarizeSellerPlan,
  writeSellerPlan,
  type ExistingSellerRow,
  type SellerPlan,
} from "../lib/import/sellerImport";
import { loadBranchIds, loadExistingSellers, supabaseSellerWriter } from "../lib/import/sellerImportDb";
import { parseSellerList, type SellerListResult } from "../lib/import/sellerList";
import { readXlsx } from "../lib/import/xlsx/readXlsx";
import { errorText, flag, hasFlag, setupScript } from "./_cloudCli";

const DEFAULT_FILE = "sellers-2026-12-01.xlsx";

function readFile(dir: string): SellerListResult {
  const f = flag("--file") ?? DEFAULT_FILE;
  const sheets = readXlsx(isAbsolute(f) ? f : join(dir, f));
  const first = sheets[0];
  if (!first) throw new Error("ไฟล์รายชื่อผู้ขายไม่มีชีต — หยุด");
  return parseSellerList(first.rows);
}

/** รายงานสำหรับ HQ (มีชื่อผู้ขาย) */
function fullReport(parsed: SellerListResult, plan: SellerPlan) {
  return {
    file: { rowsRead: parsed.rowsRead, mapped: parsed.sellers.length, unmatched: parsed.unmatched.length },
    blockers: sellerPlanBlockers(plan),
    toInsert: plan.toInsert.map((p) => ({ row: p.row, name: p.insert.name, position: p.insert.position, branch: p.branch ?? "(null ตาม --allow-null-branch)" })),
    existing: plan.existing.map((p) => ({ row: p.row, name: p.insert.name, branch: p.branch })),
    blocked: plan.blocked,
    excluded: plan.excluded,
    duplicatesInFile: parsed.duplicates,
    sameNameOtherBranch: parsed.sameNameOtherBranch,
    trimmedNames: parsed.cleaned,
    warnings: parsed.warnings,
  };
}

function writeOutputs(report: Record<string, unknown>): void {
  const out = flag("--out");
  if (out) {
    writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
    console.log(`report: ${out}`);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
}

async function main(): Promise<void> {
  const dir = flag("--fixtures") ?? process.env.AGA_FIXTURES_DIR;
  if (!dir) throw new Error("ต้องระบุ --fixtures <โฟลเดอร์ fixtures> (หรือ env AGA_FIXTURES_DIR)");
  const parsed = readFile(dir);
  const allowNullBranch = splitSellerList(flag("--allow-null-branch"));
  const excludeSeller = splitSellerList(flag("--exclude-seller"));

  // ---------- ตรวจไฟล์ ไม่ต่อ DB ----------
  if (hasFlag("--offline")) {
    if (hasFlag("--apply")) throw new Error("--offline ใช้ได้แค่ตรวจ (ไม่เขียน)");
    const fakeIds = new Map(BRANCHES.map((b) => [b.name, `offline:${b.name}`]));
    const plan = planSellerImport({ parsed, branchIds: fakeIds, existing: [], allowNullBranch, excludeSeller });
    writeOutputs({ mode: "offline (ไม่ต่อ DB · สมมติ sellers ว่าง)", summary: summarizeSellerPlan(plan), ...fullReport(parsed, plan) });
    console.log(`rows ${parsed.rowsRead} · ใหม่ ${plan.toInsert.length} · ค้างตัดสิน ${plan.blocked.length} · flag ผิด ${plan.flagErrors.length}`);
    if (sellerPlanBlockers(plan).length) process.exitCode = 2;
    return;
  }

  // ---------- ต่อ DB (local / cloud) ----------
  const ctx = setupScript("import-sellers");
  const log: Record<string, unknown> = { status: "error" };
  try {
    const makePlan = async (): Promise<SellerPlan> => {
      const [branchIds, existing] = await Promise.all([loadBranchIds(ctx.client), loadExistingSellers(ctx.client)]);
      return planSellerImport({ parsed, branchIds, existing: existing as ExistingSellerRow[], allowNullBranch, excludeSeller });
    };
    const plan = await makePlan();
    const report: Record<string, unknown> = { summary: summarizeSellerPlan(plan), ...fullReport(parsed, plan) };
    log.summary = summarizeSellerPlan(plan);

    const blockers = sellerPlanBlockers(plan);
    if (blockers.length) {
      log.status = "blocked";
      writeOutputs(report);
      console.log(`หยุด: ${blockers.length} เรื่องต้องตัดสินก่อน — ดู blockers ในรายงาน · ไม่เขียน`);
      process.exitCode = 2;
      return;
    }
    if (plan.toInsert.length === 0) {
      log.status = "nothing-to-import";
      writeOutputs(report);
      console.log(`ไม่มีแถวใหม่ (มีใน DB แล้ว ${plan.existing.length})`);
      return;
    }

    const out = await runGuarded({
      target: ctx.target,
      apply: ctx.apply,
      action: "import",
      dryRun: async () => plan,
      confirmCount: (p) => p.toInsert.length,
      describe: (p) =>
        `[dry-run · sellers] ใหม่ ${p.toInsert.length} (branch null ${p.toInsert.filter((x) => x.insert.branch_id === null).length})` +
        ` · มีแล้ว ${p.existing.length} · ตัดออก ${p.excluded.length}`,
      // cloud: ใช้แผนที่คนยืนยันแล้ว (ล็อกจำนวน) · local --apply: อ่าน DB ใหม่ · แถวที่มีคนเพิ่มระหว่างนั้นชน 23505 = นับเป็นมีแล้ว
      write: async (confirmed) => writeSellerPlan(supabaseSellerWriter(ctx.client), confirmed ?? (await makePlan())),
      ask: ctx.ask,
      isTTY: ctx.isTTY,
      forceConfirm: ctx.forceConfirm,
      print: (t) => console.log(t),
    });
    if (out.status === "aborted") {
      Object.assign(log, { status: "aborted", reason: out.reason });
      console.log(out.reason);
      process.exitCode = 3;
      return;
    }
    if (out.status === "applied") {
      report.result = out.result;
      log.result = out.result;
      console.log(`เขียนแล้ว ${out.result.inserted} แถว · ชนตอนเขียน (มีแล้ว) ${out.result.conflictExisting.length}`);
    } else {
      console.log(`dry-run: ใหม่ ${plan.toInsert.length} · มีแล้ว ${plan.existing.length} (ใส่ --apply เพื่อเขียน)`);
    }
    log.status = out.status;
    writeOutputs(report);
  } catch (e) {
    log.error = errorText(e, ctx.redact);
    throw e;
  } finally {
    ctx.finishLog(log);
  }
}

main().catch((e: unknown) => {
  console.error(errorText(e));
  process.exit(1);
});
