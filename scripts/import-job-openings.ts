/**
 * นำเข้า "งานเปิดใหม่" (ไฟล์เปิดงาน 27 พ.ย. 2569) เป็น batch เดียว แทนให้แอดมินคีย์ทีละแถว (DECISIONS 2.135 / 2.136)
 * (ตรรกะ: lib/import/jobOpeningImport.ts = อ่าน/ตรวจ/แผน · jobOpeningDbImport.ts = เขียน + ตรวจ · jobOpeningFiles.ts = อ่านไฟล์
 *  · lib/import/cloudGuard.ts = ด่าน cloud)
 *
 * ชุดข้อมูล: ชีต "คีย์เข้าระบบ" (135) + ชีต "ต้องแก้" ลำดับ 36 38 39 41 45 (5) + ไฟล์แก้ระยะและราคา (14 · ไม่รวม 32+42 และ 47)
 *
 * วิธีรัน (PowerShell · ทุกแบบเขียนรายงานลง --out · stdout มีแค่ตัวเลขสั้นๆ):
 *   0) dry-run ไม่ต่อ DB (ภาพในระบบจาก fixtures = 2,457):
 *      npx vite-node --config vitest.config.ts scripts/import-job-openings.ts -- --offline --fixtures "<fixtures>" --out "<นอก repo>\report.json"
 *   1) DB ในเครื่อง (ต้องได้คิว DB จาก HQ ก่อน · env ชี้ localhost):
 *      ตรวจอย่างเดียว (ค่าเริ่มต้น): ... -- --fixtures "<fixtures>" --out "<...>"
 *      เขียนจริง + ตรวจต่อทันที: เพิ่ม --apply · ตรวจรอบที่เขียนแล้ว: เพิ่ม --verify-only
 *   2) cloud (**เฉพาะวันที่เจ้าของสั่ง**): เพิ่ม --target cloud --project-ref <ref> --log-dir "<นอก repo>"
 *      --apply บน cloud: dry-run ก่อน แล้วต้องพิมพ์ `นำเข้า <จำนวนสัญญา>` ตรงตัว
 *   ถอย: scripts/rollback-registry-import.ts --batch jobs-1dec-27nov (เก็บลูกค้าใช้ร่วมของ Renew ผูกอัตโนมัติ)
 *
 * ตัวเลือก: --exclude CT26-…,CT26-… (ตัดแถวตามคำสั่ง HQ · แสดงในรายงาน) · --batch (ค่าเริ่มต้น jobs-1dec-27nov) · --overrides <json การตัดสินของ HQ> · --no-term (ไม่รวมชุดแก้ระยะ/ราคา)
 *   · --unlinked-md <path> (เขียนรายการ Renew ไม่ผูกให้ host ตรวจ) · --hq / --fix / --term (ชื่อไฟล์อื่น)
 *   · --input <xlsx> --expected-rows N --no-fix --no-term (ไฟล์เดียว ชีต "คีย์เข้าระบบ" หัวตารางเหมือนไฟล์ HQ · เช่น jobs-admin-30nov
 *     3 สัญญาของ 2.139 · ต้องใส่ครบทั้ง 4 flag ไม่งั้นหยุด · path สัมพัทธ์ = ใน --fixtures · ใช้ --offline ไม่ได้)
 *   · --allow-no-seller CT…,CT… (2.140: ข้ามเงื่อนไข "ใส่ชื่อผู้ขาย" ของหน้าเว็บเฉพาะเลขที่ระบุ · แถวมีผู้ขาย/เลขไม่อยู่ในชุด = หยุด)
 *   · --offline-unlinked-closed (dry-run ไม่ต่อ DB: สมมติว่าช่วง Renew ไม่ผูกปิดแล้ว · ค่าเริ่มต้น = เปิด ตาม allow_unlinked_renew_until 2027-04-01)
 * env (ตั้งในเทอร์มินัลเท่านั้น ห้าม commit · ไม่ต้องใช้ตอน --offline): NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY
 *   · (cloud) AGA_CLOUD_PROJECT_REF · AGA_IMPORT_LOG_DIR หรือ --log-dir
 * ห้ามใช้ .env.local ของ checkout หลัก (ชี้ production) · ต่อผ่าน PostgREST ด้วย service_role เท่านั้น
 * รายงาน/log: สาขา · ลำดับ · เลขสัญญา · จำนวน · ยอด · uuid — ไม่มีชื่อ เบอร์ ที่อยู่ ผู้ขาย
 */
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { runGuarded } from "../lib/import/cloudGuard";
import { importJobPlan, loadDbJobContext, verifyJobBatch, type JobDbImportResult } from "../lib/import/jobOpeningDbImport";
import { JOB_IMPORT_FILES_1DEC, loadOfflineSystem, readJobImportFiles, readJobInputSheet } from "../lib/import/jobOpeningFiles";
import {
  assertJobBatch,
  centralBranchOptions,
  checkJobRowCounts,
  excludeRows,
  JOB_IMPORT_BATCH_1DEC,
  linkCandidates,
  planJobOpeningImport,
  summarizeJobPlan,
  unlinkedRenewalsMarkdown,
  resolveJobInputMode,
  validateOverrides,
  type JobImportOverrides,
  type JobInputMode,
  type JobInputRow,
} from "../lib/import/jobOpeningImport";
import { normalizeContractNo } from "../lib/import/fields";
import { errorText, flag, hasFlag, setupScript } from "./_cloudCli";

