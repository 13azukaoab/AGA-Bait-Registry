"use client";

/**
 * หน้า "จัดการผู้ใช้" ฝั่ง client (mockup FINAL `docs/mockup/admin-user-management.html`)
 *
 * Logic summary:
 *   * รับบัญชี + ตำแหน่งจาก server (page.tsx) · ทุกการเขียนเรียก server action (`userActions.ts`) ที่ตรวจ host ซ้ำ
 *     แล้ว `router.refresh()` ให้ได้ข้อมูลจริงกลับมา — หน้านี้ไม่เก็บ "ข้อมูลสมมติ" ในหน่วยความจำ
 *   * รหัสผ่านชั่วคราว (สร้าง/รีเซ็ต) อยู่ใน state ของ dialog เท่านั้น: แสดงครั้งเดียว ปิดแล้วหายทันที ไม่ใส่ URL/storage/log
 *   * ปุ่มของบัญชีเจ้าของ (ตำแหน่ง assignable=false) ปิดไว้ + มีเหตุผล · server ปฏิเสธซ้ำ (PS003) แม้ยิงตรง
 *   * ฟอร์มที่แก้ค้างลงทะเบียนด้วย `useUnsavedWork` (กันอัปเดตเวอร์ชันรีโหลดทับ)
 *   * M38: ป้าย "รอแจ้งผู้ใช้" = ผู้ใช้ยังไม่ได้อ่านแจ้งเตือน "ตำแหน่งถูกเปลี่ยน" (RPC `list_notification_read_status` ผ่าน userData.ts
 *     · host เท่านั้น · ไม่เห็นเนื้อหา) · RPC ล้ม = ไม่แสดงป้าย หน้ายังใช้ได้
 *   * ตารางเรียงได้ (mockup `docs/mockup/admin-users-table.html` · DECISIONS 2.114): กดหัวคอลัมน์เรียง · มือถือ (<768px) เป็นการ์ด + select "เรียงตาม"
 *     · logic เรียง/นับวันไม่ได้เข้าใช้อยู่ใน `userSort.ts` (pure + test) · เลย์เอาต์ desktop ตามความกว้างกรอบเนื้อหา (@container)
 *   * บัญชีเจ้าของแก้จากหน้านี้ไม่ได้ (userAdmin PS003) จึงไม่มี "ตำแหน่งเจ้าของ" ในฟอร์มแก้ไข
 */
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";

import { Modal } from "@/components/customers-new/Modal";
import { useUnsavedWork } from "@/components/shell/unsaved-work";
import { Alert, Button, Chip, Field, Toast, cx, type ChipTone } from "@/components/ui";

import {
  createUserAction,
  resetPasswordAction,
  setActiveAction,
  updateUserAction,
} from "./userActions";
import {
  CONFIRM_PHRASE,
  EMPTY_FILTER,
  activeHostCount,
  canManageRow,
  computeStats,
  formatLastLogin,
  matchesFilter,
  nameOf,
  positionOf,
  selectablePositions,
  usernameLabel,
  validateCreate,
  validateEdit,
  type FieldErrors,
  type PositionOption,
  type UserFilter,
  type UserRoleName,
  type UserRow,
} from "./userLogic";
import {
  DEFAULT_SORT,
  IDLE_BAD_DAYS,
  IDLE_WARN_DAYS,
  SORT_COLUMNS,
  columnOf,
  idleDays,
  idleLevel,
  nextSort,
  selectSortKey,
  sortAnnouncement,
  sortUsers,
  toggleDir,
  type SortColumn,
  type SortKey,
  type SortState,
} from "./userSort";

const ROLE_TONE: Record<UserRoleName, ChipTone> = {
  host: "info",
  admin: "ok",
  recorder: "pend",
  viewer: "na",
};

/** ปรับช่องกรอกบนมือถือให้ 16px (กัน iOS ซูมเอง) */
const MOBILE_INPUT = "max-[640px]:min-h-11 max-[640px]:text-base";
const MOBILE_BTN = "max-[640px]:min-h-11";

type PasswordView = {
  title: string;
  name: string;
  username: string;
  positionLabel: string;
  password: string;
  lead: string;
};

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; user: UserRow }
  | { kind: "confirmEdit"; user: UserRow; displayName: string; positionCode: string }
  | { kind: "reset"; user: UserRow }
  | { kind: "toggle"; user: UserRow }
  | { kind: "password"; view: PasswordView };

