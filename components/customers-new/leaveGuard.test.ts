import { describe, expect, it } from "vitest";

import { createDraft } from "./draftRow";
import { leaveMessage, shouldGuardLink } from "./leaveGuard";
import { countUnsavedCustomers } from "./unsavedWork";

const cur = { origin: "https://app.test", pathname: "/customers/new", search: "?month=2026-11" };
const click = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };

describe("countUnsavedCustomers", () => {
  it("ไม่นับแถวเปล่า นับแถวที่กรอก/แนบไฟล์", () => {
    const filled = { ...createDraft(), customerName: "ทดสอบ" };
    const withFile = { ...createDraft(), pendingPdf: { file: {} } } as unknown as ReturnType<typeof createDraft>;
    expect(countUnsavedCustomers([createDraft(), filled, withFile], {})).toBe(2);
    expect(countUnsavedCustomers([], {})).toBe(0);
  });
});

describe("leaveMessage", () => {
  it("ข้อความตามที่กำหนด", () => {
    expect(leaveMessage(3)).toBe("มี 3 แถวยังไม่บันทึก — ออกจากหน้านี้ข้อมูลจะหาย");
  });
});

describe("shouldGuardLink", () => {
  it("ลิงก์ไปหน้าอื่นในแอป → ดัก", () => {
    expect(shouldGuardLink({ href: "https://app.test/customers" }, click, cur)).toBe(true);
    expect(shouldGuardLink({ href: "/customers/new?month=2026-12" }, click, cur)).toBe(true);
  });
  it("หน้าเดิม/แค่ #hash → ไม่ดัก", () => {
    expect(shouldGuardLink({ href: "https://app.test/customers/new?month=2026-11#x" }, click, cur)).toBe(false);
  });
  it("ข้ามโดเมน / เปิดแท็บใหม่ / ปุ่มกลาง / ctrl / download → ไม่ดัก", () => {
    expect(shouldGuardLink({ href: "https://other.test/" }, click, cur)).toBe(false);
    expect(shouldGuardLink({ href: "/x", target: "_blank" }, click, cur)).toBe(false);
    expect(shouldGuardLink({ href: "/x" }, { ...click, button: 1 }, cur)).toBe(false);
    expect(shouldGuardLink({ href: "/x" }, { ...click, ctrlKey: true }, cur)).toBe(false);
    expect(shouldGuardLink({ href: "/x", download: true }, click, cur)).toBe(false);
  });
});