function readOverrides(path: string | undefined): JobImportOverrides {
  if (!path) return {};
  const o = JSON.parse(readFileSync(path, "utf8")) as JobImportOverrides;
  if (typeof o !== "object" || o === null) throw new Error("--overrides ต้องเป็น JSON object");
  return o;
}

function readRows(dir: string, mode: JobInputMode): JobInputRow[] {
  const rows =
    mode.kind === "input"
      ? readJobInputSheet(isAbsolute(mode.path) ? mode.path : join(dir, mode.path))
      : readJobImportFiles({
          hq: join(dir, flag("--hq") ?? JOB_IMPORT_FILES_1DEC.hq),
          fix: join(dir, flag("--fix") ?? JOB_IMPORT_FILES_1DEC.fix),
          term: mode.withTerm ? join(dir, flag("--term") ?? JOB_IMPORT_FILES_1DEC.term) : undefined,
        });
  checkJobRowCounts(rows, mode);
  return rows;
}

function writeOutputs(report: Record<string, unknown>, md: string | null): void {
  const out = flag("--out");
  if (out) writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
  const mdPath = flag("--unlinked-md");
  if (mdPath && md) writeFileSync(mdPath, md, "utf8");
  if (!out) console.log(JSON.stringify(report, null, 2));
  else console.log(`report: ${out}`);
}

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10); // Asia/Bangkok

