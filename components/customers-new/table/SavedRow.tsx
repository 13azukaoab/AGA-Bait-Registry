import { formatDmy } from "@/lib/dates/dmy";
import { CustomerLink } from "@/components/links/CustomerLink";
import { Chip, TierBadge, cx } from "@/components/ui";
import type { UserRole } from "@/lib/db/types";
import { customerLinkContexts } from "@/lib/links/customerLink";
import { isLateRenewal } from "@/lib/rules/lateRenewal";

import { contractDeleteBlockReason } from "../deleteRules";
import { contractEditBlockReason } from "../editRow";
import type { FilterableRow } from "../filters";
import { formatMoney, tierFor } from "../rowCalc";
import { otherRowEditBlockReason, quickAppointmentBlockReason } from "../quickAppointment";
import type { QuickAppointmentInput, QuickAppointmentResult } from "../quickAppointment";
import { rowBgClass } from "../rowStyle";
import { savedStatusChips } from "../rowStatus";
import type { BranchOption } from "../branchMatch";
import type { MasterData, SavedContract } from "../types";
import { canReviewUnlinked, unlinkedStateOf } from "../unlinkedReview";
import { TD } from "./columns";
import { FileChip } from "./FileChip";
import { HistoryIcon, PencilIcon, TrashIcon } from "./icons";
import { QuickAppointment } from "./QuickAppointment";

/** แถวที่บันทึกแล้วหนึ่งแถว + ค่าที่คำนวณไว้ล่วงหน้า (savedView ใน NewContractsClient) */
export type SavedViewItem = {
  s: SavedContract;
  branch: BranchOption | null;
  warn: string | null;
  hasPdf: boolean;
  filterable: FilterableRow;
};

/**
 * แถวที่บันทึกแล้ว (โหมดอ่านอย่างเดียว) — แสดงข้อมูลสัญญา + ปุ่ม แก้ / ลบ / ประวัติ (ประวัติเห็นเฉพาะ host)
 * จุดต่อขยาย: ช่อง "วันที่บริการ" (เซลล์ firstServiceDate) และเซลล์ปุ่มท้ายแถว (แก้ / ลบ / ประวัติ)
 * แถวลำดับคู่พื้นสลับสี · จอ < md ปุ่มลบสูง 44px ทำให้ทุกแถวสูง ≥ 52px พื้นที่แตะของชิปนัด (~44px) จึงไม่ล้นไปแถวข้างเคียง
 */
