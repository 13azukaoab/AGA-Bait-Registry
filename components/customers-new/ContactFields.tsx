/**
 * ข้อมูลติดต่อของแถวเปิดงาน — ปุ่ม "ข้อมูลติดต่อ" + แถวย่อยที่กางได้ (mockup แบบ ค · DECISIONS 2.142/2.144)
 *
 * Logic summary:
 *   * `ContactToggle` อยู่ในช่อง "รายชื่อ" ใต้ชื่อลูกค้า: ปุ่ม (aria-expanded / aria-controls) + ชิปสถานะ/สรุปสั้นๆ
 *     ลูกค้าใหม่ขาด → ชิปแดง "ขาด ที่อยู่ · เบอร์โทร" (เฉพาะส่วนที่ขาด) · Renew ลูกค้าเดิมไม่มีข้อมูล → ชิปเหลือง
 *   * `ContactSubRow` = `<tr>` เต็มความกว้างใต้แถว: ที่อยู่ (textarea ≤300) · เบอร์โทรหลายเบอร์ (≤10 · ป้ายชื่อ ≤40)
 *     · ชื่อผู้ติดต่อ (≤80, ไม่บังคับ) — กฎขาด/ผิด/เติมช่องว่างอยู่ที่ `contactRules.ts` (ไม่มี logic ซ้ำที่นี่)
 *   * ลูกค้าเดิม (Renew ผูก): ช่องที่มีข้อมูลอยู่แล้วแสดงอ่านอย่างเดียว + "แก้ได้ที่หน้ารายละเอียดลูกค้า" · ช่องที่ว่างกรอกได้
 *   * เบอร์จัดรูปแบบตอนออกจากช่อง (blur) เท่านั้น ไม่ขวางตอนพิมพ์
 *   * แถวย่อยอยู่ในกล่องตารางที่เลื่อนแนวนอน: เนื้อหาใช้ `sticky left-0` + กว้าง = ความกว้างที่มองเห็นของกล่อง
 *     (`100cqw` — กล่องตารางเป็น container) จึงไม่เลื่อนหายตอนเลื่อนตารางไปขวา
 */
import { formatThaiPhone, PHONE_LABEL_MAX, PHONE_MAX_COUNT, duplicatePhoneIndexes, isValidPhone, type PhoneEntry } from "@/lib/contact/phone";
import { Chip, cx } from "@/components/ui";

import {
  ADDRESS_MAX,
  CONTACT_NAME_MAX,
  RENEW_CONTACT_WARNING,
  contactEditable,
  contactMissingParts,
  addressIgnoredNote,
  contactSummary,
  linkedExisting,
} from "./contactRules";
import type { DraftCheck } from "./draftRow";
import type { DraftRow } from "./types";

const FIELD =
  "w-full min-w-0 rounded-md border bg-surface px-2 py-1.5 text-[13px] text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent max-md:min-h-11 max-md:text-base";
const border = (bad: boolean) => (bad ? "border-danger" : "border-border-strong");
const LABEL = "text-[12px] font-semibold text-fg-muted";
const READONLY = "rounded-md bg-surface-2 px-2 py-1.5 text-[13px] text-fg-muted";

/** id ของแถวย่อย (ใช้กับ aria-controls ของปุ่มกาง) */
export const contactRowId = (key: string) => `contact-${key}`;

export function ContactToggle({
  d,
  c,
  onToggle,
}: {
  d: DraftRow;
  c: DraftCheck;
  onToggle: () => void;
}) {
  const open = d.contactOpen === true;
  const missing = contactMissingParts(c.contactMissing);
  const summary = contactSummary(d);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contactRowId(d.key)}
        onClick={onToggle}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-0.5 text-[12px] text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent max-md:min-h-11"
      >
        <span aria-hidden="true">{open ? "▾" : "▸"}</span> ข้อมูลติดต่อ
      </button>
      {missing.length > 0 ? (
        <Chip tone="miss">ขาด {missing.join(" · ")}</Chip>
      ) : c.errors.contactFormat ? (
        <Chip tone="miss">ข้อมูลติดต่อไม่ถูกต้อง</Chip>
      ) : c.contactWarn ? (
        <Chip tone="pend">{RENEW_CONTACT_WARNING}</Chip>
      ) : summary ? (
        <span className="max-w-[210px] truncate text-[12px] text-fg-muted" title={summary}>
          {summary}
        </span>
      ) : null}
    </div>
  );
}

