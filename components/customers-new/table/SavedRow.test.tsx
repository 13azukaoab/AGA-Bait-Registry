/**
 * โครงสร้าง SavedRow: ล็อกแก้ทีละแถว (ปุ่ม แก้ / ✕ / ชิป รอนัด) + แถวจางตอนมีแถวอื่นกำลังแก้
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { TIER_RULES } from "@/lib/rules/__fixtures__/tierRules";

import type { SavedContract } from "../types";
import { SavedRow, type SavedViewItem } from "./SavedRow";

// CustomerLink เรียก useRouter — ไม่มี App Router ในเทส จึงจำลองเฉพาะที่ใช้
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));

const s = {
  contractId: "c1",
  customerId: "u1",
  contractNo: "CT26-0000001",
  customerName: "บจก. ตัวอย่าง",
  customerTypeCode: "B",
  branchId: "b1",
  saleType: "new",
  status: "active",
  sellerName: "พนักงานขาย",
  sellerRole: "sale",
  isUrgent: false,
  renewedFrom: null,
  renewUnlinkedReason: null,
  mailReceivedDate: "2026-10-01",
  firstServiceDate: "",
  firstServiceTime: "",
  note: "",
  startDate: "2026-10-01",
  endDate: "2027-09-30",
  termMonths: 12,
  valueTotal: 99510,
  teamIds: [],
  files: [],
  auditCount: 0,
  auditCountFailed: false,
  createdAt: "2026-11-01T00:00:00+00:00",
  updatedAt: "2026-11-12T10:00:00+00:00",
} as unknown as SavedContract;

const v = {
  s,
  branch: null,
  warn: null,
  hasPdf: false,
  filterable: { missing: false, pendingService: true },
} as unknown as SavedViewItem;

function render(
  over: {
    anotherRowEditing?: boolean;
    role?: "host" | "admin";
    contract?: SavedContract;
    rowNo?: number;
    warn?: string;
  } = {},
) {
  const base = over.warn ? ({ ...v, warn: over.warn } as SavedViewItem) : v;
  const item = over.contract ? ({ ...base, s: over.contract } as SavedViewItem) : base;
  return renderToStaticMarkup(
    <table>
      <tbody>
        <SavedRow
          v={item}
          rowNo={over.rowNo ?? 1}
          role={over.role ?? "admin"}
          tierRules={TIER_RULES}
          typeLabel={new Map()}
          teamCode={new Map()}
          onReview={() => {}}
          onFile={() => {}}
          onHistory={() => {}}
          onEdit={() => {}}
          onRemove={() => {}}
          teams={[]}
          anotherRowEditing={over.anotherRowEditing ?? false}
          onQuickAppoint={async () => ({ ok: true })}
          onQuickReload={async () => null}
        />
      </tbody>
    </table>,
  );
}

const LOCK_TITLE = 'title="บันทึกหรือยกเลิกแถวที่กำลังแก้ก่อน"';

describe("SavedRow — แก้ทีละแถว", () => {
  it("ไม่มีแถวอื่นกำลังแก้: ปุ่ม แก้ ชิป รอนัดกดได้ แถวไม่จาง", () => {
    const html = render();
    expect(html).not.toContain(LOCK_TITLE);
    expect(html).not.toContain("opacity-60");
    expect(html).toContain('title="คลิกเพื่อนัดบริการ"');
    expect(html).toContain('title="แก้ไขสัญญานี้ (สาขาและชื่อลูกค้าแก้ไม่ได้)"');
    // ปุ่มแก้ไขเป็นไอคอนดินสอสีน้ำเงิน (ไม่ใช่ตัวอักษร "แก้") อยู่ก่อนปุ่มลบ
    expect(html).toContain('data-icon="pencil"');
    expect(html.indexOf('data-icon="pencil"')).toBeLessThan(html.indexOf('data-icon="trash"'));
    expect(html).toContain("<tr class=\"hover:bg-row-hover focus-within:bg-row-hover\">");
  });
  it("แถวลำดับคู่พื้นสลับสี · มีแถวอื่นกำลังแก้ = จางแทน", () => {
    expect(render({ rowNo: 2 })).toContain('<tr class="bg-surface-2 hover:bg-row-hover focus-within:bg-row-hover">');
    expect(render({ rowNo: 2, anotherRowEditing: true })).toContain('<tr class="opacity-60">');
  });
  it("มีแถวอื่นกำลังแก้: ปุ่ม แก้ · ลบ · ชิป รอนัด ปิดพร้อม title เดียวกัน และแถวจางไม่มี hover", () => {
    const html = render({ anotherRowEditing: true });
    // ชิปนัด 2 จุด (ช่องวันที่บริการ + ช่องสถานะ) จุดละ 2 title (ห่อ span + ปุ่ม) + ปุ่ม แก้ + ปุ่ม ลบ
    expect(html.split(LOCK_TITLE).length - 1).toBe(6);
    expect(html).toContain("opacity-60");
    expect(html).toContain('<tr class="opacity-60">');
    expect(html).not.toContain("คลิกเพื่อนัดบริการ");
  });
  it("ชิป รอนัดบริการ ในช่องสถานะเป็นปุ่มเปิดกล่องนัดด่วน (ไม่ใช่ข้อความเฉยๆ)", () => {
    const html = render();
    expect(html).toContain('aria-label="นัดบริการสัญญา CT26-0000001 (จากช่องสถานะ)"'.replace("CT26-0000001", s.contractNo));
    expect(html).toContain("รอนัดบริการ</button>");
    expect(html).toContain("รอนัด</button>");
  });
  it("มีคำเตือน + ยังไม่นัด: ช่องสถานะแสดงทั้งคำเตือนและปุ่ม รอนัดบริการ (คำเตือนไม่บังปุ่มนัด)", () => {
    const html = render({ warn: "ระยะ 181 วัน" });
    expect(html).toContain("ระยะ 181 วัน");
    expect(html).toContain("รอนัดบริการ</button>");
  });
  it("สัญญาปิดที่ไม่ใช่ host: ชิป รอนัด ปิดและบอกเหตุผลสัญญาปิด · host ยังกดได้", () => {
    const closed = { ...s, status: "closed" } as SavedContract;
    expect(render({ contract: closed })).toContain("สัญญาปิดแล้ว");
    expect(render({ contract: closed, role: "host" })).toContain('title="คลิกเพื่อนัดบริการ"');
  });
  it("มีวันบริการแล้ว: ไม่มีชิป รอนัด", () => {
    const html = render({ contract: { ...s, firstServiceDate: "2026-12-05" } as SavedContract });
    expect(html).not.toContain("รอนัด</button>");
    expect(html).toContain("05/12/2026");
  });
});

describe("SavedRow — ปุ่มท้ายแถว", () => {
  const host = { ...s, auditCount: 3 } as SavedContract;
  const button = (html: string, label: string) =>
    html.split("<button").find((b) => b.includes(`aria-label="${label}"`))!;
  const EDIT = "แก้ไขสัญญา CT26-0000001";
  const DEL = "ลบสัญญา CT26-0000001";
  const HIST = "ดูประวัติการแก้ไข CT26-0000001";

  it("ลำดับ: แก้ · ลบ · ประวัติ (คงป้ายจำนวนครั้ง)", () => {
    const html = render({ role: "host", contract: host });
    const at = [EDIT, DEL, HIST].map((l) => html.indexOf(`aria-label="${l}"`));
    expect(at[0]).toBeGreaterThan(-1);
    expect(at[1]).toBeGreaterThan(at[0]!);
    expect(at[2]).toBeGreaterThan(at[1]!);
    expect(button(html, HIST)).toContain('data-icon="history"');
    expect(button(html, HIST)).toContain(">3</span>");
    expect(html).not.toContain("⟲");
  });
  it("ปุ่มลบเป็นถังขยะสีแดง คง aria-label/title · จอเล็กสูง 44px (กันพื้นที่แตะชิปนัดล้นแถว)", () => {
    const del = button(render(), DEL);
    expect(del).toContain('data-icon="trash"');
    expect(del).toContain("text-danger");
    expect(del).toContain('title="ลบสัญญา (ได้เฉพาะที่ยังไม่มีผลบริการ)"');
    expect(del).toContain("max-md:min-h-11");
    expect(del).toContain("disabled:opacity-40");
    expect(del).not.toContain("✕");
  });
  it("ล็อกอยู่: ปุ่มลบ disabled", () => {
    expect(button(render({ anotherRowEditing: true }), DEL)).toContain('disabled=""');
  });
  it("auditCount = null (ไม่ใช่ host): ไม่มีปุ่มประวัติ", () => {
    const html = render({ contract: { ...s, auditCount: null } as unknown as SavedContract });
    expect(html).not.toContain(HIST);
    expect(html).not.toContain('data-icon="history"');
  });
  it("นับประวัติไม่สำเร็จ: ตัวแจ้งอยู่ตำแหน่งเดียวกับปุ่มประวัติ (หลังปุ่มลบ)", () => {
    const html = render({ role: "host", contract: { ...s, auditCountFailed: true } as SavedContract });
    expect(html.indexOf('aria-label="นับประวัติการแก้ไขไม่สำเร็จ"')).toBeGreaterThan(
      html.indexOf(`aria-label="${DEL}"`),
    );
  });
});
