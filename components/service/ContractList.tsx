"use client";

/**
 * ContractList — ฝั่งซ้ายของหน้ากรอกข้อมูลทำบริการ: ตัวกรอง เขต/สาขา/เดือน (แถวเดียว ไม่มีตัวกรองทีม) · ช่องค้นหาช่องเดียว
 * (ชื่อ หรือ เลขสัญญา · ไม่พบตรงตัว → "หมายถึงรายนี้ไหม") · แถบความคืบหน้า · สลับ ยังไม่กรอก/กรอกแล้ว · รายชื่อ
 * (ป้าย Tier, "AG n", "กรอกแล้ว") — แผงตรึงข้างจอบนจอใหญ่
 *
 * แยก 2 ความสามารถ (ค้นหาสัญญาจบแล้ว · HQ#3 15 ธ.ค. 2026):
 *   * `allZonesOption` (เฉพาะ /service): ช่องเขตมีตัวเลือก "ทุกเขต" (`?zone=all`)
 *   * `remote` (/service และ /bait): ช่องค้นหาค้นที่ฐานข้อมูลทุกเขตทุกสถานะด้วย (components/service/zoneSearch.ts)
 *     ผลที่ไม่อยู่ในรายชื่อนี้แสดงต่อท้าย พร้อมป้ายสถานะ · เหตุผลสั้น · ปุ่มทางไปต่อ (ตัวแรก = ปุ่มหลัก · ไม่มีปุ่ม = ดูอย่างเดียว)
 *     ตัวการ์ดผลค้นหากดไม่ได้ — ไปต่อได้เฉพาะผ่านปุ่ม (กันเปิดฟอร์มของเดือนที่เลือกโดยไม่ตั้งใจกับสัญญาที่จบ/ปิด/ยกเลิก/พัก/ยังไม่เริ่ม)
 *   * M71 บริการหลังหมดสัญญา (`remote.postTerm`): การ์ดแสดงป้ายสิทธิ์ · ปุ่มให้/ยกเลิกสิทธิ์ (PostTermGrants.tsx)
 *     การ์ด "จบสัญญาแล้ว" แสดงเสมอแม้รายนั้นอยู่ในรายชื่อด้านบน (หน้า /bait ใส่สัญญาจบแล้วที่มีกล่อง AG ค้างไว้ในรายชื่อ
 *     — ไม่งั้นให้สิทธิ์ไม่ได้) · หน้า /service รายชื่อมีแต่สัญญาที่อยู่ในเดือนบริการ จึงไม่ซ้ำ
 *
 * แท็บ "กรอกแล้ว" (ส่ง prop `saved` · เฉพาะ /service · ไม่ได้ค้นหาอยู่): เรียงบันทึกล่าสุดก่อน · แต่ละแถวแสดง
 * "บันทึก dd/mm HH:MM · ผู้บันทึก" · ปุ่ม "เฉพาะที่ฉันกรอก" (กติกาอยู่ที่ savedEntries.ts)
 *
 * M72 หน้าต่างแก้ไขของหัวหน้างาน: ตัวเลือกช่องเดือนมาจากผู้เรียก (`monthOptions` · หน้า page.tsx คิดตามบทบาท) · ไม่ส่ง = ชุดเดิม
 * (`monthChoices`) · การ์ดผลค้นหาที่ปุ่มถูกตัดเพราะเดือนนอกหน้าต่าง (`links.windowBlocked`) บอกเหตุผล RW001 แทนปุ่ม
 *
 * `variant="offround"` (หน้า /bait "กล่อง AG นอกรอบประจำเดือน"): ไม่มีแถบความคืบหน้า/ป้าย "กรอกแล้ว" ·
 * สลับเป็น "มีกล่องค้างติดตาม / ทุกราย" (mockup #bait FINAL)
 */
import { useMemo } from "react";

import { Button, Chip, TierBadge } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { MonthTagBadge } from "./MonthTagBadge";
import { monthChoices, monthLabel } from "@/lib/service/months";
import { RW001_MESSAGE } from "@/lib/service/recorderWindow";
import { doneEntries, latestSave, saveLabel } from "./savedEntries";
import { searchContracts } from "./search";
import { PostTermGrants, type PostTermControls } from "./PostTermGrants";
import { STATE_PILL, type HitLinks } from "./searchHits";
import { INPUT, LABEL } from "./styles";
import { ALL_ZONES, ilikePattern, type ZoneSearchHit, type ZoneSearchResult } from "./zoneSearch";
import type { BranchOption, ContractListItem, ZoneOption } from "./types";

