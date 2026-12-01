import { describe, expect, it } from "vitest";

import { checkDraft, canSave, missingLabel, createDraft } from "./draftRow";
import {
  ADDRESS_IGNORED_NOTE,
  applyPickedCustomer,
  isNewCustomerRow,
  buildContactParams,
  checkContact,
  contactEditable,
  contactSummary,
  NEW_CUSTOMER_CONTACT_ERROR,
} from "./contactRules";
import { describeDbError, isContactError, parseMissingDetail } from "./errors";
import { toExistingContact } from "./existingContact";
import { buildSaveParams, parseSaveRow } from "./savePayload";
import { countUnsavedCustomers, isDraftTouched } from "./unsavedWork";
import type { DraftRow, ExistingContact, RenewalLink } from "./types";

const branches = [{ id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "เขต 1" }];
const OPEN = { unlinkedOpen: true, unlinkedUntil: null };

function base(over: Partial<DraftRow> = {}): DraftRow {
  return {
    ...createDraft(),
    contractNo: "CT26-0000001",
    customerName: "บจก. ตัวอย่าง",
    saleName: "ขาย",
    branchText: "นครปฐม",
    startDate: "2026-10-01",
    endDate: "2027-09-30",
    value1y: "99,510.00",
    ...over,
  };
}

const link: RenewalLink = {
  contractId: "old",
  contractNo: "CT25-1",
  customerId: "cust-1",
  customerName: "บจก. เดิม",
  branchId: "b1",
  oldDates: { startDate: "2025-10-01", endDate: "2026-09-30", termMonths: 12 },
};
const exFull: ExistingContact = {
  customerId: "cust-1",
  address: "12 ถ.เดิม",
  contactName: "คุณเดิม",
  phones: [{ phone: "02-123-4567", label: "" }],
};
const exEmpty: ExistingContact = { customerId: "cust-1", address: "", contactName: "", phones: [] };
const ph = (phone: string, label = "") => ({ phone, label });

describe("checkDraft — ข้อมูลติดต่อ ลูกค้าใหม่", () => {
  it("ขาดทั้งคู่ → บล็อก + ข้อความ + ชิป 'ขาด ที่อยู่ · เบอร์โทร'", () => {
    const c = checkDraft(base(), branches, undefined, { policy: OPEN });
    expect(canSave(c)).toBe(false);
    expect(c.errors.contact).toBe(NEW_CUSTOMER_CONTACT_ERROR);
    expect(c.contactMissing).toEqual({ address: true, phone: true });
    expect(missingLabel(c)).toBe("ขาด ที่อยู่ · เบอร์โทร");
  });
  it("ขาดเฉพาะเบอร์ → ชิปบอกเฉพาะเบอร์โทร", () => {
    const c = checkDraft(base({ address: "99/1" }), branches, undefined, { policy: OPEN });
    expect(c.contactMissing).toEqual({ address: false, phone: true });
    expect(missingLabel(c)).toBe("ขาด เบอร์โทร");
  });
  it("เบอร์ที่ผิดรูปแบบไม่นับเป็นเบอร์ (ขาดเบอร์ + ผิดรูปแบบ)", () => {
    const c = checkDraft(base({ address: "99/1", phones: [ph("123")] }), branches, undefined, { policy: OPEN });
    expect(c.contactMissing.phone).toBe(true);
    expect(c.errors.contactFormat).toBeTruthy();
    expect(canSave(c)).toBe(false);
  });
  it("ครบ (ที่อยู่ + เบอร์ที่ถูกต้อง) → บันทึกได้ · ชื่อผู้ติดต่อไม่บังคับ", () => {
    const c = checkDraft(base({ address: "99/1", phones: [ph("081-234-5678")] }), branches, undefined, { policy: OPEN });
    expect(canSave(c)).toBe(true);
    expect(c.errors.contact).toBeUndefined();
  });
  it("เบอร์ซ้ำ (ตัวเลขเดียวกัน) / เกิน 10 / ที่อยู่ยาวเกิน / ป้ายยาวเกิน → บล็อก", () => {
    const ok = { address: "99/1" };
    expect(checkContact(base({ ...ok, phones: [ph("081-234-5678"), ph("0812345678")] })).formatError).toMatch(/ซ้ำ/);
    const eleven = Array.from({ length: 11 }, (_, i) => ph(`0812345${String(i).padStart(3, "0")}`));
    expect(checkContact(base({ ...ok, phones: eleven })).formatError).toMatch(/10/);
    expect(checkContact(base({ address: "ก".repeat(301), phones: [ph("0812345678")] })).formatError).toMatch(/300/);
    expect(checkContact(base({ ...ok, phones: [ph("0812345678", "ก".repeat(41))] })).formatError).toMatch(/40/);
  });
  it("แถวเบอร์ว่างไม่นับ/ไม่ผิด", () => {
    const c = checkContact(base({ address: "x", phones: [ph(""), ph("081-234-5678")] }));
    expect(c.formatError).toBeNull();
    expect(c.missing.phone).toBe(false);
  });
  it("Renew ไม่ผูกสัญญาเก่า = ลูกค้าใหม่ ต้องกรอกเหมือน New", () => {
    const c = checkDraft(base({ saleType: "renew", renewUnlinkedReason: "ไม่อยู่ในระบบ" }), branches, undefined, {
      policy: OPEN,
    });
    expect(c.errors.contact).toBe(NEW_CUSTOMER_CONTACT_ERROR);
  });
  it("โหมดแก้ไม่ตรวจข้อมูลติดต่อ · skipContact (ตัวนำเข้า) ข้ามด่านนี้", () => {
    expect(checkDraft(base(), branches, undefined, { isEdit: true }).errors.contact).toBeUndefined();
    expect(checkDraft(base(), branches, undefined, { policy: OPEN, skipContact: true }).errors.contact).toBeUndefined();
  });
});

