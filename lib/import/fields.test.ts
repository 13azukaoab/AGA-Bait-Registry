import { describe, it, expect } from "vitest";
import {
  parseTermMonths,
  sellerColumns,
  normalizeContractNo,
  normalizeTime,
  parseSourceDate,
  normalizeTeams,
  isRetiredTeamToken,
  isRetiredTeamWarning,
  resolveTermValue,
} from "./fields";

describe("normalizeContractNo", () => {
  it("trim + uppercase + ตัดช่องว่างใน: ' ct26-0028860 ' → CT26-0028860 (มี fix)", () => {
    const r = normalizeContractNo(" ct26-0028860 ");
    expect(r.value).toBe("CT26-0028860");
    expect(r.wellFormed).toBe(true);
    expect(r.fix).toBeDefined();
  });

  it("ค่าถูกต้องอยู่แล้ว → ไม่มี fix", () => {
    const r = normalizeContractNo("CT26-0028860");
    expect(r.value).toBe("CT26-0028860");
    expect(r.fix).toBeUndefined();
  });

  it("ไม่ใช่รูปแบบสัญญาเลย → isContractNo=false (เอาไว้ skip)", () => {
    expect(normalizeContractNo("จำนวน").isContractNo).toBe(false);
    expect(normalizeContractNo("").isContractNo).toBe(false);
  });

  it("เป็นสัญญาแต่เลขไม่ครบ 7 หลัก → wellFormed=false", () => {
    const r = normalizeContractNo("CT26-12345");
    expect(r.isContractNo).toBe(true);
    expect(r.wellFormed).toBe(false);
  });
});

describe("normalizeTime", () => {
  it("13:00:00 → 13:00 (มี fix)", () => {
    const r = normalizeTime("13:00:00");
    expect(r.value).toBe("13:00");
    expect(r.fix).toBeDefined();
  });

  it("09.00 น. → 09:00", () => {
    expect(normalizeTime("09.00 น.").value).toBe("09:00");
  });

  it("9:30 → 09:30 (เติมศูนย์หน้า)", () => {
    expect(normalizeTime("9:30").value).toBe("09:30");
  });

  it("ค่าถูกต้อง 14:30 → ไม่มี fix", () => {
    const r = normalizeTime("14:30");
    expect(r.value).toBe("14:30");
    expect(r.fix).toBeUndefined();
  });

  it("ว่าง → value=null ไม่มี error (ยังไม่นัด)", () => {
    const r = normalizeTime("");
    expect(r.value).toBeNull();
    expect(r.error).toBeUndefined();
  });

  it("อ่านไม่ออก → error", () => {
    expect(normalizeTime("บ่ายโมง").error).toBeDefined();
  });
});

describe("parseSourceDate", () => {
  it("dd/mm/yyyy → ISO", () => {
    expect(parseSourceDate("11/09/2026").iso).toBe("2026-09-11");
  });

  it("yyyy-mm-dd → ISO", () => {
    expect(parseSourceDate("2026-10-20").iso).toBe("2026-10-20");
  });

  it("ปีผิดปกติ (1900) → error", () => {
    expect(parseSourceDate("26/01/1900").error).toContain("ปี");
  });

  it("วันที่ไม่มีจริง 31/11/2026 → error", () => {
    expect(parseSourceDate("31/11/2026").error).toBeDefined();
  });

  it("รูปแบบพัง 25-09/26 → error", () => {
    expect(parseSourceDate("25-09/26").error).toBeDefined();
  });

  it("ว่าง → iso=null ไม่มี error", () => {
    const r = parseSourceDate("");
    expect(r.iso).toBeNull();
    expect(r.error).toBeUndefined();
  });
});

