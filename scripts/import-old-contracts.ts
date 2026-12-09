/**
 * นำเข้า "สัญญาเก่าที่หาย 66 สัญญา" (ไฟล์เปิดงาน 2568) + ผูก Renew (เจ้าของสั่ง "ทำแบบ ก" 1 ธ.ค. 2569)
 * ตรรกะ: lib/import/oldContracts.ts (อ่าน/จับคู่/แผน · pure) · lib/import/oldContractsDb.ts (อ่าน/เขียน DB) · cloudGuard.ts (ด่าน cloud)
 *
 * วิธีรัน (PowerShell · รายงานลง --out · stdout มีแค่ตัวเลข):
 *   ตรวจอย่างเดียว (ค่าเริ่มต้น):  npx vite-node --config vitest.config.ts scripts/import-old-contracts.ts -- --fixtures "<fixtures>" --out "<นอก repo>\r.json"
 *   นำเข้าจริง + ตรวจต่อทันที:    เพิ่ม --apply           · ตรวจรอบที่เขียนแล้ว: --verify-only
 *   ผูก Renew (ตรวจ):              --link                  · ผูกจริง (ทาง ก service_role): --link --apply --link-log "<นอก repo>\link.json"
 *   SQL ให้รันใน SQL Editor (ทาง ข): --link --link-sql "<นอก repo>\link.sql" (ไม่เขียน DB)
 *   ถอยการผูก:                     --unlink --link-log "<ไฟล์ log ของการผูก>" [--apply] → แล้วถอยนำเข้า rollback-registry-import.ts --batch old-…
 *   cloud (เฉพาะวันที่เจ้าของสั่ง): เพิ่ม --target cloud --project-ref <ref> --log-dir "<นอก repo>" · --apply ต้องพิมพ์ยืนยันจำนวน
 *
 * ตัวเลือก: --batch (ค่าเริ่มต้น old-2568-missing66) · --pair CT25-…=CT26-…,CT25-…=new (HQ ระบุคู่เอง)
 *   · --skip CT25-…,… (ไม่นำเข้ารอบนี้) · --status-renewed / --status-unrenewed  expired_pending_collection | closed
 *   · --today YYYY-MM-DD (ค่าเริ่มต้น = วันนี้เวลาไทย · ใช้ตัดสิน active) · --expect-hash <sha256 ของรายการตัดสิน> (ไม่ตรง = หยุดก่อนเขียน)
 *   · --source "<ไฟล์เปิดงาน 2568.xlsx>" (ค่าเริ่มต้น = <fixtures>/OLD_SOURCE_FILE · โหมด --no-pair บังคับใส่)
 *
 * โหมด "นำเข้าแบบไม่จับคู่" (--no-pair · เจ้าของ 9 ธ.ค. 2569 ผ่าน HQ): ประวัติอย่างเดียว · closed + closed_at = วันสิ้นสุด · ไม่ผูก Renew
 *   ใบที่ยังอยู่ในเดือนบริการ = เสนอเจ้าของ (ไม่นำเข้า) เว้นแต่ --active CT25-…,… · ลูกค้าชื่อตรงหลายราย = พัก
 *   batch ค่าเริ่มต้น old-2568-missing66-nopair · ห้ามใช้คู่กับ --pair / --link / --unlink / --status-*
 *   npx vite-node --config vitest.config.ts scripts/import-old-contracts.ts -- --no-pair --source "<xlsx>" --out "<นอก repo>\r.json" [--apply]
 *   ถอย: rollback-registry-import.ts --batch old-2568-missing66-nopair (ลูกค้าเดิมที่ใช้ร่วมไม่ถูกลบ · keepAppSharedCustomers)
 * env: NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY · (cloud) AGA_CLOUD_PROJECT_REF · AGA_IMPORT_LOG_DIR หรือ --log-dir
 * ห้ามใช้ .env.local ของ checkout หลัก (ชี้ production) · service_role ผ่าน PostgREST เท่านั้น
 * รายงาน/log: เลขสัญญา · สาขา · จำนวน · ยอด · uuid · เหตุผล — ไม่มีชื่อ เบอร์ ที่อยู่
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { runGuarded } from "../lib/import/cloudGuard";
import {
  assertOldBatch,
  NEVER_LINK,
  OLD_NOPAIR_BATCH,
  planOldImportNoPair,
  summarizeNoPairPlan,
  type OldRow,
  OLD66,
  OLD_IMPORT_BATCH,
  OLD_SOURCE_FILE,
  REPORT_ONLY_3Y,
  parseNoList,
  parsePairs,
  parseStatus,
  planOldImport,
  readOldRows,
  summarizeOldPlan,
  systemWithoutBatch,
} from "../lib/import/oldContracts";
import {
  applyLinks,
  checkLinks,
  dashboardImpact,
  importOldPlan,
  linkSql,
  loadNoPairContext,
  loadOldSystem,
  unlinkFromLog,
  verifyOldBatch,
  type LinkCheck,
} from "../lib/import/oldContractsDb";
import { readXlsx } from "../lib/import/xlsx/readXlsx";
import { errorText, flag, hasFlag, setupScript } from "./_cloudCli";

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10); // Asia/Bangkok

function out(report: Record<string, unknown>): void {
  const p = flag("--out");
  if (p) {
    writeFileSync(p, JSON.stringify(report, null, 2), "utf8");
    console.log(`report: ${p}`);
  } else console.log(JSON.stringify(report, null, 2));
}

async function main(): Promise<void> {
  if (hasFlag("--no-pair")) return runNoPair();
  const dir = flag("--fixtures") ?? process.env.AGA_FIXTURES_DIR;
  if (!dir) throw new Error("ต้องระบุ --fixtures <โฟลเดอร์ fixtures>");
  const batch = assertOldBatch(flag("--batch") ?? OLD_IMPORT_BATCH);
  const oldNos = new Set(OLD66.map((o) => o.contractNo));
  const pairs = parsePairs(flag("--pair"), oldNos);
  const skip = parseNoList(flag("--skip"), oldNos, "--skip");
  const statusRenewed = parseStatus(flag("--status-renewed"), "--status-renewed");
  const statusUnrenewed = parseStatus(flag("--status-unrenewed"), "--status-unrenewed");
  const day = flag("--today") ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("--today ต้องเป็น YYYY-MM-DD");

  const rows = readOldRows(readXlsx(flag("--source") ?? join(dir, OLD_SOURCE_FILE)), [...oldNos]);
  const ctx = setupScript("import-old-contracts");
  const log: Record<string, unknown> = { status: "error", batch };
  try {
    const raw = await loadOldSystem(ctx.client, [...pairs.values()].filter((v) => v !== "new"));
    const afterImport = raw.contracts.some((c) => c.importBatch === batch);
    const sys = afterImport ? systemWithoutBatch(raw, batch) : raw;
    const plan = planOldImport(rows, sys, { pairs, skip, statusRenewed, statusUnrenewed, today: day });
    const summary = summarizeOldPlan(plan, rows.length);
    const decisionsHash = createHash("sha256").update(summary.decisions.join("\n")).digest("hex");
    const settings = { batch, today: day, statusRenewed, statusUnrenewed, pairs: Object.fromEntries(pairs), skip: [...skip], neverLink: NEVER_LINK, reportOnly3y: REPORT_ONLY_3Y };
    const report: Record<string, unknown> = { settings, alreadyImported: afterImport, decisionsHash, summary };
    Object.assign(log, { settings, decisionsHash, summary: { ...summary, decisions: undefined, fixes: undefined } });
    console.log(
      `rows ${rows.length} · ready ${summary.ready} · ambiguous ${summary.ambiguous} · existing ${summary.skippedExisting} · reuse ${summary.reuseCustomer} · new ${summary.newCustomer}` +
        ` · link ${summary.link} · notLinkable ${summary.notLinkable} · none ${summary.noRenewal} · hash ${decisionsHash.slice(0, 12)}`,
    );
    const expect = flag("--expect-hash");
    if (expect && expect !== decisionsHash) {
      log.status = "hash-mismatch";
      out(report);
      console.log(`หยุด: รายการตัดสินไม่ตรงที่ซ้อม (คาด ${expect.slice(0, 12)} · ได้ ${decisionsHash.slice(0, 12)})`);
      process.exitCode = 4;
      return;
    }

    // ---------- ถอยการผูก ----------
    if (hasFlag("--unlink")) {
      const p = flag("--link-log");
      if (!p) throw new Error("--unlink ต้องมี --link-log <ไฟล์ log ของการผูก>");
      const linked = (JSON.parse(readFileSync(p, "utf8")) as { linked: LinkCheck[] }).linked;
      const res = await runGuarded({
        target: ctx.target,
        apply: ctx.apply,
        action: "rollback",
        dryRun: async () => ({ pairs: linked.length }),
        confirmCount: (d) => d.pairs,
        describe: (d) => `[dry-run] ถอยการผูก ${d.pairs} คู่ (คืนเหตุผล/สถานะปิดเดิม)`,
        write: () => unlinkFromLog(ctx.client, linked),
        ask: ctx.ask,
        isTTY: ctx.isTTY,
        forceConfirm: ctx.forceConfirm,
        print: (t) => console.log(t),
      });
      report.unlink = res.status === "applied" ? res.result : res;
      log.status = `unlink ${res.status}`;
      log.unlink = report.unlink;
      out(report);
      return;
    }

    // ---------- ผูก Renew ----------
    if (hasFlag("--link")) {
      if (!afterImport) throw new Error("--link: ยังไม่มีสัญญาของ batch นี้ใน DB — นำเข้าก่อน");
      const checks = await checkLinks(ctx.client, plan, batch);
      report.linkChecks = checks.map((c) => ({ oldNo: c.oldNo, renewalNo: c.renewalNo, ok: c.ok, reasons: c.reasons }));
      const okPairs = checks.filter((c) => c.ok).map((c) => ({ oldNo: c.oldNo, renewalNo: c.renewalNo }));
      console.log(`link checks ${checks.length} · ok ${okPairs.length} · fail ${checks.length - okPairs.length}`);
      const sqlPath = flag("--link-sql");
      if (sqlPath) {
        writeFileSync(sqlPath, linkSql(okPairs, batch), "utf8");
        console.log(`sql: ${sqlPath}`);
      }
      if (ctx.apply) {
        const logPath = flag("--link-log");
        if (!logPath) throw new Error("--link --apply ต้องมี --link-log <ไฟล์ log นอก repo> (ใช้ถอย)");
        const res = await runGuarded({
          target: ctx.target,
          apply: true,
          action: "import",
          dryRun: async () => ({ pairs: okPairs.length }),
          confirmCount: (d) => d.pairs,
          describe: (d) => `[dry-run] ผูก Renew ${d.pairs} คู่ (service_role · ตรวจกฎเองแล้ว)`,
          write: async () => {
            try {
              return await applyLinks(ctx.client, checks);
            } finally {
              // log ทุกคู่ที่ตรวจผ่าน (ค่าเดิม) ก่อน/หลังเขียน — ถอยได้แม้พังกลางทาง (unlink ข้ามคู่ที่ไม่ได้ผูก)
              writeFileSync(logPath, JSON.stringify({ batch, linked: checks.filter((c) => c.ok) }, null, 2), "utf8");
            }
          },
          ask: ctx.ask,
          isTTY: ctx.isTTY,
          forceConfirm: ctx.forceConfirm,
          print: (t) => console.log(t),
        });
        report.linkResult = res.status === "applied" ? { linked: res.result.linked.length } : res;
        log.status = `link ${res.status}`;
      } else log.status = "link dry-run";
      log.linkChecks = report.linkChecks;
      out(report);
      return;
    }

    // ---------- ตรวจรอบที่เขียนแล้ว ----------
    if (hasFlag("--verify-only")) {
      const v = await verifyOldBatch(ctx.client, plan, batch);
      report.verify = v;
      log.status = v.ok ? "verify-only" : "verify-only · ไม่ผ่าน";
      log.verify = v;
      out(report);
      if (!v.ok) process.exitCode = 2;
      return;
    }

    if (afterImport) {
      log.status = "nothing-to-import";
      out(report);
      console.log(`batch ${batch} นำเข้าแล้ว ${raw.contracts.filter((c) => c.importBatch === batch).length} สัญญา — ไม่มีอะไรเขียน (เขียนใหม่ 0)`);
      return;
    }
    if (plan.ambiguous.length) {
      log.status = "ambiguous";
      out(report);
      console.log(`มีคู่ไม่ชัด ${plan.ambiguous.length} รายการ — ดู summary.ambiguousRows · ไม่เขียน (ระบุ --pair / --skip)`);
      process.exitCode = 2;
      return;
    }
    if (plan.ready.length === 0) {
      log.status = "nothing-to-import";
      out(report);
      console.log(`ไม่มีแถวที่จะนำเข้า (มีแล้ว ${summary.skippedExisting})`);
      return;
    }
    const res = await runGuarded({
      target: ctx.target,
      apply: ctx.apply,
      action: "import",
      dryRun: () => importOldPlan(ctx.client, plan, { batch, dryRun: true }),
      confirmCount: (d) => d.planned.contracts,
      describe: (d) =>
        `[dry-run · batch ${batch}] สัญญาเก่า ${d.planned.contracts} · ลูกค้าใหม่ ${d.planned.newCustomers} · ใช้ลูกค้าเดิม ${d.planned.reusedCustomers}` +
        ` · ทีม ${d.planned.contractTeams} · ทีมที่ผูกไม่ได้ ${d.teamDrops.length} · ยอดรวม ${summary.value.toFixed(2)} · hash ${decisionsHash.slice(0, 12)}`,
      write: () => importOldPlan(ctx.client, plan, { batch }),
      ask: ctx.ask,
      isTTY: ctx.isTTY,
      forceConfirm: ctx.forceConfirm,
      print: (t) => console.log(t),
    });
    if (res.status === "aborted") {
      Object.assign(log, { status: "aborted", reason: res.reason });
      console.log(res.reason);
      process.exitCode = 3;
      out(report);
      return;
    }
    const r = res.status === "applied" ? res.result : res.dry;
    report.result = { mode: r.dryRun ? "dry-run" : "apply", planned: r.planned, written: r.written, teamDrops: r.teamDrops };
    Object.assign(log, { status: res.status, result: report.result, contractIds: r.contractIds, createdCustomerIds: r.createdCustomerIds, reusedCustomerIds: r.reusedCustomerIds });
    if (res.status === "applied") {
      const v = await verifyOldBatch(ctx.client, plan, batch);
      report.verify = v;
      log.verify = v;
      if (!v.ok) {
        log.status = "applied · verify ไม่ผ่าน";
        process.exitCode = 2;
      }
    }
    out(report);
  } catch (e) {
    log.error = errorText(e, ctx.redact);
    throw e;
  } finally {
    ctx.finishLog(log);
  }
}

/**
 * โหมด --no-pair (ดู Logic summary ใน oldContracts.ts หัวข้อ no-pair)
 * ลำดับ: อ่านไฟล์ → ภาพในระบบ → แผน → รายงาน (นำเข้า/ลูกค้าเดิม-ใหม่/เสนอเจ้าของ/พัก/ตัวอย่าง/ผลกระทบ /sales + Dashboard)
 *   → --verify-only หรือ apply ผ่าน runGuarded (พิมพ์ "นำเข้า N" บน cloud) → verify ในตัว
 */