describe("checkDraft — Renew ผูกลูกค้าเดิม (เติมช่องว่างเท่านั้น)", () => {
  const renew = (over: Partial<DraftRow>) =>
    base({ saleType: "renew", renewal: link, startDate: "2026-10-05", endDate: "2027-10-04", ...over });

  it("ลูกค้าเดิมมีครบ → ไม่บังคับ ไม่เตือน · ช่องอ่านอย่างเดียว", () => {
    const d = renew({ existingContact: exFull });
    const c = checkDraft(d, branches, undefined, { policy: OPEN });
    expect(c.errors.contact).toBeUndefined();
    expect(c.contactWarn).toBe(false);
    expect(contactEditable(d)).toEqual({ address: false, phones: false, contactName: false });
  });
  it("ลูกค้าเดิมไม่มีที่อยู่/เบอร์ → เตือนเฉยๆ (บันทึกได้) · ช่องแก้ได้", () => {
    const d = renew({ existingContact: exEmpty });
    const c = checkDraft(d, branches, undefined, { policy: OPEN });
    expect(c.errors.contact).toBeUndefined();
    expect(c.contactWarn).toBe(true);
    expect(canSave(c)).toBe(true);
    expect(contactEditable(d)).toEqual({ address: true, phones: true, contactName: true });
  });
  it("เติมครบแล้ว → ไม่เตือน", () => {
    const d = renew({ existingContact: exEmpty, address: "99/1", phones: [ph("081-234-5678")] });
    expect(checkDraft(d, branches, undefined, { policy: OPEN }).contactWarn).toBe(false);
  });
  it("เติมที่อยู่อย่างเดียว (เบอร์ยังว่าง) → ยังเตือน", () => {
    const d = renew({ existingContact: exEmpty, address: "99/1" });
    expect(checkContact(d).renewWarn).toBe(true);
  });
  it("ยังโหลดข้อมูลเดิมไม่ได้ → ไม่บังคับ ไม่เตือน", () => {
    const c = checkContact(renew({}));
    expect(c.missing).toEqual({ address: false, phone: false });
    expect(c.renewWarn).toBe(false);
  });
  it("existingContact ของลูกค้าคนอื่น (ค้างจากสัญญาเก่าที่เปลี่ยนไป) ถูกเมินเฉย", () => {
    const d = renew({ existingContact: { ...exFull, customerId: "other" } });
    expect(contactEditable(d).address).toBe(true);
  });
});

