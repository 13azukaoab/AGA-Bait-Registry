import { describe, expect, it } from "vitest";

import { customerDetailHref, serviceReturnHref, customerLinkContexts } from "./customerLink";

const CUS = "0b6f3c1e-1111-4a2b-9c3d-aaaaaaaaaaaa";
const CON = "7d2e9a40-2222-4b3c-8d4e-bbbbbbbbbbbb";

describe("customerDetailHref", () => {
  it("ไม่มี context = ลิงก์เปล่า", () => {
    expect(customerDetailHref(CUS)).toBe(`/customers/${CUS}`);
  });

  it("ชื่อลูกค้าทั่วไป → แท็บสัญญา + id สัญญา", () => {
    expect(customerDetailHref(CUS, customerLinkContexts.contract(CON))).toBe(`/customers/${CUS}?tab=contracts&contract=${CON}`);
  });

  it("ตกบริการ → แท็บประวัติทำบริการ + id สัญญา", () => {
    expect(customerDetailHref(CUS, customerLinkContexts.missed(CON))).toBe(`/customers/${CUS}?tab=visits&contract=${CON}`);
  });

  it("AG รอถอด → แท็บสถานี กรอง AG + pending_removal (ไม่มีป้ายจุดใน URL)", () => {
    const href = customerDetailHref(CUS, customerLinkContexts.agPendingRemoval(CON));
    expect(href).toBe(`/customers/${CUS}?tab=stations&contract=${CON}&status=pending_removal&type=AG`);
    expect(href).not.toContain("station=");
  });

  it("id ลูกค้าไม่ใช่ UUID / ว่าง → null (ไม่ทำลิงก์พัง)", () => {
    expect(customerDetailHref("abc")).toBeNull();
    expect(customerDetailHref("")).toBeNull();
    expect(customerDetailHref(null)).toBeNull();
    expect(customerDetailHref(undefined)).toBeNull();
    expect(customerDetailHref("../admin")).toBeNull();
    expect(customerDetailHref(`${CUS}/../x`)).toBeNull();
  });

  it("id สัญญาไม่ใช่ UUID → ตัดทิ้ง ไม่ส่งต่อใน query", () => {
    expect(customerDetailHref(CUS, { tab: "visits", contractId: "ชื่อบริษัท" })).toBe(`/customers/${CUS}?tab=visits`);
  });

  it("แปลง id เป็นตัวพิมพ์เล็ก", () => {
    expect(customerDetailHref(CUS.toUpperCase())).toBe(`/customers/${CUS}`);
  });

  it("query มีเฉพาะ id/enum — ไม่มีอักขระไทย/ช่องว่าง", () => {
    const href = customerDetailHref(CUS, customerLinkContexts.agPendingRemoval(CON)) ?? "";
    expect(href).toMatch(/^\/customers\/[0-9a-f-]+\?[a-z_=&0-9A-Z-]+$/);
  });
});

describe("มาจากหน้ากรอกผล (/service)", () => {
  const customer = "11111111-1111-4111-8111-111111111111";
  const contract = "22222222-2222-4222-8222-222222222222";
  const zone = "33333333-3333-4333-8333-333333333333";

  it("ใส่ from/zone/month ในลิงก์ และสร้างลิงก์กลับได้", () => {
    const href = customerDetailHref(customer, { tab: "contracts", contractId: contract, fromService: { zoneId: zone, month: "2026-12" } });
    expect(href).toBe(`/customers/${customer}?tab=contracts&contract=${contract}&from=service&zone=${zone}&month=2026-12`);
    expect(serviceReturnHref({ from: "service", zone, month: "2026-12", contract })).toBe(
      `/service?zone=${zone}&month=2026-12&open=${contract}`,
    );
    expect(serviceReturnHref({ from: "service", zone: "all", month: "2026-12", contract })).toContain("zone=all");
  });

  it("ค่าผิดรูปหรือไม่ได้มาจาก /service = ไม่มีปุ่มกลับ", () => {
    expect(serviceReturnHref({ zone, month: "2026-12", contract })).toBeNull();
    expect(serviceReturnHref({ from: "service", zone: "https://x.test", month: "2026-12", contract })).toBeNull();
    expect(serviceReturnHref({ from: "service", zone, month: "2026-13", contract })).toBeNull();
    expect(serviceReturnHref({ from: "service", zone, month: "2026-12", contract: "abc" })).toBeNull();
  });
});

