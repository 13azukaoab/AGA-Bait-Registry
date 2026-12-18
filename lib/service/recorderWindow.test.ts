import { describe, expect, it } from "vitest";

import { currentBangkokMonth, monthChoices } from "./months";
import {
  RW001_MESSAGE,
  canEditDated,
  clampNotice,
  dateOutsideWindowMessage,
  isInRecorderWindow,
  isWindowRestricted,
  monthOptionsFor,
  recorderWindowLabel,
  recorderWindowMonths,
  resolveMonthForRole,
} from "./recorderWindow";

describe("recorderWindowMonths", () => {
  it("ธ.ค. 2026 → ธ.ค. / พ.ย. / ต.ค. (ใหม่→เก่า)", () => {
    expect(recorderWindowMonths("2026-12")).toEqual(["2026-12", "2026-11", "2026-10"]);
  });
  it("ข้ามปี: ม.ค. 2027 → ม.ค. 2027 / ธ.ค. 2026 / พ.ย. 2026", () => {
    expect(recorderWindowMonths("2027-01")).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
  it("ข้ามปี: ก.พ. 2027 → ก.พ. / ม.ค. / ธ.ค. 2026", () => {
    expect(recorderWindowMonths("2027-02")).toEqual(["2027-02", "2027-01", "2026-12"]);
  });
});

describe("isInRecorderWindow", () => {
  it("ธ.ค. 2026: ต.ค.–ธ.ค. อยู่ในหน้าต่าง (ทั้งรูปแบบวันและเดือน)", () => {
    expect(isInRecorderWindow("2026-10-01", "2026-12")).toBe(true);
    expect(isInRecorderWindow("2026-11-30", "2026-12")).toBe(true);
    expect(isInRecorderWindow("2026-12-31", "2026-12")).toBe(true);
    expect(isInRecorderWindow("2026-10", "2026-12")).toBe(true);
  });
  it("ธ.ค. 2026: ก.ย. (เดือน −3) อยู่นอกหน้าต่าง", () => {
    expect(isInRecorderWindow("2026-09-30", "2026-12")).toBe(false);
    expect(isInRecorderWindow("2026-09", "2026-12")).toBe(false);
  });
  it("เดือนอนาคตอยู่นอกหน้าต่าง · วันอนาคตในเดือนปัจจุบันยังอยู่ในหน้าต่าง", () => {
    expect(isInRecorderWindow("2027-01-01", "2026-12")).toBe(false);
    expect(isInRecorderWindow("2026-12-31", "2026-12")).toBe(true);
  });
  it("ข้ามปี: ม.ค. 2027 → พ.ย. 2026 ได้ · ต.ค. 2026 ไม่ได้", () => {
    expect(isInRecorderWindow("2026-11-01", "2027-01")).toBe(true);
    expect(isInRecorderWindow("2026-10-31", "2027-01")).toBe(false);
  });
  it("ค่าว่าง = true (ช่องว่างมีข้อความของตัวเอง) · รูปแบบผิด = false", () => {
    expect(isInRecorderWindow("", "2026-12")).toBe(true);
    expect(isInRecorderWindow("abc", "2026-12")).toBe(false);
    expect(isInRecorderWindow("2026-13-01", "2026-12")).toBe(false);
  });
});

describe("เส้นแบ่งเที่ยงคืนเวลาไทย (Asia/Bangkok = UTC+7)", () => {
  it("31 ธ.ค. 2026 23:59:59 เวลาไทย (16:59:59 UTC) ยังเป็น ธ.ค. → ต.ค. ยังแก้ได้", () => {
    const cur = currentBangkokMonth(new Date("2026-12-31T16:59:59Z"));
    expect(cur).toBe("2026-12");
    expect(isInRecorderWindow("2026-10-15", cur)).toBe(true);
  });
  it("1 ม.ค. 2027 00:00 เวลาไทย (17:00 UTC) → ม.ค. → ต.ค. หลุดหน้าต่างทันที", () => {
    const cur = currentBangkokMonth(new Date("2026-12-31T17:00:00Z"));
    expect(cur).toBe("2027-01");
    expect(isInRecorderWindow("2026-10-15", cur)).toBe(false);
    expect(isInRecorderWindow("2026-11-01", cur)).toBe(true);
  });
  it("30 พ.ย. 2026 17:00 UTC = 1 ธ.ค. เวลาไทย → ก.ย. หลุด", () => {
    const cur = currentBangkokMonth(new Date("2026-11-30T17:00:00Z"));
    expect(cur).toBe("2026-12");
    expect(isInRecorderWindow("2026-09-30", cur)).toBe(false);
  });
});

describe("บทบาท", () => {
  it("จำกัดเฉพาะ recorder", () => {
    expect(isWindowRestricted("recorder")).toBe(true);
    expect(isWindowRestricted("host")).toBe(false);
    expect(isWindowRestricted("admin")).toBe(false);
    expect(isWindowRestricted("viewer")).toBe(false);
  });
  it("canEditDated: host แก้เดือนเก่า/อนาคตได้ · recorder ไม่ได้", () => {
    expect(canEditDated("host", "2024-01-01", "2026-12")).toBe(true);
    expect(canEditDated("host", "2027-01-01", "2026-12")).toBe(true);
    expect(canEditDated("recorder", "2026-09-30", "2026-12")).toBe(false);
    expect(canEditDated("recorder", "2026-10-01", "2026-12")).toBe(true);
  });
});

describe("ช่องเดือน + อ่าน ?month=", () => {
  it("host ได้ชุดเดิม (เดือนหน้า + ย้อนหลัง 24 เดือน) ไม่เปลี่ยน", () => {
    expect(monthOptionsFor("host", "2026-12")).toEqual(monthChoices("2026-12"));
  });
  it("recorder ได้ 3 เดือนในหน้าต่าง (ไม่มีเดือนหน้า)", () => {
    expect(monthOptionsFor("recorder", "2026-12")).toEqual(["2026-12", "2026-11", "2026-10"]);
  });
  it("recorder: เดือนนอกหน้าต่าง → เดือนปัจจุบัน + clampedFrom", () => {
    expect(resolveMonthForRole("2026-08", "2026-12", "recorder")).toEqual({ month: "2026-12", clampedFrom: "2026-08" });
    expect(resolveMonthForRole("2027-01", "2026-12", "recorder")).toEqual({ month: "2026-12", clampedFrom: "2027-01" });
  });
  it("recorder: เดือนในหน้าต่าง = ใช้ตามนั้น · ว่าง/ผิดรูปแบบ = เดือนปัจจุบันไม่แจ้ง", () => {
    expect(resolveMonthForRole("2026-10", "2026-12", "recorder")).toEqual({ month: "2026-10", clampedFrom: null });
    expect(resolveMonthForRole(undefined, "2026-12", "recorder")).toEqual({ month: "2026-12", clampedFrom: null });
    expect(resolveMonthForRole("abc", "2026-12", "recorder")).toEqual({ month: "2026-12", clampedFrom: null });
  });
  it("host: เหมือน resolveMonth เดิม (ย้อน 24 เดือนได้ · นอกช่วง = เดือนปัจจุบันไม่แจ้ง)", () => {
    expect(resolveMonthForRole("2026-08", "2026-12", "host")).toEqual({ month: "2026-08", clampedFrom: null });
    expect(resolveMonthForRole("2027-01", "2026-12", "host")).toEqual({ month: "2027-01", clampedFrom: null });
    expect(resolveMonthForRole("2020-01", "2026-12", "host")).toEqual({ month: "2026-12", clampedFrom: null });
  });
});

describe("ข้อความ", () => {
  it("RW001 ตรงกับ HINT ของฐานข้อมูล", () => {
    expect(RW001_MESSAGE).toBe("หัวหน้างานแก้ไขย้อนหลังได้ไม่เกิน 3 เดือน (เดือนนี้และ 2 เดือนก่อน) · ติดต่อ PM/OM");
  });
  it("ป้ายช่วงหน้าต่าง + ข้อความปัดเดือน/วันที่", () => {
    expect(recorderWindowLabel("2026-12")).toBe("ตุลาคม 2026 – ธันวาคม 2026");
    expect(clampNotice("2026-08", "2026-12").title).toContain("สิงหาคม 2026");
    expect(dateOutsideWindowMessage("2027-01")).toContain("พฤศจิกายน 2026 – มกราคม 2027");
  });
});
