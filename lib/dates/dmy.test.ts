import { describe, expect, it } from "vitest";

import { autoSlashDmy, bangkokDateIso, evaluateDmyText, formatDmy, formatDmyDateTime, isWithin, parseDmy, resolveDmyInput } from "./dmy";

const iso = (t: string) => {
  const r = parseDmy(t);
  return r.ok ? r.iso : r.reason;
};

describe("parseDmy", () => {
  it("17/11/2026 → 2026-11-17", () => expect(iso("17/11/2026")).toBe("2026-11-17"));
  it("01/12/2026 = 1 ธ.ค. ไม่ใช่ 12 ม.ค.", () => expect(iso("01/12/2026")).toBe("2026-12-01"));
  it("รับ D/M/YYYY และตัวคั่น - .", () => {
    expect(iso("1/2/2026")).toBe("2026-02-01");
    expect(iso("17-11-2026")).toBe("2026-11-17");
    expect(iso("17.11.2026")).toBe("2026-11-17");
    expect(iso("  17/11/2026 ")).toBe("2026-11-17");
  });
  it("ปี 2 หลัก / 6 หลักติด → invalid (2.145 ไม่ขยายปีให้)", () => {
    expect(iso("17/11/26")).toBe("invalid");
    expect(iso("17/11/69")).toBe("invalid");
    expect(iso("01/01/00")).toBe("invalid");
    expect(iso("171126")).toBe("format");
    expect(evaluateDmyText(autoSlashDmy("171126"), { final: true }).iso).toBe("");
    expect(evaluateDmyText("17/11/69", { final: true }).error).toBe("ใส่ปี ค.ศ. ให้ครบ 4 หลัก เช่น 2026");
  });
  it("พ.ศ. (>= 2400) ไม่แปลง → invalid พร้อมบอกปี ค.ศ.", () => {
    expect(iso("17/11/2569")).toBe("invalid");
    expect(iso("29/02/2543")).toBe("invalid");
    expect(evaluateDmyText("17/11/2569", { final: true }).error).toBe("ใช้ปี ค.ศ. — 2569 คือ 2026");
  });
  it("ว่าง → empty", () => {
    expect(iso("")).toBe("empty");
    expect(iso("   ")).toBe("empty");
  });
  it("วันที่ที่ไม่มีจริง → invalid", () => {
    expect(iso("31/02/2026")).toBe("invalid");
    expect(iso("29/02/2025")).toBe("invalid");
    expect(iso("31/04/2026")).toBe("invalid");
    expect(iso("10/13/2026")).toBe("invalid");
    expect(iso("00/10/2026")).toBe("invalid");
    expect(iso("10/00/2026")).toBe("invalid");
  });
  it("ปีอธิกสุรทิน", () => {
    expect(iso("29/02/2028")).toBe("2028-02-29");
    expect(iso("29/02/2000")).toBe("2000-02-29");
    expect(iso("29/02/2100")).toBe("invalid");
  });
  it("รูปแบบผิด → format", () => {
    expect(iso("abc")).toBe("format");
    expect(iso("17/11")).toBe("format");
    expect(iso("17/11/202")).toBe("invalid"); // ปีไม่ครบ 4 หลัก
    expect(iso("2026-11-17")).toBe("format");
  });
});

describe("formatDmy", () => {
  it("ISO → DD/MM/YYYY", () => expect(formatDmy("2026-11-17")).toBe("17/11/2026"));
  it("ว่าง/ผิด → ''", () => {
    expect(formatDmy("")).toBe("");
    expect(formatDmy("2026-02-31")).toBe("");
    expect(formatDmy("17/11/2026")).toBe("");
  });
  it("round-trip", () => {
    for (const d of ["2026-01-12", "2026-12-01", "2028-02-29", "2026-11-30"]) {
      expect(parseDmy(formatDmy(d))).toEqual({ ok: true, iso: d });
    }
  });
});

describe("autoSlashDmy", () => {
  it("เติม / หลังวันและเดือนเมื่อมีตัวเลขตามมา", () => {
    expect(autoSlashDmy("1")).toBe("1");
    expect(autoSlashDmy("17")).toBe("17");
    expect(autoSlashDmy("171")).toBe("17/1");
    expect(autoSlashDmy("1711")).toBe("17/11");
    expect(autoSlashDmy("17112")).toBe("17/11/2");
    expect(autoSlashDmy("17112026")).toBe("17/11/2026");
  });
  it("ตัดตัวเลขเกินและตัวอักษรอื่น", () => {
    expect(autoSlashDmy("171120261234")).toBe("17/11/2026");
    expect(autoSlashDmy("17a11b2026")).toBe("17/11/2026");
  });
  it("ผู้ใช้พิมพ์ตัวคั่นเอง", () => {
    expect(autoSlashDmy("1/")).toBe("1/");
    expect(autoSlashDmy("1/2")).toBe("1/2");
    expect(autoSlashDmy("1/2/2026")).toBe("1/2/2026");
    expect(autoSlashDmy("17-11-2026")).toBe("17/11/2026");
    expect(autoSlashDmy("17.11.")).toBe("17/11/");
  });
  it("ไม่เกิดตัวคั่นซ้อน/นำหน้า และ idempotent", () => {
    expect(autoSlashDmy("//17")).toBe("17");
    expect(autoSlashDmy("17//11")).toBe("17/11");
    expect(autoSlashDmy("17/11/2026")).toBe("17/11/2026");
    expect(autoSlashDmy("17/11/")).toBe("17/11/");
  });
  it("ลบถอยหลังได้ (ไม่เติม / ท้ายเอง)", () => {
    expect(autoSlashDmy("17/11")).toBe("17/11");
    expect(autoSlashDmy("17/1")).toBe("17/1");
    expect(autoSlashDmy("17")).toBe("17");
  });
  it("ว่าง", () => expect(autoSlashDmy("")).toBe(""));
});