export function ContactSubRow({
  d,
  c,
  showErrors,
  colSpan,
  onPatch,
}: {
  d: DraftRow;
  c: DraftCheck;
  showErrors: boolean;
  colSpan: number;
  onPatch: (patch: Partial<DraftRow>) => void;
}) {
  const ex = linkedExisting(d);
  const editable = contactEditable(d);
  const id = contactRowId(d.key);
  const addrBad = showErrors && c.contactMissing.address;
  const phoneBad = showErrors && c.contactMissing.phone;
  const formatMsg = showErrors ? c.errors.contactFormat : undefined;

  // ไม่มีเบอร์สักแถว = แสดงช่องว่าง 1 ช่อง (พิมพ์แล้วจึงสร้างรายการจริง)
  const rows: PhoneEntry[] = d.phones.length > 0 ? d.phones : [{ phone: "", label: "" }];
  const dupIdx = new Set(duplicatePhoneIndexes(rows));
  const setPhone = (i: number, patch: Partial<PhoneEntry>) =>
    onPatch({ phones: rows.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  return (
    <tr id={id} className="bg-surface-2/60">
      <td colSpan={colSpan} className="border-b border-border p-0">
        {/* sticky left-0 + กว้างเท่ากล่องตารางที่มองเห็น (100cqw) → ไม่เลื่อนหายตอนเลื่อนแนวนอน */}
        <div className="sticky left-0 w-[min(100cqw,64rem)] max-w-full px-3 py-3 max-md:w-[100cqw]">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="grid content-start gap-1 md:col-span-2">
              <label htmlFor={`${id}-address`} className={LABEL}>
                ที่อยู่ {ex ? "" : <span className="text-danger">*</span>}
              </label>
              {editable.address ? (
                <textarea
                  id={`${id}-address`}
                  rows={2}
                  maxLength={ADDRESS_MAX}
                  value={d.address}
                  placeholder="เลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์"
                  aria-invalid={addrBad}
                  onChange={(e) => onPatch({ address: e.target.value })}
                  className={cx(FIELD, border(addrBad))}
                />
              ) : (
                <div className={READONLY}>{ex?.address}</div>
              )}
              {addrBad ? <p className="text-[12px] text-danger">ใส่ที่อยู่ของลูกค้า</p> : null}
            </div>

            <div className="grid content-start gap-1">
              <span className={LABEL}>
                เบอร์โทร {ex ? "" : <span className="text-danger">*</span>}{" "}
                <span className="font-normal">(ไม่เกิน {PHONE_MAX_COUNT} เบอร์)</span>
              </span>
              {editable.phones ? (
                <>
                  {rows.map((p, i) => {
                    const bad =
                      (showErrors && p.phone.trim() !== "" && !isValidPhone(p.phone)) || dupIdx.has(i) || (phoneBad && i === 0);
                    return (
                      <div key={i} className="flex items-center gap-1.5">
                        <input
                          type="tel"
                          inputMode="tel"
                          autoComplete="off"
                          aria-label={`เบอร์โทรที่ ${i + 1}`}
                          placeholder="08x-xxx-xxxx"
                          value={p.phone}
                          aria-invalid={bad}
                          onChange={(e) => setPhone(i, { phone: e.target.value })}
                          onBlur={() => {
                            const f = formatThaiPhone(p.phone);
                            if (f !== p.phone) setPhone(i, { phone: f });
                          }}
                          className={cx(FIELD, "num min-w-[9rem] flex-[3]", border(bad))}
                        />
                        <input
                          aria-label={`ชื่อ/หน้าที่ของเบอร์ที่ ${i + 1} (ไม่บังคับ)`}
                          placeholder="เช่น ฝ่ายบัญชี"
                          maxLength={PHONE_LABEL_MAX}
                          autoComplete="off"
                          value={p.label}
                          onChange={(e) => setPhone(i, { label: e.target.value })}
                          className={cx(FIELD, "flex-[2] border-border-strong")}
                        />
                        <button
                          type="button"
                          aria-label={`เอาเบอร์ที่ ${i + 1} ออก`}
                          title="เอาเบอร์นี้ออก"
                          onClick={() => onPatch({ phones: rows.filter((_, j) => j !== i) })}
                          className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded px-1.5 text-fg-muted hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent max-md:min-h-11 max-md:min-w-11"
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    disabled={rows.length >= PHONE_MAX_COUNT}
                    onClick={() => onPatch({ phones: [...rows, { phone: "", label: "" }] })}
                    className="inline-flex w-fit cursor-pointer items-center rounded-md px-2 py-1 text-[13px] text-accent-strong hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11"
                  >
                    + เพิ่มเบอร์
                  </button>
                  {phoneBad ? <p className="text-[12px] text-danger">ใส่เบอร์โทรอย่างน้อย 1 เบอร์</p> : null}
                </>
              ) : (
                <ul className="grid gap-1">
                  {ex?.phones.map((p, i) => (
                    <li key={i} className={cx(READONLY, "num")}>
                      {p.phone}
                      {p.label ? <span className="font-sans text-fg-faint"> · {p.label}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid content-start gap-1">
              <label htmlFor={`${id}-contact`} className={LABEL}>
                ชื่อผู้ติดต่อ <span className="font-normal">(ไม่บังคับ)</span>
              </label>
              {editable.contactName ? (
                <input
                  id={`${id}-contact`}
                  autoComplete="off"
                  maxLength={CONTACT_NAME_MAX}
                  value={d.contactName}
                  placeholder="เช่น คุณสมศรี"
                  onChange={(e) => onPatch({ contactName: e.target.value })}
                  className={cx(FIELD, "border-border-strong")}
                />
              ) : (
                <div className={READONLY}>{ex?.contactName}</div>
              )}
            </div>
          </div>

          {ex ? (
            <p className="mt-2 text-[12px] text-fg-muted">
              ข้อมูลของลูกค้าเดิม — ช่องที่มีข้อมูลแล้วแก้ได้ที่หน้ารายละเอียดลูกค้า (ช่องที่ยังว่างกรอกเพิ่มได้)
            </p>
          ) : null}
          {d.saleType === "renew" && d.renewal && !ex ? (
            <p className="mt-2 text-[12px] text-fg-muted">
              โหลดข้อมูลติดต่อของลูกค้าเดิมไม่ได้ — ถ้ากรอกที่อยู่ที่ต่างจากของเดิม ระบบจะไม่บันทึก (แก้ได้ที่หน้ารายละเอียดลูกค้า)
            </p>
          ) : null}
          {addressIgnoredNote(d) ? (
            <p className="mt-2 text-[12px] text-warn">{addressIgnoredNote(d)}</p>
          ) : null}
          {formatMsg ? (
            <p className="mt-2 text-[12.5px] text-danger" role="alert">
              {formatMsg}
            </p>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
