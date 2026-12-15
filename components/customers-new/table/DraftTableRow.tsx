import { useEffect, useId, useMemo, useRef, useState } from "react";

import { selectableTypes } from "@/components/settings/settingsLogic";
import { Button, Chip, TierBadge, cx } from "@/components/ui";
import { DateInput } from "@/components/ui/DateInput";
import { isLateRenewal } from "@/lib/rules/lateRenewal";
import { positionToRole, type SellerOption } from "@/lib/sellers/match";

import { MOVE_SCOPE_NOTICE, jobOpeningBranches } from "../branchGuard";
import { resolveBranch, type BranchOption } from "../branchMatch";
import { ContactSubRow, ContactToggle } from "../ContactFields";
import { normalizeContractNo } from "../contractNo";
import {
  SERVICE_TIME_SLOTS,
  canSave,
  missingLabel,
  termSwitchEndNotice,
  termSwitchPatch,
  withInvalidDate,
} from "../draftRow";
import { EDIT_LOCK_REASONS } from "../editRow";
import { formatMoney, tierFor } from "../rowCalc";
import { rowBgClass } from "../rowStyle";
import { draftStatusChips } from "../rowStatus";
import { BranchInput } from "../BranchInput";
import { SellerInput } from "../SellerInput";
import { TeamPicker } from "../TeamPicker";
import type { CustomerTypeOption, DraftRow, MasterData } from "../types";
import { isRenamed } from "../rename";
import { INPUT, TD, border } from "./columns";
import { FileChip } from "./FileChip";
import { TrashIcon } from "./icons";
import type { DraftCheck, DraftErr, EditingControls } from "./tableTypes";

/**
 * แถวกรอก 1 แถวของตารางเปิดงาน — ใช้ 2 โหมด: draft (แถวใหม่) / edit (แถวที่บันทึกแล้วที่กำลังแก้)
 * แถวย่อย "ข้อมูลติดต่อ" (ContactSubRow) และแถวข้อความ error ใต้แถวอยู่ท้ายไฟล์นี้
 */
