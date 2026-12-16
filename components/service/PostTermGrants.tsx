"use client";

/**
 * PostTermGrants — ส่วน "สิทธิ์บริการหลังหมดสัญญา" บนการ์ดผลค้นหา (M71 · /service และ /bait)
 *
 * Logic summary:
 *   * ป้าย "เหลือ N ครั้ง (หมด dd/mm/yyyy)" จากแถวที่ `pickGrantRow` เลือก (usable เก่าสุด = แถวที่ระบบจะใช้ก่อน)
 *   * ปุ่ม "ให้สิทธิ์บริการหลังหมดสัญญา" เฉพาะ `canGrantPostTerm` (host/หัวหน้างาน · การ์ดจบสัญญาแล้ว · ไม่ปิด/ยกเลิก/ต่ออายุ)
 *     → กล่อง: จำนวนครั้ง 1–60 · เหตุผล (บังคับ) · วันหมดสิทธิ์ (ไม่บังคับ) · หมายเหตุ → RPC grant_post_term_service
 *   * รายการสิทธิ์ทั้งหมด (กางดู) + ปุ่ม "ยกเลิกสิทธิ์" (เหตุผลบังคับ → revoke_post_term_grant · ครั้งที่ใช้ไปแล้วคงไว้)
 *   * สำเร็จ → `onChanged(ข้อความ)` ให้หน้าค้นใหม่ (ป้าย/ปุ่มอัปเดตจากฐานข้อมูล) · ล้มเหลว → ข้อความไทยในกล่อง ไม่ปิดกล่อง
 *   * ฐานข้อมูลบังคับสิทธิ์จริงเสมอ — ที่นี่แค่ซ่อนปุ่มที่กดแล้วไม่ผ่านแน่ๆ · admin / viewer ไม่เห็นปุ่ม
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useId, useState } from "react";

import { Button, Chip } from "@/components/ui";
import { DateInput } from "@/components/ui/DateInput";
import { Dialog } from "@/components/todo/Dialog";
import { formatDmy } from "@/lib/dates/dmy";
import type { UserRole } from "@/lib/db/types";

import {
  GRANT_NOTE_MAX,
  GRANT_REASON_MAX,
  GRANT_VISITS_MAX,
  GRANT_VISITS_MIN,
  canGrantPostTerm,
  canRevokeGrant,
  grantBadgeText,
  grantStatusText,
  isGrantUsable,
  pickGrantRow,
  validateGrantInput,
  validateRevokeReason,
  type PostTermBalanceRow,
} from "./postTerm";
import { grantPostTermService, revokePostTermGrant } from "./rpc";
import type { ZoneSearchHit } from "./searchHits";

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface px-2.5 py-2 text-[13px] text-fg max-md:text-base";
const LABEL_CLASS = "mb-1 block text-xs font-semibold text-fg-muted";

export interface PostTermControls {
  role: UserRole;
  supabase: SupabaseClient;
  /** 'YYYY-MM-DD' วันนี้เวลาไทย */
  today: string;
  /** ให้/ยกเลิกสำเร็จ → หน้าแสดงข้อความ + ค้นใหม่ */
  onChanged: (message: string) => void;
}