export function UsersClient({
  users,
  positions,
  currentUserId,
}: {
  users: UserRow[];
  positions: PositionOption[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<UserFilter>(EMPTY_FILTER);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setToast] = useState("");
  const [flashId, setFlashId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [sortNotice, setSortNotice] = useState("");

  // "วันนี้" สำหรับนับวันไม่ได้เข้าใช้ — คำนวณใหม่เมื่อข้อมูลรีเฟรช
  const now = useMemo(() => new Date(), [users]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => computeStats(users), [users]);
  const rows = useMemo(
    () => sortUsers(users.filter((u) => matchesFilter(u, filter)), sort, now),
    [users, filter, sort, now],
  );
  const selectable = useMemo(() => selectablePositions(positions), [positions]);

  const closeDialog = () => {
    setDialog(null); // รหัสชั่วคราวใน dialog หายไปพร้อม state
    setError("");
  };

  const done = (message: string, userId?: string) => {
    setToast(message);
    if (userId) {
      setFlashId(userId);
      window.setTimeout(() => setFlashId(null), 2500);
    }
    router.refresh();
  };

  const applySort = (next: SortState) => {
    setSort(next);
    setSortNotice(sortAnnouncement(next));
  };

  const posLabel = (code: string | null) => positionOf(positions, code)?.shortNameTh ?? "ยังไม่ตั้งตำแหน่ง";
  const posFull = (code: string | null) => positionOf(positions, code)?.nameTh ?? "ยังไม่ตั้งตำแหน่ง";

  // ---- การกระทำ (ทุกอันผ่าน server action) ----
  const runCreate = (draft: { username: string; displayName: string; positionCode: string }) => {
    setError("");
    startTransition(async () => {
      const res = await createUserAction(draft);
      if (!res.ok) return setError(res.message);
      setDialog({
        kind: "password",
        view: {
          title: "สร้างบัญชีแล้ว",
          name: draft.displayName.trim(),
          username: res.username,
          positionLabel: posFull(draft.positionCode),
          password: res.temporaryPassword,
          lead: `ส่งรหัสนี้ให้ ${draft.displayName.trim()} ด้วยตัวเอง (โทร/แชตส่วนตัว)`,
        },
      });
      done("สร้างบัญชีแล้ว · บันทึกลงประวัติการแก้ไข", res.userId);
    });
  };

  const runReset = (u: UserRow) => {
    setError("");
    startTransition(async () => {
      const res = await resetPasswordAction(u.userId);
      if (!res.ok) return setError(res.message);
      setDialog({
        kind: "password",
        view: {
          title: "รีเซ็ตรหัสแล้ว",
          name: nameOf(u),
          username: u.username,
          positionLabel: posFull(u.positionCode),
          password: res.temporaryPassword,
          lead: "ส่งให้ผู้ใช้ด้วยตัวเอง",
        },
      });
      done("รีเซ็ตรหัสแล้ว · บันทึกลงประวัติการแก้ไข", u.userId);
    });
  };

  const runToggle = (u: UserRow) => {
    setError("");
    startTransition(async () => {
      const res = await setActiveAction(u.userId, !u.isActive);
      if (!res.ok) return setError(res.message);
      closeDialog();
      done(
        `${u.isActive ? "ปิด" : "เปิด"}บัญชี ${usernameLabel(u.username)} แล้ว · บันทึกลงประวัติการแก้ไข`,
        u.userId,
      );
    });
  };

  const runUpdate = (u: UserRow, displayName: string, positionCode: string, confirm: string) => {
    setError("");
    startTransition(async () => {
      const res = await updateUserAction({ userId: u.userId, displayName, positionCode, confirm });
      if (!res.ok) return setError(res.message);
      const changed = positionCode !== (u.positionCode ?? "");
      closeDialog();
      done(
        changed
          ? `บันทึกแล้ว · ระบบบันทึกแจ้งเตือนเปลี่ยนตำแหน่งของ ${displayName.trim()} ไว้แล้ว แต่ยังไม่มีหน้าจอแจ้งผู้ใช้ กรุณาแจ้งเขาเอง · บันทึกลงประวัติการแก้ไข`
          : "บันทึกการแก้ไขแล้ว · บันทึกลงประวัติการแก้ไข",
        u.userId,
      );
    });
  };

  const emptyNote = (
    <div className="px-4 py-8 text-center text-fg-muted">
      ไม่พบบัญชีที่ตรงกับตัวกรอง ลองล้างคำค้นหาหรือเปลี่ยนตัวกรอง
    </div>
  );

  const statusChips = (u: UserRow) => (
    <div className="flex flex-wrap items-center gap-1">
      <Chip tone={u.isActive ? "ok" : "na"}>{u.isActive ? "ใช้งาน" : "ปิดบัญชี"}</Chip>
      {u.mustChangePassword ? <Chip tone="pend">รอเปลี่ยนรหัส</Chip> : null}
      {u.hasUnreadPositionChange ? (
        <span title={noticeTitle(u)}>
          <Chip tone="pend">รอแจ้งผู้ใช้</Chip>
        </span>
      ) : null}
    </div>
  );

  const renderActions = (u: UserRow, big: boolean) => {
    const manageable = canManageRow(u, positions);
    const lockedWhy = "บัญชีเจ้าของ แก้ไข รีเซ็ตรหัส หรือปิดจากหน้านี้ไม่ได้";
    return (
      <div className={cx("flex flex-wrap", big ? "gap-2" : "justify-end gap-1")} title={manageable ? undefined : lockedWhy}>
        <RowButton big={big} disabled={!manageable} onClick={() => setDialog({ kind: "edit", user: u })}>
          แก้ไข
        </RowButton>
        <RowButton big={big} disabled={!manageable} onClick={() => setDialog({ kind: "reset", user: u })}>
          รีเซ็ตรหัส
        </RowButton>
        <RowButton
          big={big}
          disabled={!manageable}
          danger={u.isActive}
          onClick={() => setDialog({ kind: "toggle", user: u })}
        >
          {u.isActive ? "ปิดบัญชี" : "เปิดบัญชี"}
        </RowButton>
      </div>
    );
  };

  const cards: { key: string; label: string; value: number; sub: string }[] = [
    { key: "", label: "ทั้งหมด", value: stats.total, sub: "ทุกบัญชี" },
    ...positions
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((p) => ({ key: p.code, label: p.shortNameTh, value: stats.byPosition[p.code] ?? 0, sub: "ใช้งานอยู่" })),
    { key: "off", label: "ปิดบัญชี", value: stats.off, sub: "เข้าสู่ระบบไม่ได้" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-start gap-3.5">
        <div className="min-w-[240px] flex-1">
          <h1 className="m-0 text-xl font-semibold">จัดการผู้ใช้</h1>
          <p className="mt-1 text-[13px] text-fg-muted">
            สร้างบัญชีให้ทีมงานและกำหนดตำแหน่ง — ไม่มีหน้าสมัครเอง ·{" "}
            <Chip tone="pend">
              <LockIcon /> เฉพาะเจ้าของ / OM
            </Chip>
          </p>
        </div>
        <Button data-tour="usr-add" variant="add" onClick={() => setDialog({ kind: "create" })}>
          สร้างบัญชี
        </Button>
      </div>

      <div
        role="group"
        aria-label="สรุปจำนวนบัญชีตามตำแหน่ง"
        className="my-4 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3"
      >
        {cards.map((c) => {
          const on = filter.card === c.key;
          return (
            <button
              key={c.key || "all"}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter((f) => ({ ...f, card: f.card === c.key && c.key !== "" ? "" : c.key }))}
              className={cx(
                "cursor-pointer rounded-lg border bg-surface px-4 py-3 text-left transition-colors hover:border-border-strong",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                on ? "border-accent shadow-[0_0_0_1px_var(--accent)]" : "border-border",
              )}
            >
              <div className="text-xs text-fg-muted">{c.label}</div>
              <div className="mt-0.5 text-[26px] font-bold leading-tight">{c.value}</div>
              <div className="mt-0.5 text-xs text-fg-muted">{c.sub}</div>
            </button>
          );
        })}
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-2.5">
        <Field label="ค้นหา" className="min-w-[200px] flex-1">
          {(c) => (
            <input
              {...c}
              className={cx(c.className, MOBILE_INPUT)}
              type="search"
              placeholder="ชื่อ-นามสกุล / รหัสพนักงาน"
              value={filter.query}
              onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
            />
          )}
        </Field>
        <Field label="ตำแหน่ง">
          {(c) => (
            <select
              {...c}
              className={cx(c.className, MOBILE_INPUT)}
              value={filter.positionCode}
              onChange={(e) => setFilter((f) => ({ ...f, positionCode: e.target.value }))}
            >
              <option value="">ทุกตำแหน่ง</option>
              {positions.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.nameTh}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="สถานะ">
          {(c) => (
            <select
              {...c}
              className={cx(c.className, MOBILE_INPUT)}
              value={filter.status}
              onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as UserFilter["status"] }))}
            >
              <option value="">ทั้งหมด</option>
              <option value="on">ใช้งาน</option>
              <option value="off">ปิดบัญชี</option>
            </select>
          )}
        </Field>
      </div>

      <div className="@container">
        {/* มือถือ: เรียงด้วย select + ปุ่มสลับทิศ (แทนการกดหัวคอลัมน์) */}
        <div className="mb-2.5 flex items-end gap-2 md:hidden">
          <Field label="เรียงตาม" className="min-w-0 flex-1">
            {(c) => (
              <select
                {...c}
                className={cx(c.className, "min-h-11 text-base")}
                value={sort.key}
                onChange={(e) => applySort(selectSortKey(e.target.value as SortKey))}
              >
                {SORT_COLUMNS.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <button
            type="button"
            onClick={() => applySort(toggleDir(sort))}
            aria-label={`สลับทิศการเรียง (ตอนนี้: ${dirLabel(columnOf(sort.key), sort.dir)})`}
            className="min-h-11 cursor-pointer whitespace-nowrap rounded-lg border border-border-strong bg-surface px-3 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {sort.dir === "asc" ? "▲" : "▼"} {dirLabel(columnOf(sort.key), sort.dir)}
          </button>
        </div>

        <p className="mb-1.5 hidden text-xs text-fg-muted md:@max-[900px]:block">
          เลื่อนตารางไปทางขวาเพื่อดูคอลัมน์อื่น · คอลัมน์ชื่อตรึงไว้ทางซ้าย
        </p>
        <div role="status" aria-live="polite" className="sr-only">
          {sortNotice}
        </div>

        {/* ตาราง (จอ ≥ 768px) */}
        <div className="relative overflow-x-auto rounded-lg border border-border bg-surface shadow-[var(--shadow)] max-md:hidden">
          <table className="w-full border-collapse text-[13px] @max-[1180px]:min-w-[900px] @max-[900px]:min-w-[860px]">
            <thead>
              <tr className="bg-surface-2 text-left text-xs text-fg-muted">
                <SortTh col={columnOf("name")} sort={sort} onSort={(k) => applySort(nextSort(sort, k))} className={cx(STICKY_HEAD, "@max-[900px]:bg-surface-2")} />
                <SortTh col={columnOf("username")} sort={sort} onSort={(k) => applySort(nextSort(sort, k))} />
                <SortTh col={columnOf("position")} sort={sort} onSort={(k) => applySort(nextSort(sort, k))} />
                <SortTh col={columnOf("status")} sort={sort} onSort={(k) => applySort(nextSort(sort, k))} />
                <SortTh col={columnOf("lastLogin")} sort={sort} onSort={(k) => applySort(nextSort(sort, k))} className="@max-[1180px]:hidden" />
                <SortTh col={columnOf("idleDays")} sort={sort} onSort={(k) => applySort(nextSort(sort, k))} />
                <th scope="col" className="px-3.5 py-2.5"><span className="sr-only">จัดการ</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const isMe = u.userId === currentUserId;
                return (
                  <tr
                    key={u.userId}
                    className={cx(
                      "border-t border-border align-middle",
                      !u.isActive && "opacity-60",
                      flashId === u.userId && "bg-accent-soft",
                    )}
                  >
                    <td className={cx("min-w-[150px] px-3.5 py-2.5", STICKY_CELL)}>
                      <span className="font-medium">
                        {nameOf(u)}
                        {isMe ? " (คุณ)" : ""}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[12.5px]">{usernameLabel(u.username)}</td>
                    <td className="px-3.5 py-2.5">
                      <Chip tone={ROLE_TONE[u.role]}>{posLabel(u.positionCode)}</Chip>
                    </td>
                    <td className="px-3.5 py-2.5">{statusChips(u)}</td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-fg-muted @max-[1180px]:hidden">
                      {formatLastLogin(u.lastLogin, now)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <IdleCell user={u} now={now} />
                      {u.lastLogin ? (
                        <div className="mt-px hidden text-xs text-fg-muted @max-[1180px]:block">
                          เข้าล่าสุด {formatLastLogin(u.lastLogin, now)}
                        </div>
                      ) : null}
                    </td>
                    <td className="min-w-[150px] px-3.5 py-2.5 text-right">{renderActions(u, false)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? emptyNote : null}
          <div className="flex flex-wrap gap-2 border-t border-border bg-surface-2 px-3.5 py-2 text-xs text-fg-muted">
            <span>
              แสดง {rows.length} จาก {users.length} บัญชี
            </span>
            <span className="flex-1" />
            <span>ทุกการสร้าง/แก้ไข/ปิดบัญชี บันทึกในประวัติการแก้ไขอัตโนมัติ</span>
          </div>
        </div>

        {/* การ์ดรายคน (มือถือ < 768px) */}
        <div className="md:hidden">
          <div className="grid gap-2.5">
            {rows.map((u) => {
              const isMe = u.userId === currentUserId;
              return (
                <article
                  key={u.userId}
                  className={cx(
                    "rounded-lg border border-border px-3.5 py-3 shadow-[var(--shadow)]",
                    flashId === u.userId ? "bg-accent-soft" : u.isActive ? "bg-surface" : "bg-surface-2",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={cx("text-[14.5px] font-medium", !u.isActive && "text-fg-muted")}>
                        {nameOf(u)}
                        {isMe ? " (คุณ)" : ""}
                      </div>
                      <div className="font-mono text-xs text-fg-muted">{usernameLabel(u.username)}</div>
                    </div>
                    <Chip tone={ROLE_TONE[u.role]}>{posLabel(u.positionCode)}</Chip>
                  </div>
                  <div className="mt-2">{statusChips(u)}</div>
                  <dl className="m-0 mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
                    <div>
                      <dt className="text-xs text-fg-muted">เข้าใช้ล่าสุด</dt>
                      <dd className="m-0 mt-px">{formatLastLogin(u.lastLogin, now)}</dd>
                    </div>
                    <div className="col-span-2 border-t border-dashed border-border pt-2">
                      <dt className="text-xs text-fg-muted">ไม่ได้เข้าใช้มา</dt>
                      <dd className="m-0 mt-px">
                        <IdleCell user={u} now={now} />
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-3">{renderActions(u, true)}</div>
                </article>
              );
            })}
          </div>
          {rows.length === 0 ? <div className="rounded-lg border border-border bg-surface">{emptyNote}</div> : null}
          <p className="mt-2.5 text-xs text-fg-muted">
            แสดง {rows.length} จาก {users.length} บัญชี · ทุกการสร้าง/แก้ไข/ปิดบัญชี บันทึกในประวัติการแก้ไขอัตโนมัติ
          </p>
        </div>
      </div>

      <p className="mt-3.5 rounded-lg border border-border bg-surface-2 px-3.5 py-2.5 text-xs text-fg-muted">
        <b className="text-fg">ผู้ชมทั่วไปไม่ต้องมีบัญชี</b> — ผู้บริหาร/ฝ่ายขาย/คนนอกดูหน้าสรุปตัวเลขได้โดยไม่ต้องเข้าสู่ระบบ ·
        ทีมบริการหน้างานไม่มีบัญชีในเฟส 1 (ส่งสรุปงานให้หัวหน้างานกรอกแทน)
      </p>

      <div className="mt-4 rounded-lg border border-border bg-surface shadow-[var(--shadow)]">
        <h3 className="m-0 border-b border-border px-4 py-3 text-sm font-semibold">แต่ละตำแหน่งทำอะไรได้</h3>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3.5 px-4 py-3.5 text-[12.5px]">
          <PermBlock title="เจ้าของ · OM" tone="info" items={["จัดการผู้ใช้ (สร้างบัญชี · รีเซ็ตรหัส · เปลี่ยนตำแหน่ง · ปิดบัญชี)", "บันทึกเกณฑ์ Tier", "ทุกอย่างที่ PM ทำได้"]} />
          <PermBlock title="PM" tone="info" items={["ตั้งค่าประเภทลูกค้า / ทีม · ดูเกณฑ์ Tier และผลกระทบ (บันทึกเกณฑ์ไม่ได้)", "ปิดเดือน และแก้เดือนที่ปิดแล้ว", "ลงข้อมูล Port ต่างจังหวัด", "ดูประวัติการแก้ไข · Dashboard Sync", "จัดการผู้ใช้ไม่ได้"]} />
          <PermBlock title="แอดมิน (Admin)" tone="ok" items={["ดูทุกเขต", "เพิ่ม/แก้ลูกค้า สัญญา สถานี และแนบไฟล์สัญญา", "ลบได้เฉพาะรายการที่ยังไม่มีผลบริการ", "ไม่แก้ผลบริการ · ไม่ปิดเดือน"]} />
          <PermBlock title="หัวหน้างาน (Supervisor)" tone="pend" items={["ดูทุกเขต", "กรอก/แก้/ลบผลบริการประจำเดือน (รวมกล่อง AG)", "ปิดเดือน และแก้เดือนที่ปิดแล้ว (ส่วนกลาง)", "ไม่เพิ่ม/แก้ลูกค้าและสัญญา"]} />
        </div>
        <p className="m-0 px-4 pb-3.5 text-xs text-fg-muted">
          ต้องการตำแหน่งใหม่ (เช่น ผู้ช่วย PM) เพิ่มได้ภายหลังโดยไม่ต้องแก้ระบบ — เลือกสิทธิ์ให้เท่ากับตำแหน่งที่มีอยู่
        </p>
      </div>

      {/* ---------------- dialogs ---------------- */}
      {dialog?.kind === "create" ? (
        <Modal title="สร้างบัญชีใหม่" onClose={closeDialog}>
          <UserForm
            mode="create"
            positions={selectable}
            existingUsernames={users.map((u) => u.username)}
            error={error}
            pending={pending}
            onCancel={closeDialog}
            onSubmit={(d) => runCreate({ username: d.username, displayName: d.displayName, positionCode: d.positionCode })}
            allUsers={users}
            allPositions={positions}
          />
        </Modal>
      ) : null}

      {dialog?.kind === "edit" ? (
        <Modal title={`แก้ไขบัญชี · ${usernameLabel(dialog.user.username)}`} onClose={closeDialog}>
          <UserForm
            mode="edit"
            user={dialog.user}
            isMe={dialog.user.userId === currentUserId}
            positions={selectable}
            existingUsernames={[]}
            error={error}
            pending={pending}
            onCancel={closeDialog}
            allUsers={users}
            allPositions={positions}
            onSubmit={(d) => {
              const u = dialog.user;
              if (d.positionCode === (u.positionCode ?? "")) {
                runUpdate(u, d.displayName, d.positionCode, "");
              } else {
                // เปลี่ยนตำแหน่ง = เปลี่ยนสิทธิ์ → ขั้นยืนยัน
                setError("");
                setDialog({ kind: "confirmEdit", user: u, displayName: d.displayName, positionCode: d.positionCode });
              }
            }}
          />
        </Modal>
      ) : null}

      {dialog?.kind === "confirmEdit" ? (
        <ConfirmPositionChange
          dialog={dialog}
          fromLabel={posFull(dialog.user.positionCode)}
          toLabel={posFull(dialog.positionCode)}
          error={error}
          pending={pending}
          onBack={() => {
            setError("");
            setDialog({ kind: "edit", user: dialog.user });
          }}
          onClose={closeDialog}
          onConfirm={(confirm) => runUpdate(dialog.user, dialog.displayName, dialog.positionCode, confirm)}
        />
      ) : null}

      {dialog?.kind === "reset" ? (
        <Modal title="รีเซ็ตรหัสผ่าน" onClose={closeDialog}>
          <p className="m-0 mb-2 text-[13px]">
            รีเซ็ตรหัสผ่านของ {nameOf(dialog.user)} ({usernameLabel(dialog.user.username)})?
          </p>
          <ul className="my-2 list-disc pl-5 text-[13px] text-fg-muted">
            <li>ระบบสุ่มรหัสชั่วคราวใหม่ — รหัสเดิมใช้ไม่ได้ทันที</li>
            <li>ผู้ใช้ต้องเปลี่ยนรหัสตอนเข้าครั้งต่อไป</li>
          </ul>
          {!dialog.user.isActive ? (
            <Alert variant="warn">บัญชีนี้ปิดอยู่ — รีเซ็ตแล้วยังล็อกอินไม่ได้จนกว่าจะเปิดบัญชี</Alert>
          ) : null}
          <DialogError message={error} />
          <DialogFooter>
            <Button className={MOBILE_BTN} onClick={closeDialog}>ยกเลิก</Button>
            <Button className={MOBILE_BTN} variant="primary" loading={pending} onClick={() => runReset(dialog.user)}>
              รีเซ็ตรหัส
            </Button>
          </DialogFooter>
        </Modal>
      ) : null}

      {dialog?.kind === "toggle" ? (
        <ToggleDialog
          user={dialog.user}
          isMe={dialog.user.userId === currentUserId}
          lastHost={dialog.user.role === "host" && activeHostCount(users, dialog.user.userId) === 0}
          error={error}
          pending={pending}
          onClose={closeDialog}
          onConfirm={() => runToggle(dialog.user)}
        />
      ) : null}

      {dialog?.kind === "password" ? <PasswordDialog view={dialog.view} onClose={closeDialog} onToast={setToast} /> : null}

      <Toast message={toast} onClose={() => setToast("")} durationMs={4500} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// ชิ้นส่วนย่อย
// ---------------------------------------------------------------------------

/** tooltip ของป้าย "รอแจ้งผู้ใช้": จำนวนที่ยังไม่อ่าน + วันที่เก่าสุด */
function noticeTitle(u: UserRow): string {
  const n = u.unreadCount ?? 0;
  const since = u.oldestUnreadAt ? ` ตั้งแต่ ${formatLastLogin(u.oldestUnreadAt)}` : "";
  return `ยังไม่อ่านแจ้งเตือนเปลี่ยนตำแหน่ง ${n} รายการ${since}`;
}

function RowButton({
  children,
  onClick,
  disabled,
  danger,
  big,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** การ์ดมือถือ: ปุ่มสูง ≥ 44px กดง่ายด้วยนิ้ว */
  big?: boolean;
}) {
  return (
    <Button
      size="sm"
      variant={danger ? "danger" : "secondary"}
      disabled={disabled}
      onClick={onClick}
      className={big ? "min-h-11 flex-1 px-3 text-[13px]" : undefined}
    >
      {children}
    </Button>
  );
}

/** ข้อความทิศการเรียงของคอลัมน์ ("ก → ฮ" ฯลฯ) */
function dirLabel(col: SortColumn, dir: SortState["dir"]): string {
  return dir === "asc" ? col.ascLabel : col.descLabel;
}

/** คอลัมน์แรก: ตรึงซ้ายเมื่อกรอบเนื้อหาแคบกว่า 900px (ตารางเลื่อนข้าง) */
const STICKY_HEAD = "@max-[900px]:sticky @max-[900px]:left-0 @max-[900px]:z-[3] @max-[900px]:shadow-[1px_0_0_var(--border)]";
const STICKY_CELL =
  "@max-[900px]:sticky @max-[900px]:left-0 @max-[900px]:z-[2] @max-[900px]:bg-surface @max-[900px]:shadow-[1px_0_0_var(--border)]";

/** หัวคอลัมน์ที่กดเรียงได้ — ปุ่มใน <th aria-sort> (คีย์บอร์ดกด Enter/Space ได้) */
function SortTh({
  col,
  sort,
  onSort,
  className,
}: {
  col: SortColumn;
  sort: SortState;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === col.key;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={cx("px-3.5 py-1.5 font-medium", active && "text-fg", className)}
    >
      <button
        type="button"
        onClick={() => onSort(col.key)}
        className="-mx-1.5 -my-1 inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-transparent px-1.5 py-1 text-xs font-semibold text-inherit hover:bg-surface-3 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
      >
        {col.label}
        <span aria-hidden="true" className="inline-flex flex-col gap-px text-[10px] leading-none">
          <i className={cx("not-italic", active && sort.dir === "asc" ? "text-accent-strong" : "opacity-35")}>▲</i>
          <i className={cx("not-italic", active && sort.dir === "desc" ? "text-accent-strong" : "opacity-35")}>▼</i>
        </span>
      </button>
    </th>
  );
}

/**
 * "ไม่ได้เข้าใช้มา (วัน)" — ตัวเลข + ป้ายเตือน (มีข้อความเสมอ ไม่ใช้สีอย่างเดียว)
 * บัญชีปิดใช้งาน = ตัวเลขสีจาง ไม่เตือน · ยังไม่เคยเข้า = ป้ายกลาง
 */
function IdleCell({ user, now }: { user: UserRow; now: Date }) {
  const days = idleDays(user.lastLogin, now);
  if (days === null) return <Chip tone="na">ยังไม่เคยเข้า</Chip>;
  const level = idleLevel(user, now);
  const numTone = !user.isActive ? "text-fg-muted" : level === "bad" ? "text-danger" : level === "warn" ? "text-warn" : "";
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span>
        <b className={cx("text-sm font-bold", numTone)}>{days === 0 ? "วันนี้" : days}</b>
        {days === 0 ? "" : " วัน"}
      </span>
      {level === "bad" ? (
        <Chip tone="miss">
          <WarnIcon /> เกิน {IDLE_BAD_DAYS} วัน
        </Chip>
      ) : null}
      {level === "warn" ? (
        <Chip tone="pend">
          <WarnIcon /> เกิน {IDLE_WARN_DAYS} วัน
        </Chip>
      ) : null}
    </span>
  );
}

function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18h.01" />
    </svg>
  );
}

function PermBlock({ title, tone, items }: { title: string; tone: ChipTone; items: string[] }) {
  return (
    <div>
      <Chip tone={tone}>{title}</Chip>
      <ul className="mb-0 mt-1.5 list-disc pl-[18px] leading-[1.7] text-fg-muted">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

function DialogError({ message }: { message: string }) {
  return message ? (
    <div className="mt-3">
      <Alert variant="danger">{message}</Alert>
    </div>
  ) : null;
}

function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-3">{children}</div>;
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

type FormDraft = { username: string; displayName: string; positionCode: string };

function UserForm({
  mode,
  user,
  isMe,
  positions,
  allPositions,
  allUsers,
  existingUsernames,
  error,
  pending,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit";
  user?: UserRow;
  isMe?: boolean;
  positions: PositionOption[];
  allPositions: PositionOption[];
  allUsers: UserRow[];
  existingUsernames: string[];
  error: string;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (d: FormDraft) => void;
}) {
  const initial: FormDraft = {
    username: user?.username ?? "",
    displayName: user?.displayName ?? "",
    positionCode: user?.positionCode ?? "",
  };
  const [draft, setDraft] = useState<FormDraft>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const dirty =
    draft.username !== initial.username ||
    draft.displayName !== initial.displayName ||
    draft.positionCode !== initial.positionCode;
  useUnsavedWork(dirty);

  const submit = () => {
    const found =
      mode === "create"
        ? validateCreate(draft, allPositions, existingUsernames)
        : validateEdit({ displayName: draft.displayName, positionCode: draft.positionCode, confirm: CONFIRM_PHRASE }, user!, allPositions, allUsers);
    // แก้ไข: ขั้นคำยืนยันอยู่ dialog ถัดไป จึงส่งคำยืนยันสมมติเข้าตรวจเฉพาะช่องอื่น
    setErrors(found);
    if (Object.keys(found).length === 0) onSubmit(draft);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-3"
    >
      {isMe ? (
        <Alert variant="warn">นี่คือบัญชีของคุณ — ถ้าลดสิทธิ์ตัวเอง คุณจะเข้าหน้านี้ไม่ได้อีก</Alert>
      ) : null}
      <Field
        label="รหัสพนักงาน (ใช้เข้าสู่ระบบ)"
        required={mode === "create"}
        error={errors.username}
        hint={
          mode === "edit"
            ? "แก้รหัสพนักงานไม่ได้ (ใช้เข้าสู่ระบบ + อ้างอิงในประวัติการแก้ไข)"
            : "ตัวอย่าง ag-01234 · ห้ามซ้ำ · สร้างแล้วเปลี่ยนไม่ได้"
        }
      >
        {(c) => (
          <input
            {...c}
            className={cx(c.className, MOBILE_INPUT)}
            type="text"
            maxLength={20}
            autoComplete="off"
            autoCapitalize="none"
            placeholder="เช่น ag-01234"
            readOnly={mode === "edit"}
            value={mode === "edit" ? usernameLabel(draft.username) : draft.username}
            onChange={(e) => setDraft((d) => ({ ...d, username: e.target.value }))}
          />
        )}
      </Field>
      <Field label="ชื่อ - นามสกุล (เจ้าของรหัสพนักงาน)" required error={errors.displayName}>
        {(c) => (
          <input
            {...c}
            className={cx(c.className, MOBILE_INPUT)}
            type="text"
            maxLength={100}
            autoComplete="off"
            placeholder="เช่น นภา แสงทอง"
            value={draft.displayName}
            onChange={(e) => setDraft((d) => ({ ...d, displayName: e.target.value }))}
          />
        )}
      </Field>
      <Field
        label="ตำแหน่ง"
        required
        error={errors.positionCode}
        hint="PM · OM ดูแลระบบได้เต็ม · ผู้ชมทั่วไปไม่ต้องมีบัญชี"
      >
        {(c) => (
          <select
            {...c}
            className={cx(c.className, MOBILE_INPUT)}
            value={draft.positionCode}
            onChange={(e) => setDraft((d) => ({ ...d, positionCode: e.target.value }))}
          >
            <option value="">— เลือกตำแหน่ง —</option>
            {positions.map((p) => (
              <option key={p.code} value={p.code}>
                {p.nameTh}
              </option>
            ))}
          </select>
        )}
      </Field>
      {mode === "create" ? (
        <Alert variant="ok">ระบบจะสุ่มรหัสผ่านชั่วคราวให้หลังกดสร้าง · ผู้ใช้ต้องเปลี่ยนรหัสตอนเข้าครั้งแรก</Alert>
      ) : null}
      <DialogError message={error} />
      <DialogFooter>
        <Button className={MOBILE_BTN} onClick={onCancel}>ยกเลิก</Button>
        <Button className={MOBILE_BTN} variant="primary" type="submit" loading={pending}>
          {mode === "create" ? "สร้างบัญชี" : "บันทึก"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function ConfirmPositionChange({
  dialog,
  fromLabel,
  toLabel,
  error,
  pending,
  onBack,
  onClose,
  onConfirm,
}: {
  dialog: { user: UserRow };
  fromLabel: string;
  toLabel: string;
  error: string;
  pending: boolean;
  onBack: () => void;
  onClose: () => void;
  onConfirm: (confirm: string) => void;
}) {
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  useUnsavedWork(confirm !== "");
  const u = dialog.user;
  return (
    <Modal title="ยืนยันเปลี่ยนตำแหน่ง" onClose={onClose}>
      <p className="m-0 mb-1 text-[13px]">
        เปลี่ยนตำแหน่งของ {nameOf(u)} ({usernameLabel(u.username)})
      </p>
      <p className="m-0 mb-3 text-[13px] font-medium">
        {fromLabel} &nbsp;→&nbsp; {toLabel}
      </p>
      <Alert variant="warn">
        สิทธิ์ใช้งานของเขาจะเปลี่ยนทันที · ระบบบันทึกแจ้งเตือนไว้ให้เขาแล้ว แต่ยังไม่มีหน้าจอแสดงให้ผู้ใช้เห็น กรุณาแจ้งเขาด้วยตัวเอง · ระบบจดไว้ในประวัติการแก้ไข
        (ใครแก้ เมื่อไหร่ จากอะไรเป็นอะไร พร้อมตำแหน่งของผู้แก้ ณ ตอนนั้น)
      </Alert>
      <div className="mt-3">
        <Field label={`ยืนยันการแก้ไข — พิมพ์คำว่า "${CONFIRM_PHRASE}" เพื่อเปลี่ยนตำแหน่ง`} error={err}>
          {(c) => (
            <input
              {...c}
              className={cx(c.className, MOBILE_INPUT)}
              type="text"
              autoComplete="off"
              placeholder={CONFIRM_PHRASE}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          )}
        </Field>
      </div>
      <DialogError message={error} />
      <DialogFooter>
        <Button className={MOBILE_BTN} onClick={onBack}>กลับไปแก้</Button>
        <Button
          className={MOBILE_BTN}
          variant="primary"
          loading={pending}
          onClick={() => {
            if (confirm.trim() !== CONFIRM_PHRASE) {
              setErr(`พิมพ์คำว่า "${CONFIRM_PHRASE}" ให้ตรงก่อนจึงจะเปลี่ยนได้`);
              return;
            }
            setErr("");
            onConfirm(confirm);
          }}
        >
          ยืนยันเปลี่ยน
        </Button>
      </DialogFooter>
    </Modal>
  );
}

function ToggleDialog({
  user,
  isMe,
  lastHost,
  error,
  pending,
  onClose,
  onConfirm,
}: {
  user: UserRow;
  isMe: boolean;
  lastHost: boolean;
  error: string;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const label = `${nameOf(user)} (${usernameLabel(user.username)})`;
  if (user.isActive && (isMe || lastHost)) {
    return (
      <Modal title="ปิดบัญชีไม่ได้" onClose={onClose}>
        <Alert variant="danger">
          {isMe
            ? "ปิดบัญชีตัวเองไม่ได้ — ให้ผู้ดูแลระบบคนอื่นเป็นคนปิดให้"
            : "ปิดบัญชีไม่ได้ — ต้องมีผู้ดูแลระบบ (PM / OM / เจ้าของ) ที่ใช้งานอยู่อย่างน้อย 1 คน (สร้างคนใหม่ก่อน)"}
        </Alert>
        <DialogFooter>
          <Button className={MOBILE_BTN} variant="primary" onClick={onClose}>เข้าใจแล้ว</Button>
        </DialogFooter>
      </Modal>
    );
  }
  return (
    <Modal title={user.isActive ? "ปิดบัญชี" : "เปิดบัญชี"} onClose={onClose}>
      {user.isActive ? (
        <>
          <p className="m-0 mb-2 text-[13px]">ปิดบัญชีของ {label}?</p>
          <ul className="my-2 list-disc pl-5 text-[13px] text-fg-muted">
            <li>ล็อกอินไม่ได้ทันที (session ที่เปิดอยู่ถูกตัดออก)</li>
            <li>ข้อมูลที่เคยกรอกและประวัติการแก้ไขยังอยู่ครบ — ไม่ลบ</li>
            <li>เปิดบัญชีคืนได้ทุกเมื่อ</li>
          </ul>
        </>
      ) : (
        <>
          <p className="m-0 mb-2 text-[13px]">เปิดบัญชีของ {label} กลับมาใช้งาน?</p>
          <Alert variant="warn">ถ้าไม่ได้เข้าใช้นานหรือจำรหัสไม่ได้ แนะนำให้กด &ldquo;รีเซ็ตรหัส&rdquo; หลังเปิดบัญชี</Alert>
        </>
      )}
      <DialogError message={error} />
      <DialogFooter>
        <Button className={MOBILE_BTN} onClick={onClose}>ยกเลิก</Button>
        <Button
          className={MOBILE_BTN}
          variant={user.isActive ? "danger" : "primary"}
          loading={pending}
          onClick={onConfirm}
        >
          {user.isActive ? "ปิดบัญชี" : "เปิดบัญชี"}
        </Button>
      </DialogFooter>
    </Modal>
  );
}

function PasswordDialog({
  view,
  onClose,
  onToast,
}: {
  view: PasswordView;
  onClose: () => void;
  onToast: (m: string) => void;
}) {
  const copy = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(view.password).then(
        () => onToast("คัดลอกรหัสแล้ว"),
        () => onToast("คัดลอกไม่ได้ — เลือกข้อความแล้วคัดลอกเอง"),
      );
    } else {
      onToast("คัดลอกไม่ได้ — เลือกข้อความแล้วคัดลอกเอง");
    }
  };
  return (
    <Modal title={view.title} onClose={onClose}>
      <dl className="m-0 mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-fg-muted">ชื่อ-นามสกุล</dt>
        <dd className="m-0">{view.name}</dd>
        <dt className="text-fg-muted">รหัสพนักงาน</dt>
        <dd className="m-0">{usernameLabel(view.username)}</dd>
        <dt className="text-fg-muted">ตำแหน่ง</dt>
        <dd className="m-0">{view.positionLabel}</dd>
      </dl>
      <div className="mb-1 text-[13px]">รหัสผ่านชั่วคราว</div>
      <div className="mb-3 flex items-center gap-2.5 rounded-lg border border-dashed border-border-strong bg-surface-2 px-3.5 py-3">
        <code className="flex-1 break-all font-mono text-xl font-semibold tracking-[0.06em]">{view.password}</code>
        <Button size="sm" className={MOBILE_BTN} onClick={copy}>คัดลอก</Button>
      </div>
      <Alert variant="warn">
        รหัสนี้แสดงครั้งเดียว ปิดหน้าต่างแล้วดูไม่ได้อีก (ถ้าหายให้กด &ldquo;รีเซ็ตรหัส&rdquo;) — {view.lead}
      </Alert>
      <DialogFooter>
        <Button className={MOBILE_BTN} variant="primary" onClick={onClose}>เสร็จสิ้น</Button>
      </DialogFooter>
    </Modal>
  );
}
