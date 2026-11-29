/*
  final.js — แท็บ "ผังองค์กร" ของ final.html + ตัวสลับแท็บ
  --------------------------------------------------------------------------
  สรุป logic:
  1. ข้อมูลสายงาน = ORG.state.base (สายที่บันทึกแล้ว) — แท็บ "จัดสายงาน" (manage.js) แก้ที่นี่แล้ว emit('saved') → ผังวาดใหม่
  2. จอ ≥ 768px วาดต้นไม้ A (ซูม/เลื่อน) · จอ < 768px วาดรายการพับ B · ข้ามเส้น 768px ตอน resize → วาดใหม่ทันที
  3. แท็บอยู่ใน URL hash (#chart / #manage) · ผังวาดเมื่อแท็บแสดงอยู่เท่านั้น (ต้องรู้ขนาดกรอบเพื่อ "ดูทั้งผัง")
  4. คนที่ไม่ใช่ host/OM: ผังไม่ชวนไปแก้ · ถ้ามีการแก้ที่ยังไม่บันทึก ผังแจ้งเตือนว่ายังไม่สะท้อนในผัง
*/
(function () {
  const O = ORG;
  const links = () => O.state.base;
  O.mountShell({ active: 'chart', orgHref: '#chart', sub: 'ส่วนกลาง · แบบที่เลือก (ภาพตัวอย่าง)' });

  const box = document.getElementById('chartbox');
  const detailEl = document.getElementById('detail');
  const mq = matchMedia('(min-width:768px)');
  const show = O.detailPanel(links);
  const EMPTY = '<div class="empty">แตะกล่องในผังเพื่อดูรายละเอียด<br>(ตำแหน่ง · สาขาที่ดูแล · จำนวนทีม/สัญญา)</div>';
  let selId = null, mode = null;

  const canEdit = () => !!(window.MANAGE && window.MANAGE.canEdit());
  const orphHint = () => canEdit() ? 'ไปที่แท็บ "จัดสายงาน" เพื่อกำหนด' : 'ให้เจ้าของหรือ OM เป็นผู้กำหนดสาย';

  // ---------- กล่องบุคคล (ผัง A) ----------
  const nodeBtn = (e) => {
    if (e.kind === 'team') return `<button class="node team k-team" data-id="${e.id}" type="button"><span class="nm">${e.code}</span><span class="meta">${e.staff} คน${e.tkind === 'install' ? ' · ติดตั้ง' : e.tkind === 'supervisor' ? ' · หัวหน้างาน' : ''}</span></button>`;
    const s = O.stats(links(), e.id);
    const meta = e.kind === 'admin' ? 'รายงานต่อ OM' : `${s.teams.length} ทีม · ${s.staff} ช่าง`;
    return `<button class="node k-${e.kind}" data-id="${e.id}" type="button"><span class="pos">${O.KIND_SHORT[e.kind]}</span><span class="nm">${e.name}</span><span class="meta">${meta}</span></button>`;
  };

  // ================= ผัง A: ต้นไม้ =================
  function renderTree() {
    const L = links();
    const stack = (arr) => arr.length ? `<div class="stack">${arr.map(nodeBtn).join('')}</div>` : '';
    const om = O.ofKind('om')[0];
    const svLi = (sv) => `<li>${nodeBtn(sv)}${stack(O.kids(L, sv.id))}</li>`;
    const pmLi = (pm) => `<li>${nodeBtn(pm)}${O.kids(L, pm.id).length ? `<ul>${O.kids(L, pm.id).map(svLi).join('')}</ul>` : ''}</li>`;
    const admins = O.kids(L, om.id).filter(e => e.kind === 'admin');
    const pms = O.kids(L, om.id).filter(e => e.kind === 'pm');
    const orph = O.orphans(L);
    box.className = 'card tv';
    box.innerHTML = `<div class="tools">
        <button class="btn sm" id="zout" type="button" aria-label="ซูมออก">−</button><span class="zl" id="zl" aria-live="polite">100%</span>
        <button class="btn sm" id="zin" type="button" aria-label="ซูมเข้า">+</button><button class="btn sm" id="zfit" type="button">ดูทั้งผัง</button>
        <button class="btn sm" id="zom" type="button">ไปที่ OM</button><span class="hint">ลากเพื่อเลื่อน · Ctrl+ล้อเมาส์ / บีบสองนิ้วเพื่อซูม</span></div>
      <div class="vp" id="vp" tabindex="0" aria-label="พื้นที่ผัง ลากเพื่อเลื่อน"><div class="stage" id="stage">
        <div class="treewrap"><ul class="tree"><li>${nodeBtn(om)}<ul>${pms.map(pmLi).join('')}${admins.length ? `<li class="adm-li">${stack(admins)}</li>` : ''}</ul></li></ul></div>
        <div class="orph"><h3>ยังไม่มีสาย (${orph.length} รายการ)</h3><div class="orow">${orph.map(e => nodeBtn(e).replace('class="node', 'class="node none')).join('')}</div>
          <div style="font-size:12.5px;color:var(--fg-muted);margin-top:8px">กล่องกลุ่มนี้ยังไม่ได้ระบุผู้บังคับบัญชา — ${orphHint()}</div></div>
      </div></div>
      <div class="tools" style="border-top:1px solid var(--border);border-bottom:0"><div class="lg">
        <span style="--c:var(--k-om)"><i></i>OM</span><span style="--c:var(--k-pm)"><i></i>PM</span><span style="--c:var(--k-sv)"><i></i>หัวหน้างาน</span>
        <span style="--c:var(--k-team)"><i></i>ทีม (รหัส · จำนวนช่าง)</span><span style="--c:var(--k-admin)"><i></i>แอดมิน (เส้นประ)</span><span style="--c:var(--k-none)"><i></i>ยังไม่มีสาย</span></div></div>`;
    if (selId) { const n = box.querySelector(`.node[data-id="${selId}"]`); if (n) n.classList.add('sel'); }
    initZoom();
  }

  function initZoom() {
    const vp = box.querySelector('#vp'), st = box.querySelector('#stage'), zl = box.querySelector('#zl');
    let s = 1, tx = 0, ty = 0, moved = false;
    const apply = () => { st.style.transform = `translate(${tx}px,${ty}px) scale(${s})`; zl.textContent = Math.round(s * 100) + '%'; };
    const zoomAt = (cx, cy, ns) => { ns = Math.max(.25, Math.min(1.6, ns)); tx = cx - (cx - tx) * (ns / s); ty = cy - (cy - ty) * (ns / s); s = ns; apply(); };
    const vr = () => vp.getBoundingClientRect();
    const sw = () => st.offsetWidth, sh = () => st.offsetHeight;
    function fit() { const r = vr(); s = Math.min((r.width - 16) / sw(), (r.height - 16) / sh(), 1); tx = (r.width - sw() * s) / 2; ty = 8; apply(); }
    function toOM(sc) {
      const r = vr(); s = sc; const n = box.querySelector('.tree > li > .node');
      const nr = n.getBoundingClientRect(), sr = st.getBoundingClientRect();
      const nx = (nr.left - sr.left) / (sr.width / sw()) + n.offsetWidth / 2;
      tx = r.width / 2 - nx * s; ty = 12; apply();
    }
    function initial() { const r = vr(); if (!r.width) return; const f = Math.min((r.width - 16) / sw(), (r.height - 16) / sh(), 1); if (f >= .5) fit(); else toOM(.8); }
    box.querySelector('#zin').onclick = () => { const r = vr(); zoomAt(r.width / 2, r.height / 2, s * 1.2); };
    box.querySelector('#zout').onclick = () => { const r = vr(); zoomAt(r.width / 2, r.height / 2, s / 1.2); };
    box.querySelector('#zfit').onclick = fit;
    box.querySelector('#zom').onclick = () => toOM(.8);
    vp.addEventListener('wheel', (e) => {
      e.preventDefault(); const r = vr();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, s * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      else { tx -= e.shiftKey ? e.deltaY : e.deltaX; ty -= e.shiftKey ? 0 : e.deltaY; apply(); }
    }, { passive: false });
    const ptr = new Map(); let startD = 0, startS = 1, down = null;
    vp.addEventListener('pointerdown', (e) => {
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); down = { x: e.clientX, y: e.clientY, tx, ty }; moved = false;
      if (ptr.size === 2) { const [a, b] = [...ptr.values()]; startD = Math.hypot(a.x - b.x, a.y - b.y); startS = s; }
    });
    vp.addEventListener('pointermove', (e) => {
      if (!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptr.size === 2) { const [a, b] = [...ptr.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const r = vr(); zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, startS * d / startD); moved = true; return; }
      if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!moved && Math.hypot(dx, dy) > 5) { moved = true; vp.classList.add('grabbing'); }
      if (moved) { tx = down.tx + dx; ty = down.ty + dy; apply(); }
    });
    const up = (e) => {
      ptr.delete(e.pointerId);
      if (ptr.size < 2) down = ptr.size === 1 ? { x: [...ptr.values()][0].x, y: [...ptr.values()][0].y, tx, ty } : null;
      vp.classList.remove('grabbing'); setTimeout(() => { if (!ptr.size) moved = false; }, 0);
    };
    vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
    vp.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
      if (k) { tx += k[0]; ty += k[1]; apply(); e.preventDefault(); }
      if (e.key === '+' || e.key === '=') box.querySelector('#zin').click();
      if (e.key === '-') box.querySelector('#zout').click();
    });
    st.addEventListener('click', (ev) => {
      if (moved) { moved = false; return; }
      const b = ev.target.closest('.node'); if (!b) return;
      box.querySelectorAll('.node.sel').forEach(n => n.classList.remove('sel'));
      b.classList.add('sel'); selId = b.dataset.id; show(selId);
    }, true);
    initial();
    document.fonts.ready.then(initial);
  }

  // ================= ผัง B: รายการพับ =================
  const caret = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  function renderOutline() {
    const L = links();
    const counts = (e) => {
      const s = O.stats(L, e.id);
      if (e.kind === 'team') return `<span class="chip same">${e.staff} คน</span><span class="chip same">${e.contracts} สัญญา</span>`;
      if (e.kind === 'admin') return '<span class="chip same">รายงานต่อ OM</span>';
      return `<span class="chip same">${s.teams.length} ทีม</span><span class="chip same">${s.staff} ช่าง</span>`;
    };
    const li = (e) => {
      const ch = O.kids(L, e.id).sort((a, b) => a.kind === b.kind ? 0 : (a.kind === 'admin' ? 1 : -1));
      const none = e.kind !== 'om' && !L[e.id];
      return `<li class="k-${e.kind} ${e.kind === 'admin' ? 'dashed' : ''}" data-id="${e.id}" data-text="${(e.name + ' ' + (e.code || '') + ' ' + O.KIND_SHORT[e.kind]).toLowerCase()}" data-none="${none ? 1 : 0}">
        <div class="row ${none ? 'none' : ''}"><button class="tg" type="button" aria-label="พับ/กาง ${e.name}" ${ch.length ? '' : 'disabled'}>${caret}</button>
        <button class="pick" type="button"><span class="ps">${O.KIND_SHORT[e.kind]}</span><span class="nm">${e.name}</span></button><span class="cnt">${counts(e)}</span></div>
        ${ch.length ? `<ul>${ch.map(li).join('')}</ul>` : ''}</li>`;
    };
    const orph = O.orphans(L);
    box.className = 'card ov';
    box.innerHTML = `<div class="tools"><input type="search" id="oq" placeholder="ค้นหาชื่อหรือรหัสทีม เช่น สมศักดิ์, C" aria-label="ค้นหา">
        <button class="btn sm" id="oexp" type="button">กางทั้งหมด</button><button class="btn sm" id="ocol" type="button">พับทั้งหมด</button>
        <label><input type="checkbox" id="onone"> เฉพาะที่ยังไม่มีสาย</label></div>
      <div id="oempty" class="alert info hid" style="margin:10px">ไม่พบรายการที่ตรงกับคำค้น — ลองพิมพ์ชื่อหรือรหัสทีมให้สั้นลง</div>
      <ul class="ol" id="ol">${li(O.ofKind('om')[0])}</ul>
      <div class="gtitle">ยังไม่มีสาย (${orph.length} รายการ)</div>
      <ul class="ol" id="ol2" style="padding-top:4px">${orph.map(li).join('')}</ul>
      <div style="font-size:12.5px;color:var(--fg-muted);padding:0 14px 12px">${orphHint()}</div>`;
    const all = () => [...box.querySelectorAll('.ol li')];
    if (selId) { const r = box.querySelector(`li[data-id="${selId}"] > .row`); if (r) r.classList.add('sel'); }
    box.onclick = (ev) => {
      const tg = ev.target.closest('.tg'), pick = ev.target.closest('.pick');
      if (tg && !tg.disabled) { tg.closest('li').classList.toggle('collapsed'); return; }
      if (pick) {
        const l = pick.closest('li'); box.querySelectorAll('.row.sel').forEach(r => r.classList.remove('sel'));
        l.querySelector(':scope>.row').classList.add('sel'); selId = l.dataset.id; show(selId);
      }
    };
    box.querySelector('#oexp').onclick = () => all().forEach(l => l.classList.remove('collapsed'));
    box.querySelector('#ocol').onclick = () => all().forEach(l => { if (l.querySelector(':scope>ul') && l.dataset.id !== 'om1') l.classList.add('collapsed'); });
    function filter() {
      const qv = box.querySelector('#oq').value.trim().toLowerCase(), only = box.querySelector('#onone').checked;
      let any = false;
      all().forEach(l => l.classList.remove('hid'));
      if (qv || only) {
        const hit = (c) => (!qv || c.dataset.text.includes(qv)) && (!only || c.dataset.none === '1');
        all().forEach(l => { l.dataset.hit = (hit(l) || [...l.querySelectorAll('li')].some(hit)) ? 1 : 0; });
        all().forEach(l => { if (l.dataset.hit === '0') l.classList.add('hid'); else { any = true; l.classList.remove('collapsed'); } });
      } else any = true;
      box.querySelector('#oempty').classList.toggle('hid', any);
    }
    box.querySelector('#oq').addEventListener('input', filter);
    box.querySelector('#onone').addEventListener('change', filter);
  }

  // ================= ควบคุมรวม =================
  function updatePending() {
    const n = window.MANAGE ? window.MANAGE.changes().length : 0;
    const el = document.getElementById('pending');
    el.hidden = !n;
    el.innerHTML = n ? `<b>มีการแก้ที่ยังไม่บันทึก ${n} รายการ</b> — ผังนี้แสดงเฉพาะสายที่บันทึกแล้ว · ไปแท็บ "จัดสายงาน" เพื่อตรวจสอบและบันทึก` : '';
  }
  const chartShown = () => !document.getElementById('pane-chart').hidden;
  // ตัวเลือก "ดูผังแบบ" (เฉพาะ mockup): auto = A บนจอ ≥768px / B บนจอเล็ก · tree / outline = บังคับแบบเดียวทุกจอ (ใช้เทียบ)
  const viewSel = document.getElementById('view');
  const qv = new URLSearchParams(location.search).get('view');
  if (viewSel && qv && [...viewSel.options].some(o => o.value === qv)) viewSel.value = qv;
  if (viewSel) viewSel.addEventListener('change', () => {
    const u = new URL(location.href);
    if (viewSel.value === 'auto') u.searchParams.delete('view'); else u.searchParams.set('view', viewSel.value);
    history.replaceState(null, '', u);
    if (chartShown()) renderChart();
  });
  function renderChart() {
    const forced = viewSel ? viewSel.value : 'auto';
    const m = forced === 'auto' ? (mq.matches ? 'tree' : 'outline') : forced;
    if (m !== mode) { selId = null; document.body.classList.remove('detail-open'); detailEl.innerHTML = EMPTY; }
    mode = m;
    box.dataset.mode = m;
    (m === 'tree' ? renderTree : renderOutline)();
    updatePending();
    if (selId) detailEl.innerHTML = O.detailHTML(links(), selId); // รีเฟรชแผงรายละเอียดให้ตรงสายล่าสุด (ไม่เปิด bottom sheet เอง)
  }
  function setTab() {
    const t = location.hash === '#manage' ? 'manage' : 'chart';
    ['chart', 'manage'].forEach(k => {
      document.getElementById('pane-' + k).hidden = k !== t;
      const a = document.getElementById('tab-' + k);
      a.classList.toggle('on', k === t); a.setAttribute('aria-selected', String(k === t));
    });
    document.body.classList.remove('detail-open', 'nav-open');
    if (t === 'chart') renderChart();
    scrollTo(0, 0);
  }
  addEventListener('hashchange', setTab);
  mq.addEventListener('change', () => { if (chartShown()) renderChart(); });
  O.state.on(() => { if (chartShown()) renderChart(); }); // 'saved' | 'role'
  detailEl.innerHTML = EMPTY;
  setTab();
})();
