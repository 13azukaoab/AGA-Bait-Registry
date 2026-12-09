"use client";

/**
 * CallsTab — แท็บ "โทรนัด" (host + admin) : รายชื่อสัญญาที่ถึงรอบบริการของเดือน + งานพิเศษ
 *
 * Logic summary:
 *   * โหลดรายชื่อเดือนที่เลือก (ค่าเริ่มต้น = เดือนปัจจุบันเวลาไทย · เลือกได้ ย้อนหลัง 24 เดือนถึงเดือนหน้า) ด้วย RPC
 *     `list_month_appointments` ทีละหน้า 1,000 แถววนจนครบ (data.fetchMonthList) แล้วกรอง/ค้น/แบ่งหน้าฝั่งหน้าจอ (ครั้งละ 40 แถว)
 *   * ตัวกรอง: Planner · สถานะ · เขต/สาขา · "ต้องโทรวันนี้" · "สัญญาใกล้หมด" · ค้นหา (ชื่อ · เลขที่สัญญา · เบอร์)
 *     ค้นหาข้ามตัวกรองเขต/สาขา (ค้นทุกเขต เหมือน /service v0.13.3) · หน่วงคำค้น 300 มิลลิวินาที · คำค้นไม่ถูกใส่ใน URL
 *   * ชื่อ Planner: RPC `audit_actor_names` (data.fetchPlannerNames) — อ่านไม่ได้ = "ไม่ทราบชื่อ" ไม่แต่งชื่อ
 *   * กดแถว → ลิ้นชัก CallDrawer · บันทึกแล้วแถวในรายการอัปเดตจากแถวที่ RPC คืน (ไม่ดึงทั้งเดือนใหม่)
 *   * "+ งานพิเศษ" → SpecialJobDialog · สำเร็จแล้วโหลดรายการเดือนนี้ใหม่
 *   * โหลดไม่ได้ = แจ้งข้อผิดพลาดชัดเจน + ปุ่มลองใหม่ (ไม่แสดงตัวเลขสมมติ) · จอแคบ (375px) แถวเรียงเป็นการ์ด ไม่มีเลื่อนซ้ายขวา
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Alert, Button, Pager, cx } from "@/components/ui";
import type { UserRole } from "@/lib/db/types";
import { monthChoices, monthLabel } from "@/lib/service/months";

import { CallDrawer } from "./CallDrawer";
import { fetchMonthList, fetchPlannerNames } from "./data";
import { SpecialJobDialog } from "./SpecialJobDialog";
import {
  EMPTY_FILTERS,
  FILTER_STATUSES,
  KIND_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  appointmentErrorMessage,
  areaOptions,
  filterRows,
  formatDate,
  isExpiringSoon,
  mustCallToday,
  plannerIdsOf,
  rowKey,
  statusOf,
  trimTime,
} from "./rules";
import type { AppointmentRow, CallFilters, TeamOption } from "./types";

const PAGE_SIZE = 40;
const UNKNOWN_PLANNER = "ไม่ทราบชื่อ";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";

export function CallsTab({
  supabase,
  role,
  teams,
  currentMonth,
  today,
  onToast,
}: {
  supabase: SupabaseClient;
  role: UserRole;
  teams: readonly TeamOption[];
  currentMonth: string;
  today: string;
  onToast: (message: string) => void;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [rows, setRows] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [plannerNames, setPlannerNames] = useState<Map<string, string>>(new Map());
  const [plannerLoaded, setPlannerLoaded] = useState(false);
  const [filters, setFilters] = useState<CallFilters>(EMPTY_FILTERS);
  const [queryInput, setQueryInput] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ row: AppointmentRow; seq: number } | null>(null);
  const [special, setSpecial] = useState(false);

  // ---------- โหลดรายชื่อของเดือน ----------
  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError("");
    void (async () => {
      const res = await fetchMonthList(supabase, month);
      if (stale) return;
      if (!res.ok) {
        setRows([]);
        setError(appointmentErrorMessage(res.error));
        setLoading(false);
        return;
      }
      setRows(res.rows);
      setTruncated(res.truncated);
      setLoading(false);
      setPlannerLoaded(false);
      const names = await fetchPlannerNames(supabase, plannerIdsOf(res.rows));
      if (stale) return;
      setPlannerNames(names);
      setPlannerLoaded(true);
    })();
    return () => {
      stale = true;
    };
  }, [supabase, month, reloadKey]);

  // ---------- หน่วงคำค้น 300 มิลลิวินาที ----------
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.query === queryInput ? f : { ...f, query: queryInput }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [queryInput]);

  const plannerName = useCallback(
    (id: string | null): string => (id ? (plannerNames.get(id) ?? (plannerLoaded ? UNKNOWN_PLANNER : "…")) : ""),
    [plannerNames, plannerLoaded],
  );

  const filtered = useMemo(() => filterRows(rows, filters, { today, month }), [rows, filters, today, month]);
  const area = useMemo(() => areaOptions(rows, filters.zoneId), [rows, filters.zoneId]);
  const plannerIds = useMemo(() => plannerIdsOf(rows), [rows]);
  const lastPage = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, lastPage);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const searching = filters.query.trim() !== "";
  const callTodayCount = useMemo(() => rows.filter((r) => mustCallToday(r, today)).length, [rows, today]);

  function setFilter<K extends keyof CallFilters>(key: K, value: CallFilters[K]) {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }

  const handleChange = useCallback((prev: AppointmentRow, next: AppointmentRow) => {
    const k = rowKey(prev);
    setRows((list) => list.map((r) => (rowKey(r) === k ? next : r)));
  }, []);

  const plannerNamesFailed = plannerLoaded && plannerIds.length > 0 && plannerNames.size === 0;

  return (
    <div data-clarity-mask="True">
      <div role="search" aria-label="ตัวกรองรายการโทรนัด" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="f-month" className="text-[11px] text-fg-muted">
            รอบเดือน
          </label>
          <select
            id="f-month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setPage(1);
            }}
            className={selectClass}
          >
            {monthChoices(currentMonth).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
                {m === currentMonth ? " (เดือนนี้)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="f-planner" className="text-[11px] text-fg-muted">
            Planner
          </label>
          <select id="f-planner" value={filters.planner} onChange={(e) => setFilter("planner", e.target.value)} className={selectClass}>
            <option value="">ทุกคน</option>
            <option value="none">ยังไม่มี Planner</option>
            {plannerIds.map((id) => (
              <option key={id} value={id}>
                {plannerName(id)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="f-status" className="text-[11px] text-fg-muted">
            สถานะการโทร
          </label>
          <select id="f-status" value={filters.status} onChange={(e) => setFilter("status", e.target.value as CallFilters["status"])} className={selectClass}>
            <option value="">ทุกสถานะ</option>
            {FILTER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="f-zone" className="text-[11px] text-fg-muted">
              เขต
            </label>
            <select
              id="f-zone"
              value={filters.zoneId}
              disabled={searching}
              onChange={(e) => {
                setFilters((f) => ({ ...f, zoneId: e.target.value, branchId: "" }));
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="">ทุกเขต</option>
              {area.zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="f-branch" className="text-[11px] text-fg-muted">
              สาขา
            </label>
            <select id="f-branch" value={filters.branchId} disabled={searching} onChange={(e) => setFilter("branchId", e.target.value)} className={selectClass}>
              <option value="">ทุกสาขา</option>
              {area.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:col-span-2 lg:col-span-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={filters.mustCallToday}
              onChange={(e) => setFilter("mustCallToday", e.target.checked)}
              className="size-4 accent-accent"
            />
            ต้องโทรวันนี้
            {callTodayCount > 0 ? <span className="num rounded-full bg-danger-soft px-2 text-[11.5px] text-danger">{callTodayCount}</span> : null}
          </label>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" checked={filters.expiring} onChange={(e) => setFilter("expiring", e.target.checked)} className="size-4 accent-accent" />
            สัญญาใกล้หมด
          </label>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-2">
          <label htmlFor="f-query" className="text-[11px] text-fg-muted">
            ค้นหา (ชื่อลูกค้า · เลขที่สัญญา · เบอร์โทร)
          </label>
          <input
            id="f-query"
            type="search"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            autoComplete="off"
            placeholder="เช่น CT26-… หรือ 081-000"
            className={selectClass}
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p aria-live="polite" className={cx("m-0 basis-full text-[12px] sm:flex-1 sm:basis-0", searching ? "font-medium text-accent-strong" : "text-fg-muted")}>
          {searching
            ? "กำลังค้นทุกเขต — ตัวกรองเขต/สาขาถูกข้ามขณะค้นหา (เหมือนหน้าลงข้อมูลบริการ)"
            : "พิมพ์ค้นหาแล้วระบบจะค้นทุกเขต ไม่สนตัวกรองเขต/สาขา"}
        </p>
        <span className="num text-[12.5px] text-fg-muted">{loading ? "กำลังโหลด…" : `พบ ${filtered.length.toLocaleString("en-US")} จาก ${rows.length.toLocaleString("en-US")} รายการ`}</span>
        <Button variant="add" onClick={() => setSpecial(true)} disabled={loading}>
          งานพิเศษ
        </Button>
      </div>

      {truncated ? (
        <Alert variant="warn" title="รายการยาวเกินกว่าจะโหลดครบ" className="mt-3">
          โหลดได้ไม่ครบทั้งเดือน — ใช้ช่องค้นหา/ตัวกรองให้แคบลง หรือแจ้งผู้ดูแลระบบ
        </Alert>
      ) : null}
      {plannerNamesFailed ? (
        <Alert variant="info" className="mt-3">
          อ่านชื่อ Planner ไม่ได้ จึงแสดงเป็น “{UNKNOWN_PLANNER}” — ตัวกรอง Planner ยังใช้ได้ตามบัญชีเดิม
        </Alert>
      ) : null}

      <div className="mt-3">
        {error ? (
          <Alert variant="danger" title="โหลดรายชื่อโทรนัดไม่ได้">
            <p className="m-0">{error}</p>
            <Button className="mt-2 min-h-11" onClick={() => setReloadKey((k) => k + 1)}>
              ลองใหม่
            </Button>
          </Alert>
        ) : loading ? (
          <p role="status" className="m-0 rounded-xl border border-border bg-surface px-4 py-8 text-center text-[13px] text-fg-muted">
            กำลังโหลดรายชื่อของ {monthLabel(month)}…
          </p>
        ) : pageRows.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-[13px] text-fg-muted">
            <p className="m-0 font-semibold text-fg">{rows.length === 0 ? `ไม่มีรายการของ ${monthLabel(month)}` : "ไม่พบลูกค้าตามตัวกรองนี้"}</p>
            <p className="m-0 mt-1">{rows.length === 0 ? "ยังไม่มีสัญญาส่วนกลางที่ถึงรอบบริการในเดือนนี้" : "ลองล้างตัวกรอง หรือค้นด้วยเลขที่สัญญา"}</p>
          </div>
        ) : (
          <div role="table" aria-label="รายชื่อลูกค้าที่ต้องโทรนัด" className="overflow-hidden rounded-xl border border-border bg-surface">
            <div
              role="row"
              className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1.5fr)_110px_minmax(0,1.6fr)_56px_minmax(0,1.2fr)] gap-3 border-b border-border bg-surface-2 px-3 py-2 text-[11.5px] font-semibold text-fg-muted md:grid"
            >
              <span role="columnheader">ลูกค้า</span>
              <span role="columnheader">พื้นที่</span>
              <span role="columnheader">สถานะ</span>
              <span role="columnheader">นัด / โทรกลับ</span>
              <span role="columnheader" className="text-right">
                โทร
              </span>
              <span role="columnheader">Planner</span>
            </div>
            {pageRows.map((r) => (
              <CallRow key={rowKey(r)} row={r} month={month} today={today} plannerName={plannerName(r.planner_id)} onOpen={() => setOpen({ row: r, seq: Date.now() })} />
            ))}
          </div>
        )}
      </div>

      {!loading && !error && filtered.length > PAGE_SIZE ? <Pager className="mt-3" page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} /> : null}

      {open ? (
        <CallDrawer
          key={open.seq}
          supabase={supabase}
          role={role}
          row={open.row}
          month={month}
          today={today}
          teams={teams}
          plannerName={plannerName(open.row.planner_id)}
          onChange={handleChange}
          onClose={() => setOpen(null)}
          onToast={onToast}
        />
      ) : null}
      {special ? (
        <SpecialJobDialog
          supabase={supabase}
          month={month}
          onClose={() => setSpecial(false)}
          onCreated={(message) => {
            setSpecial(false);
            onToast(message);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : null}
    </div>
  );
}

function whenText(r: AppointmentRow, today: string): string {
  const status = statusOf(r);
  if (r.appt_date && (status === "scheduled" || status === "done")) {
    const t = trimTime(r.appt_time);
    return `${formatDate(r.appt_date)}${t ? ` · ${t} น.` : ""}`;
  }
  if (r.callback_date) return `${r.callback_date <= today && status !== "done" ? "ถึงกำหนดโทรกลับ " : "โทรกลับ "}${formatDate(r.callback_date)}`;
  return "ยังไม่โทร";
}

/** แถวเดียวของรายการ — จอกว้างเป็นตาราง · จอแคบเป็นการ์ด */
function CallRow({
  row,
  month,
  today,
  plannerName,
  onOpen,
}: {
  row: AppointmentRow;
  month: string;
  today: string;
  plannerName: string;
  onOpen: () => void;
}) {
  const status = statusOf(row);
  const urgent = mustCallToday(row, today);
  return (
    <div
      role="row"
      onClick={onOpen}
      className="grid cursor-pointer grid-cols-1 gap-1.5 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-row-hover md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.5fr)_110px_minmax(0,1.6fr)_56px_minmax(0,1.2fr)] md:items-center md:gap-3"
    >
      <div role="cell" className="min-w-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="-my-1 inline-block min-h-11 max-w-full cursor-pointer break-words border-0 bg-transparent p-0 text-left text-[14px] font-semibold text-accent-strong hover:underline focus-visible:outline-2 focus-visible:outline-accent md:min-h-0"
        >
          {row.customer_name}
        </button>
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-fg-muted">
          <span className="num">{row.contract_no}</span>
          {row.kind !== "routine" ? <span className="rounded-full bg-surface-3 px-2 py-px text-[11px]">{KIND_LABEL[row.kind]}</span> : null}
          {isExpiringSoon(row, month) ? (
            <span className="rounded-full bg-warn-soft px-2 py-px text-[11px] text-warn">ใกล้หมด ({row.last_service_month?.slice(0, 7)})</span>
          ) : null}
        </div>
      </div>
      <div role="cell" className="min-w-0 text-[12.5px] text-fg-muted">
        <span className="text-fg">{row.branch_name}</span>
        <div>{row.zone_name}</div>
      </div>
      <div role="cell">
        <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-[11.5px]", STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>
      </div>
      <div role="cell" className="text-[12.5px]">
        {urgent ? <span className="mr-1.5 rounded-full bg-danger px-2 py-px text-[11px] font-semibold text-accent-fg">โทรวันนี้</span> : null}
        <span className={urgent ? "text-danger" : "text-fg-muted"}>{whenText(row, today)}</span>
      </div>
      <div role="cell" className="num text-[12.5px] text-fg-muted md:text-right">
        <span className="md:hidden">โทรแล้ว </span>
        {row.call_count ?? 0}
        <span className="md:hidden"> ครั้ง</span>
      </div>
      <div role="cell" className="min-w-0 text-[12.5px] text-fg-muted break-words">
        <span className="md:hidden">Planner: </span>
        {plannerName || <span className="text-fg-faint">ยังไม่มี</span>}
      </div>
    </div>
  );
}
