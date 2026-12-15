import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { moveCustomerBranch, parseMoveResult } from "./moveBranch";

function fakeClient(result: { data?: unknown; error?: { code?: string; message?: string; details?: string } | null }) {
  const rpc = vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

const owner = { role: "host", positionCode: "owner" };
const admin = { role: "admin", positionCode: null };

describe("moveCustomerBranch", () => {
  it("เรียก RPC ชื่อ move_customer_branch ด้วยพารามิเตอร์ที่ถูกต้อง (ไม่ส่ง p_force ถ้าไม่ยืนยัน)", async () => {
    const { client, rpc } = fakeClient({ data: { changed: true, from_branch_id: "a", to_branch_id: "b", forced_closed_months: [] } });
    const res = await moveCustomerBranch(client, owner, { customerId: "c", newBranchId: "b", reason: " ลงผิด " });
    expect(rpc).toHaveBeenCalledWith("move_customer_branch", { p_customer_id: "c", p_new_branch_id: "b", p_reason: "ลงผิด" });
    expect(res).toEqual({ ok: true, changed: true, fromBranchId: "a", toBranchId: "b", forcedClosedMonths: [] });
  });

  it("เจ้าของยืนยัน = ส่ง p_force · admin ส่ง force ก็ไม่ติดไป", async () => {
    const a = fakeClient({ data: { changed: true, forced_closed_months: ["2026-03"] } });
    const r1 = await moveCustomerBranch(a.client, owner, { customerId: "c", newBranchId: "b", reason: "x", force: true });
    expect(a.rpc.mock.calls[0]![1]).toMatchObject({ p_force: true });
    expect(r1).toMatchObject({ ok: true, forcedClosedMonths: ["2026-03"] });
    const b = fakeClient({ data: { changed: true } });
    await moveCustomerBranch(b.client, admin, { customerId: "c", newBranchId: "b", reason: "x", force: true });
    expect(b.rpc.mock.calls[0]![1]).not.toHaveProperty("p_force");
  });

  it("error → failure ที่แปลเป็นไทย (MV002 ของ admin ย้ายต่อไม่ได้)", async () => {
    const { client } = fakeClient({ error: { code: "MV002", details: "2026-03" } });
    const res = await moveCustomerBranch(client, admin, { customerId: "c", newBranchId: "b", reason: "x" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.failure.kind).toBe("closed_months");
      expect(res.failure.canForce).toBe(false);
    }
  });

  it("สาขาเดิม = สาขาใหม่ → changed false", () => {
    expect(parseMoveResult({ changed: false, from_branch_id: "a", to_branch_id: "a" }).changed).toBe(false);
  });
});
