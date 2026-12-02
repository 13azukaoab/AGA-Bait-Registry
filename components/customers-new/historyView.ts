/**
 * historyView — แปลงแถว audit_log ของสัญญา 1 ใบ เป็นรายการที่หน้าต่างประวัติแสดง (pure — ทดสอบได้)
 *
 * Logic summary:
 *   * ใคร: `changed_by` → ชื่อ (ถ้าอ่านได้) + ตำแหน่ง ณ ตอนแก้ (`actor_position_code`) · อ่านชื่อไม่ได้
 *     (admin อ่าน profiles ของคนอื่นไม่ได้ตาม RLS) = "ผู้ใช้ระบบ" · ไม่มี changed_by (ระบบ/นำเข้า) = "ระบบ"
 *   * แก้อะไร: ใช้ `describeAudit` ของ components/history (ป้ายช่องไทย · ซ่อนช่องเทคนิค · วันที่ DD/MM/YYYY · เงินมีคอมมา)
 *     เพิ่ม: ซ่อนช่องรหัสอ้างอิงภายใน (contract_id ฯลฯ) · ทีม (contract_teams) แสดงเป็น "เพิ่มทีม A" / "เอาทีม A ออก"
 *   * insert/delete มีหลายช่อง → ยุบไว้ (`collapsed`) ให้กดดู · update แสดงค่าเดิม → ค่าใหม่ทันที
 *   * ⚠ PDPA: ผลลัพธ์มีข้อมูลลูกค้า — ห้าม log
 */
import { describeAudit, type FieldChange, type FormatCtx } from "@/components/history/historyDiff";
import type { AuditRow } from "@/components/history/historyTypes";

export interface HistoryViewCtx extends FormatCtx {
  /** ชื่อตำแหน่ง (ย่อ) จากรหัส · ไม่รู้จัก = null */
  positionLabel: (code: string) => string | null;
  /** ป้ายทีมจาก id · ไม่รู้จัก = null */
  teamLabel: (id: string) => string | null;
  /** ชื่อไทยของประเภทลูกค้าจากรหัส (customer_types) · ไม่รู้จัก/ไม่ส่งมา = แสดงรหัสเดิม */
  customerTypeLabel?: (code: string) => string | null;
}

export type HistoryKind = "add" | "edit" | "remove";

export interface HistoryItem {
  id: string;
  /** เวลาดิบจากฐานข้อมูล (ให้หน้าจอจัดรูปแบบเอง) */
  at: string;
  /** "สมชาย ใจดี · ผู้จัดการ" / "ผู้ใช้ระบบ · แอดมิน" / "ระบบ" */
  actor: string;
  kind: HistoryKind;
  /** ชื่อหมวดข้อมูล เช่น สัญญา / ลูกค้า / ทีมที่ดูแล */
  tableLabel: string;
  headline: string;
  changes: FieldChange[];
  /** true = ซ่อนรายการช่องไว้ในปุ่ม "ดูรายละเอียด" */
  collapsed: boolean;
}

export const TABLE_LABEL: Record<string, string> = {
  contracts: "สัญญา",
  customers: "ลูกค้า",
  contract_teams: "ทีมที่ดูแล",
  customer_phones: "เบอร์โทร",
  contract_files: "ไฟล์แนบ",
  stations: "สถานี",
  visits: "ผลบริการ",
  station_checks: "ผลตรวจสถานี",
};

