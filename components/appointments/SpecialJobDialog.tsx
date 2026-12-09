"use client";

/**
 * SpecialJobDialog — "+ งานพิเศษ" (Complain / ติดตามผล / New / Renew)
 *
 * Logic summary:
 *   * M4: งานพิเศษต้องผูกกับลูกค้าที่ "มีสัญญาอยู่แล้ว" — เลือกสัญญาด้วยการค้นเลขที่สัญญา/ชื่อลูกค้า (หน่วง 300 มิลลิวินาที ค้นทุกเขต)
 *     ไม่มีฟอร์มกรอกลูกค้าใหม่ (งาน New ที่ยังไม่มีสัญญา → เปิดงานเข้าทะเบียนก่อนที่เมนู "เปิดงานเข้าทะเบียนบริการ")
 *   * บันทึก = INSERT ตรงลง `appointments` (contract_id · kind · service_month = เดือนที่กำลังดู · note) — ไม่ส่ง Planner
 *     (ฐานข้อมูลตั้งเป็นผู้สร้างให้เองถ้าเป็นแอดมิน) · สำเร็จแล้วแม่โหลดรายการเดือนใหม่
 *   * คำค้นไม่ถูกใส่ใน URL (อาจเป็นชื่อลูกค้า)
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";

import { Modal } from "@/components/customers-new/Modal";
import { ilikePattern } from "@/components/service/zoneSearch";
import { Alert, Button, cx } from "@/components/ui";
import { monthLabel } from "@/lib/service/months";

import { insertSpecial, searchContractsForSpecial, type ContractHit } from "./data";
import { KIND_LABEL, SPECIAL_KINDS, appointmentErrorMessage } from "./rules";
import type { AppointmentKind } from "./types";

type SpecialKind = Exclude<AppointmentKind, "routine">;

export function SpecialJobDialog({
  supabase,
  month,
  onCreated,
  onClose,
}: {
  supabase: SupabaseClient;
  month: string;
  /** สร้างสำเร็จ — แม่โหลดรายการใหม่ + แจ้งผล */
  onCreated: (message: string) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<SpecialKind>("complain");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ContractHit[]>([]);
  const [more, setMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [picked, setPicked] = useState<ContractHit | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    if (ilikePattern(query) === null) {
      setHits([]);
      setMore(false);
      setSearching(false);
      setSearchError("");
      return;
    }
    const mine = ++seq.current;
    setSearching(true);
    const timer = setTimeout(() => {
      void searchContractsForSpecial(supabase, query).then((res) => {
        if (mine !== seq.current) return;
        setSearching(false);
        if (!res.ok) {
          setSearchError(appointmentErrorMessage(res.error));
          setHits([]);
          return;
        }
        setSearchError("");
        setHits(res.hits);
        setMore(res.more);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [supabase, query]);

  async function save() {
    if (!picked) {
      setError("เลือกสัญญาของลูกค้าก่อน");
      return;
    }
    setSaving(true);
    setError("");
    const res = await insertSpecial(supabase, { contractId: picked.contractId, kind, month, note });
    setSaving(false);
    if (!res.ok) {
      setError(appointmentErrorMessage(res.error));
      return;
    }
    onCreated(`เพิ่มงาน ${KIND_LABEL[kind]} ของ ${picked.contractNo} แล้ว — อยู่ในรายการโทรของ ${monthLabel(month)}`);
  }

  return (
    <Modal title="+ งานพิเศษ" subtitle={`งานนอกรายการประจำเดือน · เข้ารายการโทรของ ${monthLabel(month)} เป็น "รอนัด"`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <section aria-labelledby="sp-kind">
          <h3 id="sp-kind" className="m-0 mb-1.5 text-[13px] font-semibold">
            ประเภทงาน
          </h3>
          <div role="radiogroup" aria-labelledby="sp-kind" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {SPECIAL_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cx(
                  "min-h-11 cursor-pointer rounded-lg border px-2 py-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  kind === k ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-border-strong bg-surface text-fg hover:bg-surface-2",
                )}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="sp-contract" data-clarity-mask="True">
          <h3 id="sp-contract" className="m-0 mb-1.5 text-[13px] font-semibold">
            ลูกค้า / สัญญา
          </h3>
          {picked ? (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <div className="font-semibold break-words">{picked.customerName}</div>
                <div className="text-[12px] text-fg-muted">
                  <span className="num">{picked.contractNo}</span>
                  {picked.branchName ? ` · ${picked.branchName}` : ""}
                </div>
              </div>
              <Button size="sm" className="min-h-11" onClick={() => setPicked(null)}>
                เปลี่ยน
              </Button>
            </div>
          ) : (
            <>
              <label htmlFor="sp-search" className="text-[11px] text-fg-muted">
                ค้นหาด้วยเลขที่สัญญา หรือชื่อลูกค้า (ค้นทุกเขต · พิมพ์อย่างน้อย 2 ตัว)
              </label>
              <input
                id="sp-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
                placeholder="เช่น CT26-… หรือชื่อลูกค้า"
                className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              />
              <div aria-live="polite" className="mt-2">
                {searchError ? <Alert variant="danger">{searchError}</Alert> : null}
                {searching ? <p className="m-0 text-[12.5px] text-fg-muted">กำลังค้นหา…</p> : null}
                {!searching && !searchError && ilikePattern(query) !== null && hits.length === 0 ? (
                  <p className="m-0 text-[12.5px] text-fg-muted">ไม่พบสัญญาที่ตรงกับคำค้น (ต้องเป็นลูกค้าที่มีสัญญาอยู่แล้ว)</p>
                ) : null}
                {hits.length > 0 ? (
                  <ul className="m-0 flex max-h-56 list-none flex-col gap-1 overflow-y-auto p-0">
                    {hits.map((h) => (
                      <li key={h.contractId}>
                        <button
                          type="button"
                          onClick={() => setPicked(h)}
                          className="flex min-h-11 w-full cursor-pointer flex-col items-start rounded-lg border border-border bg-surface px-3 py-1.5 text-left text-[13px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          <span className="font-medium break-words">{h.customerName}</span>
                          <span className="text-[12px] text-fg-muted">
                            <span className="num">{h.contractNo}</span>
                            {h.branchName ? ` · ${h.branchName}` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {more ? <p className="m-0 mt-1 text-[12px] text-fg-muted">ยังมีผลอีก — พิมพ์เพิ่มเพื่อให้แคบลง</p> : null}
              </div>
            </>
          )}
        </section>

        <div className="flex flex-col gap-1">
          <label htmlFor="sp-note" className="text-[11px] text-fg-muted">
            หมายเหตุ (ไม่บังคับ)
          </label>
          <textarea
            id="sp-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={1000}
            className="min-h-[72px] w-full min-w-0 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          />
        </div>

        {error ? <Alert variant="danger">{error}</Alert> : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button className="min-h-11" onClick={onClose} disabled={saving}>
            ยกเลิก
          </Button>
          <Button variant="add" onClick={() => void save()} loading={saving} disabled={!picked}>
            เพิ่มเข้ารายการโทร
          </Button>
        </div>
      </div>
    </Modal>
  );
}
