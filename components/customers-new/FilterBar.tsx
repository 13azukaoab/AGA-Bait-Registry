import { useRouter } from "next/navigation";
import type { Dispatch, SetStateAction } from "react";

import { Button, Field } from "@/components/ui";
import { monthLabel } from "@/lib/service/months";

import type { StatusFilter } from "./filters";
import type { BranchOption } from "./branchMatch";
import type { MasterData } from "./types";

/** ค่าตัวกรองของหน้าเปิดงาน (เขต/สาขา/สถานะ/ค้นหา) */
export type NewJobFilters = { zoneId: string; branchId: string; status: StatusFilter; search: string };

/** แถบตัวกรอง: เดือน (เปลี่ยน ?month=) · เขต · สาขา · สถานะ · ค้นหา · ล้างตัวกรอง · เพิ่มแถว */
export function FilterBar({
  month,
  monthChoices,
  master,
  filters,
  setFilters,
  filtersActive,
  branchChoices,
  confirmLeave,
  onAddRow,
}: {
  month: string;
  monthChoices: string[];
  master: MasterData;
  filters: NewJobFilters;
  setFilters: Dispatch<SetStateAction<NewJobFilters>>;
  filtersActive: boolean;
  branchChoices: BranchOption[];
  confirmLeave: () => boolean;
  onAddRow: () => void;
}) {
  const router = useRouter();
  return (
<div className="flex flex-wrap items-end gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-3">
  <Field label="เดือนเปิดงาน" className="w-[160px]">
    {(c) => (
      <select
        {...c}
        value={month}
        onChange={(e) => {
          if (confirmLeave()) router.push(`/customers/new?month=${e.target.value}`);
        }}
      >
        {monthChoices.map((m) => (
          <option key={m} value={m}>
            {monthLabel(m)}
          </option>
        ))}
      </select>
    )}
  </Field>
  <Field label="เขต" className="w-[120px]">
    {(c) => (
      <select
        {...c}
        value={filters.zoneId}
        onChange={(e) => setFilters((f) => ({ ...f, zoneId: e.target.value, branchId: "" }))}
      >
        <option value="">ทั้งหมด</option>
        {master.zones.map((z) => (
          <option key={z.id} value={z.id}>
            {z.name}
          </option>
        ))}
      </select>
    )}
  </Field>
  <Field label="สาขา" className="w-[150px]">
    {(c) => (
      <select
        {...c}
        value={filters.branchId}
        onChange={(e) => setFilters((f) => ({ ...f, branchId: e.target.value }))}
      >
        <option value="">ทั้งหมด</option>
        {branchChoices.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    )}
  </Field>
  <Field label="สถานะ" className="w-[190px]">
    {(c) => (
      <select
        {...c}
        value={filters.status}
        onChange={(e) =>
          setFilters((f) => ({ ...f, status: e.target.value as StatusFilter }))
        }
      >
        <option value="">ทั้งหมด</option>
        <option value="ok">ครบแล้ว</option>
        <option value="pend">รอนัดบริการ</option>
        <option value="miss">ขาดข้อมูลจำเป็น</option>
        <option value="nofile">ยังไม่แนบไฟล์</option>
        <option value="warn">มีคำเตือนอื่น (ระยะสัญญา/วันที่)</option>
      </select>
    )}
  </Field>
  <Field label="กรองในตารางนี้" className="min-w-[180px] flex-1">
    {(c) => (
      <input
        {...c}
        type="search"
        autoComplete="off"
        value={filters.search}
        placeholder="พิมพ์ชื่อลูกค้า / เลขที่สัญญา (เฉพาะเดือนที่เลือก)"
        title="กรองแถวในตารางเปิดงานของเดือนที่เลือก — ค้นทั้งระบบใช้ช่องค้นหาบนแถบหัว"
        onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
      />
    )}
  </Field>
  {filtersActive ? (
    <Button
      size="sm"
      onClick={() => setFilters({ zoneId: "", branchId: "", status: "", search: "" })}
    >
      ✕ ล้างตัวกรอง
    </Button>
  ) : null}
  <Button variant="add" onClick={() => onAddRow}>
    เพิ่มแถว
  </Button>
</div>
  );
}