describe("buildContactParams / buildSaveParams", () => {
  const filled = base({
    address: "  99/1 ถ.สมมติ ",
    contactName: " คุณสมศรี ",
    phones: [ph(" 0812345678 ", " ฝ่ายบัญชี "), ph("081-234-5678"), ph(""), ph("02-123-4567")],
  });
  const values = { branchId: "b1", termMonths: 12, valueTotal: 99510, endDate: "2027-09-30" };

  it("ลูกค้าใหม่: ส่งทั้ง 3 ค่า ตัดช่องว่าง ตัดซ้ำ ตัดแถวว่าง · ป้ายว่างไม่ส่ง", () => {
    expect(buildContactParams(filled, false)).toEqual({
      p_address: "99/1 ถ.สมมติ",
      p_contact_name: "คุณสมศรี",
      p_phones: [{ phone: "0812345678", label: "ฝ่ายบัญชี" }, { phone: "02-123-4567" }],
    });
    expect(buildSaveParams(filled, values)).toMatchObject({ p_address: "99/1 ถ.สมมติ", p_contact_name: "คุณสมศรี" });
  });
  it("งานใหม่ไม่มีเบอร์ → p_phones = [] เสมอ · ที่อยู่/ผู้ติดต่อว่างไม่ส่ง", () => {
    const p = buildSaveParams(base(), values);
    expect(p.p_phones).toEqual([]);
    expect("p_address" in p || "p_contact_name" in p).toBe(false);
  });
  it("โหมดแก้ (contractId) ไม่ส่ง 3 ค่า", () => {
    const p = buildSaveParams(filled, values, { contractId: "c1", expectedUpdatedAt: "t" });
    expect("p_address" in p || "p_contact_name" in p || "p_phones" in p).toBe(false);
    expect(buildContactParams(filled, true)).toEqual({});
  });
  it("Renew ลูกค้าเดิมมีที่อยู่/เบอร์/ผู้ติดต่อ → ไม่ส่งที่อยู่/ผู้ติดต่อ (กัน 22023) · p_phones = []", () => {
    const d = { ...filled, saleType: "renew" as const, renewal: link, existingContact: exFull };
    expect(buildContactParams(d, false)).toEqual({ p_phones: [] });
  });
  it("Renew ลูกค้าเดิมว่าง → ส่งเฉพาะที่เติม", () => {
    const d = { ...base({ saleType: "renew", renewal: link, existingContact: exEmpty }), address: "99/1", phones: [ph("0812345678")] };
    expect(buildContactParams(d, false)).toEqual({ p_address: "99/1", p_phones: [{ phone: "0812345678" }] });
  });
  it("Renew ที่ลูกค้าเดิมมีแค่ที่อยู่ → ส่งเบอร์ที่เติม ไม่ส่งที่อยู่", () => {
    const d = {
      ...base({ saleType: "renew", renewal: link, existingContact: { ...exEmpty, address: "เดิม" } }),
      address: "ใหม่",
      phones: [ph("0812345678")],
    };
    expect(buildContactParams(d, false)).toEqual({ p_phones: [{ phone: "0812345678" }] });
  });
  it("เบอร์ไม่ถูกรูปแบบไม่ถูกส่ง (checkDraft บล็อกก่อนอยู่แล้ว)", () => {
    expect(buildContactParams(base({ phones: [ph("12")] }), false)).toEqual({ p_phones: [] });
  });
});

describe("parseSaveRow — missing_*", () => {
  it("อ่าน missing_address / missing_phone (ไม่มี = false)", () => {
    const row = { contract_id: "c", customer_id: "u", missing_address: true, missing_phone: false };
    expect(parseSaveRow([row])).toMatchObject({ missingAddress: true, missingPhone: false });
    expect(parseSaveRow([{ contract_id: "c", customer_id: "u" }])).toMatchObject({
      missingAddress: false,
      missingPhone: false,
    });
  });
});

