/**
 * เทสต์แก้ชื่อลูกค้าตอน Renew (v0.14.6) — ข้อมูลสมมติล้วน
 */
import { describe, expect, it, vi } from "vitest";

import { buildRenameDuplicateText, canRenameCustomer, isRenamed, renameCustomerForRenewal } from "./rename";
import { describeDbError } from "./errors";

describe("สิทธิ์ / ชื่อเปลี่ยนไหม", () => {
  it("host/admin แก้ได้ · recorder/viewer ไม่ได้", () => {
    expect(canRenameCustomer("host")).toBe(true);
    expect(canRenameCustomer("admin")).toBe(true);
    expect(canRenameCustomer("recorder")).toBe(false);
    expect(canRenameCustomer("viewer")).toBe(false);
  });
  it("isRenamed: ตัดช่องว่าง · ช่องว่างล้วนไม่นับ", () => {
    expect(isRenamed("บริษัท ก", "  บริษัท ก ")).toBe(false);
    expect(isRenamed("บริษัท ก", "บริษัท ข")).toBe(true);
    expect(isRenamed("บริษัท ก", "   ")).toBe(false);
  });
});

describe("renameCustomerForRenewal", () => {
  const client = (result: { data?: unknown; error?: { code: string; message?: string; details?: string } }) =>
    ({ rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) }) as never;

  it("เรียก RPC ด้วยพารามิเตอร์ตาม contract · คืน changed/ชื่อ", async () => {
    const c = client({ data: { customer_id: "k1", name: "บริษัท ข", changed: true } });
    const r = await renameCustomerForRenewal(c, "ct1", "บริษัท ข");
    expect((c as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("rename_customer_for_renewal", {
      p_contract_id: "ct1",
      p_name: "บริษัท ข",
      p_confirm_duplicate: false,
    });
    expect(r).toEqual({ ok: true, changed: true, name: "บริษัท ข" });
    const same = await renameCustomerForRenewal(client({ data: { name: "บริษัท ก", changed: false } }), "ct1", "บริษัท ก");
    expect(same.ok && same.changed).toBe(false);
  });
  it("CN002 ชื่อชน → คืนรายชื่อให้ถามยืนยัน · ส่งซ้ำด้วย confirm=true", async () => {
    const details = JSON.stringify([{ customer_id: "k2", name: "บริษัท ข", customer_type: null, latest_contract_no: "CT26-0000001" }]);
    const r = await renameCustomerForRenewal(client({ error: { code: "CN002", details } }), "ct1", "บริษัท ข");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.duplicates).toHaveLength(1);
    expect(buildRenameDuplicateText("บริษัท ข", r.duplicates ?? [])).toContain("CT26-0000001");
    const c = client({ data: { name: "บริษัท ข", changed: true } });
    await renameCustomerForRenewal(c, "ct1", "บริษัท ข", true);
    expect((c as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("rename_customer_for_renewal", expect.objectContaining({ p_confirm_duplicate: true }));
  });
  it("CN001 / CN003 / 42501 แปลเป็นไทย", async () => {
    expect((await renameCustomerForRenewal(client({ error: { code: "CN001" } }), "ct1", "x") as { error: string }).error).toMatch(/Renew/);
    expect(describeDbError({ code: "CN003" })).toMatch(/ชื่อลูกค้า/);
  });
});