describe("normalizeTeams", () => {
  it("M47: ทีม Sup ถูกยกเลิก — sup / หนง. / หน. ไม่ใช่ error: ไม่ใส่ทีม + เตือน", () => {
    for (const raw of ["sup", "SUP", "Sup", "sUp", " sup ", "หนง.", "หนง", "หนง .", "หน.", "s u p"]) {
      const r = normalizeTeams(raw);
      expect(r.error, raw).toBeUndefined();
      expect(r.teams, raw).toEqual([]);
      expect(r.warnings.length, raw).toBe(1);
      expect(isRetiredTeamWarning(r.warnings[0]!), raw).toBe(true);
      expect(r.warnings[0], raw).toContain("ทีม Sup ถูกยกเลิกแล้ว — นำเข้าโดยไม่ระบุทีม");
    }
  });

  it("M47: หลายทีมในช่องเดียว — ทีมอื่นยังนำเข้าปกติ เฉพาะ Sup ถูกตัด", () => {
    const r = normalizeTeams("A, sup, z");
    expect(r.error).toBeUndefined();
    expect(r.teams).toEqual(["A", "Z"]);
    expect(r.fixes).toEqual(['ทีม "z" → Z']);
    expect(r.warnings).toEqual(['ทีม Sup ถูกยกเลิกแล้ว — นำเข้าโดยไม่ระบุทีม (ค่าในไฟล์ "sup")']);
  });

  it("M47: Sup ถูกตัดก่อนเทียบรหัสจริง (แม้ตารางมีรหัส SUP) · ทีมไม่รู้จักอื่นยัง error", () => {
    expect(normalizeTeams("sup", ["A", "SUP"]).teams).toEqual([]);
    expect(normalizeTeams("sup, XYZ").error).toBeDefined();
    expect(isRetiredTeamToken("super")).toBe(false);
    expect(isRetiredTeamToken("หนงก")).toBe(false);
  });

  it("หลายทีมคั่น comma: A,E,Z", () => {
    const r = normalizeTeams("A,E,Z");
    expect(r.teams).toEqual(["A", "E", "Z"]);
    expect(r.error).toBeUndefined();
  });

  it("ตัวเล็ก o → O (มี fix)", () => {
    const r = normalizeTeams("o");
    expect(r.teams).toEqual(["O"]);
    expect(r.fixes.length).toBe(1);
  });

  it('"หลายทีม" ที่ไม่ระบุ → error', () => {
    const r = normalizeTeams("หลายทีม");
    expect(r.error).toBeDefined();
  });

  it("ทีมไม่รู้จัก → error", () => {
    expect(normalizeTeams("XYZ").error).toBeDefined();
  });

  it("ส่งรายชื่อทีมจริงจากตาราง teams: ทีมใหม่ P ผ่าน · ตัวเล็ก p → P", () => {
    const codes = ["A", "P", "X1"];
    expect(normalizeTeams("P,x1", codes).teams).toEqual(["P", "X1"]);
    expect(normalizeTeams("p", codes).fixes.length).toBe(1);
    expect(normalizeTeams("Z", codes).error).toBeDefined(); // ไม่มีทีม Z ในตาราง
  });

  it("ส่งรายชื่อทีมจริง: sup/หนง. ก็ยังเป็นคำเตือน ไม่ใช่ error", () => {
    expect(normalizeTeams("sup", ["A", "B"]).error).toBeUndefined();
    expect(normalizeTeams("หนง.", ["A", "B"]).warnings.length).toBe(1);
  });

  it("ว่าง → teams=[] ไม่มี error (ยังไม่นัด)", () => {
    const r = normalizeTeams("");
    expect(r.teams).toEqual([]);
    expect(r.error).toBeUndefined();
  });
});

describe("resolveTermValue (อ่าน 12/36 เดือนจากคอลัมน์มูลค่า)", () => {
  it("มูลค่าอยู่ช่อง 1 ปี → 12 เดือน", () => {
    const r = resolveTermValue("33426.80", "");
    expect(r.termMonths).toBe(12);
    expect(r.valueTotal).toBe(33426.8);
  });

  it("มูลค่าอยู่ช่อง 3 ปี → 36 เดือน", () => {
    const r = resolveTermValue("", "64200");
    expect(r.termMonths).toBe(36);
    expect(r.valueTotal).toBe(64200);
  });

  it("มีตัวคั่นหลักพัน: 1,234,567 → เลข", () => {
    expect(resolveTermValue("1,234,567", "").valueTotal).toBe(1234567);
  });

  it("ไม่มีมูลค่าทั้งสองช่อง → error", () => {
    expect(resolveTermValue("", "").error).toBeDefined();
  });

  it("มีมูลค่าทั้งสองช่อง → error (กำกวม)", () => {
    expect(resolveTermValue("100", "200").error).toBeDefined();
  });
});

describe("parseTermMonths (คอลัมน์ 'จำนวนเดือน' · M30)", () => {
  it("ว่าง → null (ให้อ่านจากช่องมูลค่า/วันที่)", () => {
    expect(parseTermMonths("")).toEqual({ months: null });
    expect(parseTermMonths("  ")).toEqual({ months: null });
  });
  it("จำนวนเต็ม 1–36 → ค่าเดือน (รับ '9 เดือน' ได้)", () => {
    expect(parseTermMonths("1").months).toBe(1);
    expect(parseTermMonths("9").months).toBe(9);
    expect(parseTermMonths("9 เดือน").months).toBe(9);
    expect(parseTermMonths("24").months).toBe(24);
    expect(parseTermMonths("36").months).toBe(36);
  });
  it("0 / 37 / ทศนิยม / ตัวอักษร → error", () => {
    for (const raw of ["0", "37", "5.5", "abc", "-3"]) {
      const r = parseTermMonths(raw);
      expect(r.months).toBeNull();
      expect(r.error).toMatch(/1–36/);
    }
  });
});

describe("sellerColumns — แยกชื่อผู้ขายลง sale_name / am_name ตามตำแหน่ง (DECISIONS 2.70 · เจ้าของตอบ ต1–ต2 17 พ.ย. 2026)", () => {
  it("AM → am_name (ไม่สนตัวพิมพ์/ช่องว่าง)", () => {
    expect(sellerColumns("ผู้ขายสมมติ", "AM")).toEqual({ saleName: null, amName: "ผู้ขายสมมติ" });
    expect(sellerColumns(" ผู้ขายสมมติ ", " am ")).toEqual({ saleName: null, amName: "ผู้ขายสมมติ" });
  });

  it("Sale / ตำแหน่งอื่น / ไม่พบชื่อ / ว่าง → sale_name", () => {
    for (const pos of ["Sale", "ผู้จัดการ", "ไม่พบชื่อ", ""]) {
      expect(sellerColumns("ผู้ขายสมมติ", pos)).toEqual({ saleName: "ผู้ขายสมมติ", amName: null });
    }
  });

  it("ไม่มีชื่อ → ว่างทั้ง 2 ช่อง", () => {
    expect(sellerColumns("", "AM")).toEqual({ saleName: null, amName: null });
    expect(sellerColumns("  ", "Sale")).toEqual({ saleName: null, amName: null });
  });
});
