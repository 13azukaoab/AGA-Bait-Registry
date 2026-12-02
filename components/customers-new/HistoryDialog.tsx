"use client";

/**
 * HistoryDialog — ประวัติการแก้ไขของสัญญา 1 ใบ (host + admin · v0.13.0)
 *
 * Logic summary:
 *   * รวมประวัติของ "ลูกค้า" เจ้าของสัญญา (customers + customer_phones) ด้วย — ลูกค้า 1 รายมีหลายสัญญาจึงขึ้นซ้ำทุกสัญญาของลูกค้านั้น
 *   * โหลดเฉพาะตอนเปิดหน้าต่าง (ทีละสัญญา) จาก audit_log — RLS บังคับสิทธิ์: host ทุกตาราง · admin เฉพาะ
 *     contracts / customers / contract_teams (M50) · role อื่นอ่านไม่ได้ → ขึ้นข้อความแจ้ง
 *   * ใครแก้: `changed_by` → ชื่อผ่าน RPC `audit_actor_names` (M50b) · ถ้าอ่านไม่ได้ขึ้น "ผู้ใช้ระบบ"
 *     + ตำแหน่ง ณ ตอนแก้ (positions อ่านได้ทุกคน)
 *   * แก้อะไร: `historyView.ts` (pure) แปลง old_data/new_data เป็น "ช่อง: ค่าเดิม → ค่าใหม่" ภาษาไทย
 *   * ⚠ PDPA: ข้อมูลลูกค้าอยู่ในค่าที่แสดง — ไม่ log/ไม่ส่งออกนอกหน้าต่างนี้
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useMemo, useState } from "react";

import { toAuditRow } from "@/components/history/historyData";
import type { AuditRow } from "@/components/history/historyTypes";
import { Alert, Button, cx } from "@/components/ui";
import { formatDmyDateTime } from "@/lib/dates/dmy";
import { TEAM_KIND_LABEL } from "@/lib/service/teamKind";

import { guardedLoad, isPermissionError, type HistoryLoadResult } from "./historyLoad";
import { buildHistoryItems, mergeAuditRows, type HistoryItem, type HistoryKind } from "./historyView";
import { Modal } from "./Modal";
import type { MasterData } from "./types";

const LIMIT = 200;
const COLUMNS =
  "id, table_name, row_id, action, old_data, new_data, changed_by, changed_at, branch_id, contract_id, month_key, actor_position_code";

const KIND_LABEL: Record<HistoryKind, string> = { add: "เพิ่ม", edit: "แก้ไข", remove: "ลบ" };
const KIND_CLASS: Record<HistoryKind, string> = {
  add: "bg-ok-soft text-ok",
  edit: "bg-accent-soft text-accent-strong",
  remove: "bg-danger-soft text-danger",
};

interface Loaded {
  rows: AuditRow[];
  people: Map<string, string>;
  positions: Map<string, string>;
}

/**
 * ชื่อผู้แก้: เรียก RPC `audit_actor_names` (M50b · host/admin) ครั้งเดียวรวมทุก id
 * RPC ใช้ไม่ได้ (ยังไม่ขึ้นฐานข้อมูล / ไม่มีสิทธิ์) → อ่านจาก profiles เท่าที่ RLS ให้ (host ทุกคน · อื่นเห็นแค่ตัวเอง)
 * อ่านชื่อไม่ได้ = ไม่มีใน map → หน้าจอแสดง "ผู้ใช้ระบบ" (ไม่โชว์ error)
 */
async function loadActorNames(supabase: SupabaseClient, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const rpc = await supabase.rpc("audit_actor_names", { p_user_ids: userIds });
  if (!rpc.error && Array.isArray(rpc.data)) {
    for (const r of rpc.data as { user_id: string; display_name: string | null }[]) {
      const name = (r.display_name ?? "").trim();
      if (name) out.set(r.user_id, name);
    }
    return out;
  }
  const pr = await supabase.from("profiles").select("user_id, display_name").in("user_id", userIds);
  for (const p of (pr.data ?? []) as { user_id: string; display_name: string | null }[]) {
    const name = (p.display_name ?? "").trim();
    if (name) out.set(p.user_id, name);
  }
  return out;
}

/**
 * ประวัติของลูกค้าเจ้าของสัญญา (ตาราง customers / customer_phones) — ไม่มี contract_id ใน audit_log จึงดึงแยกแล้วรวมตามเวลา
 * อ่านไม่ได้ (เช่น RLS ของ customer_phones ยังไม่เปิดให้ admin) = ข้ามเงียบ ๆ ไม่ขึ้น error
 */
async function loadCustomerAudit(supabase: SupabaseClient, customerId: string): Promise<AuditRow[]> {
  const base = () => supabase.from("audit_log").select(COLUMNS).order("changed_at", { ascending: false }).limit(LIMIT);
  const [cu, ph] = await Promise.all([
    base().eq("table_name", "customers").eq("row_id", customerId),
    base()
      .eq("table_name", "customer_phones")
      .or(`new_data->>customer_id.eq.${customerId},old_data->>customer_id.eq.${customerId}`),
  ]);
  const pick = (r: { data: unknown; error: unknown }) =>
    r.error ? [] : ((r.data ?? []) as Parameters<typeof toAuditRow>[0][]).map(toAuditRow);
  return [...pick(cu), ...pick(ph)];
}