export function DraftTableRow({
  mode = "draft",
  fileAttached,
  fileExtra = 0,
  editing,
  rowNo,
  d,
  c,
  branchName,
  branchBad,
  err,
  tier,
  warn,
  showErrors,
  master,
  sellers,
  onPatch,
  onFile,
  onRenewal,
  onRemove,
  canRename = false,
  originalName,
  branchTargets,
  originalBranch,
}: {
  /** โหมดแก้ (M70): สาขาปลายทางที่ผู้ใช้ย้ายลูกค้าไปได้ — มีค่า = ช่องสาขาแก้ได้ (ย้ายทั้งลูกค้า) · ไม่มี = ล็อก */
  branchTargets?: BranchOption[];
  /** โหมดแก้: ชื่อสาขาเดิมของสัญญา (ไว้บอกว่ากำลังจะย้ายสาขา) */
  originalBranch?: string;
  /** โหมดแก้: ชื่อลูกค้าเดิมของสัญญา (ไว้เทียบว่าแก้ชื่อไหม) */
  originalName?: string;
  /** host/admin: แก้ชื่อลูกค้าของ Renew ที่ผูกสัญญาเก่าได้ (v0.14.6 · rename.ts) */
  canRename?: boolean;
  /** draft = แถวใหม่ที่กำลังกรอก · edit = แถวที่บันทึกแล้วที่กำลังแก้ (ล็อกสาขา/ชื่อลูกค้า/ประเภทลูกค้า) */
  mode?: "draft" | "edit";
  /** แถวที่กำลังแก้ใช้ไฟล์ที่แนบไว้จริงในฐานข้อมูลแทนไฟล์รออัปโหลด */
  fileAttached?: boolean;
  fileExtra?: number;
  editing?: EditingControls;
  rowNo: number;
  d: DraftRow;
  c: DraftCheck;
  branchName: string;
  branchBad: boolean;
  err: DraftErr;
  tier: ReturnType<typeof tierFor>;
  warn: string | null;
  showErrors: boolean;
  master: MasterData;
  /** รายชื่อผู้ขายสำหรับเดาชื่อ (ว่าง = โหลดไม่ได้/ไม่มีสิทธิ์ → ช่องข้อความธรรมดา) */
  sellers: readonly SellerOption[];
  onPatch: (patch: Partial<DraftRow>) => void;
  onFile: () => void;
  onRenewal: () => void;
  onRemove: () => void;
}) {
  const hasErrors = !canSave(c);
  const [noTouched, setNoTouched] = useState(false);
  const noErrorId = useId();
  const isEdit = mode === "edit";
  // M70: แถวใหม่เลือกได้เฉพาะสาขาส่วนกลาง/HUB (Renew ที่ผูกสัญญาเก่าใช้สาขาของลูกค้าเดิม ล็อกอยู่แล้ว)
  const openBranches = useMemo(() => jobOpeningBranches(master.branches), [master.branches]);
  const branchMovable = isEdit && branchTargets !== undefined;
  const branchWillMove = branchMovable && originalBranch !== undefined && d.branchText.trim() !== originalBranch.trim();
  // Renew ที่ผูกสัญญาเก่า: host/admin แก้ชื่อลูกค้าได้ (ทั้งแถวใหม่และแถวแก้) · แถวอื่น: ล็อกตามเดิม (แถวแก้ล็อก)
  // v0.14.7: แถวแก้ของทุกสัญญา host/admin แก้ชื่อได้ · แถวร่าง: ลูกค้าใหม่พิมพ์ได้ · "ใช้รายเดิม" (pickedCustomerId) ล็อก · Renew ผูก = host/admin
  const nameLocked = isEdit ? !canRename : d.renewal ? !canRename : d.pickedCustomerId !== undefined;
  const nameBefore = isEdit ? originalName : d.renewal?.customerName;
  const renamedFrom = canRename && nameBefore !== undefined && isRenamed(nameBefore, d.customerName) ? nameBefore : null;
  const showNoError =
    (noTouched || showErrors || isEdit) && d.contractNo.trim() !== "" && Boolean(c.errors.contractNo);
  const termLocked1 = d.value3y.trim() !== "";
  const termLocked3 = d.value1y.trim() !== "";
  // ปุ่มสลับระยะ: หลังกดให้โฟกัสช่องมูลค่าที่ปลดล็อก + แสดงข้อความช่วยจนกว่าจะใส่ค่า
  const [switched, setSwitched] = useState<1 | 3 | null>(null);
  const [endNotice, setEndNotice] = useState<string | null>(null);
  const termInputs = useRef<{ 1: HTMLInputElement | null; 3: HTMLInputElement | null }>({ 1: null, 3: null });
  useEffect(() => {
    if (switched !== null) termInputs.current[switched]?.focus();
  }, [switched, termLocked1, termLocked3]);
  const switchTerm = (to: 1 | 3) => {
    setEndNotice(termSwitchEndNotice(d));
    setSwitched(to);
    onPatch(termSwitchPatch(to === 1 ? "short" : "long"));
  };
  const groups = useMemo(() => {
    const map = new Map<string, CustomerTypeOption[]>();
    // M38: เฉพาะประเภทที่ใช้งาน + ประเภทที่แถวนี้เลือกอยู่แล้ว (ลูกค้าเดิม/แถวแก้ไขต้องยังเห็นชื่อ แม้ประเภทถูกปิดใช้)
    for (const t of selectableTypes(master.customerTypes, d.customerTypeCode)) {
      map.set(t.groupLabel, [...(map.get(t.groupLabel) ?? []), t]);
    }
    return [...map.entries()];
  }, [master.customerTypes, d.customerTypeCode]);

  // ช่องมูลค่า: 1 = ช่อง "1 ปี" (รวม Custom) · 3 = ช่อง "3 ปี"
  const money = (value: string, term: 1 | 3) => {
    const lock = term === 1 ? termLocked1 : termLocked3;
    // กรอกมูลค่าอีกช่องแล้ว = สัญญาเป็นอีกแบบ → ไม่แสดงช่องที่ไม่ใช้ (ล้างช่องที่กรอกเพื่อเปลี่ยนแบบ)
    if (lock && value.trim() === "") {
      const other = term === 1 ? "3 ปี" : d.customTermMonths !== null ? "Custom" : "1 ปี";
      return (
        <button
          type="button"
          onClick={() => switchTerm(term)}
          title={`สัญญานี้เป็นแบบ ${other} — กดเพื่อล้างมูลค่าช่องนั้นแล้วเปลี่ยนระยะ (ระบบไม่หารมูลค่าให้ ต้องใส่ใหม่)`}
          className="block w-full rounded-md border border-dashed border-accent px-1.5 py-1 text-center text-xs leading-tight text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
        >
          {term === 1 ? "เปลี่ยนเป็น 1 ปี / Custom…" : "เปลี่ยนเป็น 3 ปี"}
        </button>
      );
    }
    return (
      <>
      <input
        ref={(el) => {
          termInputs.current[term] = el;
        }}
        inputMode="decimal"
        disabled={lock}
        aria-label={`มูลค่าสัญญา ${term} ปี`}
        value={value}
        placeholder={lock ? "" : term === 1 && d.customTermMonths !== null ? "มูลค่า" : `สัญญา ${term} ปี`}
        onChange={(e) =>
          onPatch(term === 1 ? { value1y: e.target.value } : { value3y: e.target.value, customTermMonths: null })
        }
        onBlur={() => {
          const raw = value.replace(/[,\s]/g, "");
          if (/^\d+(\.\d{1,2})?$/.test(raw) && Number(raw) > 0) {
            const f = formatMoney(Number(raw));
            onPatch(term === 1 ? { value1y: f } : { value3y: f });
          }
        }}
        className={cx(INPUT, "num text-right", border(!lock && err("value")))}
      />
      {switched === term && value.trim() === "" ? (
        <span className="mt-0.5 block text-[11px] leading-tight text-fg-muted">
          ใส่มูลค่าตามระยะใหม่ (ระบบไม่หารให้)
        </span>
      ) : null}
      </>
    );
  };

  return (
    <>
      <tr
        className={rowBgClass({ isEdit, showError: showErrors && hasErrors, warn: !!warn && !hasErrors })}
      >
        <td className={cx(TD, "num text-center text-fg-muted")}>{rowNo}</td>
        <td className={TD}>
          {isEdit ? (
            <div className="mb-1">
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-fg">
                <span aria-hidden="true">●</span> กำลังแก้
              </span>
            </div>
          ) : null}
          <input
            aria-label="เลขที่สัญญา"
            value={d.contractNo}
            autoComplete="off"
            title={c.errors.contractNo ?? ""}
            onChange={(e) => onPatch({ contractNo: normalizeContractNo(e.target.value) })}
            onBlur={() => setNoTouched(true)}
            aria-describedby={showNoError ? noErrorId : undefined}
            className={cx(INPUT, "num", border(err("contractNo") || (d.contractNo !== "" && Boolean(c.errors.contractNo))))}
          />
          {/* บอกเหตุผลใต้ช่อง (เดิมมีแค่ใน title) — แสดงหลังออกจากช่อง/กดบันทึก ไม่ขึ้นระหว่างพิมพ์ตัวแรกๆ */}
          {showNoError ? (
            <p id={noErrorId} className="m-0 mt-0.5 max-w-[150px] whitespace-normal text-[11px] leading-tight text-danger">
              {c.errors.contractNo}
            </p>
          ) : null}
        </td>
        <td className={TD}>
          <input
            aria-label="ชื่อลูกค้า"
            value={d.customerName}
            autoComplete="off"
            readOnly={nameLocked}
            title={
              isEdit
                ? canRename
                  ? "แก้ได้ — จะเปลี่ยนชื่อลูกค้ารายนี้ทุกสัญญา ชื่อเดิมยังค้นหาได้"
                  : EDIT_LOCK_REASONS.customerName
                : d.renewal
                  ? canRename
                    ? "ชื่อลูกค้าเดิมตามสัญญาที่ผูกไว้ — แก้ได้ (จะเปลี่ยนชื่อลูกค้ารายนี้ทุกสัญญา ชื่อเดิมยังค้นหาได้)"
                    : "ลูกค้าเดิมตามสัญญาที่ผูกไว้ — แก้ชื่อไม่ได้ (แก้ได้เฉพาะ Host/แอดมิน)"
                  : d.pickedCustomerId !== undefined
                    ? "เลือกลูกค้าเดิมแล้ว — บันทึกแล้วแก้ชื่อได้ที่ปุ่มดินสอ"
                    : ""
            }
            onChange={(e) => onPatch({ customerName: e.target.value })}
            className={cx(
              INPUT,
              border(err("customerName")),
              nameLocked && "bg-surface-2 text-fg-muted",
            )}
          />
          {renamedFrom ? (
            <p className="m-0 mt-0.5 max-w-[230px] whitespace-normal text-[11px] leading-tight text-warn">
              จะเปลี่ยนชื่อลูกค้ารายนี้ทุกสัญญา (ชื่อเดิม: {renamedFrom}) · ชื่อเดิมยังค้นหาได้
            </p>
          ) : null}
          {isEdit ? null : (
            <ContactToggle d={d} c={c} onToggle={() => onPatch({ contactOpen: !d.contactOpen })} />
          )}
        </td>
        <td className={cx(TD, "text-center")}>
          <input
            type="checkbox"
            aria-label="เบิกด่วน"
            checked={d.isUrgent}
            onChange={(e) => onPatch({ isUrgent: e.target.checked })}
          />
        </td>
        <td className={TD}>
          <div
            role="group"
            aria-label="ประเภทงาน"
            title={isEdit ? EDIT_LOCK_REASONS.saleType : ""}
            className="inline-flex overflow-hidden rounded-md border border-border-strong text-[12px]"
          >
            {(["new", "renew"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={d.saleType === t}
                disabled={isEdit}
                onClick={() => onPatch(t === "new" ? { saleType: t, renewal: null, renewUnlinkedReason: "" } : { saleType: t })}
                className={cx(
                  "px-2 py-1 focus-visible:outline-2 focus-visible:outline-accent",
                  isEdit ? "cursor-not-allowed" : "cursor-pointer",
                  d.saleType === t
                    ? isEdit
                      ? "bg-surface-3 text-fg"
                      : "bg-accent text-accent-fg"
                    : cx("bg-surface text-fg-muted", !isEdit && "hover:bg-surface-2"),
                )}
              >
                {t === "new" ? "New" : "Renew"}
              </button>
            ))}
          </div>
        </td>
        <td className={TD}>
          {d.saleType === "new" ? (
            <Chip tone="na">— งานใหม่ —</Chip>
          ) : (
            <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              {isEdit ? (
                // M23 / AG009: แถวที่บันทึกแล้ว แสดงสัญญาเก่าแบบอ่านอย่างเดียว (กดไม่ได้ ไม่มีปุ่มเลิกผูก)
                <span title={EDIT_LOCK_REASONS.renewal} className="inline-flex items-center gap-1 text-fg-muted">
                  {d.renewal ? (
                    <>
                      🔗 <span className="num">{d.renewal.contractNo}</span>
                    </>
                  ) : (
                    "ไม่ได้ผูกสัญญาเก่า"
                  )}
                </span>
              ) : (
                <Chip tone={d.renewal ? "ok" : "miss"} onClick={onRenewal}>
                  {d.renewal ? (
                    <>
                      🔗 <span className="num">{d.renewal.contractNo}</span>
                    </>
                  ) : (
                    "⚠ ยังไม่ผูก · ค้นหา"
                  )}
                </Chip>
              )}
              {d.renewal && !isEdit ? (
                <button
                  type="button"
                  aria-label="เลิกผูกลูกค้าเดิม"
                  title="เลิกผูกลูกค้าเดิม"
                  onClick={() => onPatch({ renewal: null })}
                  className="cursor-pointer rounded px-1 text-fg-muted hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  ✕
                </button>
              ) : null}
            </div>
            {/* M28: Renew ที่ไม่ผูกสัญญาเก่า — ช่วงแรกกรอกเหตุผลได้ (บังคับ) · พ้นช่วงแล้วล็อกให้ผูกสัญญาเก่า/เปิดเป็น New */}
            {isEdit && !d.renewal && d.renewUnlinkedReason ? (
              <span className="text-[12px] text-fg-muted" title="เหตุผลที่ไม่ผูกสัญญาเก่า (แก้ไม่ได้หลังบันทึก)">
                เหตุผล: {d.renewUnlinkedReason}
              </span>
            ) : null}
            {!isEdit && !d.renewal && master.renewPolicy.unlinkedOpen ? (
              <input
                aria-label="เหตุผลที่ไม่ผูกสัญญาเก่า"
                value={d.renewUnlinkedReason}
                autoComplete="off"
                placeholder="เหตุผลที่ไม่ผูกสัญญาเก่า (บังคับ)"
                onChange={(e) => onPatch({ renewUnlinkedReason: e.target.value })}
                className={cx(INPUT, border(err("renewReason")))}
              />
            ) : null}
            {!isEdit && !d.renewal && !master.renewPolicy.unlinkedOpen ? (
              <span className="text-[12px] text-fg-muted">🔒 ช่วงเปิด Renew แบบไม่ผูกสิ้นสุดแล้ว — ต้องผูกสัญญาเก่า หรือเปิดเป็น New</span>
            ) : null}
            {!isEdit && c.errors.renewLink && (d.renewal || master.renewPolicy.unlinkedOpen) ? (
              <span className="text-[12px] text-danger" role="alert">
                🔒 {c.errors.renewLink}
              </span>
            ) : null}
            </div>
          )}
        </td>
        <td className={TD}>
          <SellerInput
            aria-label="ผู้ขาย"
            value={d.saleName}
            placeholder="ยังไม่ใส่"
            options={sellers}
            branchId={resolveBranch(d.branchText, master.branches)?.id ?? null}
            // เลือกจากรายการ = เติมชื่อ + ตำแหน่ง · พิมพ์ตรงชื่อที่มีแล้วออกจากช่อง = เติมเฉพาะตำแหน่ง
            onPick={(seller, source) =>
              onPatch(
                source === "pick"
                  ? { saleName: seller.name, sellerRole: positionToRole(seller.position) }
                  : { sellerRole: positionToRole(seller.position) },
              )
            }
            onChange={(name) => onPatch({ saleName: name })}
            className={cx(INPUT, border(err("saleName")))}
          />
        </td>
        <td className={TD}>
          <select
            aria-label="ตำแหน่งผู้ขาย"
            value={d.sellerRole}
            onChange={(e) => onPatch({ sellerRole: e.target.value as "sale" | "am" })}
            className={cx(INPUT, "border-border-strong")}
          >
            <option value="sale">Sale</option>
            <option value="am">AM</option>
          </select>
        </td>
        <td className={TD}>
          <BranchInput
            aria-label="สาขา"
            value={d.branchText}
            branches={isEdit ? (branchTargets ?? master.branches) : d.renewal ? master.branches : openBranches}
            grouped={!isEdit && d.renewal === null ? true : branchMovable}
            readOnly={(isEdit && !branchMovable) || d.renewal !== null}
            invalid={branchBad}
            title={
              isEdit
                ? branchMovable
                  ? EDIT_LOCK_REASONS.branchMovable
                  : EDIT_LOCK_REASONS.branch
                : d.renewal
                  ? "สาขาของลูกค้าเดิม — แก้ไม่ได้"
                  : branchBad
                    ? "ไม่พบสาขานี้ในรายการ — เลือกจากรายการ"
                    : ""
            }
            onChange={(name) => onPatch({ branchText: name })}
            className={cx(
              INPUT,
              border(branchBad),
              ((isEdit && !branchMovable) || d.renewal) && "bg-surface-2 text-fg-muted",
            )}
          />
          {branchWillMove ? (
            <p className="m-0 mt-1 text-[11px] leading-snug text-warn">{MOVE_SCOPE_NOTICE}</p>
          ) : null}
        </td>
        <td className={cx(TD, "text-center")}>
          {branchName ? (
            <Chip tone="na">{branchName}</Chip>
          ) : (
            <span className="text-fg-faint">—</span>
          )}
        </td>
        <td className={TD}>
          <DateInput
            compact
            aria-label={isLateRenewal(d.saleType, d.mailReceivedDate) ? "วันที่รับ Mail (ต่อสัญญาล่าช้า)" : "วันที่รับ Mail"}
            value={d.mailReceivedDate}
            onChange={(iso) => onPatch({ mailReceivedDate: iso })}
            onValidityChange={(bad) => onPatch({ invalidDates: withInvalidDate(d.invalidDates, "mailReceivedDate", bad) })}
            title={isLateRenewal(d.saleType, d.mailReceivedDate) ? "ต่อสัญญาล่าช้า" : undefined}
            aria-invalid={err("mailDate")}
            className={isLateRenewal(d.saleType, d.mailReceivedDate) ? "font-semibold text-danger" : undefined}
          />
        </td>
        <td className={TD}>
          <DateInput
            compact
            aria-label="วันที่บริการ"
            value={d.firstServiceDate}
            title="ยังไม่นัด = ปล่อยว่าง (สถานะ รอนัดบริการ) เติมทีหลังได้"
            onChange={(iso) =>
              onPatch(iso ? { firstServiceDate: iso } : { firstServiceDate: "", firstServiceTime: "" })
            }
            aria-invalid={err("serviceDate")}
            onValidityChange={(bad) => onPatch({ invalidDates: withInvalidDate(d.invalidDates, "firstServiceDate", bad) })}
            tone={d.firstServiceDate ? "default" : "warn"}
          />
        </td>
        <td className={TD}>
          <select
            aria-label="เวลาบริการ"
            value={d.firstServiceTime}
            disabled={!d.firstServiceDate}
            onChange={(e) => onPatch({ firstServiceTime: e.target.value })}
            className={cx(INPUT, "num border-border-strong")}
          >
            <option value="">— เลือก —</option>
            {SERVICE_TIME_SLOTS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </td>
        <td className={TD}>
          <TeamPicker
            teams={master.teams}
            value={d.teamIds}
            label="ทีมที่ดูแล"
            onChange={(ids) => onPatch({ teamIds: ids })}
          />
        </td>
        <td className={TD}>
          <select
            aria-label="ประเภทลูกค้า"
            value={d.customerTypeCode}
            disabled={isEdit}
            title={isEdit ? EDIT_LOCK_REASONS.customerType : ""}
            onChange={(e) => onPatch({ customerTypeCode: e.target.value })}
            className={cx(INPUT, "border-border-strong")}
          >
            <option value="">— เลือก —</option>
            {groups.map(([label, items]) => (
              <optgroup key={label} label={label}>
                {items.map((t) => (
                  <option key={t.code} value={t.code} title={t.hint ?? undefined}>
                    {t.label}
                    {t.isActive ? "" : " (ปิดใช้)"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </td>
        <td className={TD}>
          <DateInput
            aria-label="วันเริ่มสัญญา"
            value={d.startDate}
            onChange={(iso) => onPatch({ startDate: iso })}
            onValidityChange={(bad) => onPatch({ invalidDates: withInvalidDate(d.invalidDates, "startDate", bad) })}
            aria-invalid={err("startDate")}
            compact
          />
        </td>
        <td className={TD}>
          <DateInput
            compact
            aria-label="วันสิ้นสุดสัญญา"
            value={d.endDate}
            title={warn ?? "ระบบเติมให้ = วันเริ่ม + ระยะสัญญา − 1 วัน แก้ได้"}
            onChange={(iso) => onPatch({ endDate: iso, endTouched: true })}
            onValidityChange={(bad) => onPatch({ invalidDates: withInvalidDate(d.invalidDates, "endDate", bad) })}
            aria-invalid={err("endDate")}
            tone={warn ? "warn" : "default"}
          />
          {endNotice ? (
            <span role="status" className="mt-0.5 block text-[11px] leading-tight text-warn">
              {endNotice}
            </span>
          ) : null}
        </td>
        <td className={TD}>
          {money(d.value1y, 1)}
          {/* M30: ระยะ Custom (1–35 เดือน) — ลิงก์ใต้ช่อง 1 ปี ไม่เพิ่มคอลัมน์ (เจ้าของเลือกแบบ ข · 16 พ.ย. 2026) */}
          {d.customTermMonths !== null ? (
            <div className="mt-1 flex flex-col gap-0.5 text-xs text-fg-muted">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={35}
                  step={1}
                  aria-label="ระยะสัญญา Custom (เดือน)"
                  value={d.customTermMonths > 0 ? d.customTermMonths : ""}
                  placeholder="เดือน"
                  onChange={(e) => {
                    const n = Math.trunc(Number(e.target.value));
                    onPatch({ customTermMonths: Number.isFinite(n) && n > 0 ? n : 0 });
                  }}
                  className={cx(
                    INPUT,
                    "num w-[4.5rem]! shrink-0 text-right text-base! md:text-[13px]!",
                    "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
                    border(err("value")),
                  )}
                />
                <span>เดือน</span>
              </div>
              <div className="whitespace-nowrap">
                <span>1–35 เดือน · </span>
                <button
                  type="button"
                  className="text-accent underline"
                  onClick={() => onPatch({ customTermMonths: null })}
                >
                  กลับเป็น 1 ปี
                </button>
              </div>
            </div>
          ) : !termLocked1 ? (
            <button
              type="button"
              className="mt-1 block text-xs text-accent underline"
              onClick={() => onPatch({ customTermMonths: 0 })}
            >
              Custom…
            </button>
          ) : null}
        </td>
        <td className={TD}>{money(d.value3y, 3)}</td>
        <td className={cx(TD, "text-center")}>
          {tier && c.termMonths ? (
            <TierBadge tier={tier.tier} termMonths={c.termMonths} />
          ) : (
            <Chip tone="na">—</Chip>
          )}
        </td>
        <td className={TD}>
          <input
            aria-label="หมายเหตุ"
            value={d.note}
            maxLength={500}
            autoComplete="off"
            onChange={(e) => onPatch({ note: e.target.value })}
            className={cx(INPUT, "border-border-strong")}
          />
        </td>
        <td className={cx(TD, "text-center")}>
          <FileChip
            attached={fileAttached ?? d.pendingPdf !== null}
            extra={fileExtra}
            onClick={onFile}
          />
        </td>
        <td className={cx(TD, "text-center")}>
          <div className="flex flex-col items-center gap-1">
            {draftStatusChips({ hasErrors, warn, pendingService: c.pendingService }).map((kind) =>
              kind === "missing" ? (
                <Chip key={kind} tone="miss">{showErrors || missingLabel(c) ? missingLabel(c) : "ยังไม่ครบ"}</Chip>
              ) : kind === "warn" ? (
                <Chip key={kind} tone="pend">{warn}</Chip>
              ) : kind === "pending" ? (
                <Chip key={kind} tone="pend">รอนัดบริการ</Chip>
              ) : (
                <Chip key={kind} tone="ok">ครบ</Chip>
              ),
            )}
          </div>
        </td>
        <td className={cx(TD, "text-center")}>
          {editing ? (
            <div className="flex flex-col gap-1">
              <Button
                size="sm"
                variant="primary"
                loading={editing.saving}
                disabled={editing.unchanged}
                title={editing.unchanged ? "ยังไม่ได้แก้อะไร" : "บันทึกการแก้ไขสัญญานี้"}
                aria-label={`บันทึกการแก้ไขสัญญา ${d.contractNo}`}
                onClick={editing.onSave}
              >
                บันทึก
              </Button>
              <Button
                size="sm"
                disabled={editing.saving}
                title="ยกเลิกการแก้ — คืนค่าเดิม"
                aria-label={`ยกเลิกการแก้สัญญา ${d.contractNo}`}
                onClick={editing.onCancel}
              >
                ยกเลิก
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`เอาแถวที่ ${rowNo} ออก`}
              title="เอาแถวนี้ออก (ยังไม่บันทึก)"
              className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-accent max-md:min-h-11 max-md:min-w-11"
            >
              <TrashIcon />
            </button>
          )}
        </td>
      </tr>
      {!isEdit && d.contactOpen ? (
        <ContactSubRow d={d} c={c} showErrors={showErrors} colSpan={24} onPatch={onPatch} />
      ) : null}
      {d.saveError ? (
        <tr className="bg-danger-soft">
          <td />
          <td colSpan={23} className="px-2 py-1 text-[12.5px] text-danger" role="alert">
            {isEdit ? "แก้สัญญานี้ไม่สำเร็จ" : "บันทึกแถวนี้ไม่สำเร็จ"}: {d.saveError}
            {editing?.conflict ? (
              <Button
                size="sm"
                className="ml-2 align-middle"
                loading={editing.reloading}
                onClick={editing.onReload}
                title="อ่านสัญญานี้จากฐานข้อมูลใหม่ แล้วแสดงค่าล่าสุด (ค่าที่พิมพ์ค้างไว้จะถูกทิ้ง)"
              >
                โหลดแถวใหม่
              </Button>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}
