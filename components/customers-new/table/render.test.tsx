import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { checkDraft, createDraft } from "../draftRow";
import { FilterBar } from "../FilterBar";
import { SaveBar } from "../SaveBar";
import type { MasterData } from "../types";
import { TD, TH } from "./columns";
import { DraftTableRow } from "./DraftTableRow";
import { TableHeader } from "./TableHeader";

describe("TableHeader", () => {
  const html = renderToStaticMarkup(
    <table>
      <TableHeader />
    </table>,
  );
  it("มี 24 คอลัมน์ และคง data-tour ของบทเรียน", () => {
    expect(html.match(/<th /g)).toHaveLength(24);
    for (const tour of ["new-form", "new-tier", "cust-upload"]) {
      expect(html).toContain(`data-tour="${tour}"`);
    }
  });
  it("หัวคอลัมน์ทุกช่องจัดกึ่งกลาง ไม่มี text-left/right ซ้อน", () => {
    const classes = [...html.matchAll(/<th [^>]*class="([^"]*)"/g)].map((m) => m[1]!.split(" "));
    expect(classes).toHaveLength(24);
    for (const c of classes) {
      expect(c).toContain("text-center");
      expect(c).not.toContain("text-left");
      expect(c).not.toContain("text-right");
    }
  });
});

describe("เส้นตาราง", () => {
  it("เส้นตั้งใช้ --border · เส้นนอนใช้ --border-strong · เซลล์สุดท้ายไม่มีเส้นขวา", () => {
    for (const c of ["border-r", "border-r-border", "border-b", "border-b-border-strong", "last:border-r-0"]) {
      expect(TD.split(" ")).toContain(c);
    }
  });
  it("หัวตารางค้างวาดเส้นตั้ง/นอนด้วยเงา inset (border เลื่อนหายตอน sticky) · ช่องสุดท้ายเหลือเส้นล่าง", () => {
    expect(TH).toContain("shadow-[inset_-1px_0_0_var(--border),inset_0_-1px_0_var(--border)]");
    expect(TH).toContain("last:shadow-[inset_0_-1px_0_var(--border)]");
  });
});

describe("FilterBar — ไม่มีปุ่มเพิ่มแถว", () => {
  it("เหลือเฉพาะตัวกรอง (ปุ่มเพิ่มแถวอยู่ใต้ตารางที่เดียว)", () => {
    const html = renderToStaticMarkup(
      <FilterBar
        month="2026-12"
        monthChoices={["2026-12"]}
        master={{ zones: [] } as unknown as MasterData}
        filters={{ zoneId: "", branchId: "", status: "", search: "" }}
        setFilters={() => {}}
        filtersActive
        branchChoices={[]}
        onMonthChange={() => {}}
      />,
    );
    expect(html).toContain("เดือนเปิดงาน");
    expect(html).toContain("ล้างตัวกรอง");
    expect(html).not.toContain("เพิ่มแถว");
  });
});

describe("DraftTableRow — ปุ่มเอาแถวร่างออกเป็นถังขยะสีแดง", () => {
  it("คง aria-label/title เดิม", () => {
    const d = createDraft();
    const master = {
      branches: [],
      zones: [],
      teams: [],
      customerTypes: [],
      tierRules: [],
      renewPolicy: { unlinkedOpen: false, unlinkedUntil: null },
    } as unknown as MasterData;
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          <DraftTableRow
            rowNo={3}
            d={d}
            c={checkDraft(d, [], undefined)}
            branchName=""
            branchBad={false}
            err={() => false}
            tier={null}
            warn={null}
            showErrors={false}
            master={master}
            sellers={[]}
            onPatch={() => {}}
            onFile={() => {}}
            onRenewal={() => {}}
            onRemove={() => {}}
          />
        </tbody>
      </table>,
    );
    const btn = html.split("<button").find((b) => b.includes('aria-label="เอาแถวที่ 3 ออก"'))!;
    expect(btn).toContain('title="เอาแถวนี้ออก (ยังไม่บันทึก)"');
    expect(btn).toContain("text-danger");
    expect(btn).toContain('data-icon="trash"');
    expect(btn).not.toContain("✕");
  });
});

describe("SaveBar", () => {
  const base = {
    readyCount: 1,
    draftCount: 2,
    saving: false,
    pendingFileCount: 0,
    onAddRow: () => {},
    onSaveAll: () => {},
  };
  it("ไม่มีแถวร่างเลย ปุ่มเพิ่มแถวใต้ตารางยังแสดงและกดได้", () => {
    const html = renderToStaticMarkup(<SaveBar {...base} readyCount={0} draftCount={0} />);
    const add = html.split("<button").find((b) => b.includes("เพิ่มแถว"))!;
    expect(add).not.toContain("disabled=");
  });
  it("แสดงแถบ + ปุ่มบันทึก (data-tour new-save) และไม่เตือนไฟล์เมื่อไม่มีไฟล์รอ", () => {
    const html = renderToStaticMarkup(<SaveBar {...base} />);
    expect(html).toContain('data-testid="save-bar"');
    expect(html).toContain('data-tour="new-save"');
    expect(html).not.toContain('role="status"');
  });
  it("เตือนจำนวนไฟล์ที่รอบันทึก", () => {
    const html = renderToStaticMarkup(<SaveBar {...base} pendingFileCount={3} />);
    expect(html).toContain("มีไฟล์รอบันทึก 3 ไฟล์");
  });
});

describe("SaveBar — ปุ่มเพิ่มแถวต้องเรียก onAddRow จริง (กันบั๊ก () => onAddRow)", () => {
  it("ไม่มีรูปแบบ () => onAddRow ที่คืนฟังก์ชันโดยไม่เรียก", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const f of ["SaveBar.tsx"]) {
      const src = readFileSync(join(__dirname, "..", f), "utf8");
      expect(src).not.toMatch(/=>\s*onAddRow\s*[}\)]/);
      expect(src).toMatch(/onClick=\{onAddRow\}|onAddRow\(\)/);
    }
  });
});