export type ListView = "todo" | "done" | "ag" | "all";
export type ListVariant = "round" | "offround";

/** จำนวนแถวที่วาดสูงสุด (ทุกเขตมีหลายพันราย — ที่เหลือใช้ช่องค้นหา) */
export const LIST_RENDER_MAX = 200;

/** การค้นที่ฐานข้อมูลของช่องค้นหา (/service และ /bait) */
export interface RemoteSearch {
  /** null = กำลังค้น หรือคำค้นสั้นเกินไป */
  result: ZoneSearchResult | null;
  /** ปุ่มทางไปต่อของผลหนึ่งรายการ (ลิงก์สร้างโดย searchHits.hitLinks) */
  linksFor: (hit: ZoneSearchHit) => HitLinks;
  /** กดปุ่ม → ไปลิงก์นั้น (ผู้เรียกต้องผ่านด่าน "ยังไม่บันทึก" ก่อน) */
  onGo: (href: string) => void;
  /** M71: ให้/ยกเลิกสิทธิ์บริการหลังหมดสัญญาบนการ์ด · ไม่ส่ง = ไม่แสดงส่วนนี้ */
  postTerm?: PostTermControls;
}

export interface SavedView {
  userId: string;
  /** user id → ชื่อที่แสดง (ไม่รู้ = แสดงเวลาอย่างเดียว) */
  names: Readonly<Record<string, string>>;
  mineOnly: boolean;
  onMineOnly: (next: boolean) => void;
}

