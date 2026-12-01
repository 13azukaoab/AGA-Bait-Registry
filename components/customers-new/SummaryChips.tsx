import { Chip } from "@/components/ui";

import { PdfIcon } from "./PdfIcon";
import type { NewJobFilters } from "./FilterBar";
import { formatMoney } from "./rowCalc";
import type { Dispatch, SetStateAction } from "react";

/** ผลรวมของแถวที่บันทึกแล้วในเดือนที่เลือก (คำนวณใน NewContractsClient) */
export type SavedTotals = {
  count: number;
  value: number;
  isNew: number;
  renew: number;
  noFile: number;
  urgent: number;
  pending: number;
};

/** ชิปสรุป (จากข้อมูลจริงของเดือนที่เลือก) — ชิป "รอนัดบริการ"/"ยังไม่แนบไฟล์" กดเพื่อกรองได้ */
export function SummaryChips({
  totals,
  filters,
  setFilters,
  visibleCount,
}: {
  totals: SavedTotals;
  filters: NewJobFilters;
  setFilters: Dispatch<SetStateAction<NewJobFilters>>;
  visibleCount: number;
}) {
  return (
<div className="flex flex-wrap items-center gap-2">
  <Chip tone="info">
    เดือนนี้ <span className="num">{totals.count}</span> สัญญา
  </Chip>
  <Chip tone="ok">
    New <span className="num">{totals.isNew}</span>
  </Chip>
  <Chip tone="na">
    Renew <span className="num">{totals.renew}</span>
  </Chip>
  <Chip tone="pend">
    เบิกด่วน <span className="num">{totals.urgent}</span>
  </Chip>
  <Chip tone="info">
    มูลค่ารวม <span className="num">{formatMoney(totals.value)}</span>
  </Chip>
  <Chip
    tone="pend"
    selected={filters.status === "pend"}
    onClick={() =>
      setFilters((f) => ({ ...f, status: f.status === "pend" ? "" : "pend" }))
    }
  >
    รอนัดบริการ <b className="num">{totals.pending}</b>
  </Chip>
  <Chip
    tone="pend"
    selected={filters.status === "nofile"}
    onClick={() =>
      setFilters((f) => ({ ...f, status: f.status === "nofile" ? "" : "nofile" }))
    }
  >
    <PdfIcon />
    ยังไม่แนบไฟล์ <b className="num">{totals.noFile}</b>
  </Chip>
  <Chip tone="na">
    แสดง <span className="num">{visibleCount}</span> จาก{" "}
    <span className="num">{totals.count}</span> แถว
  </Chip>
</div>
  );
}
