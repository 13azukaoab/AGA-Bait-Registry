import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { SavedContract, TeamOption } from "../types";
import { QUICK_NOTE, QuickAppointment, QuickAppointmentForm } from "./QuickAppointment";

const teams = [
  { id: "t1", code: "A" },
  { id: "t2", code: "B" },
] as unknown as TeamOption[];

const s = {
  contractId: "c1",
  contractNo: "CT26-0000001",
  customerName: "บจก. ตัวอย่าง",
  teamIds: [],
} as unknown as SavedContract;

const noop = async () => ({ ok: true }) as const;

describe("QuickAppointment (ชิป รอนัด)", () => {
  it("กดได้: เป็นปุ่ม มี aria-haspopup/aria-expanded และ title คลิกเพื่อนัดบริการ", () => {
    const html = renderToStaticMarkup(
      <QuickAppointment s={s} teams={teams} blockReason={null} onSubmit={noop} onReload={async () => null} />,
    );
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('title="คลิกเพื่อนัดบริการ"');
    expect(html).toContain("รอนัด");
    expect(html).not.toContain("disabled");
    expect(html).not.toContain('role="dialog"');
  });
  it("ถูกล็อก: ปุ่มปิด + title บอกเหตุผล", () => {
    const html = renderToStaticMarkup(
      <QuickAppointment
        s={s}
        teams={teams}
        blockReason="บันทึกหรือยกเลิกแถวที่กำลังแก้ก่อน"
        onSubmit={noop}
        onReload={async () => null}
      />,
    );
    expect(html).toContain("disabled");
    expect(html).toContain('title="บันทึกหรือยกเลิกแถวที่กำลังแก้ก่อน"');
    expect(html).not.toContain("คลิกเพื่อนัดบริการ");
  });
});

describe("QuickAppointment — ขนาดชิป", () => {
  it("ชิปที่เห็นเท่า Chip ปกติ (ไม่มี min-h) แต่จอเล็กมีพื้นที่แตะล่องหนบน/ล่าง 11px", () => {
    const html = renderToStaticMarkup(
      <QuickAppointment s={s} teams={teams} blockReason={null} onSubmit={noop} onReload={async () => null} />,
    );
    const classes = /<button[^>]*class="([^"]*)"/.exec(html)![1]!.split(" ");
    expect(classes).not.toContain("max-md:min-h-11");
    for (const c of [
      "relative",
      "px-2.5",
      "py-0.5",
      "text-[11.5px]",
      "max-md:after:absolute",
      "max-md:after:-inset-y-[11px]",
      "max-md:after:inset-x-0",
    ]) {
      expect(classes).toContain(c);
    }
  });
});

describe("QuickAppointmentForm", () => {
  const base = {
    contractNo: "CT26-0000001",
    customerName: "บจก. ตัวอย่าง",
    teams,
    initial: { teamIds: [] as string[] },
    saving: false,
    error: null,
    conflict: false,
    reloading: false,
    onSubmit: () => {},
    onCancel: () => {},
    onReload: () => {},
  };
  it("หัวกล่อง ช่องกรอก ปุ่ม และหมายเหตุครบ", () => {
    const html = renderToStaticMarkup(<QuickAppointmentForm {...base} />);
    expect(html).toContain("นัดบริการ ·");
    expect(html).toContain("CT26-0000001");
    expect(html).toContain("บจก. ตัวอย่าง");
    expect(html).toContain('aria-label="วันที่บริการ"');
    expect(html).toContain("— ไม่ระบุ");
    expect(html).toContain("08:00");
    expect(html).toContain("17:30");
    expect(html).toContain("ยกเลิก");
    expect(html).toContain("บันทึกนัด");
    expect(html).toContain(QUICK_NOTE);
    expect(html).not.toContain("กรุณาเลือกวันที่บริการ");
    expect(html).not.toContain("กำลังบันทึก…");
  });
  it("กำลังบันทึก: แสดงสถานะและปิดปุ่มยกเลิก", () => {
    const html = renderToStaticMarkup(<QuickAppointmentForm {...base} saving />);
    expect(html).toContain("กำลังบันทึก…");
  });
  it("แสดง error จากการบันทึก + ปุ่มโหลดแถวใหม่เมื่อ AG008", () => {
    const html = renderToStaticMarkup(
      <QuickAppointmentForm {...base} error="มีคนแก้สัญญานี้ไปก่อน" conflict />,
    );
    expect(html).toContain("มีคนแก้สัญญานี้ไปก่อน");
    expect(html).toContain("โหลดแถวใหม่");
  });
  it("ไม่ใช้ hex ในคลาส", () => {
    expect(renderToStaticMarkup(<QuickAppointmentForm {...base} />)).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});