async function loadHistory(supabase: SupabaseClient, contractId: string, customerId: string): Promise<Loaded | "denied" | "error"> {
  const [{ data, error }, customerRows] = await Promise.all([
    supabase
      .from("audit_log")
      .select(COLUMNS)
      .eq("contract_id", contractId)
      .order("changed_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(LIMIT),
    loadCustomerAudit(supabase, customerId),
  ]);
  if (error) return isPermissionError(error as { code?: string; status?: number }) ? "denied" : "error";
  const rows = mergeAuditRows(LIMIT, ((data ?? []) as Parameters<typeof toAuditRow>[0][]).map(toAuditRow), customerRows);

  const userIds = [...new Set(rows.map((r) => r.changedBy).filter((v): v is string => !!v))];
  const posCodes = [...new Set(rows.map((r) => r.actorPositionCode).filter((v): v is string => !!v))];
  const [names, po] = await Promise.all([
    userIds.length > 0 ? loadActorNames(supabase, userIds) : new Map<string, string>(),
    posCodes.length > 0 ? supabase.from("positions").select("code, name_th, short_name_th").in("code", posCodes) : null,
  ]);
  const people = names;
  const positions = new Map<string, string>();
  for (const p of (po?.data ?? []) as { code: string; name_th: string; short_name_th: string | null }[]) {
    positions.set(p.code, (p.short_name_th ?? "").trim() || p.name_th);
  }
  return { rows, people, positions };
}

export function HistoryDialog({
  supabase,
  contractId,
  contractNo,
  customerId,
  master,
  onClose,
}: {
  supabase: SupabaseClient;
  contractId: string;
  contractNo: string;
  customerId: string;
  master: Pick<MasterData, "branches" | "teams" | "customerTypes">;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<HistoryLoadResult<Loaded> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // ล้ม/หมดเวลา = "error" (ปุ่มลองใหม่) · ไม่วนยิงซ้ำเอง
    void guardedLoad(() => loadHistory(supabase, contractId, customerId)).then((res) => {
      if (!cancelled) setLoaded(res);
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, contractId, customerId, attempt]);

  const items = useMemo<HistoryItem[]>(() => {
    if (!loaded || loaded === "denied" || loaded === "error") return [];
    const branchById = new Map(master.branches.map((b) => [b.id, b.name]));
    const teamById = new Map(master.teams.map((t) => [t.id, `${t.code} · ${TEAM_KIND_LABEL[t.kind]}`]));
    const typeByCode = new Map(master.customerTypes.map((t) => [t.code, t.label]));
    return buildHistoryItems(loaded.rows, {
      customerTypeLabel: (code) => typeByCode.get(code) ?? null,
      branchName: (id) => branchById.get(id) ?? null,
      personName: (id) => loaded.people.get(id) ?? null,
      positionLabel: (code) => loaded.positions.get(code) ?? null,
      teamLabel: (id) => teamById.get(id) ?? null,
    });
  }, [loaded, master]);

  return (
    <Modal title={`ประวัติการแก้ไข · ${contractNo}`} subtitle="เรียงจากล่าสุด" onClose={onClose}>
      {loaded === "denied" ? <Alert variant="danger">อ่านประวัติไม่ได้ (ดูประวัติได้เฉพาะ host และ admin)</Alert> : null}
      {loaded === "error" ? (
        <Alert variant="danger">
          <span>โหลดประวัติไม่สำเร็จ (ตรวจอินเทอร์เน็ตแล้วลองใหม่)</span>{" "}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setLoaded(null);
              setAttempt((n) => n + 1);
            }}
          >
            ลองใหม่
          </Button>
        </Alert>
      ) : null}
      {loaded === null ? <p className="m-0 text-fg-muted">กำลังโหลด…</p> : null}
      {loaded && loaded !== "denied" && loaded !== "error" && items.length === 0 ? <p className="m-0 text-fg-muted">ยังไม่มีประวัติ</p> : null}
      {items.length > 0 ? (
        <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
          {items.map((it) => (
            <li key={it.id} className="border-b border-border py-2 last:border-b-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="num text-fg-muted">{formatDmyDateTime(it.at)}</span>
                <span className={cx("rounded px-1.5 py-px text-[11.5px] font-semibold", KIND_CLASS[it.kind])}>
                  {KIND_LABEL[it.kind]} · {it.tableLabel}
                </span>
                <span className="text-fg-muted">โดย {it.actor}</span>
              </div>
              {it.headline ? <p className="m-0 mt-0.5 font-medium">{it.headline}</p> : null}
              {it.changes.length > 0 ? (
                it.collapsed ? (
                  <details className="mt-0.5">
                    <summary className="cursor-pointer text-[12px] text-accent">ดูรายละเอียด ({it.changes.length} ช่อง)</summary>
                    <ChangeList changes={it.changes} />
                  </details>
                ) : (
                  <ChangeList changes={it.changes} />
                )
              ) : null}
            </li>
          ))}
          {loaded !== "denied" && loaded !== "error" && loaded && loaded.rows.length >= LIMIT ? (
            <li className="pt-2 text-[12px] text-fg-muted">แสดง {LIMIT} รายการล่าสุด</li>
          ) : null}
        </ul>
      ) : null}
    </Modal>
  );
}

function ChangeList({ changes }: { changes: HistoryItem["changes"] }) {
  return (
    <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 text-[12.5px]">
      {changes.map((c) => (
        <li key={c.key} className="flex flex-wrap gap-x-1.5">
          <span className="text-fg-muted">{c.label}:</span>
          {c.opaque ? (
            <span>มีการเปลี่ยนแปลง</span>
          ) : c.before !== null && c.after !== null ? (
            <span>
              <span className="text-fg-muted line-through decoration-fg-faint">{c.before}</span>
              <span aria-hidden="true"> → </span>
              <span className="sr-only"> เปลี่ยนเป็น </span>
              <b className="font-semibold">{c.after}</b>
            </span>
          ) : (
            <span>{c.after ?? c.before}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