async function main(): Promise<void> {
  const dir = flag("--fixtures") ?? process.env.AGA_FIXTURES_DIR;
  if (!dir) throw new Error("ต้องระบุ --fixtures <โฟลเดอร์ fixtures> (หรือ env AGA_FIXTURES_DIR)");
  const batch = assertJobBatch(flag("--batch") ?? JOB_IMPORT_BATCH_1DEC);
  const overrides = readOverrides(flag("--overrides"));
  // --allow-no-seller CT..,CT.. : เลขที่เจ้าของยอมรับให้ไม่มีผู้ขาย (2.140) · ระบุเลขชัดเท่านั้น · รวมกับ overrides.allowNoSeller
  const noSeller = (flag("--allow-no-seller") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (noSeller.length) overrides.allowNoSeller = [...(overrides.allowNoSeller ?? []), ...noSeller];
  const mode = resolveJobInputMode({
    input: flag("--input"),
    expectedRows: flag("--expected-rows"),
    noFix: hasFlag("--no-fix"),
    noTerm: hasFlag("--no-term"),
    hq: flag("--hq"),
    fix: flag("--fix"),
    term: flag("--term"),
  });
  if (mode.kind === "input" && hasFlag("--offline")) throw new Error("--offline ใช้กับ --input ไม่ได้ (ภาพในระบบ offline = 2,457 เก่าแล้ว) — ตรวจกับ DB แทน");
  const allRows = readRows(dir, mode);
  // --exclude CT..,CT.. : ตัดแถวตามคำสั่ง HQ (เช่น #9 ยังไม่มีชื่อผู้ขาย) · แสดงในรายงาน
  const { kept: rows, excluded } = excludeRows(allRows, (flag("--exclude") ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const rowNos = new Set(rows.map((r) => normalizeContractNo(String(r.cells.contractNo ?? "")).value));
  const ovErrors = validateOverrides(overrides, rowNos);
  if (ovErrors.length) throw new Error(`--overrides ไม่ถูกต้อง: ${ovErrors.join(" · ")}`);

  // ---------- dry-run ไม่ต่อ DB ----------
  if (hasFlag("--offline")) {
    if (hasFlag("--apply") || hasFlag("--verify-only")) throw new Error("--offline ใช้ได้แค่ dry-run");
    const sys = loadOfflineSystem(dir);
    const plan = planJobOpeningImport(rows, {
      system: sys.system,
      systemNameKeys: sys.nameKeys,
      unlinkedOpen: !hasFlag("--offline-unlinked-closed"),
      overrides,
    });
    const summary = summarizeJobPlan(plan, rows.length);
    writeOutputs(
      { mode: "offline dry-run (ไม่ต่อ DB · ภาพในระบบจาก fixtures 2,457)", batch, excluded, summary },
      unlinkedRenewalsMarkdown(summary, batch, today()),
    );
    console.log(`rows ${rows.length} · ready ${summary.ready} · rejected ${summary.rejected} · skipped ${summary.skippedExisting}`);
    if (summary.rejected) process.exitCode = 2;
    return;
  }

  // ---------- ต่อ DB (local / cloud) ----------
  const ctx = setupScript("import-job-openings");
  const log: Record<string, unknown> = { status: "error", batch };
  try {
    const linkNos = rows.flatMap((r) => linkCandidates(r));
    const ovLinks = Object.values(overrides.links ?? {}).filter((v): v is string => typeof v === "string").map((v) => normalizeContractNo(v).value);
    const dbCtx = await loadDbJobContext(ctx.client, [...rowNos, ...linkNos, ...ovLinks], centralBranchOptions().map((b) => b.name));
    const plan = planJobOpeningImport(rows, { system: dbCtx.system, systemNameKeys: dbCtx.systemNameKeys, unlinkedOpen: dbCtx.unlinkedOpen, overrides });
    const summary = summarizeJobPlan(plan, rows.length);
    const inputLabel = mode.kind === "input" ? `--input (${mode.expectedRows} แถว)` : `ชุด 1 ธ.ค.${mode.withTerm ? "" : " (--no-term)"}`;
    const report: Record<string, unknown> = { batch, input: inputLabel, excluded, unlinkedOpen: dbCtx.unlinkedOpen, summary };
    log.input = inputLabel;
    log.excluded = excluded;
    log.summary = { ready: summary.ready, rejected: summary.rejected, skippedExisting: summary.skippedExisting, totalValue: summary.totalValue };

    if (hasFlag("--verify-only")) {
      // แผน = แถวที่ผ่าน ซึ่งตอนนี้อยู่ใน batch นี้ (เลขเหล่านั้นถูกนับเป็น "มีในระบบ" → วางแผนใหม่โดยไม่ตัดเลขของ batch นี้)
      const mine = new Map([...dbCtx.system].filter(([, c]) => c.importBatch !== batch));
      const vplan = planJobOpeningImport(rows, { system: mine, systemNameKeys: new Map(), unlinkedOpen: true, overrides });
      const v = await verifyJobBatch(ctx.client, vplan, batch);
      report.verify = v;
      log.status = v.ok ? "verify-only" : "verify-only · ไม่ผ่าน";
      log.verify = v;
      writeOutputs(report, null);
      if (!v.ok) process.exitCode = 2;
      return;
    }

    if (plan.rejected.length) {
      log.status = "rejected-rows";
      writeOutputs(report, unlinkedRenewalsMarkdown(summary, batch, today()));
      console.log(`มีแถวไม่ผ่าน ${plan.rejected.length} แถว — ดู summary.rejectedRows · ไม่เขียน`);
      process.exitCode = 2;
      return;
    }

    if (plan.ready.length === 0) {
      // รันซ้ำหลังนำเข้าแล้ว = ทุกเลขมีในระบบ → ไม่มีอะไรเขียน (กันซ้ำ)
      log.status = "nothing-to-import";
      writeOutputs(report, null);
      console.log(`ไม่มีแถวที่จะนำเข้า (ข้ามเพราะมีในระบบแล้ว ${summary.skippedExisting})`);
      return;
    }

    const describe = (d: JobDbImportResult) =>
      `[dry-run · batch ${batch}] สัญญา ${d.planned.contracts} · ลูกค้าใหม่ ${d.planned.customers} · Renew ผูก ${d.planned.linkedRenewals} · ใช้ลูกค้ารายเดิม ${d.planned.reusedCustomers}` +
      ` · ทีม ${d.planned.contractTeams} · ทีมที่ผูกไม่ได้ ${d.teamDrops.length} · ข้ามเพราะมีแล้ว ${summary.skippedExisting}` +
      ` · ยอดรวม ${summary.totalValue.toFixed(2)}`;
    const out = await runGuarded({
      target: ctx.target,
      apply: ctx.apply,
      action: "import",
      dryRun: () => importJobPlan(ctx.client, plan, { batch, dryRun: true }),
      confirmCount: (d) => d.planned.contracts,
      describe,
      write: () => importJobPlan(ctx.client, plan, { batch }),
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
    const res = out.status === "applied" ? out.result : out.dry;
    report.result = { mode: res.dryRun ? "dry-run (ไม่เขียน)" : "apply", planned: res.planned, written: res.written, teamDrops: res.teamDrops, customerNotes: res.customerNotes };
    log.status = out.status;
    // uuid สำหรับถอย/ตามรอย (ไม่ใช่ข้อมูลส่วนบุคคล)
    Object.assign(log, { result: report.result, contractIds: res.contractIds, createdCustomerIds: res.createdCustomerIds, reusedCustomerIds: res.reusedCustomerIds });
    if (out.status === "applied") {
      const v = await verifyJobBatch(ctx.client, plan, batch);
      report.verify = v;
      log.verify = v;
      if (!v.ok) {
        log.status = "applied · verify ไม่ผ่าน";
        process.exitCode = 2;
      }
    }
    writeOutputs(report, unlinkedRenewalsMarkdown(summary, batch, today()));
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
