import { describe, expect, it } from "vitest";

import { loadContractSaves, loadSaverNames } from "./data";
import {
  doneEntries,
  formatSaveStamp,
  isSavedToast,
  latestSave,
  saveLabel,
  savedToast,
  unnamedSaverIds,
  type VisitSave,
} from "./savedEntries";
import type { ContractListItem } from "./types";

const item = (no: string, saves: VisitSave[] | undefined, routine = 1): ContractListItem => ({
  contractId: `id-${no}`,
  contractNo: no,
  customerId: `cu-${no}`,
  customerName: `ลูกค้าสมมติ ${no}`,
  branchId: "b1",
  status: "active",
  tier: "S",
  termMonths: 12,
  renewedFromContractId: null,
  stationsInitialized: true,
  agCount: 0,
  routineCountInMonth: routine,
  monthTag: null,
  saves,
});

const ME = "user-me";
const OTHER = "user-other";
const nos = (list: ContractListItem[]) => list.map((c) => c.contractNo);

describe("doneEntries", () => {
  const items = [
    item("C1", [{ at: "2026-12-10T02:00:00+00:00", by: ME }]),
    item("C2", [{ at: "2026-12-15T02:00:00+00:00", by: OTHER }]),
    item("C3", [
      { at: "2026-12-12T02:00:00+00:00", by: ME },
      { at: "2026-12-16T02:00:00+00:00", by: OTHER },
    ]),
    item("C4", undefined),
    item("C5", [{ at: "2026-12-16T09:00:00+00:00", by: ME }], 0),
  ];

  it("บันทึกล่าสุดก่อน · ไม่รู้เวลาอยู่ท้าย · ไม่เอารายที่ยังไม่กรอก", () => {
    expect(nos(doneEntries(items, { userId: ME, only: false }))).toEqual(["C3", "C2", "C1", "C4"]);
  });

  it("เฉพาะที่ฉันกรอก: เรียงตามครั้งล่าสุดของฉัน แม้คนอื่นบันทึกทีหลัง", () => {
    expect(nos(doneEntries(items, { userId: ME, only: true }))).toEqual(["C3", "C1"]);
  });

  it("เวลาเท่ากันเรียงตามเลขสัญญา", () => {
    const at = "2026-12-10T02:00:00+00:00";
    const same = [item("C9", [{ at, by: ME }]), item("C2", [{ at, by: ME }])];
    expect(nos(doneEntries(same, { userId: ME, only: false }))).toEqual(["C2", "C9"]);
  });

  it("latestSave ไม่มีข้อมูล = null", () => {
    expect(latestSave(undefined)).toBeNull();
    expect(latestSave([{ at: "2026-12-10T02:00:00+00:00", by: null }], ME)).toBeNull();
  });
});

describe("ข้อความ", () => {
  it("เวลาไทย ข้ามวันได้", () => {
    expect(formatSaveStamp("2026-12-15T23:30:00.123456+00:00")).toBe("16/12 06:30");
    expect(formatSaveStamp("")).toBe("");
  });

  it("มีชื่อ / ไม่มีชื่อ / ไม่มีข้อมูล", () => {
    const save = { at: "2026-12-16T07:05:00+00:00", by: ME };
    expect(saveLabel(save, { [ME]: "สมชาย" })).toBe("บันทึก 16/12 14:05 · สมชาย");
    expect(saveLabel(save, {})).toBe("บันทึก 16/12 14:05");
    expect(saveLabel({ ...save, by: null }, {})).toBe("บันทึก 16/12 14:05");
    expect(saveLabel(null, {})).toBe("");
  });

  it("toast หลังบันทึก", () => {
    const t = savedToast("ลูกค้าสมมติ", "C00001", new Date("2026-12-16T07:05:00Z"));
    expect(t).toBe("บันทึกแล้ว · ลูกค้าสมมติ C00001 · 14:05");
    expect(isSavedToast(t)).toBe(true);
    expect(isSavedToast("ลบการเข้าบริการแล้ว")).toBe(false);
  });

  it("unnamedSaverIds ไม่ซ้ำ ข้ามคนที่รู้ชื่อแล้วและ null", () => {
    const at = "2026-12-10T02:00:00+00:00";
    const items = [item("C1", [{ at, by: ME }, { at, by: OTHER }, { at, by: null }]), item("C2", [{ at, by: OTHER }])];
    expect(unnamedSaverIds(items, { [ME]: "ฉัน" })).toEqual([OTHER]);
  });
});

describe("loadSaverNames / loadContractSaves", () => {
  const rpcClient = (data: unknown, error: { message: string } | null = null) => {
    const calls: string[] = [];
    const client = {
      rpc: (fn: string) => {
        calls.push(fn);
        return Promise.resolve({ data, error });
      },
    } as never;
    return { client, calls };
  };

  it("หัวหน้างานใช้ org_chart_nodes (เฉพาะโหนดคนที่ถาม)", async () => {
    const { client, calls } = rpcClient([
      { node_type: "person", node_id: OTHER, name: "สมหญิง" },
      { node_type: "team", node_id: "t1", name: "ทีม A" },
      { node_type: "person", node_id: "x", name: "คนอื่น" },
    ]);
    expect(await loadSaverNames(client, "recorder", [OTHER])).toEqual({ [OTHER]: "สมหญิง" });
    expect(calls).toEqual(["org_chart_nodes"]);
  });

  it("host/admin ใช้ audit_actor_names", async () => {
    const { client, calls } = rpcClient([{ user_id: OTHER, display_name: "สมหญิง" }]);
    expect(await loadSaverNames(client, "host", [OTHER])).toEqual({ [OTHER]: "สมหญิง" });
    expect(calls).toEqual(["audit_actor_names"]);
  });

  it("อ่านชื่อไม่ได้ = null", async () => {
    const { client } = rpcClient(null, { message: "denied" });
    expect(await loadSaverNames(client, "recorder", [OTHER])).toBeNull();
  });

  it("loadContractSaves แปลงแถว visits", async () => {
    const b: Record<string, unknown> = {};
    const ops: unknown[][] = [];
    for (const m of ["select", "eq", "is", "gte", "lt"])
      b[m] = (...args: unknown[]) => {
        ops.push([m, ...args]);
        return b;
      };
    b.then = (resolve: (r: unknown) => unknown) =>
      resolve({ data: [{ created_at: "2026-12-16T07:05:00+00:00", created_by: ME }], error: null });
    const r = await loadContractSaves({ from: () => b } as never, "id-1", "2026-12");
    expect(r).toEqual([{ at: "2026-12-16T07:05:00+00:00", by: ME }]);
    expect(ops).toContainEqual(["eq", "visit_type", "routine"]);
    expect(ops).toContainEqual(["is", "makeup_for_month", null]);
  });
});
