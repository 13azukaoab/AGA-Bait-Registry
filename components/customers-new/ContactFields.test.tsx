import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ContactSubRow, ContactToggle, contactRowId } from "./ContactFields";
import { checkDraft, createDraft } from "./draftRow";
import type { DraftRow, ExistingContact, RenewalLink } from "./types";

const branches = [{ id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "เขต 1" }];
const link: RenewalLink = {
  contractId: "old",
  contractNo: "CT25-1",
  customerId: "cust-1",
  customerName: "บจก. เดิม",
  branchId: "b1",
};
const exFull: ExistingContact = {
  customerId: "cust-1",
  address: "12 ถ.เดิม",
  contactName: "",
  phones: [{ phone: "02-123-4567", label: "ฝ่ายบัญชี" }],
};

function row(over: Partial<DraftRow> = {}): DraftRow {
  return { ...createDraft(), branchText: "นครปฐม", ...over };
}
const toggle = (d: DraftRow) =>
  renderToStaticMarkup(<ContactToggle d={d} c={checkDraft(d, branches, undefined)} onToggle={() => {}} />);
const sub = (d: DraftRow, showErrors = false) =>
  renderToStaticMarkup(
    <table>
      <tbody>
        <ContactSubRow d={d} c={checkDraft(d, branches, undefined)} showErrors={showErrors} colSpan={24} onPatch={() => {}} />
      </tbody>
    </table>,
  );

describe("ContactToggle", () => {
  it("ปุ่มมี aria-expanded / aria-controls ชี้แถวย่อย", () => {
    const d = row({ key: "k1" });
    const html = toggle(d);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain(`aria-controls="${contactRowId("k1")}"`);
    expect(toggle(row({ key: "k1", contactOpen: true }))).toContain('aria-expanded="true"');
  });
  it("ลูกค้าใหม่ขาด → ชิป 'ขาด ที่อยู่ · เบอร์โทร' เฉพาะส่วนที่ขาด", () => {
    expect(toggle(row())).toContain("ขาด ที่อยู่ · เบอร์โทร");
    expect(toggle(row({ address: "x" }))).toContain("ขาด เบอร์โทร");
  });
  it("Renew ลูกค้าเดิมไม่มีข้อมูล → ชิปเตือน · มีครบ → สรุป", () => {
    const empty = row({
      saleType: "renew",
      renewal: link,
      existingContact: { customerId: "cust-1", address: "", contactName: "", phones: [] },
    });
    expect(toggle(empty)).toContain("ลูกค้าเดิมยังไม่มีที่อยู่/เบอร์");
    const full = row({ saleType: "renew", renewal: link, existingContact: exFull });
    expect(toggle(full)).toContain("1 เบอร์");
    expect(toggle(full)).not.toContain("ลูกค้าเดิมยังไม่มี");
  });
});

describe("ContactSubRow", () => {
  it("แถวเต็มความกว้าง (colSpan) + เนื้อหา sticky left-0 กว้าง 100cqw + textarea ≤300 + ช่องผู้ติดต่อ ≤80", () => {
    const html = sub(row({ key: "k2" }));
    expect(html).toContain('colSpan="24"');
    expect(html).toContain("sticky left-0");
    expect(html).toContain("100cqw");
    expect(html).toContain('maxLength="300"');
    expect(html).toContain('maxLength="80"');
    expect(html).toContain('maxLength="40"');
    expect(html).toContain("+ เพิ่มเบอร์");
    expect(html).toContain(`id="${contactRowId("k2")}"`);
  });
  it("ขอบแดงเฉพาะเมื่อกดบันทึก (showErrors) และมีข้อความช่อง", () => {
    expect(sub(row())).not.toContain("border-danger");
    const html = sub(row(), true);
    expect(html).toContain("border-danger");
    expect(html).toContain("ใส่ที่อยู่ของลูกค้า");
    expect(html).toContain("ใส่เบอร์โทรอย่างน้อย 1 เบอร์");
  });
  it("Renew ลูกค้าเดิม: แสดงอ่านอย่างเดียว + หมายเหตุ · ช่องที่ว่าง (ผู้ติดต่อ) แก้ได้", () => {
    const html = sub(row({ saleType: "renew", renewal: link, existingContact: exFull }));
    expect(html).toContain("12 ถ.เดิม");
    expect(html).toContain("02-123-4567");
    expect(html).toContain("แก้ได้ที่หน้ารายละเอียดลูกค้า");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("+ เพิ่มเบอร์");
    expect(html).toContain('maxLength="80"'); // ผู้ติดต่อของลูกค้าเดิมว่าง → กรอกได้
  });
});
