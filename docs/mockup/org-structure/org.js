/*
  org.js — ข้อมูลสมมติ + ตรรกะกลางของ mockup สายงาน/ผังองค์กร (ไม่มี backend · ไม่มีข้อมูลจริง)
  --------------------------------------------------------------------------
  สรุป logic (ไว้ให้ทีม นัท/Jane/Toon):
  1. ชั้นสายงาน: OM (บนสุด) ← PM ← หัวหน้างาน ← ทีม  และ  แอดมิน → OM (แยกสาย ไม่อยู่ใต้ PM)
  2. กฎเชื่อมสาย (RULE): ทีม→หัวหน้างาน · หัวหน้างาน→PM · PM→OM · แอดมิน→OM · OM ไม่มีผู้บังคับบัญชา
     ผิดชั้นต้องปฏิเสธเสมอ (validate) — ของจริงต้องมี CHECK/trigger ที่ฐานข้อมูลด้วย ไม่ใช่แค่ซ่อนตัวเลือก
  3. สายงานใช้ "ดูและจัดการ" เท่านั้น — สิทธิ์เห็นข้อมูลยังเป็นตามสาขา/ขอบเขตเดิม ไม่ผูก RLS (เจ้าของตัดสิน 29 พ.ย. 2026)
  4. links = { รหัสลูก: รหัสผู้บังคับบัญชา | null }  null = "ยังไม่มีสาย"
  5. ชื่อคนทั้งหมดเป็น "ชื่อสมมติ" · ทีม/ตำแหน่งตามโครงสร้างจริง (A–O, Z, Sup = 17 ทีม)
  6. จำนวนช่าง/สัญญา/สาขา เป็นตัวเลขสมมติ — ของจริง: จำนวนช่างต้องเก็บเพิ่ม (ดูข้อเสนอท้าย index.html) ส่วนสาขา/สัญญาคำนวณจากข้อมูลที่มี
*/
(function () {
  const KIND_TH = { om: 'OM', pm: 'Project Manager (PM)', sv: 'หัวหน้างาน', admin: 'แอดมิน (Admin)', team: 'ทีม' };
  const KIND_SHORT = { om: 'OM', pm: 'PM', sv: 'หัวหน้างาน', admin: 'แอดมิน', team: 'ทีม' };
  const RULE = { team: 'sv', sv: 'pm', pm: 'om', admin: 'om' }; // ชนิดลูก → ชนิดผู้บังคับบัญชาที่ถูกต้อง

  const P = (id, kind, name, branches) => ({ id, kind, name, branches: branches || [] });
  const T = (code, staff, contracts, branches, tkind) => ({ id: 't_' + code, kind: 'team', code, name: 'ทีม ' + code, staff, contracts, branches, tkind: tkind || 'service' });

  const entities = [
    P('om1', 'om', 'กิตติ สมมติ'),
    P('pm1', 'pm', 'อรทัย ตัวอย่าง'), P('pm2', 'pm', 'ภาณุ ทดสอบ'), P('pm3', 'pm', 'วิชัย จำลอง'),
    P('sv1', 'sv', 'สมศักดิ์ ใจเย็น'), P('sv2', 'sv', 'นภา แสงสาธิต'), P('sv3', 'sv', 'ประเสริฐ ตัวอย่าง'),
    P('sv4', 'sv', 'กมล จำลอง'), P('sv5', 'sv', 'ชัยวัฒน์ ทดสอบ'), P('sv6', 'sv', 'ปิยะ สมมติ'),
    P('ad1', 'admin', 'ศิริพร ตัวอย่าง'), P('ad2', 'admin', 'มาลี ทดสอบ'), P('ad3', 'admin', 'รัตนา จำลอง'),
    T('A', 5, 142, ['รามอินทรา', 'ลาดพร้าว']), T('B', 4, 118, ['ลาดพร้าว', 'รังสิต']),
    T('C', 6, 160, ['บางนา', 'สมุทรปราการ']), T('D', 4, 97, ['พระราม 2', 'นครปฐม']),
    T('E', 5, 131, ['นนทบุรี', 'รังสิต']), T('F', 4, 88, ['ชลบุรี', 'พัทยา']),
    T('G', 5, 121, ['ระยอง', 'ชลบุรี']), T('H', 3, 74, ['หัวหิน']), T('I', 4, 92, ['นครปฐม', 'หัวหิน']),
    T('J', 5, 109, ['เชียงใหม่']), T('K', 4, 83, ['ขอนแก่น']), T('L', 4, 76, ['ภูเก็ต']),
    T('M', 3, 61, ['หาดใหญ่']), T('N', 4, 90, ['บางนา']), T('O', 3, 55, ['ระยอง']),
    T('Z', 6, 38, ['ส่วนกลาง'], 'install'), T('Sup', 2, 0, ['ส่วนกลาง'], 'supervisor'),
  ];
  const byId = Object.fromEntries(entities.map(e => [e.id, e]));

  // สายงานตั้งต้น (สมมติ) — ปล่อยว่าง 5 รายการให้เห็นสถานะ "ยังไม่มีสาย": หัวหน้างาน ปิยะ · แอดมิน รัตนา · ทีม N, O, Z
  const BASE_LINKS = {
    om1: null,
    pm1: 'om1', pm2: 'om1', pm3: 'om1',
    sv1: 'pm1', sv2: 'pm1', sv3: 'pm2', sv4: 'pm2', sv5: 'pm3', sv6: null,
    ad1: 'om1', ad2: 'om1', ad3: null,
    t_A: 'sv1', t_B: 'sv1', t_Sup: 'sv1', t_C: 'sv2', t_D: 'sv2', t_E: 'sv2', t_F: 'sv3', t_G: 'sv3',
    t_H: 'sv4', t_I: 'sv4', t_J: 'sv5', t_K: 'sv5', t_L: 'sv5', t_M: 'sv6', t_N: null, t_O: null, t_Z: null,
  };

  const label = (e) => (e.kind === 'team' ? e.name : e.name);
  const posOf = (e) => (e.kind === 'team' ? 'ทีมภาคสนาม' : KIND_TH[e.kind]);

  /** ตรวจว่าเชื่อม child → parent ได้หรือไม่ · คืน {ok:true} หรือ {ok:false,msg} (ข้อความภาษาไทยอ่านง่าย) */
  function validate(childId, parentId) {
    const c = byId[childId];
    if (!c) return { ok: false, msg: 'ไม่พบรายการที่ต้องการย้าย' };
    if (parentId === null || parentId === '' || parentId === undefined) {
      if (c.kind === 'om') return { ok: true };
      return { ok: true };
    }
    const p = byId[parentId];
    if (!p) return { ok: false, msg: 'ไม่พบผู้บังคับบัญชาที่เลือก' };
    if (childId === parentId) return { ok: false, msg: 'เชื่อมกับตัวเองไม่ได้' };
    if (c.kind === 'om') return { ok: false, msg: 'OM อยู่บนสุดของสายงาน จึงไม่มีผู้บังคับบัญชา' };
    if (RULE[c.kind] !== p.kind) {
      return { ok: false, msg: `${KIND_TH[c.kind]}ต้องอยู่ใต้${KIND_TH[RULE[c.kind]]}เท่านั้น — อยู่ใต้${KIND_TH[p.kind]}ไม่ได้` };
    }
    return { ok: true };
  }

  const kids = (links, id) => entities.filter(e => links[e.id] === id);
  const ofKind = (k) => entities.filter(e => e.kind === k);

  /** นับรวมใต้สายของ id: ทีม / ช่าง / สัญญา / สาขา / หัวหน้างาน / PM */
  function stats(links, id) {
    const e = byId[id];
    const teams = [], svs = [], pms = [];
    const walk = (x) => kids(links, x).forEach(k => {
      if (k.kind === 'team') teams.push(k);
      else if (k.kind === 'sv') { svs.push(k); walk(k.id); }
      else if (k.kind === 'pm') { pms.push(k); walk(k.id); }
      else if (k.kind === 'admin') { /* แอดมินไม่นับเป็นทีม */ }
    });
    if (e.kind === 'team') teams.push(e); else walk(id);
    const branches = [...new Set(teams.flatMap(t => t.branches))];
    return {
      teams, svs, pms, branches,
      staff: teams.reduce((s, t) => s + t.staff, 0),
      contracts: teams.reduce((s, t) => s + t.contracts, 0),
    };
  }

  /** เส้นทางจากตัวเองขึ้นไปถึงบนสุด (ไม่รวมตัวเอง) */
  function ancestors(links, id) {
    const out = []; let p = links[id]; let guard = 0;
    while (p && guard++ < 10) { out.push(byId[p]); p = links[p]; }
    return out;
  }
  function descendants(links, id) {
    const out = []; const walk = (x) => kids(links, x).forEach(k => { out.push(k); walk(k.id); }); walk(id); return out;
  }
  /** รายการที่ "ยังไม่มีสาย" (ยกเว้น OM) */
  const orphans = (links) => entities.filter(e => e.kind !== 'om' && !links[e.id]);

  const chipHTML = (e) => `<span class="chip k-${e.kind}">${e.kind === 'team' ? e.name : e.name}</span>`;
  const kindChip = (kind) => `<span class="chip k-${kind}">${KIND_SHORT[kind]}</span>`;

  /** HTML แผงรายละเอียด (ตำแหน่ง · สาขาที่ดูแล · จำนวนทีม/สัญญา · สายบังคับบัญชา) */
  function detailHTML(links, id) {
    const e = byId[id]; const s = stats(links, id); const anc = ancestors(links, id);
    const upper = anc.length ? anc.map(a => `<span class="chip k-${a.kind}">${a.name}</span>`).join(' ‹ ') : '';
    let rows = '';
    if (e.kind === 'team') {
      const tk = { service: 'ทีมบริการ', install: 'ทีมติดตั้ง', supervisor: 'ทีมหัวหน้างาน' }[e.tkind];
      rows = `<dt>ประเภททีม</dt><dd>${tk}</dd><dt>ช่างภาคสนาม</dt><dd>${e.staff} คน</dd>
        <dt>สัญญาที่ใช้งาน</dt><dd>${e.contracts.toLocaleString('th-TH')} สัญญา</dd>
        <dt>สาขาที่เข้าบริการ</dt><dd><div class="bl">${e.branches.map(b => `<span class="chip same">${b}</span>`).join('')}</div></dd>`;
    } else if (e.kind === 'admin') {
      rows = `<dt>หน้าที่</dt><dd>เปิดงาน/ลูกค้า/สัญญา ตามสาขาที่ได้รับสิทธิ์</dd>
        <dt>รายงานต่อ</dt><dd>${links[id] ? byId[links[id]].name : '—'}</dd>`;
    } else {
      rows = `${e.kind === 'om' ? `<dt>PM ใต้สาย</dt><dd>${s.pms.length} คน</dd>` : ''}
        ${e.kind !== 'sv' ? `<dt>หัวหน้างาน</dt><dd>${s.svs.length} คน</dd>` : ''}
        <dt>ทีมใต้สาย</dt><dd>${s.teams.length} ทีม <small style="color:var(--fg-muted)">(${s.teams.map(t => t.code).join(', ') || '—'})</small></dd>
        <dt>ช่างภาคสนาม</dt><dd>${s.staff} คน</dd>
        <dt>สัญญาที่ใช้งาน</dt><dd>${s.contracts.toLocaleString('th-TH')} สัญญา</dd>
        <dt>สาขาที่ดูแล</dt><dd><div class="bl">${s.branches.map(b => `<span class="chip same">${b}</span>`).join('') || '—'}</div></dd>`;
    }
    const none = (e.kind !== 'om' && !links[id]) ? `<div class="alert warn" style="margin-top:10px">ยังไม่มีสาย — ยังไม่ได้ระบุว่า${e.kind === 'team' ? 'ทีมนี้อยู่ใต้หัวหน้างานคนไหน' : e.kind === 'sv' ? 'อยู่ใต้ PM คนไหน' : e.kind === 'pm' ? 'อยู่ใต้ OM' : 'รายงานต่อ OM'}</div>` : '';
    return `<button class="btn sm close" type="button" data-close>ปิด</button>
      <div>${kindChip(e.kind)} ${e.kind !== 'team' ? '<span class="fake" title="ข้อมูลตัวอย่าง ไม่ใช่คนจริง">ชื่อสมมติ</span>' : ''}</div>
      <h3>${e.name}</h3>
      <div style="color:var(--fg-muted);font-size:13px">ตำแหน่ง: ${posOf(e)}</div>
      ${none}
      <dl>${rows}</dl>
      ${upper ? `<div class="path"><span style="color:var(--fg-muted)">สายบังคับบัญชา:</span> ${upper}</div>` : ''}
      <div class="foot">สายงานใช้ดู/จัดการอย่างเดียว — สิทธิ์เห็นข้อมูลยังเป็นตามสาขา/ขอบเขตเดิม ไม่เปลี่ยนตามสายนี้</div>`;
  }

  // ---------- เปลือกหน้า (topbar + เมนูซ้าย + แท็บ) ----------
  const params = new URLSearchParams(location.search);
  const NAVMODE = params.get('nav') || 'own'; // own = เมนูใหม่ใต้ดูแลระบบ · users = แท็บในจัดการผู้ใช้ · settings = ส่วนในตั้งค่า
  const q = (h) => (NAVMODE === 'own' ? h : h + (h.includes('?') ? '&' : '?') + 'nav=' + NAVMODE);

  const NAV = [
    ['งานประจำวัน', [['สถานะทะเบียนบริการ', '../aga-bait-registry-prototype.html#todo'], ['ลงข้อมูลทำบริการประจำเดือน', '../aga-bait-registry-prototype.html#service'], ['กล่อง AG นอกรอบประจำเดือน', '../aga-bait-registry-prototype.html#bait'], ['ลูกค้ารอเก็บสถานี', '../aga-bait-registry-prototype.html#collect']]],
    ['ทะเบียนและสรุป', [['ทะเบียนลูกค้า/สัญญา', '../aga-bait-registry-prototype.html#registry'], ['เปิดงานเข้าทะเบียนบริการ', '../admin-add-customer.html'], ['สรุปงานบริการรายเดือน', '../aga-bait-registry-prototype.html#material'], ['Dashboard งานขาย (New/Renew)', '../sales-dashboard.html'], ['Dashboard สรุปมูลค่าทั้งหมด', '../aga-bait-registry-prototype.html#summary'], ['@ORG', 'chart-a-tree.html']]],
    ['ดูแลระบบ', [['ส่งข้อมูล และสรุปงานประจำเดือน', '../month-closure.html'], ['ลงข้อมูล Port ต่างจังหวัด', '../provincial-port-update.html'], ['Dashboard Sync', '../dashboard-sync.html'], ['ประวัติการแก้ไข', '../history-log.html'], ['จัดการผู้ใช้', '../admin-user-management.html', 'users'], ['ตั้งค่า', '../settings.html', 'settings']]],
  ];

  function mountShell(opts) {
    const active = opts.active; // 'chart' | 'manage' | 'index'
    const main = document.querySelector('main');
    const navHTML = NAV.map(([g, items]) => `<div class="group">${g}</div>` + items.map(([t, h, key]) => {
      if (t === '@ORG') {
        if (NAVMODE !== 'own') return '';
        return `<a class="proposed ${active !== 'index' ? 'active' : ''}" href="${opts.orgHref || q(h)}"><span class="ic"></span> สายงานและผังองค์กร <span class="tag">เสนอใหม่</span></a>`;
      }
      const on = NAVMODE === key && key && active !== 'index';
      return `<a href="${h}" class="${on ? 'active' : ''}"><span class="ic"></span> ${t}${on ? ' <span class="tag">เสนอ: แท็บใหม่ในหน้านี้</span>' : ''}</a>`;
    }).join('')).join('');
    const top = document.createElement('div');
    top.innerHTML = `<div class="topbar">
      <button class="navtoggle" id="navToggle" aria-label="เปิด/ปิดเมนู" aria-expanded="false" aria-controls="nav">☰</button>
      <a class="tb-brand" href="index.html"><img class="tb-logo" src="aga-logo-full.png" alt="Advance Group Asia (AGA)"><span class="tb-title"><b>ข้อมูลหลังบ้านระบบเหยื่อ</b><span>${opts.sub || 'ส่วนกลาง · mockup สายงาน'}</span></span></a>
      <div class="spacer"></div>
      <span class="pill"><b>PM</b> ส่วนกลาง Bait</span>
      <button class="theme-btn" id="themeBtn" aria-label="สลับธีมสว่าง/มืด">◐</button>
      <a class="avatar" href="#" aria-label="ผู้ใช้ (ชื่อสมมติ)">สญ</a></div>`;
    document.body.prepend(top.firstElementChild);
    const shell = document.createElement('div'); shell.className = 'shell';
    shell.innerHTML = `<nav class="nav" id="nav" aria-label="เมนูหลัก">${navHTML}</nav><div class="nav-backdrop" id="navBackdrop" aria-hidden="true"></div>`;
    main.parentNode.insertBefore(shell, main); shell.appendChild(main);
    const tg = (v) => { document.body.classList.toggle('nav-open', v); document.getElementById('navToggle').setAttribute('aria-expanded', String(v)); };
    document.getElementById('navToggle').onclick = () => tg(!document.body.classList.contains('nav-open'));
    document.getElementById('navBackdrop').onclick = () => tg(false);
    document.getElementById('themeBtn').onclick = () => {
      const cur = document.documentElement.getAttribute('data-theme') ||
        (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const nx = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', nx);
      try { localStorage.setItem('aga-theme', nx); } catch (e) { }
    };
    // ติดแท็บ/แถบเทียบแบบ (ถ้าหน้าต้องการ)
    const slot = document.getElementById('tabs-slot');
    if (slot) {
      const t = (href, text, on) => `<a href="${q(href)}" class="${on ? 'on' : ''}">${text}</a>`;
      let pre = '';
      if (NAVMODE === 'users') pre = `<a href="../admin-user-management.html">ผู้ใช้</a>`;
      if (NAVMODE === 'settings') pre = `<a href="../settings.html">ตั้งค่าทั่วไป</a>`;
      slot.innerHTML = `<div class="tabs" role="tablist" aria-label="หมวดในหน้านี้">${pre}${t(opts.chartHref || 'chart-a-tree.html', 'ผังองค์กร', active === 'chart')}${t(opts.manageHref || 'manage-a-dropdown.html', 'จัดสายงาน', active === 'manage')}</div>`;
    }
  }

  const toast = (msg, kind) => {
    let w = document.querySelector('.toast-wrap');
    if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; w.setAttribute('role', 'status'); w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    while (w.children.length >= 2) w.firstChild.remove();
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg; w.appendChild(t);
    setTimeout(() => t.remove(), 4200);
  };

  /** ผูกแผงรายละเอียด: เรียก select(id) เพื่อเปิด */
  function detailPanel(getLinks) {
    const el = document.getElementById('detail');
    el.innerHTML = '<div class="empty">แตะกล่องในผังเพื่อดูรายละเอียด<br>(ตำแหน่ง · สาขาที่ดูแล · จำนวนทีม/สัญญา)</div>';
    el.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) document.body.classList.remove('detail-open'); });
    return function show(id) {
      el.innerHTML = detailHTML(getLinks(), id);
      document.body.classList.add('detail-open');
    };
  }

  /** สถานะร่วมในหน่วยความจำ (ใช้เฉพาะ final.html): base = สายที่บันทึกแล้ว · แท็บ "จัดสายงาน" เขียนลง base แล้ว emit('saved') ให้ "ผังองค์กร" วาดใหม่ */
  const state = { base: { ...BASE_LINKS }, _fn: [], on(fn) { this._fn.push(fn); }, emit(type) { this._fn.forEach(f => f(type)); } };

  window.ORG = { state, KIND_TH, KIND_SHORT, RULE, entities, byId, BASE_LINKS, validate, kids, ofKind, stats, ancestors, descendants, orphans,
    chipHTML, kindChip, detailHTML, mountShell, toast, detailPanel, NAVMODE, q, posOf };
  try { const t = localStorage.getItem('aga-theme'); if (t) document.documentElement.setAttribute('data-theme', t); } catch (e) { }
})();