export function PostTermGrants({ hit, controls }: { hit: ZoneSearchHit; controls: PostTermControls }) {
  const [granting, setGranting] = useState(false);
  const [revoking, setRevoking] = useState<PostTermBalanceRow | null>(null);
  const [showList, setShowList] = useState(false);

  const rows = hit.postTermGrants;
  const canGrant = canGrantPostTerm(controls.role, {
    stateCode: hit.state.code,
    status: hit.status,
    cancelled: hit.cancelled,
    renewed: hit.renewed,
  });
  // อ่านสิทธิ์ไม่ได้ (rows = null) → ไม่แสดงอะไร (ไม่เดาว่ามี/ไม่มี) · ไม่มีสิทธิ์และให้ไม่ได้ → ไม่แสดง
  if (rows === null || (rows.length === 0 && !canGrant)) return null;

  const picked = pickGrantRow(rows);
  const usable = isGrantUsable(picked);

  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border bg-surface-2 px-2 py-1.5" data-testid="post-term-grants">
      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <span className="font-semibold text-fg-muted">บริการหลังหมดสัญญา</span>
        {picked ? (
          <Chip tone={usable ? "ok" : "na"}>{usable ? grantBadgeText(picked) : grantStatusText(picked, controls.today)}</Chip>
        ) : (
          <span className="text-fg-muted">ยังไม่มีสิทธิ์</span>
        )}
        {rows.length > 0 ? (
          <button
            type="button"
            aria-expanded={showList}
            onClick={() => setShowList((v) => !v)}
            className="ml-auto min-h-11 cursor-pointer px-1 text-[12px] text-accent-strong underline md:min-h-8"
          >
            {showList ? "ซ่อนรายการสิทธิ์" : `ดูสิทธิ์ทั้งหมด (${rows.length})`}
          </button>
        ) : null}
      </div>

      {showList ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="รายการสิทธิ์บริการหลังหมดสัญญา">
          {rows.map((r) => (
            <li key={r.grant_id} className="flex flex-wrap items-center gap-1.5 rounded border border-border bg-surface px-2 py-1 text-[12px]">
              <span className="min-w-0 flex-1">
                <b className="num">
                  ให้ {r.visits_granted} ครั้ง · ใช้ {r.used}
                </b>{" "}
                <span className="text-fg-muted">
                  · ให้เมื่อ {formatDmy(r.granted_at)} · {grantStatusText(r, controls.today)}
                </span>
                <span className="block truncate text-fg-muted" data-clarity-mask="True" title={r.reason}>
                  เหตุผล: {r.reason}
                </span>
              </span>
              {canRevokeGrant(controls.role, r) ? (
                <Button size="sm" variant="secondary" className="min-h-11 text-[12px] md:min-h-8" onClick={() => setRevoking(r)}>
                  ยกเลิกสิทธิ์
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canGrant ? (
        <div>
          <Button size="sm" variant="secondary" className="min-h-11 text-[12.5px]" onClick={() => setGranting(true)}>
            ให้สิทธิ์บริการหลังหมดสัญญา
          </Button>
        </div>
      ) : null}

      {granting ? (
        <GrantDialog
          hit={hit}
          controls={controls}
          onClose={() => setGranting(false)}
          onDone={(msg) => {
            setGranting(false);
            controls.onChanged(msg);
          }}
        />
      ) : null}
      {revoking ? (
        <RevokeDialog
          hit={hit}
          row={revoking}
          controls={controls}
          onClose={() => setRevoking(null)}
          onDone={(msg) => {
            setRevoking(null);
            controls.onChanged(msg);
          }}
        />
      ) : null}
    </div>
  );
}

function GrantDialog({
  hit,
  controls,
  onClose,
  onDone,
}: {
  hit: ZoneSearchHit;
  controls: PostTermControls;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const id = useId();
  const [visitsText, setVisitsText] = useState("");
  const [reason, setReason] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const v = validateGrantInput(hit.contractId, { visitsText, reason, validUntil, note }, controls.today);
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors([]);
    setBusy(true);
    const r = await grantPostTermService(controls.supabase, v.args);
    setBusy(false);
    if (!r.ok) {
      setErrors([r.error.message]);
      return;
    }
    onDone(`ให้สิทธิ์บริการหลังหมดสัญญา ${v.args.p_visits} ครั้ง สัญญา ${hit.contractNo} แล้ว (ลงประวัติการแก้ไข)`);
  }

  return (
    <Dialog titleId={`${id}-t`} onClose={onClose} busy={busy}>
      <div className="px-4 py-3">
        <h2 id={`${id}-t`} className="m-0 text-base font-semibold">
          ให้สิทธิ์บริการหลังหมดสัญญา
        </h2>
        <p className="m-0 mt-1 text-xs text-fg-muted" data-clarity-mask="True">
          {hit.customerName} · สัญญา {hit.contractNo} · ทีมบริการเข้าบริการเพิ่มได้ตามจำนวนครั้งที่ให้ ไม่นับ Dashboard / F / ตกบริการ
        </p>

        <div className="mt-3">
          <label htmlFor={`${id}-n`} className={LABEL_CLASS}>
            จำนวนครั้ง (บังคับ · {GRANT_VISITS_MIN}–{GRANT_VISITS_MAX})
          </label>
          <input
            id={`${id}-n`}
            type="number"
            inputMode="numeric"
            min={GRANT_VISITS_MIN}
            max={GRANT_VISITS_MAX}
            step={1}
            value={visitsText}
            disabled={busy}
            onChange={(e) => setVisitsText(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div className="mt-3">
          <label htmlFor={`${id}-r`} className={LABEL_CLASS}>
            เหตุผล (บังคับ)
          </label>
          <textarea
            id={`${id}-r`}
            value={reason}
            maxLength={GRANT_REASON_MAX}
            rows={3}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
            placeholder="เช่น ชดเชยบริการที่ขาดไปตามที่ตกลงกับลูกค้า"
            className={INPUT_CLASS}
          />
        </div>
        <div className="mt-3">
          <label htmlFor={`${id}-d`} className={LABEL_CLASS}>
            วันหมดสิทธิ์ (ไม่บังคับ · เว้นว่าง = ไม่หมดอายุ)
          </label>
          <DateInput id={`${id}-d`} value={validUntil} min={controls.today} disabled={busy} onChange={setValidUntil} />
        </div>
        <div className="mt-3">
          <label htmlFor={`${id}-o`} className={LABEL_CLASS}>
            หมายเหตุ (ไม่บังคับ)
          </label>
          <textarea
            id={`${id}-o`}
            value={note}
            maxLength={GRANT_NOTE_MAX}
            rows={2}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        {errors.length > 0 ? (
          <ul role="alert" className="m-0 mt-3 list-disc pl-5 text-[13px] text-danger">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
        <Button className="max-md:min-h-11" disabled={busy} onClick={onClose}>
          ยกเลิก
        </Button>
        <Button variant="primary" className="max-md:min-h-11" loading={busy} onClick={submit}>
          ให้สิทธิ์
        </Button>
      </div>
    </Dialog>
  );
}

function RevokeDialog({
  hit,
  row,
  controls,
  onClose,
  onDone,
}: {
  hit: ZoneSearchHit;
  row: PostTermBalanceRow;
  controls: PostTermControls;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const bad = validateRevokeReason(reason);
    if (bad) {
      setError(bad);
      return;
    }
    setError(null);
    setBusy(true);
    const r = await revokePostTermGrant(controls.supabase, row.grant_id, reason);
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    onDone(`ยกเลิกสิทธิ์บริการหลังหมดสัญญาของสัญญา ${hit.contractNo} แล้ว (ครั้งที่ใช้ไปแล้วยังอยู่)`);
  }

  return (
    <Dialog titleId={`${id}-t`} onClose={onClose} busy={busy}>
      <div className="px-4 py-3">
        <h2 id={`${id}-t`} className="m-0 text-base font-semibold">
          ยกเลิกสิทธิ์บริการหลังหมดสัญญา
        </h2>
        <p className="m-0 mt-1 text-xs text-fg-muted">
          สัญญา {hit.contractNo} · สิทธิ์ {row.visits_granted} ครั้ง (ใช้ไปแล้ว {row.used}) · การเข้าที่บันทึกไปแล้วยังอยู่ ·
          ครั้งที่เหลือใช้ไม่ได้อีก
        </p>
        <div className="mt-3">
          <label htmlFor={`${id}-r`} className={LABEL_CLASS}>
            เหตุผลที่ยกเลิก (บังคับ)
          </label>
          <textarea
            id={`${id}-r`}
            value={reason}
            maxLength={GRANT_REASON_MAX}
            rows={3}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        {error ? (
          <p role="alert" className="m-0 mt-3 text-[13px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
        <Button className="max-md:min-h-11" disabled={busy} onClick={onClose}>
          ไม่ยกเลิก
        </Button>
        <Button variant="danger" className="max-md:min-h-11" loading={busy} onClick={submit}>
          ยืนยัน ยกเลิกสิทธิ์
        </Button>
      </div>
    </Dialog>
  );
}
