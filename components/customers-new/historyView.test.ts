import { describe, expect, it } from "vitest";

import type { AuditRow } from "@/components/history/historyTypes";

import { actorLabel, buildHistoryItems, type HistoryViewCtx } from "./historyView";

const ctx: HistoryViewCtx = {
  branchName: (id) => (id === "b1" ? "นครปฐม" : null),
  personName: (id) => (id === "u1" ? "สมชาย ใจดี" : null),
  positionLabel: (c) => (c === "PM" ? "ผู้จัดการ" : null),
  teamLabel: (id) => (id === "t1" ? "A · ทีมบริการ" : null),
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

  it("update ที่ไม่มีช่องที่คนเห็นเปลี่ยน → บอกว่าระบบปรับค่าภายใน", () => {
    const [x] = buildHistoryItems([row({ oldData: { updated_at: "a" }, newData: { updated_at: "b" } })], ctx);
    expect(x!.changes).toEqual([]);
    expect(x!.headline).toContain("ระบบปรับค่าภายใน");
  });
});
