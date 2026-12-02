/**
 * เทสส่วนแสดงผลกล่องไฟล์แนบ: ปุ่มท้ายกล่อง · แบนเนอร์ · ป้ายสถานะ (renderToStaticMarkup · ไม่มี jsdom)
 * ข้อมูลสมมติ
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FileDialogFooter, FileResultBanner, FileStatusChip } from "./FileDialogFooter";
import {
  bannerKind,
  deriveContractLabels,
  downloadHint,
  DRAFT_HOLD_LABEL,
  fileChipView,
  footerView,
  type FooterInput,
} from "./fileDialogView";

const noop = () => {};
const footer = (over: Partial<FooterInput>) =>
  footerView({ variant: "c", mode: "saved", hasFile: true, busy: false, hasError: false, canRetry: false, ...over });

describe("footerView", () => {
  it("saved มีไฟล์ → เสร็จ", () => {
    expect(footer({}).label).toBe("เสร็จ");
    expect(footer({}).disabled).toBe(false);
  });
  it("draft มีไฟล์ค้าง → เก็บไฟล์ไว้ — กลับไปกดบันทึกเข้าทะเบียน", () => {
    const v = footer({ mode: "draft" });
    expect(v.label).toBe(DRAFT_HOLD_LABEL);
    expect(v.label).toBe("เก็บไฟล์ไว้ — กลับไปกดบันทึกเข้าทะเบียน");
  });
  it("draft ไม่มีไฟล์ → ปิด · saved ไม่มีไฟล์ → ปิด", () => {
    expect(footer({ mode: "draft", hasFile: false }).label).toBe("ปิด");
    expect(footer({ hasFile: false }).label).toBe("ปิด");
  });
  it("ระหว่างอัปโหลด → กดไม่ได้ (ทั้ง 3 แบบ)", () => {
    for (const variant of ["a", "b", "c"] as const) {
      expect(footer({ variant, busy: true }).disabled).toBe(true);
    }
    expect(footer({ variant: "b", busy: true }).label).toBe("กำลังอัปโหลด…");
    expect(footer({ variant: "b", busy: true, mode: "draft" }).label).toBe("กำลังเตรียมไฟล์…");
  });
  it("ผิดพลาด + ลองใหม่ได้ → ลองใหม่ (action retry) · ลองใหม่ไม่ได้ → ปิด/เสร็จตามปกติ", () => {
    const v = footer({ hasError: true, canRetry: true });
    expect(v.label).toBe("ลองใหม่");
    expect(v.action).toBe("retry");
    expect(footer({ hasError: true, canRetry: false, hasFile: false }).label).toBe("ปิด");
  });
  it("แบบ ข: saved สำเร็จ → ✓ แนบไฟล์เรียบร้อย — ปิด", () => {
    expect(footer({ variant: "b", justUploaded: true }).label).toBe("✓ แนบไฟล์เรียบร้อย — ปิด");
  });
});

describe("bannerKind", () => {
  const base = { variant: "c", mode: "saved", busy: false, error: null, hasHeldFile: false, justUploaded: false } as const;
  it("saved สำเร็จ → saved (เขียว)", () => {
    expect(bannerKind({ ...base, justUploaded: true })).toBe("saved");
  });
  it("draft มีไฟล์ค้าง → draft (เหลือง) · ไม่มีไฟล์ → ไม่แสดง", () => {
    expect(bannerKind({ ...base, mode: "draft", hasHeldFile: true })).toBe("draft");
    expect(bannerKind({ ...base, mode: "draft" })).toBeNull();
  });
  it("busy → busy · error → ไม่แสดงแบนเนอร์ (ใช้ Alert แดง) · แบบ ก/ข ไม่มีแบนเนอร์", () => {
    expect(bannerKind({ ...base, busy: true })).toBe("busy");
    expect(bannerKind({ ...base, error: "x", justUploaded: true })).toBeNull();
    expect(bannerKind({ ...base, variant: "a", justUploaded: true })).toBeNull();
  });
});

describe("fileChipView / downloadHint / deriveContractLabels", () => {
  it("ข้อความป้ายสถานะ", () => {
    const b = { busy: false, error: false };
    expect(fileChipView({ ...b, mode: "saved", sizeBytes: 2.03 * 1024 * 1024 }).text).toBe("✓ อัปโหลดแล้ว 2.03 MB");
    expect(fileChipView({ ...b, mode: "draft" }).text).toBe("รอบันทึก · ยังไม่ได้เก็บเข้าระบบ");
    expect(fileChipView({ busy: true, error: false, mode: "saved" }).text).toBe("กำลังอัปโหลด…");
    expect(fileChipView({ busy: false, error: true, mode: "saved" }).state).toBe("error");
  });
  it("ข้อความใต้ปุ่มดาวน์โหลด", () => {
    expect(downloadHint("saved", "A_B.pdf")).toBe("ดาวน์โหลดแล้วจะได้ชื่อ: A_B.pdf");
    expect(downloadHint("draft", "")).toBe("ดาวน์โหลดได้หลังบันทึกเข้าทะเบียน");
  });
  it("แกะเลขที่สัญญา/ชื่อลูกค้าจาก title/subtitle เดิม", () => {
    expect(deriveContractLabels("ไฟล์แนบ · CT26-0030935", " คุณอนันต์ ")).toEqual({
      contractNo: "CT26-0030935",
      customerName: "คุณอนันต์",
    });
    expect(deriveContractLabels("อื่นๆ", "x").contractNo).toBe("");
  });
});

describe("markup", () => {
  const render = (over: Partial<FooterInput> & { statusText?: string }) =>
    renderToStaticMarkup(
      <FileDialogFooter
        variant="c"
        mode="saved"
        hasFile
        busy={false}
        hasError={false}
        canRetry={false}
        onClose={noop}
        onRetry={noop}
        {...over}
      />,
    );

  it("ปุ่มท้ายกล่อง: เสร็จ / เก็บไฟล์ไว้ / ปิด / disabled", () => {
    expect(render({})).toContain("เสร็จ");
    expect(render({ mode: "draft" })).toContain("เก็บไฟล์ไว้ — กลับไปกดบันทึกเข้าทะเบียน");
    expect(render({ mode: "draft", hasFile: false })).toContain(">ปิด<");
    expect(render({ busy: true })).toContain(' disabled=""');
    expect(render({})).not.toContain(' disabled=""');
  });

  it("ปุ่มสูง ≥ 44px (min-h-11) และไม่มี hex", () => {
    const html = render({});
    expect(html).toContain("min-h-11");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });

  it("แถบสถานะข้างปุ่มเฉพาะแบบ ก", () => {
    expect(render({ variant: "a", statusText: "✓ อัปโหลดแล้ว" })).toContain("✓ อัปโหลดแล้ว");
    expect(render({ variant: "c", statusText: "✓ อัปโหลดแล้ว" })).not.toContain("✓ อัปโหลดแล้ว");
  });

  it("แบนเนอร์เขียว (saved) / เหลือง (draft) ใช้ role=status", () => {
    const green = renderToStaticMarkup(
      <FileResultBanner variant="c" mode="saved" busy={false} error={null} hasHeldFile={false} justUploaded />,
    );
    expect(green).toContain('role="status"');
    expect(green).toContain("แนบไฟล์เรียบร้อยแล้ว");
    expect(green).toContain("ไฟล์ถูกเก็บในระบบแล้ว ปิดกล่องนี้ได้เลย");
    const amber = renderToStaticMarkup(
      <FileResultBanner variant="c" mode="draft" busy={false} error={null} hasHeldFile justUploaded={false} />,
    );
    expect(amber).toContain("แนบไว้แล้ว แต่ยังไม่บันทึก");
    expect(amber).toContain("ต้องกด");
    const none = renderToStaticMarkup(
      <FileResultBanner variant="a" mode="saved" busy={false} error={null} hasHeldFile={false} justUploaded />,
    );
    expect(none).toBe("");
  });

  it("ป้ายสถานะรายไฟล์", () => {
    expect(renderToStaticMarkup(<FileStatusChip mode="saved" busy={false} error={false} sizeBytes={2 * 1024 * 1024} />)).toContain(
      "✓ อัปโหลดแล้ว 2.00 MB",
    );
    expect(renderToStaticMarkup(<FileStatusChip mode="draft" busy={false} error={false} />)).toContain(
      "รอบันทึก · ยังไม่ได้เก็บเข้าระบบ",
    );
  });
});