async function runNoPair(): Promise<void> {
  for (const f of ["--pair", "--link", "--unlink", "--status-renewed", "--status-unrenewed", "--link-log", "--link-sql"]) {
    if (hasFlag(f) || flag(f) !== undefined) throw new Error(`--no-pair ใช้คู่กับ ${f} ไม่ได้ — หยุด`);
  }
  const source = flag("--source");
  if (!source) throw new Error("--no-pair ต้องระบุ --source <ไฟล์เปิดงาน 2568.xlsx> (ไม่เดาชื่อไฟล์)");
  const batch = assertOldBatch(flag("--batch") ?? OLD_NOPAIR_BATCH);
  const oldNos = new Set(OLD66.map((o) => o.contractNo));
  const skip = parseNoList(flag("--skip"), oldNos, "--skip");
  const active = parseNoList(flag("--active"), oldNos, "--active");
  const day = flag("--today") ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("--today ต้องเป็น YYYY-MM-DD");
  const sourceHash = createHash("sha256").update(readFileSync(source)).digest("hex");

  const rows: OldRow[] = readOldRows(readXlsx(source), [...oldNos]);
  const ctx = setupScript("import-old-contracts-nopair");
  const log: Record<string, unknown> = { status: "error", batch, mode: "no-pair" };
  try {
    const raw = await loadOldSystem(ctx.client);
    const afterImport = raw.contracts.some((c) => c.importBatch === batch);
    const sys = afterImport ? systemWithoutBatch(raw, batch) : raw;
    const plan = planOldImportNoPair(rows, sys, { today: day, active, skip });
    const dbCtx = await loadNoPairContext(ctx.client);
    const summary = summarizeNoPairPlan(plan, rows.length, dbCtx.rules);
    const dashboard = dashboardImpact(plan, dbCtx);
    const decisionsHash = createHash("sha256").update(summary.decisions.join("\n")).digest("hex");
    const settings = { mode: "no-pair", batch, today: day, skip: [...skip], active: [...active], neverLink: NEVER_LINK, sourceSha256: sourceHash };
    const report: Record<string, unknown> = { settings, alreadyImported: afterImport, decisionsHash, summary, dashboard };
    Object.assign(log, { settings, decisionsHash, summary: { ...summary, decisions: undefined, fixes: undefined }, dashboard });
    console.log(
      `rows ${rows.length} · ready ${summary.ready} · reuse ${summary.reuseCustomer} · new ${summary.newCustomer} · proposeActive ${summary.proposeActive.length}` +
        ` · parked ${summary.parked.length} · existing ${summary.skippedExisting} · skipped ${summary.skipped} · value ${summary.value.toFixed(2)}` +
        ` · dashboard touching ${dashboard.touchingGoLive.length} (go-live ${dashboard.goLiveMonth}) · hash ${decisionsHash.slice(0, 12)}`,
    );
    const expect = flag("--expect-hash");
    if (expect && expect !== decisionsHash) {
      log.status = "hash-mismatch";
      out(report);
      console.log(`หยุด: รายการตัดสินไม่ตรงที่ซ้อม (คาด ${expect.slice(0, 12)} · ได้ ${decisionsHash.slice(0, 12)})`);
      process.exitCode = 4;
      return;
    }
    if (hasFlag("--verify-only")) {
      const v = await verifyOldBatch(ctx.client, plan, batch);
      report.verify = v;
      log.status = v.ok ? "verify-only" : "verify-only · ไม่ผ่าน";
      log.verify = v;
      out(report);
      if (!v.ok) process.exitCode = 2;
      return;
    }
    if (afterImport) {
      log.status = "nothing-to-import";
      out(report);
      console.log(`batch ${batch} นำเข้าแล้ว ${raw.contracts.filter((c) => c.importBatch === batch).length} สัญญา — ไม่มีอะไรเขียน (เขียนใหม่ 0)`);
      return;
    }
    if (dashboard.touchingGoLive.length) {
      log.status = "touches-dashboard";
      out(report);
      console.log(`หยุด: มี ${dashboard.touchingGoLive.length} ใบที่เดือนบริการถึง go-live ${dashboard.goLiveMonth} (กระทบ Dashboard) — ส่ง HQ`);
      process.exitCode = 2;
      return;
    }
    if (plan.ready.length === 0) {
      log.status = "nothing-to-import";
      out(report);
      console.log("ไม่มีแถวที่จะนำเข้า");
      return;
    }
    const res = await runGuarded({
      target: ctx.target,
      apply: ctx.apply,
      action: "import",
      dryRun: () => importOldPlan(ctx.client, plan, { batch, dryRun: true }),
      confirmCount: (d) => d.planned.contracts,
      describe: (d) =>
        `[dry-run · no-pair · batch ${batch}] สัญญาเก่า ${d.planned.contracts} (closed ${summary.status.closed ?? 0} · active ${summary.status.active ?? 0})` +
        ` · ลูกค้าใหม่ ${d.planned.newCustomers} · ใช้ลูกค้าเดิม ${d.planned.reusedCustomers} · ทีม ${d.planned.contractTeams} · ทีมที่ผูกไม่ได้ ${d.teamDrops.length}` +
        ` · ยอดรวม ${summary.value.toFixed(2)} · เสนอเจ้าของ ${summary.proposeActive.length} · พัก ${summary.parked.length} · hash ${decisionsHash.slice(0, 12)}`,
      write: () => importOldPlan(ctx.client, plan, { batch }),
      ask: ctx.ask,
      isTTY: ctx.isTTY,
      forceConfirm: ctx.forceConfirm,
      print: (t) => console.log(t),
    });
    if (res.status === "aborted") {
      Object.assign(log, { status: "aborted", reason: res.reason });
      console.log(res.reason);
      process.exitCode = 3;
      out(report);
      return;
    }
    const r = res.status === "applied" ? res.result : res.dry;
    report.result = { mode: r.dryRun ? "dry-run" : "apply", planned: r.planned, written: r.written, teamDrops: r.teamDrops };
    Object.assign(log, { status: res.status, result: report.result, contractIds: r.contractIds, createdCustomerIds: r.createdCustomerIds, reusedCustomerIds: r.reusedCustomerIds });
    // uuid (ไม่ใช่ข้อมูลส่วนบุคคล) — rollback-registry-import.ts --created-customers อ่านจากไฟล์นี้ได้ (ลบเฉพาะลูกค้าที่รอบนี้สร้าง)
    if (res.status === "applied") Object.assign(report, { batch, createdCustomerIds: r.createdCustomerIds, reusedCustomerIds: r.reusedCustomerIds });
    if (res.status === "applied") {
      const v = await verifyOldBatch(ctx.client, plan, batch);
      report.verify = v;
      log.verify = v;
      if (!v.ok) {
        log.status = "applied · verify ไม่ผ่าน";
        process.exitCode = 2;
      }
    }
    out(report);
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