describe("ทำให้แข็งแรงขึ้น (harden)", () => {
  it("วาง ISO ปีนำหน้า → วว/ดด/ปปปป ไม่ใช่ 1112-10-20", () => {
    expect(autoSlashDmy("2010-11-12")).toBe("12/11/2010");
    expect(autoSlashDmy("2026/1/5")).toBe("05/01/2026");
    expect(autoSlashDmy("2026.11.17")).toBe("17/11/2026");
    expect(evaluateDmyText(autoSlashDmy("2010-11-12")).iso).toBe("2010-11-12");
  });
  it("เลขไทย / เลขเต็มความกว้าง", () => {
    expect(iso("1๗/11/2026")).toBe("2026-11-17");
    expect(iso("๑๗/๑๑/๒๐๒๖")).toBe("2026-11-17");
    expect(iso("๑๗/๑๑/๒๕๖๙")).toBe("invalid");
    expect(iso("１７/１１/２０２６")).toBe("2026-11-17");
    expect(autoSlashDmy("๑๗๑๑๒๐๒๖")).toBe("17/11/2026");
  });
  it("ปีนอกช่วง 2000–2100 → invalid", () => {
    expect(iso("17/11/1999")).toBe("invalid");
    expect(evaluateDmyText("17/11/1999").error).toBe("ปีต้องอยู่ระหว่าง 2000–2100");
    expect(iso("17/11/1026")).toBe("invalid");
    expect(iso("17/11/2399")).toBe("invalid");
    expect(iso("17/11/2400")).toBe("invalid");
    expect(iso("17/11/2101")).toBe("invalid");
    expect(evaluateDmyText("17/11/1026").error).toContain("ปีต้องอยู่ระหว่าง");
  });
});

describe("resolveDmyInput", () => {
  it("ว่าง → emit '' ไม่ผิด", () => {
    expect(resolveDmyInput("")).toEqual({ emit: "", error: null, invalid: false, rewriteText: null });
  });
  it("ปีไม่ครบ 4 หลักระหว่างพิมพ์ → ไม่ส่งค่า (กัน 17/11/20 → 2020-11-17 ชั่วคราว) แต่ถือว่ายังไม่ครบ", () => {
    for (const t of ["17/11/2", "17/11/20", "17/11/202"]) {
      expect(resolveDmyInput(t)).toMatchObject({ emit: null, invalid: true, error: null });
    }
    expect(resolveDmyInput("17/11/2026")).toMatchObject({ emit: "2026-11-17", invalid: false });
  });
  it("blur ปี 2 หลัก → ไม่ส่งค่า + แจ้งให้ใส่ 4 หลัก", () => {
    expect(resolveDmyInput("17/11/26", { final: true })).toEqual({
      emit: "",
      error: "ใส่ปี ค.ศ. ให้ครบ 4 หลัก เช่น 2026",
      invalid: true,
      rewriteText: null,
    });
  });
  it("blur ปี 4 หลักถูกต้อง → ส่งค่า + rewrite · พ.ศ. → ผิด", () => {
    expect(resolveDmyInput("17/11/2026", { final: true })).toMatchObject({ emit: "2026-11-17", rewriteText: "17/11/2026" });
    expect(resolveDmyInput("17/11/2569", { final: true }).error).toContain("2026");
  });
  it("ผิด: โหมดเดิมส่ง '' · โหมด hold ไม่ส่ง (ไม่ทับวันที่เดิม)", () => {
    expect(resolveDmyInput("31/04/2026")).toMatchObject({ emit: "", invalid: true });
    expect(resolveDmyInput("31/04/2026", { hold: true })).toMatchObject({ emit: null, invalid: true });
    expect(resolveDmyInput("31/04/2026", { hold: true }).error).toContain("วันที่ไม่ถูกต้อง");
  });
  it("พิมพ์ไม่ครบ (17/11) ตอน blur → ผิดรูปแบบ แต่ระหว่างพิมพ์ไม่แจ้ง", () => {
    expect(resolveDmyInput("17/11")).toMatchObject({ invalid: true, error: null });
    expect(resolveDmyInput("17/11", { final: true }).error).toContain("วว/ดด/ปปปป");
  });
  it("นอกช่วง min/max = invalid", () => {
    expect(resolveDmyInput("01/12/2026", { max: "2026-11-30", hold: true })).toMatchObject({ emit: null, invalid: true });
  });
});

