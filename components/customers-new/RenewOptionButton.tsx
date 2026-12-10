"use client";

/**
 * RenewOptionButton — แถวเลือกสัญญาเก่า (Renew) ที่ใช้ร่วมกัน 2 กล่อง (RenewalDialog / UnlinkedReviewDialog)
 * บรรทัด 1: เลขที่สัญญา · ชื่อลูกค้า · ป้าย Tier · บรรทัด 2: ช่วงสัญญา · มูลค่า · สาขา · บรรทัด 3: ที่อยู่ (จางๆ ตัดด้วย …)
 * ถ้า `blocked` มีข้อความ = กดไม่ได้ + แสดงเหตุผลใต้แถว · สูงอย่างน้อย 44px บนมือถือ
 */
import { TierBadge } from "@/components/ui";
import type { TierRule } from "@/lib/rules";

import { renewOptionView } from "./renewOptionView";
import type { RenewalLink } from "./types";

export function RenewOptionButton({
  link,
  tierRules,
  branchName,
  blocked,
  disabled,
  onClick,
}: {
  link: RenewalLink;
  tierRules: TierRule[];
  branchName: string;
  /** เหตุผลที่เลือกไม่ได้ (ช่วง Renew เกิน) · null = เลือกได้ */
  blocked: string | null;
  /** ปิดปุ่มเพิ่มเติม (เช่น กำลังบันทึก) */
  disabled?: boolean;
  onClick: () => void;
}) {
  const v = renewOptionView(link, tierRules, branchName);
  return (
    <button
      type="button"
      disabled={blocked !== null || disabled}
      onClick={onClick}
      className="flex min-h-11 w-full cursor-pointer flex-col gap-0.5 rounded-lg border border-border bg-surface px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-fg-faint disabled:hover:bg-surface-2"
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="num font-semibold">{v.contractNo}</span>
        <span className="min-w-0 flex-1 break-words">
          {v.customerName}
          {link.formerName ? <small className="ml-1.5 rounded border border-border bg-surface-2 px-1.5 text-[11px] text-fg-muted">เดิมชื่อ {link.formerName}</small> : null}
        </span>
        {v.tier && v.termMonths !== null ? <TierBadge tier={v.tier.tier} termMonths={v.termMonths} /> : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-fg-muted">
        {v.period ? <span className="num">{v.period}</span> : null}
        {v.value ? <span className="num">{v.value}</span> : null}
        {v.branchName ? <span>{v.branchName}</span> : null}
      </span>
      {v.address ? (
        <span title={v.address} className="block min-w-0 truncate text-[12px] text-fg-faint">
          {v.address}
        </span>
      ) : null}
      {blocked ? <span className="text-[12px] text-danger">🔒 {blocked}</span> : null}
    </button>
  );
}
