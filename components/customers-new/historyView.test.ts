import { describe, expect, it } from "vitest";

import type { AuditRow } from "@/components/history/historyTypes";

import { actorLabel, buildHistoryItems, mergeAuditRows, type HistoryViewCtx } from "./historyView";

const ctx: HistoryViewCtx = {
  branchName: (id) => (id === "b1" ? "นครปฐม" : null),
  personName: (id) => (id === "u1" ? "สมชาย ใจดี" : null),
  positionLabel: (c) => (c === "PM" ? "ผู้จัดการ" : null),
  teamLabel: (id) => (id === "t1" ? "A · ทีมบริการ" : null),
  customerTypeLabel: (c) => (c === "house" ? "บ้านเดี่ยว" : null),
};

const row = (over: Partial<AuditRow>): AuditRow => ({
  id: "r1",
  tableName: "contracts",
  rowId: "c1",
  action: "update",
  oldData: null,
  newData: null,
  changedBy: "u1",
  changedAt: "2026-12-02T03:00:00+00:00",
  branchId: null,
  contractId: "c1",
  monthKey: null,
  actorPositionCode: "PM",
  ...over,
});

describe("actorLabel", () => {
  it("ชื่อ + ตำแหน่ง ณ ตอนแก้", () => {
    expect(actorLabel(row({}), ctx)).toBe("สมชาย ใจดี · ผู้จัดการ");
  });
  it("อ่านชื่อไม่ได้ (admin) = ผู้ใช้ระบบ + ตำแหน่ง", () => {
    expect(actorLabel(row({ changedBy: "u9" }), ctx)).toBe("ผู้ใช้ระบบ · ผู้จัดการ");
  });
  it("ตำแหน่งไม่รู้จัก/ไม่มี = ไม่ต่อท้าย · ไม่มีผู้แก้ = ระบบ", () => {
    expect(actorLabel(row({ actorPositionCode: null }), ctx)).toBe("สมชาย ใจดี");
    expect(actorLabel(row({ changedBy: null }), ctx)).toBe("ระบบ");
  });
});

describe("buildHistoryItems", () => {
  it("แก้สัญญา: ค่าเดิม → ค่าใหม่ · วันที่ DD/MM/YYYY · เงินมีคอมมา · ซ่อนช่องเทคนิค", () => {
    const [first] = buildHistoryItems(
      [
        row({
          oldData: { id: "c1", updated_at: "x", contract_id: "c1", value_total: 50000, start_date: "2026-12-01", note: null },
          newData: { id: "c1", updated_at: "y", contract_id: "c1", value_total: 55000.5, start_date: "2026-12-05", note: "ใหม่" },
        }),
      ],
      ctx,
    );
    expect(first!.kind).toBe("edit");
    expect(first!.collapsed).toBe(false);
    expect(first!.headline).toBe("");
    const byKey = Object.fromEntries(first!.changes.map((c) => [c.key, c]));
    expect(Object.keys(byKey).sort()).toEqual(["note", "start_date", "value_total"]);
    expect(byKey.value_total).toMatchObject({ before: "50,000.00", after: "55,000.50" });
    expect(byKey.start_date).toMatchObject({ before: "01/12/2026", after: "05/12/2026" });
    expect(byKey.note).toMatchObject({ before: "ว่าง", after: "ใหม่" });
  });

  it("เพิ่ม/ลบทีม: แสดงชื่อทีม ไม่มีรายการช่อง", () => {
    const [add, del] = buildHistoryItems(
      [
        row({ id: "a", tableName: "contract_teams", action: "insert", newData: { contract_id: "c1", team_id: "t1" } }),
        row({ id: "d", tableName: "contract_teams", action: "delete", oldData: { contract_id: "c1", team_id: "t1" } }),
      ],
      ctx,
    );
    expect(add).toMatchObject({ kind: "add", headline: "เพิ่มทีม A · ทีมบริการ", changes: [] });
    expect(del).toMatchObject({ kind: "remove", headline: "เอาทีม A · ทีมบริการ ออก", changes: [] });
  });

  it("ทีมไม่รู้จัก → ข้อความสำรอง (ไม่โชว์ uuid)", () => {
    const [x] = buildHistoryItems([row({ tableName: "contract_teams", action: "insert", newData: { team_id: "zz" } })], ctx);
    expect(x!.headline).toBe("เพิ่มทีม (ไม่ทราบชื่อ)");
  });

  it("เพิ่มสัญญา: ยุบรายการช่องไว้ · ไม่มีช่องรหัสอ้างอิง", () => {
    const [x] = buildHistoryItems(
      [row({ action: "insert", newData: { id: "c1", contract_no: "CT26-0000001", customer_id: "cu1", value_total: 1000 } })],
      ctx,
    );
    expect(x!.kind).toBe("add");
    expect(x!.collapsed).toBe(true);
    expect(x!.changes.map((c) => c.key)).not.toContain("customer_id");
    expect(x!.headline).toContain("CT26-0000001");
  });

  it("update ที่ไม่มีช่องที่คนเห็นเปลี่ยน (ระบบปรับค่าภายใน) → ซ่อนทั้งแถว", () => {
    expect(buildHistoryItems([row({ oldData: { updated_at: "a" }, newData: { updated_at: "b" } })], ctx)).toEqual([]);
  });
});

