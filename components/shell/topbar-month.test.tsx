import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Topbar } from "./Topbar";
import { showTopbarMonth } from "./topbar-month";

// ปุ่มสอนใช้งานต้องอยู่ใต้ TutorialProvider — ไม่เกี่ยวกับช่องเดือน จึงจำลองเป็นว่าง
vi.mock("@/components/tutorial", () => ({ TutorialButton: () => null }));

describe("showTopbarMonth", () => {
  it("ซ่อนเฉพาะ /customers/new", () => {
    expect(showTopbarMonth("/customers/new")).toBe(false);
    expect(showTopbarMonth("/customers/new/")).toBe(false);
    for (const p of ["/", "/todo", "/customers", "/customers/abc", "/customers/newer", "/summary"]) {
      expect(showTopbarMonth(p), p).toBe(true);
    }
  });
});

describe("Topbar — ช่องเดือน", () => {
  const render = (props: { showMonth?: boolean; onRoleChange?: () => void }) =>
    renderToStaticMarkup(
      <Topbar
        navId="nav"
        navOpen={false}
        onToggleNav={() => {}}
        months={[{ value: "2026-12", label: "ธ.ค. 2569" }]}
        month="2026-12"
        onMonthChange={() => {}}
        role="admin"
        logoutHref="/logout"
        {...props}
      />,
    );

  it("ค่าเริ่มต้นแสดงช่องเดือน", () => {
    const html = render({});
    expect(html).toContain(">เดือน</span>");
    expect(html).toContain("<select");
  });
  it("ซ่อน: ไม่เหลือป้าย เดือน / select / กล่องเปล่าที่กินบรรทัดบนจอเล็ก", () => {
    const html = render({ showMonth: false });
    expect(html).not.toContain(">เดือน</span>");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("max-[600px]:basis-full");
  });
  it("ซ่อนเดือนแต่มีตัวสลับบทบาท: ตัวสลับยังอยู่", () => {
    const html = render({ showMonth: false, onRoleChange: () => {} });
    expect(html).toContain("ดูในมุมของ");
    expect(html).not.toContain(">เดือน</span>");
  });
});
