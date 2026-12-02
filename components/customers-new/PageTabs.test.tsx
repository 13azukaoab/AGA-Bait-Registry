/**
 * แท็บ "ตารางเปิดงาน | ปฏิทิน" ของหน้า /customers/new
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PageTabs, TabPanel } from "./PageTabs";
import { newJobsHref, parseTab, redoAfterTabSwitch, shouldSwitchTab, tabForKey } from "./tabRoute";

describe("parseTab", () => {
  it("ค่าเริ่มต้น = ตาราง · calendar = ปฏิทิน · ค่าอื่น = ตาราง", () => {
    expect(parseTab(null)).toBe("table");
    expect(parseTab(undefined)).toBe("table");
    expect(parseTab("calendar")).toBe("calendar");
    expect(parseTab("table")).toBe("table");
    expect(parseTab("CALENDAR")).toBe("table");
  });
});

describe("newJobsHref", () => {
  it("เปิดปฏิทิน: เพิ่ม tab=calendar และคงเดือน", () => {
    expect(newJobsHref("?month=2026-11", { tab: "calendar" })).toBe("/customers/new?month=2026-11&tab=calendar");
  });
  it("กลับตาราง: ลบ tab (ตาราง = ไม่มีพารามิเตอร์)", () => {
    expect(newJobsHref("?month=2026-11&tab=calendar", { tab: "table" })).toBe("/customers/new?month=2026-11");
    expect(newJobsHref("?tab=calendar", { tab: "table" })).toBe("/customers/new");
  });
  it("เปลี่ยนเดือนขณะอยู่แท็บปฏิทิน: ยังอยู่แท็บปฏิทิน", () => {
    expect(newJobsHref("month=2026-11&tab=calendar", { month: "2026-12" })).toBe(
      "/customers/new?month=2026-12&tab=calendar",
    );
  });
  it("เปลี่ยนเดือนแท็บตาราง: ไม่เติม tab · พารามิเตอร์อื่นคงอยู่", () => {
    expect(newJobsHref("", { month: "2026-12" })).toBe("/customers/new?month=2026-12");
    expect(newJobsHref("?x=1&month=2026-11", { month: "2026-12" })).toBe("/customers/new?x=1&month=2026-12");
  });
});

describe("tabForKey", () => {
  it("←/→ วนรอบ · Home/End · ปุ่มอื่นไม่ทำอะไร", () => {
    expect(tabForKey("table", "ArrowRight")).toBe("calendar");
    expect(tabForKey("calendar", "ArrowRight")).toBe("table");
    expect(tabForKey("table", "ArrowLeft")).toBe("calendar");
    expect(tabForKey("calendar", "Home")).toBe("table");
    expect(tabForKey("table", "End")).toBe("calendar");
    expect(tabForKey("table", "Enter")).toBeNull();
    expect(tabForKey("table", "ArrowDown")).toBeNull();
  });
});

describe("redoAfterTabSwitch (Next ทิ้งงาน router ที่ค้างเมื่อสลับแท็บ)", () => {
  it("ไม่มีงานค้าง = ไม่โหลดจาก server", () => {
    expect(redoAfterTabSwitch(false, null, "2026-11")).toEqual({ kind: "none" });
    expect(redoAfterTabSwitch(false, "2026-12", "2026-11")).toEqual({ kind: "none" });
  });
  it("refresh ค้าง (เช่น หลังบันทึก) = สั่ง refresh ซ้ำ", () => {
    expect(redoAfterTabSwitch(true, null, "2026-11")).toEqual({ kind: "refresh" });
    expect(redoAfterTabSwitch(true, "2026-11", "2026-11")).toEqual({ kind: "refresh" });
  });
  it("เปลี่ยนเดือนค้าง = ไปเดือนนั้นซ้ำ", () => {
    expect(redoAfterTabSwitch(true, "2026-12", "2026-11")).toEqual({ kind: "month", month: "2026-12" });
  });
});

describe("PageTabs / TabPanel (ARIA)", () => {
  const buttons = (tab: "table" | "calendar") =>
    renderToStaticMarkup(<PageTabs tab={tab} onChange={() => {}} />).split("<button").slice(1);

  it("tablist + 2 tab: aria-selected / aria-controls / roving tabindex / พื้นที่แตะ 44px", () => {
    expect(renderToStaticMarkup(<PageTabs tab="table" onChange={() => {}} />)).toContain('role="tablist"');
    const [table, calendar] = buttons("table");
    expect(table).toContain('role="tab"');
    expect(table).toContain('id="newjobs-tab-table"');
    expect(table).toContain('aria-controls="newjobs-panel-table"');
    expect(table).toContain('aria-selected="true"');
    expect(table).toContain('tabindex="0"');
    expect(table).toContain("ตารางเปิดงาน");
    expect(calendar).toContain('aria-controls="newjobs-panel-calendar"');
    expect(calendar).toContain('aria-selected="false"');
    expect(calendar).toContain('tabindex="-1"');
    expect(calendar).toContain("ปฏิทิน");
    for (const b of [table, calendar]) expect(b).toContain("max-md:min-h-11");
  });
  it("เลือกปฏิทิน: aria-selected และ tabindex ย้ายตาม", () => {
    const [table, calendar] = buttons("calendar");
    expect(table).toContain('tabindex="-1"');
    expect(calendar).toContain('aria-selected="true"');
    expect(calendar).toContain('tabindex="0"');
  });
  it("แท็บที่ไม่ได้เลือกถูกซ่อนด้วย hidden แต่เนื้อหายังอยู่ใน DOM", () => {
    const html = renderToStaticMarkup(
      <>
        <TabPanel tab="table" active="calendar">
          <input defaultValue="ร่างค้าง" />
        </TabPanel>
        <TabPanel tab="calendar" active="calendar">
          cal
        </TabPanel>
      </>,
    );
    expect(html).toContain(
      '<div role="tabpanel" id="newjobs-panel-table" aria-labelledby="newjobs-tab-table" hidden="">',
    );
    // แท็บที่เปิดอยู่: ไม่มี hidden · md ขึ้นไปกินพื้นที่ที่เหลือใต้แถบแท็บ · แท็บที่ซ่อนไม่มี class จัดวาง (ไม่ไปทับ hidden)
    expect(html).toContain(
      '<div role="tabpanel" id="newjobs-panel-calendar" aria-labelledby="newjobs-tab-calendar" class="md:flex md:min-h-0 md:flex-1 md:flex-col">',
    );
    expect(html).toContain("ร่างค้าง");
  });
  it("scroll: แท็บปฏิทินเลื่อนในแท็บเอง · แท็บตารางไม่เพิ่ม overflow (กล่องตารางเลื่อนเอง)", () => {
    const cal = renderToStaticMarkup(
      <TabPanel tab="calendar" active="calendar" scroll>
        x
      </TabPanel>,
    );
    const table = renderToStaticMarkup(
      <TabPanel tab="table" active="table">
        x
      </TabPanel>,
    );
    expect(cal).toContain("md:overflow-y-auto");
    expect(table).not.toContain("overflow");
  });
});

describe("NewContractsClient ต่อแท็บถูกต้อง", () => {
  const src = readFileSync(join(__dirname, "NewContractsClient.tsx"), "utf8").replace(/\r\n/g, "\n");
  const between = (a: string, b: string) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));

  it("ตาราง + แถบบันทึกอยู่แท็บตาราง · ปฏิทินอยู่แท็บปฏิทิน · แถบแจ้งผล/Toast อยู่นอกแท็บ", () => {
    const table = between('<TabPanel tab="table"', "</TabPanel>");
    const calendar = between('<TabPanel tab="calendar"', "</TabPanel>");
    expect(table).toContain("<TableHeader />");
    expect(table).toContain("<SaveBar");
    expect(calendar).toContain("<CalendarSection");
    expect(src.indexOf("{banner ?")).toBeLessThan(src.indexOf("<PageTabs"));
    expect(src.indexOf("<Toast")).toBeGreaterThan(src.lastIndexOf("</TabPanel>"));
  });
  it("บทสอนใช้งานบังคับแท็บตาราง", () => {
    expect(src).toContain('tutorial.running ? "table" : parseTab(searchParams.get("tab"))');
  });
  it("refresh ทุกจุดผ่าน transition (รู้ว่ามีงานค้างตอนสลับแท็บ)", () => {
    expect(src.match(/router\.refresh\(\)/g)).toHaveLength(1);
    expect(src).toContain("startRoute(() => router.refresh())");
  });
});

describe("shouldSwitchTab — เทียบกับ URL ปัจจุบัน", () => {
  it("URL ยังเป็นปฏิทิน แต่กดตาราง → สลับ · กดแท็บที่ตรงกับ URL อยู่แล้ว → ไม่ทำอะไร", () => {
    expect(shouldSwitchTab("table", "?tab=calendar", false)).toBe(true);
    expect(shouldSwitchTab("calendar", "?tab=calendar", false)).toBe(false);
    expect(shouldSwitchTab("calendar", "?month=2026-11", false)).toBe(true);
  });
  it("บทสอนกำลังเดิน → ไม่สลับ", () => {
    expect(shouldSwitchTab("calendar", "", true)).toBe(false);
  });
});