describe("isWithin", () => {
  it("ตรวจช่วง", () => {
    expect(isWithin("2026-11-17", "2026-11-01", "2026-11-30")).toBe(true);
    expect(isWithin("2026-10-31", "2026-11-01")).toBe(false);
    expect(isWithin("2026-12-01", undefined, "2026-11-30")).toBe(false);
    expect(isWithin("")).toBe(true);
  });
});

describe("evaluateDmyText", () => {
  it("พิมพ์ 17112026 (หลัง autoSlash) → ISO", () => {
    expect(evaluateDmyText(autoSlashDmy("17112026"))).toEqual({ iso: "2026-11-17", error: null, complete: true });
  });
  it("31/02/2026 → error + iso ว่าง", () => {
    const r = evaluateDmyText(autoSlashDmy("31022026"));
    expect(r.iso).toBe("");
    expect(r.error).toBe("วันที่ไม่ถูกต้อง (31/02 ไม่มีจริง)");
  });
  it("ยังพิมพ์ไม่ครบ ไม่แจ้งผิดจนกว่า blur", () => {
    expect(evaluateDmyText("17/11").error).toBeNull();
    expect(evaluateDmyText("17/11", { final: true }).error).toContain("วว/ดด/ปปปป");
  });
  it("ว่าง → ไม่ error", () => {
    expect(evaluateDmyText("", { final: true })).toEqual({ iso: "", error: null, complete: false });
  });
  it("min/max", () => {
    expect(evaluateDmyText("01/01/2026", { min: "2026-11-01" }).error).toBe("ต้องไม่ก่อน 01/11/2026");
    expect(evaluateDmyText("01/12/2026", { max: "2026-11-30" }).error).toBe("ต้องไม่หลัง 30/11/2026");
    expect(evaluateDmyText("01/12/2026", { max: "2026-11-30" }).iso).toBe("");
  });
});

describe("formatDmy กับ timestamp (timestamptz → วันที่ไทย)", () => {
  it("คอลัมน์ date ไม่เลื่อน timezone", () => expect(formatDmy("2026-12-01")).toBe("01/12/2026"));
  it("ข้าม UTC เที่ยงคืน: 20:00Z ของ 30 พ.ย. = 01/12 เวลาไทย", () => {
    expect(formatDmy("2026-11-30T20:00:00Z")).toBe("01/12/2026");
    expect(formatDmy("2026-11-30T16:59:59+00:00")).toBe("30/11/2026");
    expect(formatDmy("2026-11-30T17:00:00+00:00")).toBe("01/12/2026");
  });
  it("offset +07 อยู่ในวันเดิม · ไม่มี offset ถือเป็นเวลาไทยไม่เลื่อน", () => {
    expect(formatDmy("2026-12-01T00:30:00+07:00")).toBe("01/12/2026");
    expect(formatDmy("2026-12-01T23:30:00")).toBe("01/12/2026");
    expect(formatDmy("2026-12-01 10:00:00+00")).toBe("01/12/2026");
  });
  it("null/undefined/ผิดรูปแบบ → ''", () => {
    expect(formatDmy(null)).toBe("");
    expect(formatDmy(undefined)).toBe("");
    expect(formatDmy("2026-13-01T00:00:00Z")).toBe("");
  });
});

describe("formatDmyDateTime", () => {
  it("ข้าม UTC เที่ยงคืน → 01/12/2026 03:00", () => {
    expect(formatDmyDateTime("2026-11-30T20:00:00Z")).toBe("01/12/2026 03:00");
  });
  it("รับ Date / epoch ms", () => {
    expect(formatDmyDateTime(new Date("2026-11-05T23:30:00Z"))).toBe("06/11/2026 06:30");
    expect(formatDmyDateTime(Date.parse("2026-12-31T17:00:00Z"))).toBe("01/01/2027 00:00");
  });
  it("รูปแบบ Postgres (เว้นวรรค + microseconds + +00)", () => {
    expect(formatDmyDateTime("2026-11-30 20:00:00.123456+00")).toBe("01/12/2026 03:00");
  });
  it("timestamp ไม่มี offset = เวลาไทยอยู่แล้ว · ISO date ล้วนได้แค่วันที่", () => {
    expect(formatDmyDateTime("2026-12-01T09:05:00")).toBe("01/12/2026 09:05");
    expect(formatDmyDateTime("2026-12-01")).toBe("01/12/2026");
  });
  it("ว่าง/ผิด → ''", () => {
    expect(formatDmyDateTime(null)).toBe("");
    expect(formatDmyDateTime("bad")).toBe("");
    expect(formatDmyDateTime(Number.NaN)).toBe("");
  });
});

describe("bangkokDateIso", () => {
  it("timestamp → YYYY-MM-DD ไทย", () => {
    expect(bangkokDateIso("2026-11-30T20:00:00Z")).toBe("2026-12-01");
    expect(bangkokDateIso("2026-12-01")).toBe("2026-12-01");
    expect(bangkokDateIso("x")).toBe("");
  });
});