/** ช่องรหัสอ้างอิงภายในที่คนอ่านไม่รู้เรื่อง — ไม่แสดง (ชื่อที่แปลงได้ เช่น สาขา ยังแสดงตามปกติ) */
/** เงิน (ช่อง value_*) แสดงทศนิยม 2 ตำแหน่งเสมอ เช่น 45,000.00 */
function money(c: FieldChange): FieldChange {
  if (!c.key.startsWith("value_")) return c;
  const fmt = (t: string | null) => {
    if (t === null || !/^[\d,]+(\.\d+)?$/.test(t)) return t;
    return Number(t.replace(/,/g, "")).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  return { ...c, before: fmt(c.before), after: fmt(c.after) };
}

/** แปลงค่ารหัสประเภทลูกค้า (house ฯลฯ) เป็นชื่อไทย — ช่องอื่นไม่แตะ */
function localize(c: FieldChange, ctx: HistoryViewCtx): FieldChange {
  if (c.key !== "customer_type" || !ctx.customerTypeLabel) return c;
  const t = (v: string | null) => (v === null ? v : (ctx.customerTypeLabel!(v) ?? v));
  return { ...c, before: t(c.before), after: t(c.after) };
}

const HIDDEN_KEYS: ReadonlySet<string> = new Set(["contract_id", "customer_id", "row_id", "station_id", "sort_order", "storage_path", "uploaded_by"]);

export function actorLabel(
  row: Pick<AuditRow, "changedBy" | "actorPositionCode">,
  ctx: Pick<HistoryViewCtx, "personName" | "positionLabel">,
): string {
  if (!row.changedBy) return "ระบบ";
  const name = ctx.personName(row.changedBy) ?? "ผู้ใช้ระบบ";
  const pos = row.actorPositionCode ? ctx.positionLabel(row.actorPositionCode) : null;
  return pos ? `${name} · ${pos}` : name;
}

function teamIdOf(row: AuditRow): string | null {
  const rec = row.action === "delete" ? row.oldData : (row.newData ?? row.oldData);
  const id = rec?.team_id;
  return typeof id === "string" ? id : null;
}

export function buildHistoryItems(rows: readonly AuditRow[], ctx: HistoryViewCtx): HistoryItem[] {
  return rows.flatMap((row): HistoryItem[] => {
    const kind: HistoryKind = row.action === "insert" ? "add" : row.action === "delete" ? "remove" : "edit";
    const actor = actorLabel(row, ctx);
    const tableLabel = TABLE_LABEL[row.tableName] ?? row.tableName;
    const base = { id: row.id, at: row.changedAt, actor, kind, tableLabel };

    if (row.tableName === "contract_teams") {
      const id = teamIdOf(row);
      const label = (id && ctx.teamLabel(id)) || "(ไม่ทราบชื่อ)";
      const headline =
        row.action === "delete" ? `เอาทีม ${label} ออก` : row.action === "insert" ? `เพิ่มทีม ${label}` : `แก้ทีม ${label}`;
      return [{ ...base, headline, changes: [], collapsed: false }];
    }

    if (row.tableName === "customer_phones") {
      const rec = row.action === "delete" ? row.oldData : row.newData;
      const phone = typeof rec?.phone === "string" && rec.phone.trim() !== "" ? rec.phone : "";
      if (row.action !== "update") {
        const verb = row.action === "insert" ? "เพิ่ม" : "ลบ";
        const tag = typeof rec?.label === "string" && rec.label.trim() !== "" ? ` (${rec.label.trim()})` : "";
        return [{ ...base, headline: `${verb}เบอร์โทร ${phone}${tag}`.trim(), changes: [], collapsed: false }];
      }
      const changes = describeAudit(row, ctx).changes.filter((c) => !HIDDEN_KEYS.has(c.key));
      // ไม่มีช่องที่คนเห็นเปลี่ยน = ระบบปรับค่าภายใน ไม่ใช่การแก้ของคน → ซ่อนทั้งแถว
      return changes.length > 0 ? [{ ...base, headline: "", changes, collapsed: false }] : [];
    }

    if (row.tableName === "contract_files") {
      // แสดงแค่ชื่อไฟล์ (ไม่โชว์ path/URL ในที่เก็บไฟล์)
      const rec = row.action === "delete" ? row.oldData : (row.newData ?? row.oldData);
      const name = typeof rec?.file_name === "string" && rec.file_name.trim() !== "" ? rec.file_name : "(ไม่ทราบชื่อ)";
      if (row.action === "insert") return [{ ...base, headline: `แนบไฟล์ ${name}`, changes: [], collapsed: false }];
      if (row.action === "delete") return [{ ...base, headline: `ลบไฟล์ ${name}`, changes: [], collapsed: false }];
      const replaced = row.oldData?.is_current === true && row.newData?.is_current === false;
      if (replaced) return [{ ...base, headline: `ไฟล์ ${name} ถูกแทนที่ด้วยเวอร์ชันใหม่`, changes: [], collapsed: false }];
      const fileChanges = describeAudit(row, ctx).changes.filter((c) => !HIDDEN_KEYS.has(c.key));
      return fileChanges.length > 0 ? [{ ...base, headline: `แก้ไฟล์ ${name}`, changes: fileChanges, collapsed: false }] : [];
    }

    const d = describeAudit(row, ctx);
    const changes = d.changes.filter((c) => !HIDDEN_KEYS.has(c.key)).map(money).map((c) => localize(c, ctx));
    if (row.action === "update" && changes.length === 0) return []; // ระบบปรับค่าภายใน → ซ่อน
    const multi = row.action !== "update";
    return [
      {
        ...base,
        // แก้ที่มีช่องให้ดู: ป้าย "แก้ไข · สัญญา" บอกอยู่แล้ว ไม่ต้องมีหัวซ้ำ
        headline: multi || changes.length === 0 ? d.headline : "",
        changes,
        collapsed: multi && changes.length > 0,
      },
    ];
  });
}

/** รวมแถวประวัติหลายแหล่ง (สัญญา + ลูกค้า) เรียงใหม่→เก่า ตัดที่ `limit` รายการ */
export function mergeAuditRows(limit: number, ...lists: AuditRow[][]): AuditRow[] {
  return lists
    .flat()
    .sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, limit);
}