export function ContractList({
  zones,
  branches,
  zoneId,
  branchId,
  month,
  currentMonth,
  monthOptions,
  items,
  truncated,
  selectedId,
  query,
  view,
  variant = "round",
  allZonesOption = false,
  remote,
  saved,
  onFilter,
  onQuery,
  onView,
  onSelect,
}: {
  zones: readonly ZoneOption[];
  branches: readonly BranchOption[];
  zoneId: string;
  branchId: string;
  month: string;
  currentMonth: string;
  /** ตัวเลือกช่องเดือน (M72: หัวหน้างาน = เดือนนี้ + 2 เดือนก่อน) · ไม่ส่ง = เดือนหน้า + ย้อนหลัง 24 เดือน */
  monthOptions?: readonly string[];
  items: readonly ContractListItem[];
  truncated: boolean;
  selectedId: string | null;
  query: string;
  view: ListView;
  variant?: ListVariant;
  /** ช่องเขตมีตัวเลือก "ทุกเขต" (หน้า /service) */
  allZonesOption?: boolean;
  remote?: RemoteSearch;
  /** ข้อมูลแท็บ "กรอกแล้ว" (ใครบันทึกเมื่อไร) · ไม่ส่ง = แสดงแบบเดิม */
  saved?: SavedView;
  onFilter: (next: { zoneId?: string; branchId?: string; month?: string }) => void;
  onQuery: (q: string) => void;
  onView: (v: ListView) => void;
  onSelect: (id: string) => void;
}) {
  const zoneBranches = zoneId === ALL_ZONES ? branches : branches.filter((b) => b.zoneId === zoneId);
  const done = items.filter((c) => c.routineCountInMonth > 0).length;
  const total = items.length;
  const pct = total ? Math.round((done * 100) / total) : 0;

  const search = useMemo(() => searchContracts(items, query), [items, query]);
  const offround = variant === "offround";
  const toggles: readonly (readonly [ListView, string])[] = offround
    ? [
        ["ag", "มีกล่องค้างติดตาม"],
        ["all", "ทุกราย"],
      ]
    : [
        ["todo", "ยังไม่กรอก"],
        ["done", "กรอกแล้ว"],
      ];
  const savedTab = !offround && view === "done" && !search.searching ? saved : undefined;
  const visible = search.searching
    ? search.items
    : savedTab
      ? doneEntries(items, { userId: savedTab.userId, only: savedTab.mineOnly })
      : items.filter((c) => (offround ? view === "all" || c.agCount > 0 : (view === "done") === c.routineCountInMonth > 0));
  const shown = visible.slice(0, LIST_RENDER_MAX);

  // ผลจากนอกรายชื่อที่แสดงอยู่ (เขต/สาขาอื่น · ไม่อยู่ในเดือนนี้ · จบ/ปิด/ยกเลิก/พัก) — เรียงมาแล้ว (ทำต่อได้ก่อน)
  const result = remote && search.searching ? remote.result : null;
  const searchingRemote = Boolean(remote) && search.searching && ilikePattern(query) !== null && result === null;
  const listed = new Set(items.map((c) => c.contractId));
  const elsewhere = (result?.hits ?? []).filter(
    (h) => (!listed.has(h.contractId) || h.state.code === "ended") && branches.some((b) => b.id === h.branchId),
  );
  const placeOf = (branchId: string) => {
    const b = branches.find((x) => x.id === branchId);
    const z = zones.find((x) => x.id === b?.zoneId);
    return [z?.name, b?.name].filter(Boolean).join(" · ");
  };
  // "ไม่พบ" ต้องรอผลค้นทุกเขตก่อน ไม่งั้นแนะนำรายผิดในเขตเดียว
  const nothingFound =
    search.searching && search.items.length === 0 && !searchingRemote && elsewhere.length === 0 && !result?.error;

  return (
    <div data-tour="contract-list" className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-3 lg:sticky lg:top-3 lg:max-h-[calc(100vh-24px)]">
      <div className="flex items-center gap-2">
        <h2 className="m-0 text-[14px] font-semibold">ลูกค้า</h2>
        <Chip tone="na">{total} ราย</Chip>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="sv-zone" className={LABEL}>
            เขต
          </label>
          <select
            id="sv-zone"
            value={zoneId}
            onChange={(e) => onFilter({ zoneId: e.target.value, branchId: "" })}
            className={INPUT}
          >
            {allZonesOption ? <option value={ALL_ZONES}>ทุกเขต</option> : null}
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="sv-branch" className={LABEL}>
            สาขา
          </label>
          <select id="sv-branch" value={branchId} onChange={(e) => onFilter({ branchId: e.target.value })} className={INPUT}>
            <option value="">ทุกสาขา</option>
            {zoneBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="sv-month" className={LABEL}>
            เดือน
          </label>
          <select id="sv-month" value={month} onChange={(e) => onFilter({ month: e.target.value })} className={INPUT}>
            {(monthOptions ?? monthChoices(currentMonth)).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <input
        type="search"
        autoComplete="off"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="พิมพ์ชื่อลูกค้า หรือเลขที่สัญญา"
        aria-label="ค้นหาลูกค้า ด้วยชื่อหรือเลขที่สัญญา"
        className={INPUT}
      />

      {searchingRemote ? (
        <p role="status" className="m-0 text-[12px] text-fg-muted">
          กำลังค้นทุกเขต…
        </p>
      ) : null}
      {result?.error ? (
        <p role="status" className="m-0 text-[12px] text-danger">
          ค้นเขตอื่นไม่สำเร็จ ลองพิมพ์ใหม่อีกครั้ง
        </p>
      ) : null}

      {nothingFound ? (
        <div role="status" className="rounded-lg bg-warn-soft px-2.5 py-2 text-[12.5px]">
          {search.suggestions.length > 0 ? (
            <>
              <div>ไม่พบตรงตัว หมายถึงรายนี้ไหม</div>
              <div className="mt-1 flex flex-col gap-1">
                {search.suggestions.map((c) => (
                  <button
                    key={c.contractId}
                    type="button"
                    onClick={() => {
                      onQuery("");
                      onSelect(c.contractId);
                    }}
                    className="cursor-pointer rounded border border-border bg-surface px-2 py-1 text-left text-[13px] hover:bg-surface-2"
                  >
                    {c.customerName} <small className="text-fg-muted">{c.contractNo}</small>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div>{remote ? "ไม่พบสัญญาที่ตรงคำค้นในทุกเขต ลองพิมพ์สั้นลง หรือพิมพ์เลขที่สัญญาบางส่วน" : "ไม่พบ ลองพิมพ์สั้นลง หรือเปลี่ยนตัวกรอง"}</div>
          )}
        </div>
      ) : null}

      {offround ? null : (
      <div>
        <div className="flex items-center justify-between text-[12.5px]">
          <span>
            กรอกแล้ว <b className="num">{done}</b> / <span className="num">{total}</span>
          </span>
          <span className="num text-fg-muted">{pct}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label="ความคืบหน้าการกรอกข้อมูลทำบริการ"
          className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-3"
        >
          <div className="h-full bg-ok" style={{ width: `${pct}%` }} />
        </div>
      </div>
      )}

      <div role="group" aria-label="กรองรายชื่อ" className="grid grid-cols-2 gap-1 rounded-lg bg-surface-3 p-1">
        {toggles.map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => onView(v)}
            className={cx(
              "cursor-pointer rounded-md px-2 py-1 text-[12.5px]",
              view === v ? "bg-surface font-semibold text-fg shadow-[var(--shadow)]" : "text-fg-muted",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {savedTab ? (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            aria-pressed={savedTab.mineOnly}
            onClick={() => savedTab.onMineOnly(!savedTab.mineOnly)}
            className={cx(
              "min-h-11 cursor-pointer self-start rounded-full border px-3 text-[12.5px] focus-visible:outline-2 focus-visible:outline-accent",
              savedTab.mineOnly ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-border-strong bg-surface text-fg",
            )}
          >
            {savedTab.mineOnly ? "✓ " : ""}เฉพาะที่ฉันกรอก
          </button>
          <p className="m-0 text-[11.5px] text-fg-muted">เรียงจากบันทึกล่าสุด · เวลาคือตอนบันทึกครั้งแรก การแก้ไขภายหลังไม่เปลี่ยนเวลา</p>
        </div>
      ) : null}

      {truncated ? (
        <p className="m-0 text-[11.5px] text-warn">แสดงได้สูงสุด 1,000 ราย — เลือกสาขาเพื่อดูครบ</p>
      ) : null}

      <div className="flex min-h-[120px] flex-col gap-1 overflow-y-auto" role="list" aria-label="รายชื่อสัญญา">
        {visible.length === 0 && !search.searching ? (
          <p className="m-0 px-1 py-4 text-center text-[12.5px] text-fg-muted">
            {total === 0
              ? "ไม่มีสัญญาที่อยู่ในช่วงบริการของเดือนนี้ตามตัวกรองนี้ — ลองเปลี่ยนสาขา/เดือน"
              : offround
                ? "ไม่มีลูกค้าที่มีกล่องค้างติดตามตามตัวกรองนี้"
                : savedTab?.mineOnly
                  ? "ยังไม่มีรายที่คุณกรอกตามตัวกรองนี้"
                : view === "done"
                  ? "ยังไม่มีรายที่กรอกแล้ว"
                  : "ไม่มีรายที่ยังไม่กรอก — ครบแล้ว"}
          </p>
        ) : null}
        {shown.map((c) => {
          const stamp = savedTab
            ? saveLabel(latestSave(c.saves, savedTab.mineOnly ? savedTab.userId : undefined), savedTab.names)
            : "";
          return (
            <button
              key={c.contractId}
              type="button"
              role="listitem"
              aria-current={selectedId === c.contractId ? "true" : undefined}
              onClick={() => onSelect(c.contractId)}
              className={cx(
                "flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left",
                selectedId === c.contractId ? "border-accent bg-accent-soft" : "border-transparent hover:bg-surface-2",
              )}
            >
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[13px]">{c.customerName}</b>
                <small className="block truncate text-[11.5px] text-fg-muted">
                  {c.contractNo}
                  {c.stationsInitialized ? "" : " · รอระบุจำนวนสถานี"}
                </small>
                {stamp ? (
                  <small data-testid="saved-stamp" className="num block text-[11.5px] text-fg">
                    {stamp}
                  </small>
                ) : null}
                {c.monthTag ? <MonthTagBadge tag={c.monthTag} /> : null}
              </span>
              <span className="flex flex-none flex-wrap items-center justify-end gap-1">
                <TierBadge tier={c.tier} termMonths={c.termMonths} />
                {c.agCount > 0 ? (
                  <span className="rounded bg-warn-soft px-1.5 py-px text-[11px] font-semibold text-warn">AG {c.agCount}</span>
                ) : null}
                {!offround && c.routineCountInMonth > 0 && (search.searching || view !== "done") ? (
                  <Chip tone="ok">กรอกแล้ว</Chip>
                ) : null}
              </span>
            </button>
          );
        })}
        {visible.length > shown.length ? (
          <p className="m-0 px-1 py-2 text-center text-[12px] text-fg-muted">
            แสดง {LIST_RENDER_MAX} จาก {visible.length} ราย — พิมพ์ค้นหา หรือเลือกเขต/สาขาเพื่อดูรายที่เหลือ
          </p>
        ) : null}
        {remote && elsewhere.length > 0 ? (
          <>
            <p className="m-0 px-1 pt-2 text-[12px] font-semibold text-fg-muted">ผลค้นหาอื่น นอกรายชื่อด้านบน</p>
            {elsewhere.map((h) => (
              <SearchHitCard
                key={h.contractId}
                hit={h}
                place={placeOf(h.branchId)}
                links={remote.linksFor(h)}
                onGo={remote.onGo}
                postTerm={remote.postTerm}
              />
            ))}
          </>
        ) : null}
        {result?.more ? (
          <p className="m-0 px-1 py-1 text-[11.5px] text-fg-muted">ยังมีรายอื่นอีก พิมพ์เพิ่มเพื่อให้แคบลง</p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * การ์ดผลค้นหา 1 รายการ: ชื่อ · เลขที่สัญญา + เขต/สาขา · ป้ายสถานะ · เหตุผลสั้น · ปุ่มทางไปต่อ
 * ตัวการ์ดกดไม่ได้ (ไปต่อเฉพาะปุ่ม) · ปุ่มแรก = ปุ่มหลัก · สูงอย่างน้อย 44px (จอสัมผัส) · สีจาก token เท่านั้น
 */
function SearchHitCard({
  hit,
  place,
  links,
  onGo,
  postTerm,
}: {
  hit: ZoneSearchHit;
  place: string;
  links: HitLinks;
  onGo: (href: string) => void;
  postTerm?: PostTermControls;
}) {
  const pill = STATE_PILL[hit.state.code];
  const showLabel = hit.state.label !== "" && hit.state.label !== pill.text;
  return (
    <div role="listitem" data-testid="search-hit" data-state={hit.state.code} className="flex flex-col gap-1 rounded-lg border border-border px-2.5 py-2">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13px]">{hit.customerName}</b>
          <small className="block truncate text-[11.5px] text-fg-muted">
            {hit.contractNo}
            {place ? ` · ${place}` : ""}
          </small>
        </span>
        <Chip tone={pill.tone} className="flex-none">
          {pill.text}
        </Chip>
      </div>
      {showLabel ? <p className="m-0 text-[12px] text-fg-muted">{hit.state.label}</p> : null}
      {links.monthOutOfRange ? (
        <p className="m-0 text-[12px] text-fg-muted">เดือนบริการสุดท้ายเก่ากว่าที่หน้านี้เลือกได้ (ย้อนหลัง 24 เดือน) — ดูข้อมูลที่หน้ารายละเอียดลูกค้า</p>
      ) : null}
      {links.windowBlocked ? (
        <p data-testid="hit-window-blocked" className="m-0 text-[12px] text-warn">
          กรอกผล/ตั้งสถานีของเดือนนี้ไม่ได้ — {RW001_MESSAGE}
        </p>
      ) : null}
      {postTerm && hit.state.code === "ended" ? <PostTermGrants hit={hit} controls={postTerm} /> : null}
      {links.actions.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {links.actions.map((a, i) => (
            <Button
              key={a.action}
              size="sm"
              variant={i === 0 ? "primary" : "secondary"}
              onClick={() => onGo(a.href)}
              className="min-h-11 text-left text-[12.5px]"
            >
              {a.label}
            </Button>
          ))}
        </div>
      ) : (
        <p className="m-0 text-[11.5px] text-fg-muted">ดูอย่างเดียว</p>
      )}
    </div>
  );
}
