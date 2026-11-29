/*
  manage.js — หน้า "จัดสายงาน" (ใช้ร่วมกัน 2 แบบ: body[data-mode="select"] ดรอปดาวน์ · "drag" ลากวาง)
  --------------------------------------------------------------------------
  สรุป logic:
  1. สถานะ: base = สายที่บันทึกแล้ว · draft = สายที่กำลังแก้ (ยังไม่บันทึก) · changes = จุดที่ draft ต่างจาก base
  2. ทุกทางที่แก้สาย (dropdown / ลากวาง / ปุ่ม "ย้าย…") ต้องผ่าน tryLink() → ORG.validate() ตัวเดียว ผิดชั้นปฏิเสธเสมอ
  3. บันทึก 2 จังหวะ: "ตรวจสอบและบันทึก" เปิดหน้าต่างสรุป (ก่อน→หลัง + ผลกระทบ + เหตุผล) → "ยืนยันบันทึก" ถึงจะเขียนลง base + ประวัติ
  4. สิทธิ์แก้ (เจ้าของตัดสิน 29 พ.ย. 2026): เจ้าของ (host) + OM เท่านั้น · PM/แอดมิน/หัวหน้างานดูอย่างเดียว
     ตัวสลับ "ดูในฐานะ" ใน mockup ใช้ดูหน้าตาแต่ละตำแหน่ง (?as=owner|om|pm|admin|sv) — ของจริงบังคับที่ฐานข้อมูล ไม่ใช่แค่ซ่อนปุ่ม
  5. สายงานไม่เกี่ยวกับสิทธิ์เห็นข้อมูลลูกค้า/สัญญา (ยังตามสาขา/ขอบเขตเดิม)
*/
(function () {
  const O = ORG;
  const EMBED = !!window.MANAGE_EMBED; // true = ฝังใน final.html (ใช้สถานะร่วม ORG.state · ไม่ติดเปลือกหน้า/แถบเทียบแบบเอง)
  const MODE = EMBED ? 'select' : document.body.dataset.mode; // 'select' | 'drag'
  const ROLES = { owner: 'เจ้าของ (host)', om: 'OM', pm: 'PM', admin: 'แอดมิน', sv: 'หัวหน้างาน' };
  let viewAs = new URLSearchParams(location.search).get('as') || 'owner';
  if (!ROLES[viewAs]) viewAs = 'owner';
  const canEdit = () => viewAs === 'owner' || viewAs === 'om';

  const base = EMBED ? O.state.base : { ...O.BASE_LINKS }; // embed: แก้ object เดิมแบบ in-place เพื่อให้ผังองค์กรเห็นด้วย
  let draft = { ...base };
  const history = [
    { when: '27 พ.ย. 2026 · 14:10', who: 'กิตติ สมมติ (OM) — ชื่อสมมติ', text: 'ย้ายทีม M จาก "ยังไม่มีสาย" ไปอยู่ใต้หัวหน้างาน ปิยะ สมมติ' },
    { when: '20 พ.ย. 2026 · 09:35', who: 'เจ้าของ — ชื่อสมมติ', text: 'ย้ายหัวหน้างาน กมล จำลอง จาก PM อรทัย ตัวอย่าง ไปอยู่ใต้ PM ภาณุ ทดสอบ' },
    { when: '3 พ.ย. 2026 · 16:02', who: 'เจ้าของ — ชื่อสมมติ', text: 'ตั้งสายตั้งต้นจากไฟล์ทะเบียนเดิม (นำเข้า)' },
  ];
  const nm = (id) => (id ? O.byId[id].name : 'ยังไม่มีสาย');
  const changes = () => O.entities.filter(e => (draft[e.id] || null) !== (base[e.id] || null));
  const parentKind = (e) => O.RULE[e.kind];
  const SECTIONS = [
    { kind: 'team', title: 'ทีม → หัวหน้างาน', rule: 'ทีมอยู่ใต้หัวหน้างานเท่านั้น' },
    { kind: 'sv', title: 'หัวหน้างาน → PM', rule: 'หัวหน้างานอยู่ใต้ PM เท่านั้น' },
    { kind: 'pm', title: 'PM → OM', rule: 'PM อยู่ใต้ OM เท่านั้น' },
    { kind: 'admin', title: 'แอดมิน → OM', rule: 'แอดมินรายงานต่อ OM โดยตรง (ไม่อยู่ใต้ PM)' },
  ];

  if (!EMBED) {
  O.mountShell({ active: 'manage', manageHref: MODE === 'select' ? 'manage-a-dropdown.html' : 'manage-b-drag.html', chartHref: 'chart-a-tree.html' });
  document.getElementById('compare').innerHTML = 'แถบเทียบแบบ (เฉพาะ mockup): ' +
    [['manage-a-dropdown.html', 'A ดรอปดาวน์ต่อแถว', MODE === 'select'], ['manage-b-drag.html', 'B ลากวางบนกระดาน', MODE === 'drag']]
      .map(([h, t, on]) => `<a href="${O.q(h)}${O.q(h).includes('?') ? '&' : '?'}as=${viewAs}" class="${on ? 'on' : ''}">${t}</a>`).join('') +
    `<span style="margin-left:auto;display:inline-flex;gap:6px;align-items:center"><label for="as">ดูในฐานะ:</label>
      <select id="as" aria-label="ดูในฐานะ (เฉพาะ mockup)">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === viewAs ? 'selected' : ''}>${v}</option>`).join('')}</select></span>`;
  

  }
  const asSel = document.getElementById('as');
  if (!asSel.options.length) asSel.innerHTML = Object.entries(ROLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  asSel.value = viewAs;
  asSel.onchange = (e) => { viewAs = e.target.value; render(); if (EMBED) O.state.emit('role'); };

  // ---------- แกนกลาง ----------
  function tryLink(childId, parentId) {
    if (!canEdit()) { O.toast('ตำแหน่งนี้ดูได้อย่างเดียว — เฉพาะเจ้าของและ OM แก้สายงานได้', 'err'); return false; }
    const v = O.validate(childId, parentId || null);
    if (!v.ok) { O.toast(v.msg, 'err'); return false; }
    draft[childId] = parentId || null;
    render();
    O.toast(`ตั้ง "${nm(childId)}" → ${nm(parentId || null)} แล้ว (ยังไม่ได้บันทึก)`);
    return true;
  }
  function impact() {
    const out = [];
    changes().forEach(e => {
      const n = O.stats(draft, e.id);
      if (e.kind === 'sv' && n.teams.length) out.push(`ทีมใต้ ${e.name} (${n.teams.length} ทีม: ${n.teams.map(t => t.code).join(', ')}) ${draft[e.id] ? 'จะย้ายตามไปอยู่ใต้ ' + nm(draft[e.id]) : 'จะอยู่นอกสาย PM ทุกคน'}`);
      if (e.kind === 'pm' && n.svs.length) out.push(`หัวหน้างาน ${n.svs.length} คนใต้ ${e.name} ${draft[e.id] ? 'ย้ายตามไปอยู่ใต้ ' + nm(draft[e.id]) : 'จะอยู่นอกสาย OM'}`);
      if (!draft[e.id]) out.push(`${e.name} จะกลับไปเป็น "ยังไม่มีสาย"`);
    });
    return out;
  }
  const metaOf = (e) => e.kind === 'team' ? `${e.staff} คน · ${e.contracts} สัญญา` : (e.kind === 'admin' ? 'แอดมิน' : `${O.stats(draft, e.id).teams.length} ทีม`);

  // ---------- ส่วนบนสุด ----------
  function topHTML() {
    const orph = O.orphans(draft);
    const ro = !canEdit();
    return `${ro ? `<div class="alert info" role="status" style="margin-bottom:12px"><b>ดูอย่างเดียว</b> — คุณดูในฐานะ "${ROLES[viewAs]}" · เฉพาะเจ้าของและ OM เท่านั้นที่แก้สายงานได้ ปุ่มแก้ไขจึงไม่แสดง</div>` : ''}
    <div class="alert info note-info" style="margin-bottom:12px"><span>ℹ</span><span>สายงานใช้ <b>ดูและจัดการ</b> เท่านั้น — ไม่เปลี่ยนสิทธิ์เห็นข้อมูลลูกค้า/สัญญา (ยังตามสาขา/ขอบเขตเดิม)</span></div>
    ${orph.length ? `<div class="alert warn" id="orph" style="margin-bottom:12px"><b>ยังไม่มีสาย ${orph.length} รายการ</b> — ${ro ? 'ให้เจ้าของหรือ OM กำหนดสาย' : 'กดชื่อเพื่อไปยังแถวนั้น'}
      <div class="unl">${orph.map(e => `<button type="button" data-goto="${e.id}"><span class="chip k-${e.kind}" style="margin-right:4px">${O.KIND_SHORT[e.kind]}</span>${e.name}</button>`).join('')}</div></div>`
      : `<div class="alert info" style="margin-bottom:12px;border-color:var(--ok);background:var(--ok-soft)">ทุกคนและทุกทีมมีสายครบแล้ว</div>`}`;
  }

  // ---------- แบบดรอปดาวน์ ----------
  function selectRow(e) {
    const none = !draft[e.id], chg = (draft[e.id] || null) !== (base[e.id] || null);
    const pk = parentKind(e);
    const opts = O.ofKind(pk).map(p => `<option value="${p.id}" ${draft[e.id] === p.id ? 'selected' : ''}>${p.name}${p.kind === 'sv' ? ' (' + O.stats(draft, p.id).teams.length + ' ทีม)' : ''}</option>`).join('');
    const otherKinds = ['om', 'pm', 'sv', 'admin', 'team'].filter(k => k !== pk && k !== e.kind).map(k => O.KIND_SHORT[k]).join(' / ');
    const stat = chg ? `<span class="chip chg">เปลี่ยนแล้ว</span><small style="color:var(--fg-muted)">เดิม: ${nm(base[e.id] || null)}</small>${canEdit() ? `<button class="undo" type="button" data-undo="${e.id}">ย้อนกลับ</button>` : ''}`
      : none ? '<span class="chip none">ยังไม่มีสาย</span>' : '<span class="chip same">ไม่เปลี่ยน</span>';
    const ctl = canEdit()
      ? `<label class="sr-only" for="s_${e.id}">ผู้บังคับบัญชาของ ${e.name}</label>
         <select id="s_${e.id}" data-sel="${e.id}"><option value="">— ยังไม่มีสาย —</option>${opts}
         <option disabled>── เลือกไม่ได้: ${otherKinds} (${O.KIND_SHORT[e.kind]}ต้องอยู่ใต้${O.KIND_SHORT[pk]}เท่านั้น)</option></select>`
      : `<span>${draft[e.id] ? nm(draft[e.id]) : '<i style="color:var(--fg-muted)">— ยังไม่มีสาย —</i>'}</span>`;
    return `<div class="mrow ${none ? 'none' : ''} ${chg ? 'chg' : ''}" id="row_${e.id}" data-text="${(e.name + ' ' + (e.code || '')).toLowerCase()}">
      <div class="who"><span><span class="chip k-${e.kind}">${O.KIND_SHORT[e.kind]}</span> <b>${e.name}</b></span><small>${metaOf(e)}</small></div>
      <div>${ctl}</div><div class="st">${stat}</div></div>`;
  }
  function selectBody() {
    return `<div class="search" style="margin-bottom:12px"><input type="search" id="mq" placeholder="ค้นหาชื่อหรือรหัสทีม" aria-label="ค้นหาในรายการ"></div>
    <div class="stack-y" id="secs">${SECTIONS.map(sec => {
      const items = O.ofKind(sec.kind), nn = items.filter(e => !draft[e.id]).length;
      return `<section class="card msec" aria-label="${sec.title}"><header><h2><span class="chip k-${sec.kind}">${O.KIND_SHORT[sec.kind]}</span> ${sec.title} <small style="font-weight:400;color:var(--fg-muted)">${items.length} รายการ</small></h2>
        ${nn ? `<span class="chip none">ยังไม่มีสาย ${nn}</span>` : ''}<span class="rule">${canEdit() ? 'ตัวเลือกมีเฉพาะชั้นที่ถูกต้อง · ' : ''}${sec.rule}</span></header>
        ${items.map(selectRow).join('')}</section>`;
    }).join('')}</div>`;
  }
  function previewHTML() {
    const om = O.ofKind('om')[0];
    const item = (e) => {
      const c = (draft[e.id] || null) !== (base[e.id] || null);
      const kids = O.kids(draft, e.id).sort((a, b) => a.kind === b.kind ? 0 : (a.kind === 'admin' ? 1 : -1));
      return `<li><div class="it k-${e.kind} ${c ? 'chg' : ''}"><span class="chip k-${e.kind}">${O.KIND_SHORT[e.kind]}</span> ${e.kind === 'team' ? e.code : e.name}
        ${c ? `<span class="mvd-tag">ย้ายมาจาก ${nm(base[e.id] || null)}</span>` : ''}</div>${kids.length ? `<ul>${kids.map(item).join('')}</ul>` : ''}</li>`;
    };
    const orph = O.orphans(draft);
    return `<ul class="pl">${item(om)}</ul>
      <div style="margin-top:8px"><b style="color:var(--warn);font-size:13px">ยังไม่มีสาย (${orph.length})</b><ul class="pl">${orph.map(e => item(e)).join('') || '<li style="color:var(--ok)">— ไม่มี —</li>'}</ul></div>`;
  }

  // ---------- แบบลากวาง ----------
  const zmsg = (kind, pk) => `${O.KIND_SHORT[kind]}ต้องอยู่ใต้${O.KIND_SHORT[pk]}เท่านั้น`;
  function chipD(e) {
    const chg = (draft[e.id] || null) !== (base[e.id] || null);
    return `<div class="chipd k-${e.kind} ${chg ? 'mvd' : ''}" ${canEdit() ? 'draggable="true"' : ''} data-drag="${e.id}" title="${chg ? 'เดิม: ' + nm(base[e.id] || null) : ''}">
      <b>${e.kind === 'team' ? e.code : e.name}</b>${e.kind === 'admin' ? '<small>แอดมิน</small>' : `<small>${e.staff} คน</small>`}
      ${chg ? '<span class="mvd-tag">เปลี่ยน</span>' : ''}${canEdit() ? `<button class="mv" type="button" data-move="${e.id}" aria-label="ย้าย ${e.name}">ย้าย…</button>` : ''}</div>`;
  }
  function cardD(e) {
    const chg = (draft[e.id] || null) !== (base[e.id] || null);
    const ch = O.kids(draft, e.id);
    const pk = e.kind === 'om' ? null : null;
    const childKinds = e.kind === 'sv' ? 'team' : e.kind === 'pm' ? 'sv' : 'pm/admin';
    const inner = e.kind === 'om'
      ? `<div class="sub-cap">PM ใต้ OM</div><div class="zrow" style="flex-direction:column;align-items:stretch">${ch.filter(x => x.kind === 'pm').map(cardD).join('') || '<div class="empty-z">วาง PM ที่นี่</div>'}</div>
         <div class="sub-cap">แอดมิน (รายงานต่อ OM โดยตรง)</div><div class="zrow">${ch.filter(x => x.kind === 'admin').map(chipD).join('') || '<div class="empty-z">วางแอดมินที่นี่</div>'}</div>`
      : e.kind === 'pm' ? `<div class="zrow" style="flex-direction:column;align-items:stretch">${ch.map(cardD).join('') || '<div class="empty-z">วางหัวหน้างานที่นี่</div>'}</div>`
        : `<div class="zrow">${ch.map(chipD).join('') || '<div class="empty-z">วางทีมที่นี่</div>'}</div>`;
    return `<div class="cardd k-${e.kind} ${chg ? 'mvd' : ''}" ${e.kind !== 'om' && canEdit() ? 'draggable="true"' : ''} data-drag="${e.id}">
      <div class="ch"><span class="chip k-${e.kind}">${O.KIND_SHORT[e.kind]}</span><b>${e.name}</b>
        <small style="color:var(--fg-muted)">${O.stats(draft, e.id).teams.length} ทีม</small>${chg ? '<span class="mvd-tag">เปลี่ยน</span>' : ''}
        ${e.kind !== 'om' && canEdit() ? `<button class="mv sm" type="button" data-move="${e.id}" aria-label="ย้าย ${e.name}">ย้าย…</button>` : ''}</div>
      <div class="zone" data-zone="${e.id}" data-msg="">${inner}</div></div>`;
  }
  function poolHTML() {
    const orph = O.orphans(draft);
    return `<div class="pool zone" data-zone="" data-msg="ลากมาวางตรงนี้ = ถอดออกจากสาย (ยังไม่มีสาย)">
        <h2>ยังไม่มีสาย (${orph.length}) ${canEdit() ? '— ลากไปวางใต้ผู้บังคับบัญชา' : ''}</h2>
        <div class="zrow">${orph.map(e => e.kind === 'sv' || e.kind === 'pm' ? cardD(e) : chipD(e)).join('')}</div></div>`;
  }
  function dragBody() {
    const om = O.ofKind('om')[0];
    const orph = O.orphans(draft);
    return `<div class="stack-y">
      ${canEdit() ? '<div class="alert info">ลากกล่องไปวางใต้ผู้บังคับบัญชา — กรอบเขียว = วางได้ · กรอบแดง = ผิดชั้น วางไม่ได้ · หรือกดปุ่ม "ย้าย…" (ใช้บนมือถือ/คีย์บอร์ด)</div>' : ''}
      <div class="card board">${cardD(om)}</div></div>`;
  }

  // ---------- render หลัก ----------
  const root = document.getElementById('root');
  function render() {
    const keepScroll = scrollY, q = (document.getElementById('mq') || {}).value || '';
    const n = changes().length, ro = !canEdit();
    root.innerHTML = topHTML() +
      (MODE === 'select'
        ? `<div class="mgrid"><div class="stack-y">${selectBody()}</div>
           <aside class="stack-y"><section class="card prev" aria-label="ตัวอย่างผังหลังแก้"><h2>ตัวอย่างผังหลังแก้</h2>
             <div style="font-size:12.5px;color:var(--fg-muted);margin-bottom:6px">${n ? `แถบฟ้า = ที่เปลี่ยน (${n}) · ยังไม่ได้บันทึก` : 'ยังไม่มีการเปลี่ยนแปลง'}</div>${previewHTML()}</section>
           ${histHTML()}</aside></div>`
        : `<div class="mgrid"><div class="stack-y main-drag">${dragBody()}</div><aside class="stack-y aside-drag">${poolHTML()}${histHTML()}</aside></div>`) +
      (ro ? '' : `<div class="savebar ${n ? 'dirty' : ''}" role="region" aria-label="บันทึกสายงาน"><div class="msg">${n ? `ยังไม่ได้บันทึก — เปลี่ยน ${n} รายการ` : 'ยังไม่มีการเปลี่ยนแปลง'}<small>${n ? 'ตรวจสอบก่อนยืนยัน — ระบบจะจดประวัติว่าใครแก้เมื่อไร' : 'เลือกผู้บังคับบัญชาใหม่เพื่อเริ่มแก้'}</small></div>
        <button class="btn" id="cancelAll" ${n ? '' : 'disabled'}>ยกเลิกทั้งหมด</button><button class="btn primary" id="review" ${n ? '' : 'disabled'}>ตรวจสอบและบันทึก</button></div>`);
    const mq = document.getElementById('mq'); if (mq) { mq.value = q; filterRows(q); }
    scrollTo(0, keepScroll);
  }
  const histHTML = () => `<section class="card hist" aria-label="ประวัติการเปลี่ยนสาย"><h2>ประวัติการเปลี่ยนสายล่าสุด</h2><ol>${history.map(h => `<li>${h.text}<small>${h.who} · ${h.when}</small></li>`).join('')}</ol>
    <div style="font-size:12.5px;color:var(--fg-muted);margin-top:6px">ของจริงจะบันทึกลง audit_log อัตโนมัติด้วย trigger</div></section>`;
  function filterRows(q) { q = (q || '').trim().toLowerCase(); document.querySelectorAll('.mrow').forEach(r => r.classList.toggle('sr-only', !!q && !r.dataset.text.includes(q))); }

  // ---------- events ----------
  root.addEventListener('change', (ev) => {
    const s = ev.target.closest('[data-sel]'); if (!s) return;
    const ok = tryLink(s.dataset.sel, s.value || null); if (!ok) s.value = draft[s.dataset.sel] || '';
  });
  root.addEventListener('input', (ev) => { if (ev.target.id === 'mq') filterRows(ev.target.value); });
  root.addEventListener('click', (ev) => {
    const g = ev.target.closest('[data-goto]'), u = ev.target.closest('[data-undo]'), m = ev.target.closest('[data-move]');
    if (g) { const el = document.getElementById('row_' + g.dataset.goto) || document.querySelector(`[data-drag="${g.dataset.goto}"]`); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1500); const s = el.querySelector('select'); if (s) s.focus({ preventScroll: true }); } }
    if (u) { draft[u.dataset.undo] = base[u.dataset.undo] || null; render(); }
    if (m) openMove(m.dataset.move);
    if (ev.target.id === 'cancelAll') { draft = { ...base }; render(); O.toast('ยกเลิกการเปลี่ยนทั้งหมดแล้ว'); }
    if (ev.target.id === 'review') openReview();
  });

  // ปุ่ม "ย้าย…" (ทางเลือกแทนการลาก — คีย์บอร์ด/มือถือ)
  const mvDlg = document.getElementById('mvdlg');
  function openMove(id) {
    const e = O.byId[id], pk = parentKind(e);
    mvDlg.querySelector('.dh').textContent = `ย้าย ${e.name}`;
    mvDlg.querySelector('.db').innerHTML = `<p style="margin-top:0">เลือก${O.KIND_TH[pk]}ที่จะให้ ${e.name} อยู่ใต้ <small style="color:var(--fg-muted)">(ตัวเลือกมีเฉพาะชั้นที่ถูกต้อง)</small></p>
      <select id="mvsel" style="width:100%"><option value="">— ยังไม่มีสาย —</option>${O.ofKind(pk).map(p => `<option value="${p.id}" ${draft[id] === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}</select>`;
    mvDlg.dataset.id = id; mvDlg.showModal();
  }
  mvDlg.querySelector('[data-ok]').onclick = () => { const v = document.getElementById('mvsel').value || null; mvDlg.close(); tryLink(mvDlg.dataset.id, v); };
  mvDlg.querySelector('[data-cancel]').onclick = () => mvDlg.close();

  // หน้าต่างสรุปก่อนบันทึก
  const dlg = document.getElementById('cm');
  function openReview() {
    const ch = changes(), imp = impact();
    dlg.querySelector('.db').innerHTML = `<p style="margin-top:0">ตรวจสอบ ${ch.length} รายการก่อนบันทึก</p>
      <ul class="chg-list">${ch.map(e => `<li><span class="chip k-${e.kind}">${O.KIND_SHORT[e.kind]}</span> <b>${e.name}</b><br><span class="arrow">${nm(base[e.id] || null)} → </span><b>${nm(draft[e.id] || null)}</b></li>`).join('')}</ul>
      ${imp.length ? `<div class="alert warn imp"><b>ผลกระทบต่อผัง</b><ul>${imp.map(i => `<li>${i}</li>`).join('')}</ul></div>` : ''}
      <div class="alert info imp" style="font-size:12.5px">ไม่กระทบสิทธิ์เห็นข้อมูลลูกค้า/สัญญาของใคร — สายงานใช้ดูและจัดการเท่านั้น</div>
      <label for="why" style="display:block;margin-top:10px;font-weight:600">เหตุผล (ไม่บังคับ)</label>
      <textarea id="why" rows="2" style="width:100%" placeholder="เช่น ปรับทีมตามรอบทบทวนประจำเดือน"></textarea>`;
    dlg.showModal();
  }
  dlg.querySelector('[data-cancel]').onclick = () => dlg.close();
  dlg.querySelector('[data-ok]').onclick = () => {
    const ch = changes(); const why = (document.getElementById('why') || {}).value || '';
    ch.forEach(e => history.unshift({ when: '29 พ.ย. 2026 · ตอนนี้', who: `${ROLES[viewAs]} — ชื่อสมมติ`, text: `${e.name}: ${nm(base[e.id] || null)} → ${nm(draft[e.id] || null)}${why ? ' (' + why + ')' : ''}` }));
    ch.forEach(e => { base[e.id] = draft[e.id] || null; });
    dlg.close(); render(); if (EMBED) O.state.emit('saved'); O.toast(`บันทึกสายงานแล้ว ${ch.length} รายการ · เก็บประวัติไว้แล้ว`, 'ok');
  };

  // ---------- ลากวาง ----------
  let dragging = null, lastBad = null, dropped = false;
  if (MODE === 'drag') {
    root.addEventListener('dragstart', (ev) => {
      const d = ev.target.closest && ev.target.closest('[data-drag]'); if (!d || !canEdit()) return;
      dragging = d.dataset.drag; lastBad = null; dropped = false;
      ev.dataTransfer.setData('text/plain', dragging); ev.dataTransfer.effectAllowed = 'move';
      setTimeout(() => d.classList.add('dragging'), 0);
    });
    const clearZ = () => document.querySelectorAll('.zone.ok,.zone.bad').forEach(z => z.classList.remove('ok', 'bad'));
    root.addEventListener('dragover', (ev) => {
      if (!dragging) return;
      const z = ev.target.closest('[data-zone]'); clearZ(); if (!z) return;
      const pid = z.dataset.zone || null, v = O.validate(dragging, pid);
      // วางลง "ที่เดิม" ไม่ถือเป็นการเปลี่ยน
      if (v.ok) { z.classList.add('ok'); ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; lastBad = null; }
      else { z.dataset.msg = v.msg; z.classList.add('bad'); ev.dataTransfer.dropEffect = 'none'; lastBad = v.msg; }
    });
    root.addEventListener('drop', (ev) => {
      if (!dragging) return; const z = ev.target.closest('[data-zone]'); if (!z) return; ev.preventDefault();
      dropped = true; clearZ(); const id = dragging; dragging = null; tryLink(id, z.dataset.zone || null);
    });
    root.addEventListener('dragend', () => {
      clearZ(); document.querySelectorAll('.dragging').forEach(x => x.classList.remove('dragging'));
      if (!dropped && lastBad) O.toast('วางไม่ได้: ' + lastBad, 'err');
      dragging = null; lastBad = null;
    });
  }

  window.MANAGE = { tryLink, getDraft: () => ({ ...draft }), getBase: () => ({ ...base }), changes, canEdit, setViewAs: (v) => { viewAs = v; render(); } };
  render();
})();