describe("แปล error ข้อมูลติดต่อ", () => {
  it("CC005 ใช้ DETAIL บอกเฉพาะส่วนที่ขาด", () => {
    expect(parseMissingDetail('{"missing":["address"]}')).toEqual({ address: true, phone: false });
    expect(parseMissingDetail('{"missing":["phone"]}')).toEqual({ address: false, phone: true });
    expect(parseMissingDetail("ไม่ใช่ json")).toEqual({ address: true, phone: true });
    expect(describeDbError({ code: "CC005", details: '{"missing":["address","phone"]}' })).toBe(NEW_CUSTOMER_CONTACT_ERROR);
    expect(describeDbError({ code: "CC005", details: '{"missing":["phone"]}' })).toContain("เบอร์โทร");
    // ข้อความไทยจากเซิร์ฟเวอร์ (ลูกค้าเดิม) แสดงตามที่ส่งมา
    const srv = "ลูกค้าต้องมีที่อยู่และเบอร์โทรอย่างน้อย 1 เบอร์ก่อนเปิดงานใหม่";
    expect(describeDbError({ code: "CC005", message: srv, details: '{"missing":["phone"]}' })).toBe(srv);
    expect(describeDbError({ code: "CC005", details: '{"missing":["address"]}' })).toContain("ที่อยู่");
  });
  it("CC002 / CC003 เป็นข้อความไทย (ไม่ตกเป็นข้อความทั่วไป)", () => {
    const generic = describeDbError({ code: "XX999" });
    for (const code of ["CC002", "CC003"]) {
      const m = describeDbError({ code });
      expect(m).not.toBe(generic);
      expect(m).toMatch(/[ก-๙]/);
    }
    expect(isContactError({ code: "CC003" })).toBe(true);
    expect(isContactError({ code: "AG001" })).toBe(false);
  });
  it("22023 นับเป็นเรื่องข้อมูลติดต่อเฉพาะเมื่อข้อความบอกว่าเป็นเรื่องติดต่อ", () => {
    const address = { code: "22023", message: "ที่อยู่ลูกค้ามีอยู่แล้ว แก้ได้ที่หน้ารายละเอียดลูกค้า" };
    const readonly = { code: "22023", message: "ลูกค้าเดิม: แก้ข้อมูลติดต่อที่หน้ารายละเอียดลูกค้า" };
    for (const e of [address, readonly]) {
      expect(isContactError(e)).toBe(true);
      expect(describeDbError(e)).toBe(e.message);
    }
    for (const e of [{ code: "22023", message: "payload must be a json object" }, { code: "22023" }]) {
      expect(isContactError(e)).toBe(false);
      expect(describeDbError(e)).toMatch(/[ก-๙]/);
      expect(describeDbError(e)).not.toContain("ที่อยู่");
    }
  });
});

describe("งานค้าง (unsavedWork) + สรุปแถว + อ่านลูกค้าเดิม", () => {
  it("กรอกข้อมูลติดต่อ = แถวถูกนับว่าแตะแล้ว · กางแถวย่อย/แถวเบอร์ว่างอย่างเดียวไม่นับ", () => {
    expect(isDraftTouched({ ...createDraft(), contactOpen: true, phones: [ph("")] })).toBe(false);
    expect(isDraftTouched({ ...createDraft(), address: "x" })).toBe(true);
    expect(isDraftTouched({ ...createDraft(), phones: [ph("0812345678")] })).toBe(true);
    expect(isDraftTouched({ ...createDraft(), contactName: "ก" })).toBe(true);
    expect(countUnsavedCustomers([{ ...createDraft(), address: "x" }], {})).toBe(1);
  });
  it("contactSummary: ที่อยู่ตัดคำ · จำนวนเบอร์ · ผู้ติดต่อ", () => {
    const d = base({
      address: "99/1 ถนนสมมติ ตำบลในเมือง อำเภอเมือง จังหวัดนครปฐม 73000",
      contactName: "คุณสมศรี",
      phones: [ph("0812345678"), ph("021234567")],
    });
    const s = contactSummary(d, 20);
    expect(s).toContain("…");
    expect(s).toContain("2 เบอร์");
    expect(s.endsWith("คุณสมศรี")).toBe(true);
    expect(contactSummary(createDraft())).toBe("");
  });
  it("toExistingContact: เรียงเบอร์ตาม sort_order · null → ว่าง", () => {
    const e = toExistingContact(
      "c",
      { address: null, contact_name: " คุณ " },
      [
        { phone: "B", label: null, sort_order: 2 },
        { phone: "A", label: "บัญชี", sort_order: 1 },
      ],
    );
    expect(e).toEqual({
      customerId: "c",
      address: "",
      contactName: "คุณ",
      phones: [
        { phone: "A", label: "บัญชี" },
        { phone: "B", label: "" },
      ],
    });
  });
});