describe("ประวัติลูกค้า (customers / customer_phones)", () => {
  it("แก้ลูกค้า: ป้าย 'ลูกค้า' + ที่อยู่ ค่าเดิม → ค่าใหม่", () => {
    const [x] = buildHistoryItems(
      [row({ tableName: "customers", contractId: null, oldData: { address: "เดิม" }, newData: { address: "ใหม่" } })],
      ctx,
    );
    expect(x).toMatchObject({ kind: "edit", tableLabel: "ลูกค้า" });
    expect(x!.changes[0]).toMatchObject({ before: "เดิม", after: "ใหม่" });
  });

  it("ประเภทลูกค้า: แสดงชื่อไทย (รหัสที่ไม่รู้จักคงเดิม)", () => {
    const [ins, upd] = buildHistoryItems(
      [
        row({ id: "i", tableName: "customers", contractId: null, action: "insert", newData: { name: "ก", customer_type: "house" } }),
        row({ id: "u", tableName: "customers", contractId: null, oldData: { customer_type: "house" }, newData: { customer_type: "zzz" } }),
      ],
      ctx,
    );
    expect(ins!.changes.find((c) => c.key === "customer_type")).toMatchObject({ after: "บ้านเดี่ยว" });
    expect(upd!.changes[0]).toMatchObject({ before: "บ้านเดี่ยว", after: "zzz" });
  });

  it("เพิ่ม/ลบเบอร์โทร: บอกเบอร์ ไม่มีรายการช่อง (ซ่อน customer_id / sort_order)", () => {
    const [add, del] = buildHistoryItems(
      [
        row({ id: "a", tableName: "customer_phones", action: "insert", newData: { customer_id: "cu1", phone: "0812345678", label: "มือถือ", sort_order: 0 } }),
        row({ id: "d", tableName: "customer_phones", action: "delete", oldData: { customer_id: "cu1", phone: "0899999999" } }),
      ],
      ctx,
    );
    expect(add).toMatchObject({ kind: "add", tableLabel: "เบอร์โทร", headline: "เพิ่มเบอร์โทร 0812345678 (มือถือ)", changes: [] });
    expect(del).toMatchObject({ kind: "remove", headline: "ลบเบอร์โทร 0899999999", changes: [] });
  });

  it("แก้เบอร์โทร: แสดงเบอร์เดิม → เบอร์ใหม่", () => {
    const [x] = buildHistoryItems(
      [row({ tableName: "customer_phones", oldData: { customer_id: "cu1", phone: "081" }, newData: { customer_id: "cu1", phone: "082" } })],
      ctx,
    );
    expect(x!.changes.map((c) => [c.key, c.before, c.after])).toEqual([["phone", "081", "082"]]);
  });
});

describe("mergeAuditRows", () => {
  it("รวมหลายแหล่ง เรียงใหม่→เก่า และตัดตาม limit", () => {
    const r = (id: string, at: string) => row({ id, changedAt: at });
    const out = mergeAuditRows(
      3,
      [r("a", "2026-12-02T01:00:00+00:00"), r("c", "2026-12-02T03:00:00+00:00")],
      [r("b", "2026-12-02T02:00:00+00:00"), r("d", "2026-12-02T04:00:00+00:00")],
    );
    expect(out.map((x) => x.id)).toEqual(["d", "c", "b"]);
  });
});

describe("ไฟล์แนบ (contract_files)", () => {
  it("แนบ/ลบไฟล์: แสดงชื่อไฟล์ ไม่โชว์ path ในที่เก็บไฟล์", () => {
    const rec = { id: "f1", contract_id: "c1", file_name: "สัญญา.pdf", storage_path: "secret/c1/สัญญา-v1.pdf", uploaded_by: "u1", version: 1 };
    const [add, del] = buildHistoryItems(
      [
        row({ id: "a", tableName: "contract_files", action: "insert", newData: rec }),
        row({ id: "d", tableName: "contract_files", action: "delete", oldData: rec }),
      ],
      ctx,
    );
    expect(add).toMatchObject({ kind: "add", tableLabel: "ไฟล์แนบ", headline: "แนบไฟล์ สัญญา.pdf", changes: [] });
    expect(del).toMatchObject({ kind: "remove", headline: "ลบไฟล์ สัญญา.pdf", changes: [] });
    expect(JSON.stringify([add, del])).not.toContain("secret/");
  });

  it("ไฟล์ถูกแทนที่ (is_current true → false) และ update อื่นไม่โชว์ storage_path", () => {
    const old = { file_name: "a.pdf", is_current: true, storage_path: "p/1", reason: null };
    const [rep, other] = buildHistoryItems(
      [
        row({ id: "r", tableName: "contract_files", oldData: old, newData: { ...old, is_current: false } }),
        row({ id: "o", tableName: "contract_files", oldData: old, newData: { ...old, storage_path: "p/2", reason: "แก้ไฟล์ผิด" } }),
      ],
      ctx,
    );
    expect(buildHistoryItems([row({ tableName: "contract_files", oldData: old, newData: { ...old } })], ctx)).toEqual([]);
    expect(rep!.headline).toBe("ไฟล์ a.pdf ถูกแทนที่ด้วยเวอร์ชันใหม่");
    expect(other!.changes.map((c) => c.key)).toEqual(["reason"]);
  });
});