export function SavedRow({
  v,
  rowNo,
  role,
  tierRules,
  typeLabel,
  teamCode,
  onReview,
  onFile,
  onHistory,
  onEdit,
  onRemove,
  teams,
  anotherRowEditing,
  onQuickAppoint,
  onQuickReload,
}: {
  v: SavedViewItem;
  rowNo: number;
  role: UserRole;
  tierRules: MasterData["tierRules"];
  typeLabel: ReadonlyMap<string, string>;
  teamCode: ReadonlyMap<string, string>;
  onReview: (s: SavedContract) => void;
  onFile: () => void;
  onHistory: (s: SavedContract) => void;
  onEdit: (s: SavedContract) => void;
  onRemove: (s: SavedContract) => void | Promise<void>;
  teams: MasterData["teams"];
  /** มีแถวอื่นกำลังแก้อยู่ (แก้ได้ทีละแถว) */
  anotherRowEditing: boolean;
  /** บันทึกนัดบริการด่วนจากชิป "รอนัด" (ทางเดียวกับการแก้สัญญา) */
  onQuickAppoint: (s: SavedContract, input: QuickAppointmentInput) => Promise<QuickAppointmentResult>;
  /** โหลดแถวใหม่หลัง AG008 ของการนัดด่วน — คืน error (null = สำเร็จ) */
  onQuickReload: (s: SavedContract) => Promise<string | null>;
}) {
  const s = v.s;
  const tier = tierFor(s.valueTotal, s.termMonths, tierRules);
  const hasPdf = v.hasPdf;
  const spCount = s.files.filter((f) => f.kind === "site_plan").length;
  // แก้ได้ทีละแถว: ระหว่างมีแถวอื่นกำลังแก้ ปุ่ม แก้ / ลบ ปิด (ชิป รอนัด ปิดใน QuickAppointment ด้วยกฎเดียวกัน)
  const statusChips = savedStatusChips({
    status: s.status,
    missing: v.filterable.missing,
    warn: v.warn,
    pendingService: v.filterable.pendingService,
  });
  const otherEditBlock = otherRowEditBlockReason(anotherRowEditing);
  const editBlocked = contractEditBlockReason(s.status, role) ?? otherEditBlock;
  const deleteBlocked = contractDeleteBlockReason(s.status) ?? otherEditBlock;
  return (
      <tr key={s.contractId} className={rowBgClass({ dimmed: anotherRowEditing, zebra: rowNo % 2 === 0 })}>
        <td className={cx(TD, "num text-center text-fg-muted")}>{rowNo}</td>
        <td className={cx(TD, "num whitespace-nowrap")}>{s.contractNo}</td>
        <td className={TD}>
          <span className="block min-w-0 break-words">
            <CustomerLink customerId={s.customerId} context={customerLinkContexts.contract(s.contractId)} role={role}>
              {s.customerName}
            </CustomerLink>
          </span>
        </td>
        <td className={cx(TD, "text-center")}>
          {s.isUrgent ? <Chip tone="pend">ด่วน</Chip> : <span className="text-fg-faint">—</span>}
        </td>
        <td className={TD}>
          <Chip tone={s.saleType === "renew" ? "na" : "ok"}>
            {s.saleType === "renew" ? "Renew" : "New"}
          </Chip>
        </td>
        <td className={TD}>
          {s.renewedFrom ? (
            <Chip tone="ok">
              🔗{" "}
              {s.renewedFrom.contractNo !== null ? (
                <span className="num">{s.renewedFrom.contractNo}</span>
              ) : (
                <span title="อ่านเลขที่สัญญาเก่าไม่ได้ ลองรีเฟรชหน้า">โหลดไม่ได้</span>
              )}
            </Chip>
          ) : s.saleType === "renew" ? (
            unlinkedStateOf(s) === "imported" ? (
              <Chip tone="na">— นำเข้า —</Chip>
            ) : unlinkedStateOf(s) === "closed" ? (
              <Chip
                tone="na"
                onClick={canReviewUnlinked(role, s) ? () => onReview(s) : undefined}
              >
                ✓ ไม่มีสัญญาเก่า
              </Chip>
            ) : (
              <Chip tone="miss" onClick={canReviewUnlinked(role, s) ? () => onReview(s) : undefined}>
                ⚠ ยังไม่ผูก{canReviewUnlinked(role, s) ? " · เชื่อมสัญญาเก่า" : ""}
              </Chip>
            )
          ) : (
            <Chip tone="na">— งานใหม่ —</Chip>
          )}
        </td>
        <td className={TD}>
          {s.sellerName || <span className="text-danger">ยังไม่ใส่</span>}
        </td>
        <td className={TD}>{s.sellerRole === "am" ? "AM" : "Sale"}</td>
        <td className={TD}>{v.branch?.name ?? "—"}</td>
        <td className={TD}>{v.branch?.zoneName.replace("เขต ", "") ?? "—"}</td>
        <td className={cx(TD, "num")}>
          {isLateRenewal(s.saleType, s.mailReceivedDate) ? (
            <span className="font-semibold text-danger" title="ต่อสัญญาล่าช้า" aria-label={`${formatDmy(s.mailReceivedDate)} ต่อสัญญาล่าช้า`}>
              {formatDmy(s.mailReceivedDate)}
            </span>
          ) : (
            formatDmy(s.mailReceivedDate) || "—"
          )}
        </td>
        <td className={cx(TD, "num")}>
          {formatDmy(s.firstServiceDate) || (
            <QuickAppointment
              s={s}
              teams={teams}
              blockReason={quickAppointmentBlockReason({ status: s.status, role, anotherRowEditing })}
              onSubmit={onQuickAppoint}
              onReload={onQuickReload}
            />
          )}
        </td>
        <td className={cx(TD, "num")}>{s.firstServiceTime || "—"}</td>
        <td className={TD}>
          {s.teamIds.map((id) => teamCode.get(id)).filter(Boolean).join(", ") || "—"}
        </td>
        <td className={TD}>
          {(s.customerTypeCode && typeLabel.get(s.customerTypeCode)) || "—"}
        </td>
        <td className={cx(TD, "num")}>{formatDmy(s.startDate)}</td>
        <td className={cx(TD, "num")}>{formatDmy(s.endDate) || "—"}</td>
        <td className={cx(TD, "num text-right")}>
          {s.termMonths !== 36 ? formatMoney(s.valueTotal) : ""}
        </td>
        <td className={cx(TD, "num text-right")}>
          {s.termMonths === 36 ? formatMoney(s.valueTotal) : ""}
        </td>
        <td className={cx(TD, "text-center")}>
          {tier ? (
            <TierBadge tier={tier.tier} termMonths={s.termMonths} />
          ) : (
            <Chip tone="na">—</Chip>
          )}
        </td>
        <td className={cx(TD, "max-w-[200px] truncate")} title={s.note}>
          {s.note || <span className="text-fg-faint">—</span>}
        </td>
        <td className={cx(TD, "text-center")}>
          <FileChip
            attached={hasPdf}
            extra={spCount}
            onClick={() => onFile()}
          />
        </td>
        <td className={cx(TD, "text-center")}>
          <div className="flex flex-col items-center gap-1">
            {statusChips.map((kind) =>
              kind === "closed" ? (
                <Chip key={kind} tone="na" className="whitespace-nowrap">
                  🔒 ปิดสัญญาแล้ว
                </Chip>
              ) : kind === "cancelled" ? (
                <Chip key={kind} tone="na">ยกเลิก</Chip>
              ) : kind === "missing" ? (
                <Chip key={kind} tone="miss">ขาด ผู้ขาย</Chip>
              ) : kind === "warn" ? (
                <Chip key={kind} tone="pend">{v.warn}</Chip>
              ) : kind === "pending" ? (
                <QuickAppointment
                  key={kind}
                  s={s}
                  teams={teams}
                  label="รอนัดบริการ"
                  ariaSuffix=" (จากช่องสถานะ)"
                  blockReason={quickAppointmentBlockReason({ status: s.status, role, anotherRowEditing })}
                  onSubmit={onQuickAppoint}
                  onReload={onQuickReload}
                />
              ) : (
                <Chip key={kind} tone="ok">ครบ</Chip>
              ),
            )}
          </div>
        </td>
        <td className={cx(TD, "whitespace-nowrap text-center")}>
          <button
            type="button"
            onClick={() => onEdit(s)}
            disabled={editBlocked !== null}
            aria-label={`แก้ไขสัญญา ${s.contractNo}`}
            title={editBlocked ?? "แก้ไขสัญญานี้ (สาขาและชื่อลูกค้าแก้ไม่ได้)"}
            className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded align-middle text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent max-md:min-h-11 max-md:min-w-11"
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            onClick={() => void onRemove(s)}
            disabled={deleteBlocked !== null}
            aria-label={`ลบสัญญา ${s.contractNo}`}
            title={deleteBlocked ?? "ลบสัญญา (ได้เฉพาะที่ยังไม่มีผลบริการ)"}
            className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded align-middle text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent max-md:min-h-11 max-md:min-w-11"
          >
            <TrashIcon />
          </button>
          {s.auditCountFailed ? (
            <span
              title="นับจำนวนครั้งที่แก้ไขไม่สำเร็จ ลองรีเฟรชหน้า"
              aria-label="นับประวัติการแก้ไขไม่สำเร็จ"
              className="ml-1 inline-flex min-h-7 min-w-7 items-center justify-center align-middle text-danger max-md:min-h-11 max-md:min-w-11"
            >
              <HistoryIcon />
              <span aria-hidden="true" className="text-[11px]">!</span>
            </span>
          ) : s.auditCount !== null ? (
            <button
              type="button"
              onClick={() => onHistory(s)}
              title={`ดูประวัติการแก้ไข ${s.contractNo}`}
              aria-label={`ดูประวัติการแก้ไข ${s.contractNo}`}
              className="relative ml-1 inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded align-middle text-fg-muted hover:bg-surface-3 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent max-md:min-h-11 max-md:min-w-11"
            >
              <HistoryIcon />
              {s.auditCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="num absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-4 text-accent-fg"
                >
                  {s.auditCount}
                </span>
              ) : null}
            </button>
          ) : null}
        </td>
      </tr>
  );
}