describe("applyPickedCustomer — เลือก 'ใช้ลูกค้ารายนี้' จากกล่องชื่อซ้ำ (AG001)", () => {
  const typed = base({
    address: "ที่อยู่ใหม่ที่พิมพ์",
    contactName: "คุณใหม่",
    phones: [ph("02-123-4567"), ph("081-234-5678", "มือถือ")],
  });

  it("ลูกค้ามีที่อยู่/ผู้ติดต่อแล้ว → ไม่ส่ง · เบอร์ส่งเฉพาะที่ไม่ซ้ำ (ตามตัวเลข) · มีหมายเหตุที่อยู่ไม่ถูกใช้", () => {
    const r = applyPickedCustomer(typed, "cust-1", { ...exFull, contactName: "คุณเดิม" });
    expect(buildContactParams(r.draft, false)).toEqual({ p_phones: [{ phone: "081-234-5678", label: "มือถือ" }] });
    expect(r.note).toBe(ADDRESS_IGNORED_NOTE);
    expect(isNewCustomerRow(r.draft)).toBe(false);
    expect(checkDraft(r.draft, branches, undefined, { policy: OPEN }).errors.contact).toBeUndefined();
  });
  it("ที่อยู่ที่พิมพ์เหมือนของเดิม (ต่างแค่ช่องว่าง) → ไม่มีหมายเหตุ", () => {
    const r = applyPickedCustomer({ ...typed, address: "  12   ถ.เดิม " }, "cust-1", exFull);
    expect(r.note).toBeNull();
  });
  it("ลูกค้าไม่มีที่อยู่/ผู้ติดต่อ → ส่งที่พิมพ์ · ไม่มีหมายเหตุ", () => {
    const r = applyPickedCustomer(typed, "cust-1", exEmpty);
    expect(buildContactParams(r.draft, false)).toEqual({
      p_address: "ที่อยู่ใหม่ที่พิมพ์",
      p_contact_name: "คุณใหม่",
      p_phones: [{ phone: "02-123-4567" }, { phone: "081-234-5678", label: "มือถือ" }],
    });
    expect(r.note).toBeNull();
  });
  it("ลูกค้ามีที่อยู่ แต่ไม่มีผู้ติดต่อ → ส่งผู้ติดต่อที่พิมพ์", () => {
    const r = applyPickedCustomer(typed, "cust-1", { ...exFull, contactName: "" });
    expect(buildContactParams(r.draft, false).p_contact_name).toBe("คุณใหม่");
  });
  it("เบอร์ที่พิมพ์ซ้ำเดิมทั้งหมด → p_phones = [] (ยังส่ง)", () => {
    const only = { ...typed, phones: [ph("021234567")] };
    expect(buildContactParams(applyPickedCustomer(only, "cust-1", exFull).draft, false).p_phones).toEqual([]);
  });
  it("ลูกค้าเดิมไม่มีอะไร + ผู้ใช้ไม่กรอก → เตือนอย่างเดียว (บันทึกได้)", () => {
    const r = applyPickedCustomer(base(), "cust-1", exEmpty);
    const c = checkDraft(r.draft, branches, undefined, { policy: OPEN });
    expect(c.contactWarn).toBe(true);
    expect(canSave(c)).toBe(true);
  });
  it("อ่านข้อมูลลูกค้าไม่ได้ (null) → ส่งตามที่พิมพ์ ไม่บังคับ", () => {
    const r = applyPickedCustomer(typed, "cust-1", null);
    expect(r.note).toBeNull();
    expect(buildContactParams(r.draft, false).p_address).toBe("ที่อยู่ใหม่ที่พิมพ์");
    expect(isNewCustomerRow(r.draft)).toBe(false);
  });
  it("existingContact ของลูกค้าอื่นไม่ถูกใช้", () => {
    const r = applyPickedCustomer(typed, "cust-2", exFull);
    expect(buildContactParams(r.draft, false).p_address).toBe("ที่อยู่ใหม่ที่พิมพ์");
  });
});
