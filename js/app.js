/* ระบบบริหารจองเตียงผู้ป่วยใน ICU — หน้าเว็บ */
'use strict';

const CFG = window.APP_CONFIG;
const DEMO = !CFG.API_URL || localStorage.getItem('icubed_mode') === 'demo';
const TK = DEMO ? 'icubed_token_demo' : 'icubed_token';
const PDF_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
const XLSX_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

const STATUS = {
  PENDING: { t: 'รอตอบรับ', color: '#f59e0b' },
  ACCEPTED: { t: 'ตอบรับแล้ว (รอย้าย)', color: '#3b82f6' },
  ADMITTED: { t: 'รับเข้า ICU แล้ว', color: '#22c55e' },
  DISCHARGED: { t: 'ย้ายออกจาก ICU', color: '#64748b' },
  REJECTED: { t: 'ไม่รับ', color: '#e11d48' },
  CANCELLED: { t: 'ยกเลิกการจอง', color: '#cbd5e1' }
};
const ROLE_T = { admin: 'ผู้ดูแลระบบ', icu: 'หน่วย ICU', ward: 'หอผู้ป่วย/หน่วยงาน', viewer: 'ผู้บริหาร (ดูอย่างเดียว)' };
const OK_STATUSES = ['ACCEPTED', 'ADMITTED', 'DISCHARGED'];
const CLOSED_NEG = ['REJECTED', 'CANCELLED'];
const ACTIVE = ['PENDING', 'ACCEPTED'];

const S = { user: null, units: [], reasons: [], dischargeReasons: [], page: '', charts: {}, timer: null, seenPending: null, seenMine: null, pendingCount: 0 };

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const main = () => $('#main');
const isCore = k => CORE_KEYS.includes(k);

function nowLocal() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function today() { return nowLocal().slice(0, 10); }
function addDays(s, n) { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseDT(s) {
  if (!s) return null;
  const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
}
function fmtDT(s) { const d = parseDT(s); if (!d) return s || ''; return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) + (/\d{2}:\d{2}/.test(s) ? ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' น.' : ''); }
function toInputDT(s) { return s ? String(s).replace(' ', 'T').slice(0, 16) : ''; }
function hrs(a, b) { const x = parseDT(a), y = b ? parseDT(b) : new Date(); return x && y ? (y - x) / 36e5 : null; }
function fmtDur(h) { if (h == null || isNaN(h)) return '-'; if (h < 1) return Math.max(0, Math.round(h * 60)) + ' นาที'; if (h < 48) return h.toFixed(1) + ' ชม.'; return (h / 24).toFixed(1) + ' วัน'; }
function avg(a) { const v = a.filter(x => x != null && !isNaN(x) && x >= 0); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; }
function pct(a, b) { return b ? Math.round(a * 100 / b) : 0; }
function unitName(c) { const u = S.units.find(x => x.code === c); return u ? u.name : c; }
function unitIdx(c) { return Math.max(0, S.units.findIndex(x => x.code === c)) % 6; }
function reasonText(b) { return b.reason === 'อื่นๆ' ? 'อื่นๆ: ' + (b.reasonOther || '') : (b.reason || '-') + (b.reasonOther && b.reason !== 'อื่นๆ' ? ' (' + b.reasonOther + ')' : ''); }
function chip(st) { return `<span class="chip st-${st}">${esc(STATUS[st] ? STATUS[st].t : st)}</span>`; }
function myUnitLabel() { return S.user.role === 'icu' ? unitName(S.user.unit) : S.user.unit; }

/* ---------- การแจ้งเตือน (SweetAlert2: ป๊อปอัปกลางจอ + แจ้งเตือนมุมจอ) ---------- */
const SW_BASE = { buttonsStyling: false, reverseButtons: true, showClass: { popup: 'swal2-show sw-in' },
  customClass: { popup: 'sw-pop', confirmButton: 'btn primary', cancelButton: 'btn', denyButton: 'btn red' } };
function toast(msg, type = '') {
  if (window.Swal) {
    return Swal.fire({ toast: true, position: 'top-end', icon: type === 'err' ? 'error' : type === 'ok' ? 'success' : type === 'warn' ? 'warning' : 'info',
      title: msg, showConfirmButton: false, timer: type === 'err' ? 4500 : 3000, timerProgressBar: true, customClass: { popup: 'sw-toast' },
      didOpen: t => { t.onmouseenter = Swal.stopTimer; t.onmouseleave = Swal.resumeTimer; } });
  }
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show ' + type;
  clearTimeout(t._h); t._h = setTimeout(() => t.className = 'toast', type === 'err' ? 4800 : 3000);
}
function swAlert(icon, title, html, opt = {}) {
  if (!window.Swal) { toast(title, icon === 'error' ? 'err' : 'ok'); return Promise.resolve({ isConfirmed: true }); }
  return Swal.fire(Object.assign({}, SW_BASE, { icon, title, html, confirmButtonText: 'ตกลง' }, opt));
}
async function swConfirm(title, html, okText = 'ยืนยัน', icon = 'question', danger = false) {
  if (!window.Swal) return confirm(title);
  const r = await Swal.fire(Object.assign({}, SW_BASE, { icon, title, html, showCancelButton: true, confirmButtonText: okText, cancelButtonText: 'ยกเลิก',
    customClass: Object.assign({}, SW_BASE.customClass, { confirmButton: 'btn ' + (danger ? 'red' : 'primary') }) }));
  return r.isConfirmed;
}
const swOpen = () => window.Swal && Swal.isVisible();

/* ---------- พยาบาลการ์ตูน (SVG วาดเอง ขยับได้) ---------- */
const NURSE_SVG = `<svg class="nurse" viewBox="0 0 240 300" role="img" aria-label="พยาบาลการ์ตูน">
 <defs>
  <linearGradient id="nDress" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5eead4"/><stop offset="1" stop-color="#0d9488"/></linearGradient>
  <linearGradient id="nSkin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe4cf"/><stop offset="1" stop-color="#f7c7a3"/></linearGradient>
  <linearGradient id="nCap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e2e8f0"/></linearGradient>
 </defs>
 <ellipse class="n-shadow" cx="120" cy="290" rx="62" ry="8" fill="rgba(2,6,23,.22)"/>
 <g class="n-body">
  <rect x="98" y="232" width="15" height="46" rx="7" fill="#f7c7a3"/><rect x="127" y="232" width="15" height="46" rx="7" fill="#f7c7a3"/>
  <path d="M92 276h25v6a4 4 0 0 1-4 4H92a5 5 0 0 1 0-10z" fill="#fff" stroke="#cbd5e1"/><path d="M123 276h25a5 5 0 0 1 0 10h-21a4 4 0 0 1-4-4z" fill="#fff" stroke="#cbd5e1"/>
  <g class="n-arm-l"><path d="M82 150 Q60 184 78 210" stroke="#14b8a6" stroke-width="19" stroke-linecap="round" fill="none"/>
   <rect x="58" y="178" width="34" height="42" rx="5" fill="#fef3c7" stroke="#d97706" stroke-width="2.5" transform="rotate(-10 75 199)"/>
   <rect x="68" y="174" width="14" height="7" rx="2" fill="#94a3b8" transform="rotate(-10 75 199)"/>
   <path d="M66 192h18M66 199h18M66 206h12" stroke="#d97706" stroke-width="2" stroke-linecap="round" transform="rotate(-10 75 199)"/>
   <circle cx="80" cy="211" r="8.5" fill="#f7c7a3"/></g>
  <path d="M120 126C92 126 80 144 76 168L64 240Q120 254 176 240L164 168C160 144 148 126 120 126Z" fill="url(#nDress)"/>
  <path d="M120 126C92 126 80 144 76 168L64 240Q120 254 176 240L164 168C160 144 148 126 120 126Z" fill="none" stroke="#0f766e" stroke-opacity=".35" stroke-width="2"/>
  <path d="M103 130 L120 154 L137 130" fill="#fff" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>
  <rect x="134" y="176" width="22" height="19" rx="4" fill="#fff" opacity=".95"/><path class="n-heart" d="M145 191c-6-4-8-7-8-9.5a3.5 3.5 0 0 1 8-1.5a3.5 3.5 0 0 1 8 1.5c0 2.5-2 5.5-8 9.5z" fill="#f43f5e"/>
  <rect x="72" y="204" width="96" height="6" rx="3" fill="#0f766e" opacity=".35"/>
  <path d="M104 134Q98 172 119 178Q138 172 136 134" fill="none" stroke="#334155" stroke-width="3"/>
  <circle cx="119" cy="182" r="6.5" fill="#cbd5e1" stroke="#334155" stroke-width="2.5"/>
  <g class="n-arm-r"><path d="M160 152Q188 130 194 100" stroke="#14b8a6" stroke-width="19" stroke-linecap="round" fill="none"/><circle cx="195" cy="92" r="10" fill="#f7c7a3"/>
   <path d="M189 84v-9M195 82v-10M201 84v-8" stroke="#f7c7a3" stroke-width="5" stroke-linecap="round"/></g>
  <rect x="111" y="110" width="18" height="22" rx="7" fill="#f7c7a3"/>
  <g class="n-head">
   <ellipse cx="120" cy="84" rx="45" ry="46" fill="#3f2b24"/>
   <circle cx="78" cy="96" r="7" fill="#f7c7a3"/><circle cx="162" cy="96" r="7" fill="#f7c7a3"/>
   <ellipse cx="120" cy="92" rx="37" ry="38" fill="url(#nSkin)"/>
   <path d="M83 86Q88 52 121 52Q154 52 158 86Q148 66 128 70Q118 62 104 70Q92 74 83 86Z" fill="#3f2b24"/>
   <g class="n-eyes"><ellipse cx="106" cy="96" rx="4.6" ry="5.8" fill="#1f2937"/><ellipse cx="134" cy="96" rx="4.6" ry="5.8" fill="#1f2937"/>
    <circle cx="107.6" cy="94" r="1.6" fill="#fff"/><circle cx="135.6" cy="94" r="1.6" fill="#fff"/></g>
   <path d="M99 86q7-4 13 0M128 86q7-4 13 0" stroke="#3f2b24" stroke-width="2.4" fill="none" stroke-linecap="round"/>
   <circle cx="97" cy="108" r="6.5" fill="#fb7185" opacity=".38"/><circle cx="143" cy="108" r="6.5" fill="#fb7185" opacity=".38"/>
   <path d="M111 110Q120 120 129 110" stroke="#9f1239" stroke-width="3" fill="#fda4af" stroke-linecap="round"/>
   <path d="M86 60Q120 38 154 60L150 68Q120 54 90 68Z" fill="url(#nCap)" stroke="#cbd5e1" stroke-width="1.5"/>
   <path d="M99 58L103 32Q120 25 137 32L141 58Q120 49 99 58Z" fill="url(#nCap)" stroke="#cbd5e1" stroke-width="1.5"/>
   <path d="M120 35v13M113.5 41.5h13" stroke="#ef4444" stroke-width="4.5" stroke-linecap="round"/>
  </g>
 </g>
</svg>`;

function loading(on) { $('#loader').classList.toggle('hidden', !on); }

function openModal(html, wide) {
  const box = $('#modalBox'); box.className = 'modal-box' + (wide ? ' wide' : ''); box.innerHTML = html;
  $('#modal').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  $('#modal').scrollTop = 0;
  $$('[data-close]', box).forEach(b => b.onclick = closeModal);
  return box;
}
function closeModal() { $('#modal').classList.add('hidden'); document.body.style.overflow = ''; }
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal' && !swOpen() && !$('#modal').dataset.lock) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !swOpen() && !$('#modal').dataset.lock) closeModal(); });

function loadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('โหลดไลบรารีไม่สำเร็จ')); document.head.appendChild(s); });
}

/* ---------- API ---------- */
const API = {
  demo: null,
  async demoApp() {
    if (this.demo) return this.demo;
    let code;
    try { code = await (await fetch('apps-script/Code.gs', { cache: 'no-store' })).text(); }
    catch (e) { throw new Error('โหมดทดลองต้องเปิดผ่านเว็บเซิร์ฟเวอร์ (เช่น GitHub Pages) หรือใส่ API_URL ใน js/config.js'); }
    this.demo = GasMock.boot(code, GasMock.localStore('icubed_demo_db'));
    return this.demo;
  },
  async call(action, payload = {}) {
    const req = Object.assign({ action, token: localStorage.getItem(TK) || '' }, payload);
    if (DEMO) {
      const app = await this.demoApp();
      await new Promise(r => setTimeout(r, 100));
      return JSON.parse(JSON.stringify(app.handle_(req)));
    }
    const r = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req), redirect: 'follow' });
    if (!r.ok) throw new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (' + r.status + ')');
    return r.json();
  }
};

async function call(action, payload, opt = {}) {
  if (!opt.silent) loading(true);
  try {
    const res = await API.call(action, payload);
    if (!res.ok) {
      if (res.code === 'AUTH' && action !== 'login') forceLogout();
      throw new Error(res.error || 'เกิดข้อผิดพลาด');
    }
    return res.data;
  } finally { if (!opt.silent) loading(false); }
}
async function run(fn) { try { return await fn(); } catch (e) { console.error(e); toast(e.message, 'err'); } }

/* ---------- auth ---------- */
function showLogin() {
  stopTimer();
  $('#appView').classList.add('hidden'); $('#loginView').classList.remove('hidden');
  $('#loginForm [name=username]').focus();
}
$('#loginForm').addEventListener('submit', e => {
  e.preventDefault();
  doLogin(e.target.username.value.trim(), e.target.password.value);
});
async function doLogin(username, password) {
  const card = $('#loginForm'), btn = $('.login-btn', card);
  btn.disabled = true; $('.lb-t', btn).textContent = 'กำลังเข้าสู่ระบบ…';
  try {
    if (DEMO) await ensureDemoData();
    const d = await call('login', { username, password });
    localStorage.setItem(TK, d.token); card.password.value = '';
    card.classList.add('leaving');
    await new Promise(r => setTimeout(r, 420));
    await afterLogin(true);
  } catch (err) {
    card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
    swAlert('error', 'เข้าสู่ระบบไม่สำเร็จ', esc(err.message));
  } finally { btn.disabled = false; $('.lb-t', btn).textContent = 'เข้าสู่ระบบ'; setTimeout(() => card.classList.remove('leaving'), 600); }
}
async function afterLogin(fresh) {
  const d = await call('init');
  Object.assign(S, { user: d.user, units: d.units, reasons: d.reasons, dischargeReasons: d.dischargeReasons, seenPending: null, seenMine: null,
    listF: null, dashF: null, repF: null, admTab: null, trackQ: '', pendingCount: 0 });
  $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden');
  $('#meName').textContent = d.user.displayName;
  $('#meUnit').textContent = ROLE_T[d.user.role] + ' · ' + myUnitLabel();
  buildNav();
  go(S.user.role === 'icu' ? 'list' : S.user.role === 'ward' ? 'track' : 'dashboard');
  if (d.user.mustChange) openChangePw(true);
  else if (fresh) toast(`ยินดีต้อนรับ ${d.user.displayName} 👋`, 'ok');
  startTimer();
}
function forceLogout() { localStorage.removeItem(TK); S.user = null; closeModal(); showLogin(); }
$('#logoutBtn').onclick = () => run(async () => {
  if (!await swConfirm('ออกจากระบบ?', 'ต้องการออกจากระบบใช่หรือไม่', 'ออกจากระบบ', 'question')) return;
  try { await call('logout', {}, { silent: true }); } catch (e) { } forceLogout(); toast('ออกจากระบบแล้ว', 'ok');
});
$('#pwBtn').onclick = () => openChangePw(false);
$('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');

function openChangePw(force) {
  const box = openModal(`
    <div class="mhead"><div><h3>🔑 เปลี่ยนรหัสผ่าน</h3>${force ? '<p class="muted">บัญชีนี้ใช้รหัสผ่านเริ่มต้น กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน</p>' : ''}</div>${force ? '' : '<button class="icon-btn" data-close>✕</button>'}</div>
    <form id="pwForm" class="grid" style="gap:12px">
      <label class="fld"><span>รหัสผ่านเดิม</span><input type="password" name="old" required autocomplete="current-password"></label>
      <label class="fld"><span>รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</span><input type="password" name="n1" minlength="6" required autocomplete="new-password"></label>
      <label class="fld"><span>ยืนยันรหัสผ่านใหม่</span><input type="password" name="n2" minlength="6" required autocomplete="new-password"></label>
      <div class="mfoot">${force ? '' : '<button type="button" class="btn" data-close>ยกเลิก</button>'}<button class="btn primary">บันทึก</button></div>
    </form>`);
  $('#modal').dataset.lock = force ? '1' : '';
  setTimeout(() => $('#pwForm [name=old]').focus(), 50);
  $('#pwForm', box).onsubmit = e => {
    e.preventDefault(); const f = e.target;
    if (f.n1.value !== f.n2.value) return toast('รหัสผ่านใหม่ไม่ตรงกัน', 'err');
    run(async () => { await call('changePassword', { oldPassword: f.old.value, newPassword: f.n1.value }); $('#modal').dataset.lock = ''; closeModal(); swAlert('success', 'เปลี่ยนรหัสผ่านเรียบร้อย', 'ครั้งต่อไปใช้รหัสผ่านใหม่ในการเข้าสู่ระบบ'); });
  };
}

/* ---------- navigation ---------- */
const PAGES = {
  dashboard: { t: 'แดชบอร์ด', ico: '📊', fn: pgDashboard },
  control: { t: 'Control Chart', ico: '📉', fn: async () => { await pgDashboard(); const c = $('#chControl'); if (c) setTimeout(() => c.closest('.card').scrollIntoView({ behavior: 'smooth', block: 'start' }), 250); } },
  track: { t: 'ติดตามการจองของฉัน', ico: '📍', fn: pgTrack, hide: () => S.user.role === 'viewer' },
  new: { t: 'จองเตียง ICU', ico: '➕', fn: pgNew, hide: () => S.user.role === 'viewer' },
  list: { t: 'รายการจองเตียง', ico: '📋', fn: pgList, badge: true },
  report: { t: 'ข้อมูลรับ / ไม่รับเตียง', ico: '📑', fn: pgReport },
  beds: { t: 'สถานะเตียง ICU', ico: '🛏️', fn: pgBeds },
  admin: { t: 'ผู้ใช้งาน & ตั้งค่า', ico: '⚙️', fn: pgAdmin, hide: () => S.user.role !== 'admin' }
};
function buildNav() {
  $('#sidebar').innerHTML = Object.entries(PAGES).filter(([, p]) => !(p.hide && p.hide()))
    .map(([k, p]) => `<button class="nav-item" data-p="${k}" title="${p.t}"><span class="ico">${p.ico}</span><span class="t">${p.t}</span>${p.badge ? '<span class="badge hidden" id="pendBadge"></span>' : ''}</button>`).join('')
    + `<hr style="border:0;border-top:1px solid var(--line);margin:12px 4px"><button class="nav-item" id="navPw" title="เปลี่ยนรหัสผ่าน"><span class="ico">🔑</span><span class="t">เปลี่ยนรหัสผ่าน</span></button>
      <button class="nav-item nav-toggle" id="navMini" title="ย่อ/ขยายเมนู"><span class="ico">⇤</span><span class="t">ย่อเมนู</span></button>`;
  $$('#sidebar .nav-item[data-p]').forEach(b => b.onclick = () => go(b.dataset.p));
  $('#navPw').onclick = () => { document.body.classList.remove('nav-open'); openChangePw(false); };
  const mini = on => { document.body.classList.toggle('nav-mini', on); $('#navMini .ico').textContent = on ? '⇥' : '⇤'; $('#navMini .t').textContent = on ? 'ขยายเมนู' : 'ย่อเมนู'; localStorage.setItem('icubed_navmini', on ? '1' : ''); };
  mini(!!localStorage.getItem('icubed_navmini'));
  $('#navMini').onclick = () => { mini(!document.body.classList.contains('nav-mini')); setTimeout(() => Object.values(S.charts).forEach(c => c.resize()), 320); };
  updateBadge();
}
function go(page, arg) {
  S.page = page; document.body.classList.remove('nav-open');
  $$('#sidebar .nav-item').forEach(b => b.classList.toggle('on', b.dataset.p === page));
  Object.values(S.charts).forEach(c => c.destroy()); S.charts = {};
  window.scrollTo(0, 0);
  return run(() => PAGES[page].fn(arg));
}
function updateBadge() {
  const b = $('#pendBadge'); if (!b) return;
  b.textContent = S.pendingCount; b.classList.toggle('hidden', !S.pendingCount);
  document.title = (S.pendingCount ? `(${S.pendingCount}) ` : '') + CFG.APP_NAME;
}

/* ---------- polling / alerts ---------- */
function startTimer() { stopTimer(); poll(); S.timer = setInterval(poll, Math.max(15, CFG.REFRESH_SEC) * 1000); }
function stopTimer() { if (S.timer) clearInterval(S.timer); S.timer = null; }
async function poll() {
  if (!S.user) return;
  let d; try { d = await call('poll', {}, { silent: true }); } catch (e) { return; }
  S.pendingCount = d.pending.length; updateBadge();
  let changed = false;
  if (S.seenPending) {
    const fresh = d.pending.filter(id => !S.seenPending.includes(id));
    if (fresh.length) { changed = true; beep(); toast(`🔔 มีการจองเตียงใหม่ ${fresh.length} รายการ`, 'ok'); }
  }
  if (S.seenMine) {
    d.mine.forEach(m => {
      const old = S.seenMine[m.id];
      if (old && old !== m.status && !(S.user.role === 'icu' && m.unit === S.user.unit)) { changed = true; beep(); toast(`📍 การจอง ${unitName(m.unit)} ของ ${m.patientName}: ${STATUS[m.status].t}`, m.status === 'REJECTED' ? 'err' : 'ok'); }
    });
  }
  S.seenPending = d.pending; S.seenMine = Object.fromEntries(d.mine.map(m => [m.id, m.status]));
  if (changed && ['list', 'dashboard', 'track'].includes(S.page) && $('#modal').classList.contains('hidden')) go(S.page);
}
function beep() {
  if (!CFG.SOUND_ALERT) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach(t => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.15, ctx.currentTime + t); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15); });
  } catch (e) { }
}

/* ======================================================================
   แดชบอร์ด
   ====================================================================== */
const shadowPlugin = {
  id: 'shadow3d',
  beforeDatasetsDraw(c) { const x = c.ctx; x.save(); x.shadowColor = 'rgba(15,23,42,.28)'; x.shadowBlur = 10; x.shadowOffsetX = 3; x.shadowOffsetY = 5; },
  afterDatasetsDraw(c) { c.ctx.restore(); }
};
function grad(ctx, color) {
  const g = ctx.createLinearGradient(0, 0, 0, 300);
  g.addColorStop(0, color); g.addColorStop(1, shade(color, -0.25)); return g;
}
function shade(hex, p) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(v + (p < 0 ? v * p : (255 - v) * p))));
  return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}
/* ตัวเลข/เปอร์เซ็นต์บนกราฟ — วาดเฉพาะที่มีพื้นที่พอ ไม่ให้ทับกัน */
function pill(ctx, text, x, y, bg, fg, size = 12) {
  ctx.font = `800 ${size}px Sarabun, sans-serif`;
  const w = ctx.measureText(text).width + 12, h = size + 8;
  ctx.fillStyle = bg; ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.fill(); ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + .5);
}
const valuePlugin = {
  id: 'vals',
  afterDatasetsDraw(c, _a, opt) {
    if (opt && opt.off) return;
    const ctx = c.ctx, type = c.config.type, horiz = c.options.indexAxis === 'y';
    const stacked = c.options.scales && c.options.scales.x && c.options.scales.x.stacked;
    ctx.save(); ctx.shadowColor = 'transparent';
    if (type === 'doughnut' || type === 'pie' || type === 'polarArea') {
      const ds = c.data.datasets[0], meta = c.getDatasetMeta(0);
      const total = ds.data.reduce((a, b) => a + (+b || 0), 0);
      if (opt && opt.empty) { ctx.restore(); return; }
      meta.data.forEach((el, i) => {
        const v = +ds.data[i]; if (!v || !c.getDataVisibility(i)) return;
        const p = el.getProps(['x', 'y', 'startAngle', 'endAngle', 'innerRadius', 'outerRadius'], true);
        const sweep = p.endAngle - p.startAngle; if (type !== 'polarArea' && sweep < .32) return;
        const a = (p.startAngle + p.endAngle) / 2, r = type === 'polarArea' ? p.outerRadius * .62 : (p.innerRadius + p.outerRadius) / 2;
        if (type === 'polarArea' && p.outerRadius < 28) return;
        pill(ctx, Math.round(v * 100 / total) + '%', p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, 'rgba(15,23,42,.72)', '#fff', 12);
      });
      if (type === 'doughnut' && opt && opt.center) {
        const m0 = meta.data[0]; if (m0) {
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#0f172a'; ctx.font = '800 30px Sarabun, sans-serif'; ctx.fillText(total.toLocaleString('th-TH'), m0.x, m0.y - 8);
          ctx.fillStyle = '#64748b'; ctx.font = '600 12.5px Sarabun, sans-serif'; ctx.fillText(opt.center, m0.x, m0.y + 16);
        }
      }
    } else if (type === 'bar') {
      const sums = [];
      c.data.datasets.forEach((ds, di) => {
        const meta = c.getDatasetMeta(di); if (meta.hidden) return;
        meta.data.forEach((el, i) => {
          const v = +ds.data[i]; if (!v) return;
          sums[i] = (sums[i] || 0) + v;
          const p = el.getProps(['x', 'y', 'base', 'width', 'height'], true);
          const len = horiz ? Math.abs(p.x - p.base) : Math.abs(p.base - p.y);
          if (stacked) { if (len >= 17 && (horiz ? p.height : p.width) >= 18) pill(ctx, String(v), horiz ? (p.x + p.base) / 2 : p.x, horiz ? p.y : (p.y + p.base) / 2, 'rgba(255,255,255,.88)', '#1e293b', 11); }
          else if (horiz) pill(ctx, String(v), p.x + 16, p.y, 'rgba(255,255,255,.92)', '#1e293b', 11);
          else pill(ctx, String(v), p.x, p.y - 12, 'rgba(255,255,255,.92)', '#1e293b', 11.5);
        });
      });
      if (stacked && opt && opt.totals) {
        const meta = c.getDatasetMeta(c.data.datasets.length - 1);
        sums.forEach((t, i) => {
          if (!t) return;
          let top = Infinity, right = -Infinity, cx = 0, cy = 0;
          c.data.datasets.forEach((_, di) => { const el = c.getDatasetMeta(di).data[i]; if (!el) return; const p = el.getProps(['x', 'y'], true); top = Math.min(top, p.y); right = Math.max(right, p.x); cx = p.x; cy = p.y; });
          if (horiz) pill(ctx, 'รวม ' + t, right + 26, cy, '#6d28d9', '#fff', 11);
          else pill(ctx, 'รวม ' + t, cx, top - 13, '#6d28d9', '#fff', 11);
        });
      }
    } else if (type === 'line') {
      const meta = c.getDatasetMeta(0), ds = c.data.datasets[0]; if (!meta || meta.hidden) { ctx.restore(); return; }
      const gap = meta.data.length > 1 ? Math.abs(meta.data[1].x - meta.data[0].x) : 99;
      meta.data.forEach((el, i) => { const v = +ds.data[i]; if (!v || (gap < 22 && v < Math.max(...ds.data))) return; pill(ctx, String(v), el.x, el.y - 14, ds.borderColor, '#fff', 11); });
    }
    ctx.restore();
  }
};
function chartBase() {
  if (!window.Chart) return false;
  if (!chartBase.ok) { Chart.register(valuePlugin); chartBase.ok = true; }
  Chart.defaults.font.family = 'Sarabun'; Chart.defaults.font.size = 13; Chart.defaults.color = '#475569';
  Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(30,27,75,.92)'; Chart.defaults.plugins.tooltip.padding = 10; Chart.defaults.plugins.tooltip.cornerRadius = 10;
  return true;
}

function helloHTML(stats) {
  const h = new Date().getHours(), greet = h < 12 ? 'สวัสดีตอนเช้าค่ะ' : h < 17 ? 'สวัสดีตอนบ่ายค่ะ' : 'สวัสดีตอนเย็นค่ะ';
  return `<div class="hello rise"><div class="mini">${NURSE_SVG}</div>
    <div><h2>${greet} ${esc(S.user.displayName)} 👋</h2><p>${new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${esc(ROLE_T[S.user.role])} ${esc(myUnitLabel())}</p></div>
    ${stats ? `<div class="hs">${stats.map(([v, l]) => `<div><b data-count="${v}">0</b><small>${l}</small></div>`).join('')}</div>` : ''}</div>`;
}
function countUp(root = document) {
  $$('[data-count]', root).forEach(el => {
    const end = parseFloat(el.dataset.count) || 0, suf = el.dataset.suf || '', t0 = performance.now(), dur = 900;
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(end * e).toLocaleString('th-TH') + suf; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
const delay = i => `style="animation-delay:${(i * 0.06).toFixed(2)}s"`;

async function pgDashboard() {
  S.dashF = S.dashF || { from: addDays(today(), -29), to: today(), unit: S.user.role === 'icu' ? S.user.unit : '' };
  const f = S.dashF;
  main().innerHTML = `<div id="helloBox"></div>
    <div class="filters card rise">
      <label class="fld"><span>ตั้งแต่วันที่</span><input type="date" id="dFrom" value="${f.from}"></label>
      <label class="fld"><span>ถึงวันที่</span><input type="date" id="dTo" value="${f.to}"></label>
      <label class="fld"><span>หน่วย ICU</span><select id="dUnit"><option value="">ทุกหน่วย</option>${S.units.map(u => `<option value="${u.code}" ${f.unit === u.code ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <div class="tabs" style="margin:0">${[[7, '7 วัน'], [30, '30 วัน'], [90, '90 วัน'], [365, '1 ปี']].map(([n, t]) => `<button class="tab" data-days="${n}">${t}</button>`).join('')}</div>
    </div>
    <div id="dash"><div class="empty">กำลังโหลด…</div></div>`;
  const reload = () => { f.from = $('#dFrom').value; f.to = $('#dTo').value; f.unit = $('#dUnit').value; go('dashboard'); };
  ['#dFrom', '#dTo', '#dUnit'].forEach(s => $(s).onchange = reload);
  $$('[data-days]').forEach(b => b.onclick = () => { $('#dFrom').value = addDays(today(), -(+b.dataset.days - 1)); $('#dTo').value = today(); reload(); });

  const [rowsAll, units] = await Promise.all([call('stats', { filter: { from: f.from, to: f.to } }, { silent: true }), call('units', {}, { silent: true })]);
  S.units = units;
  const active = rowsAll.filter(r => ACTIVE.includes(r.status));
  let rows = rowsAll.filter(r => r.createdAt.slice(0, 10) >= f.from && r.createdAt.slice(0, 10) <= f.to);
  if (f.unit) rows = rows.filter(r => r.unit === f.unit);
  const cnt = st => rows.filter(r => r.status === st).length;
  const okN = rows.filter(r => OK_STATUSES.includes(r.status)).length;
  const rejN = cnt('REJECTED'), canN = cnt('CANCELLED');
  const pendNow = active.filter(r => r.status === 'PENDING' && (!f.unit || r.unit === f.unit)).length;
  const accNow = active.filter(r => r.status === 'ACCEPTED' && (!f.unit || r.unit === f.unit)).length;
  const respT = avg(rows.filter(r => r.respondAt).map(r => hrs(r.createdAt, r.respondAt)));
  const waitT = avg(rows.filter(r => r.admitAt).map(r => hrs(r.createdAt, r.admitAt)));
  const totalCap = units.reduce((s, u) => s + u.capacity, 0), totalOcc = units.reduce((s, u) => s + u.occupied, 0);
  $('#helloBox').innerHTML = helloHTML([[totalCap - totalOcc, 'เตียงว่างขณะนี้'], [pendNow, 'รอตอบรับ'], [accNow, 'รอย้ายเข้า']]);
  let i = 0;
  const kpi = (cls, v, l, ic, suf = '', text) => `<div class="kpi ${cls} rise" ${delay(i++)}><div class="v">${text != null ? esc(text) : `<span data-count="${v}" data-suf="${suf}">0</span>`}</div><div class="l">${l}</div><span class="i">${ic}</span></div>`;

  $('#dash').innerHTML = `
    <div class="kpis">
      ${kpi('', rows.length, 'จองทั้งหมดในช่วงนี้', '📝')}
      ${kpi('amber', pendNow, 'รอตอบรับ (ขณะนี้)', '⏳')}
      ${kpi('blue', accNow, 'ตอบรับแล้ว รอย้าย', '🚑')}
      ${kpi('green', okN, 'ตอบรับ / รับเข้า', '✅')}
      ${kpi('red', rejN, 'ไม่รับ', '⛔')}
      ${kpi('gray', canN, 'ยกเลิกโดยผู้จอง', '↩️')}
      ${kpi('violet', pct(okN, okN + rejN), 'อัตราการตอบรับ', '📈', '%')}
      ${kpi('cyan', 0, 'เฉลี่ย จอง → ตอบกลับ', '⏱️', '', fmtDur(respT))}
      ${kpi('cyan', 0, 'เฉลี่ย จอง → ได้เตียง', '🛏️', '', fmtDur(waitT))}
    </div>
    <div class="card rise" style="margin-bottom:18px">
      <h3>สถานะเตียง ICU ขณะนี้ <small class="muted" style="font-weight:500">ใช้อยู่ ${totalOcc}/${totalCap} · ว่าง ${totalCap - totalOcc} เตียง</small></h3>
      ${bedBoard(units, active)}
    </div>
    <div class="grid g2" style="margin-bottom:18px">
      <div class="card rise"><h3>การจองแยกตามหน่วย ICU และสถานะ</h3><div class="chart-box"><canvas id="chUnit"></canvas></div></div>
      <div class="card rise"><h3>เหตุผลการไม่รับ / ยกเลิก</h3><div class="chart-box"><canvas id="chReason"></canvas></div></div>
    </div>
    <div class="card rise" style="margin-bottom:18px"><h3>แนวโน้มการจองรายวัน</h3><div class="chart-box" style="height:260px"><canvas id="chTrend"></canvas></div></div>
    <div class="grid g-cc" style="margin-bottom:18px">
      <div class="card rise"><div class="cc-head"><h3 style="margin:0">📉 Control Chart การจองเตียง (c-chart)</h3>
          <div class="cc-ctl"><select id="ccScope"></select><div class="seg" id="ccPeriod"><button data-v="day" class="on">รายวัน</button><button data-v="week">รายสัปดาห์</button></div></div></div>
        <div class="cc-stats" id="ccStats"></div>
        <div class="chart-box" style="height:300px"><canvas id="chControl"></canvas></div>
        <div class="cc-note" id="ccNote"></div></div>
      <div class="card rise"><h3>🏆 จองที่ไหนมากที่สุด</h3>
        <div class="seg seg-full" id="rkTab"><button data-v="unit" class="on">ICU ที่ถูกจอง</button><button data-v="ward">หน่วยงานที่ขอจอง</button></div>
        <div id="rkList" class="rank"></div><p class="muted" style="font-size:12.5px;margin:8px 0 0">💡 กดที่รายการเพื่อดู Control Chart ของหน่วยนั้น</p></div>
    </div>
    <div class="grid g3" style="margin-bottom:18px">
      <div class="card rise"><h3>ช่วงเวลาที่มีการจอง</h3><div class="chart-box"><canvas id="chHour"></canvas></div></div>
      <div class="card rise"><h3>หน่วยงานที่ขอจองมากที่สุด</h3><div class="chart-box"><canvas id="chWard"></canvas></div></div>
      <div class="card rise"><h3>เวลาเฉลี่ยรายหน่วย (ชั่วโมง)</h3><div class="chart-box"><canvas id="chResp"></canvas></div></div>
    </div>
    <div class="card rise" style="margin-bottom:18px"><h3>ความหนาแน่นการจอง (วันในสัปดาห์ × หน่วย ICU)</h3><div class="tbl-wrap">${heatmap(rows)}</div></div>
    <div class="grid g2">
      <div class="card rise"><h3>สรุปรายหน่วย ICU</h3><div class="tbl-wrap">${unitTable(rows)}</div></div>
      <div class="card rise"><h3>หน่วยงานที่ขอจองเตียง</h3><div class="tbl-wrap">${wardTable(rows)}</div></div>
    </div>`;
  countUp(main());
  try { drawDashCharts(rows, f); } catch (e) { console.error('dashboard charts', e); }
  try { initControl(rows, f); } catch (e) { console.error('control chart', e); $('#ccNote') && ($('#ccNote').textContent = 'แสดง Control Chart ไม่สำเร็จ: ' + e.message); }
}

/* ---------- Control Chart (c-chart: CL = c̄, UCL/LCL = c̄ ± 3√c̄) + อันดับที่จองมากที่สุด ---------- */
function initControl(rows, f) {
  const st = S.cc = S.cc || { scope: 'all', period: 'day', rank: 'unit' };
  const wards = Object.entries(rows.reduce((m, r) => (m[r.fromWard] = (m[r.fromWard] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]);
  const units = S.units.filter(u => rows.some(r => r.unit === u.code));
  if (!['all'].concat(units.map(u => 'u:' + u.code), wards.map(w => 'w:' + w[0])).includes(st.scope)) st.scope = 'all';
  $('#ccScope').innerHTML = `<option value="all">ทุกการจอง (ภาพรวม)</option><optgroup label="ICU ที่ถูกจอง">${units.map(u => `<option value="u:${u.code}">${esc(u.name)}</option>`).join('')}</optgroup>
    <optgroup label="หน่วยงานที่ขอจอง">${wards.map(([w]) => `<option value="w:${esc(w)}">${esc(w)}</option>`).join('')}</optgroup>`;
  $('#ccScope').value = st.scope;
  $('#ccScope').onchange = e => { st.scope = e.target.value; drawControl(rows, f); drawRank(rows); };
  $$('#ccPeriod button').forEach(b => { b.classList.toggle('on', b.dataset.v === st.period); b.onclick = () => { st.period = b.dataset.v; $$('#ccPeriod button').forEach(x => x.classList.toggle('on', x === b)); drawControl(rows, f); }; });
  $$('#rkTab button').forEach(b => { b.classList.toggle('on', b.dataset.v === st.rank); b.onclick = () => { st.rank = b.dataset.v; $$('#rkTab button').forEach(x => x.classList.toggle('on', x === b)); drawRank(rows); }; });
  drawControl(rows, f); drawRank(rows);
}

function drawRank(rows) {
  const st = S.cc, total = rows.length || 1;
  const list = st.rank === 'unit'
    ? S.units.map(u => ['u:' + u.code, u.name, rows.filter(r => r.unit === u.code).length]).filter(x => x[2])
    : Object.entries(rows.reduce((m, r) => (m[r.fromWard] = (m[r.fromWard] || 0) + 1, m), {})).map(([w, n]) => ['w:' + w, w, n]);
  list.sort((a, b) => b[2] - a[2]);
  const max = list.length ? list[0][2] : 1, medal = ['🥇', '🥈', '🥉'];
  $('#rkList').innerHTML = list.length ? list.slice(0, 10).map(([key, name, n], i) => `<button class="rk ${st.scope === key ? 'on' : ''} ${i < 3 ? 'top' + i : ''}" data-k="${esc(key)}" style="animation-delay:${i * .05}s">
      <span class="md">${medal[i] || i + 1}</span><span class="nm">${esc(name)}</span>
      <span class="br"><i style="width:${(n * 100 / max).toFixed(1)}%"></i></span><span class="ct"><b>${n}</b> <small>${pct(n, total)}%</small></span></button>`).join('')
    : '<div class="empty">ยังไม่มีข้อมูล</div>';
  $$('#rkList .rk').forEach(b => b.onclick = () => {
    S.cc.scope = S.cc.scope === b.dataset.k ? 'all' : b.dataset.k; $('#ccScope').value = S.cc.scope; drawControl(rows, S.dashF); drawRank(rows);
    $('#chControl').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

function drawControl(rows, f) {
  const st = S.cc;
  const sub = st.scope === 'all' ? rows : st.scope.startsWith('u:') ? rows.filter(r => r.unit === st.scope.slice(2)) : rows.filter(r => r.fromWard === st.scope.slice(2));
  const scopeName = st.scope === 'all' ? 'ทุกการจอง' : st.scope.startsWith('u:') ? unitName(st.scope.slice(2)) : st.scope.slice(2);
  // แบ่งช่วงเวลา
  const keyOf = d => { if (st.period === 'day') return d; const x = parseDT(d), dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const keys = []; for (let d = f.from; d <= f.to && keys.length < 400; d = addDays(d, 1)) { const k = keyOf(d); if (!keys.includes(k)) keys.push(k); }
  const counts = keys.map(k => sub.filter(r => keyOf(r.createdAt.slice(0, 10)) === k).length);
  const n = counts.length, cbar = n ? counts.reduce((a, b) => a + b, 0) / n : 0, sd = Math.sqrt(cbar);
  const ucl = cbar + 3 * sd, lcl = Math.max(0, cbar - 3 * sd), u2 = cbar + 2 * sd;
  // กฎตรวจจับ: เกิน UCL, ต่ำกว่า LCL, 8 จุดติดกันเหนือค่าเฉลี่ย (shift)
  const flag = counts.map(() => '');
  counts.forEach((v, i) => { if (v > ucl || (lcl > 0 && v < lcl)) flag[i] = 'out'; });
  let run = 0; counts.forEach((v, i) => { run = v > cbar ? run + 1 : 0; if (run >= 8) for (let j = i - run + 1; j <= i; j++) if (!flag[j]) flag[j] = 'shift'; });
  const outN = flag.filter(x => x === 'out').length, shiftN = flag.filter(x => x === 'shift').length;
  const mx = Math.max(...counts, 0), mxI = counts.indexOf(mx);
  const lab = k => { const d = parseDT(k); return (st.period === 'week' ? 'สัปดาห์ ' : '') + d.getDate() + '/' + (d.getMonth() + 1); };
  $('#ccStats').innerHTML = [
    ['รวม', sub.length, 'v'], ['ค่าเฉลี่ย (CL)', cbar.toFixed(2), 'b'], ['UCL', ucl.toFixed(2), 'r'], ['LCL', lcl.toFixed(2), 'g'], [st.period === 'week' ? 'สูงสุด (สัปดาห์)' : 'สูงสุด', mx + (mx ? ` (${lab(keys[mxI]).replace('สัปดาห์ ', '')})` : ''), 'a']]
    .map(([l, v, c]) => `<div class="cs ${c}"><small>${l}</small><b>${v}</b></div>`).join('');
  $('#ccNote').innerHTML = `<b>${esc(scopeName)}</b> · ${st.period === 'day' ? 'รายวัน' : 'รายสัปดาห์'} ${n} ช่วง · ${outN ? `<span class="bad">⚠️ เกินขีดควบคุม ${outN} ช่วง</span>` : '<span class="ok">✅ อยู่ในขีดควบคุมทุกช่วง</span>'}${shiftN ? ` · <span class="warn">📈 สูงกว่าค่าเฉลี่ยต่อเนื่อง ≥8 ช่วง (shift) ${shiftN} จุด</span>` : ''}`;
  const col = flag.map(x => x === 'out' ? '#e11d48' : x === 'shift' ? '#f59e0b' : '#7c3aed');
  if (S.charts.cc) { S.charts.cc.destroy(); delete S.charts.cc; }
  if (!chartBase()) { $('#chControl').parentElement.innerHTML = '<div class="empty">⚠️ โหลดไลบรารีกราฟไม่สำเร็จ — กด Ctrl+F5 เพื่อโหลดหน้าใหม่</div>'; return; }
  const cx = $('#chControl').getContext('2d');
  const area = cx.createLinearGradient(0, 0, 0, 300); area.addColorStop(0, 'rgba(124,58,237,.22)'); area.addColorStop(1, 'rgba(124,58,237,0)');
  const flat = (v, label, color, dash) => ({ label, data: keys.map(() => +v.toFixed(2)), borderColor: color, borderWidth: 2, borderDash: dash, pointRadius: 0, pointHoverRadius: 0, fill: false, tension: 0 });
  S.charts.cc = new Chart(cx, {
    type: 'line', plugins: [shadowPlugin, ccLinePlugin],
    data: { labels: keys.map(lab), datasets: [
      { label: 'จำนวนการจอง', data: counts, borderColor: '#7c3aed', backgroundColor: area, fill: true, tension: .25, borderWidth: 3, pointRadius: counts.map((_, i) => flag[i] ? 6.5 : 4), pointBackgroundColor: col, pointBorderColor: '#fff', pointBorderWidth: 2, pointHoverRadius: 8 },
      flat(ucl, `UCL ${ucl.toFixed(2)}`, '#e11d48', [7, 5]), flat(u2, `+2σ ${u2.toFixed(2)}`, '#fb923c', [2, 4]), flat(cbar, `CL ${cbar.toFixed(2)}`, '#059669', []), flat(lcl, `LCL ${lcl.toFixed(2)}`, '#2563eb', [7, 5])] },
    options: { maintainAspectRatio: false, layout: { padding: { top: 18, right: 66 } }, interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: 11.5 } } }, y: { beginAtZero: true, grace: '10%', suggestedMax: Math.ceil(ucl + 1), ticks: { precision: 0 } } },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 14, usePointStyle: false, padding: 12, font: { size: 12 } } },
        tooltip: { callbacks: { afterBody: it => { const i = it[0].dataIndex; return flag[i] === 'out' ? '⚠️ เกินขีดควบคุม' : flag[i] === 'shift' ? '📈 อยู่ในช่วง shift' : ''; } } } } }
  });
}
/* ป้ายชื่อเส้น CL/UCL/LCL ที่ปลายขวา */
const ccLinePlugin = {
  id: 'ccLines',
  afterDatasetsDraw(c) {
    const ctx = c.ctx, area = c.chartArea; ctx.save();
    c.data.datasets.slice(1).forEach((ds, k) => {
      const meta = c.getDatasetMeta(k + 1); if (meta.hidden || !meta.data.length) return;
      const y = meta.data[meta.data.length - 1].y, name = ds.label.split(' ')[0]; if (name === '+2σ') return;
      pill(ctx, `${name} ${ds.data[0]}`, area.right + 34, y, ds.borderColor, '#fff', 10.5);
    });
    ctx.restore();
  }
};

function bedBoard(units, active) {
  return `<div class="beds">${units.map((u, i) => {
    const free = Math.max(0, u.capacity - u.occupied), p = Math.min(100, pct(u.occupied, u.capacity));
    const pend = active.filter(r => r.unit === u.code && r.status === 'PENDING').length;
    const acc = active.filter(r => r.unit === u.code && r.status === 'ACCEPTED').length;
    const cls = free <= 0 ? 'full' : free <= 2 ? 'low' : 'ok';
    const col = cls === 'full' ? '#ef4444' : cls === 'low' ? '#f59e0b' : '#14b8a6';
    return `<div class="bed ${cls} rise" ${delay(i)}><div class="ring" style="--p:${p};--c:${col}"><div><b>${free}</b><small>ว่าง</small></div></div>
      <div class="bi"><div class="name">${esc(u.name)}</div><div class="occ">ใช้ ${u.occupied}/${u.capacity} เตียง · <b>${p}%</b></div>
      <div class="meta"><span class="m-p">⏳ รอตอบรับ ${pend}</span><span class="m-a">🚑 รอย้าย ${acc}</span></div></div></div>`;
  }).join('')}</div>`;
}

function heatmap(rows) {
  const days = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];
  const units = S.units.filter(u => rows.some(r => r.unit === u.code));
  if (!units.length) return '<div class="empty">ยังไม่มีข้อมูล</div>';
  const m = {}; let max = 1;
  rows.forEach(r => { const d = parseDT(r.createdAt); if (!d) return; const k = r.unit + '|' + ((d.getDay() + 6) % 7); m[k] = (m[k] || 0) + 1; max = Math.max(max, m[k]); });
  return `<table class="heat"><tr><th></th>${days.map(d => `<th>${d}</th>`).join('')}<th>รวม</th></tr>${units.map(u => {
    const vals = days.map((_, i) => m[u.code + '|' + i] || 0);
    return `<tr><th>${esc(u.name)}</th>${vals.map(v => `<td><span style="--a:${(v / max).toFixed(2)}" class="${v / max > .55 ? 'hot' : ''}">${v || ''}</span></td>`).join('')}<td class="tot">${vals.reduce((a, b) => a + b, 0)}</td></tr>`;
  }).join('')}</table>`;
}

function unitTable(rows) {
  const body = S.units.map(u => {
    const r = rows.filter(x => x.unit === u.code); if (!r.length) return '';
    const ok = r.filter(x => OK_STATUSES.includes(x.status)).length, rej = r.filter(x => x.status === 'REJECTED').length;
    return `<tr><td><b>${esc(u.name)}</b></td><td class="num">${r.length}</td><td class="num">${ok}</td><td class="num">${rej}</td><td class="num">${pct(ok, ok + rej)}%</td>
      <td class="num">${fmtDur(avg(r.filter(x => x.respondAt).map(x => hrs(x.createdAt, x.respondAt))))}</td>
      <td class="num">${fmtDur(avg(r.filter(x => x.admitAt).map(x => hrs(x.createdAt, x.admitAt))))}</td></tr>`;
  }).join('');
  return body ? `<table class="tbl"><tr><th>หน่วย</th><th class="num">จอง</th><th class="num">รับ</th><th class="num">ไม่รับ</th><th class="num">%รับ</th><th class="num">ตอบกลับเฉลี่ย</th><th class="num">ได้เตียงเฉลี่ย</th></tr>${body}</table>` : '<div class="empty">ยังไม่มีข้อมูล</div>';
}

function wardTable(rows) {
  const m = {};
  rows.forEach(r => { const w = m[r.fromWard] = m[r.fromWard] || { n: 0, ok: 0, rej: 0, can: 0 }; w.n++; if (OK_STATUSES.includes(r.status)) w.ok++; if (r.status === 'REJECTED') w.rej++; if (r.status === 'CANCELLED') w.can++; });
  const list = Object.entries(m).sort((a, b) => b[1].n - a[1].n).slice(0, 15);
  return list.length ? `<table class="tbl"><tr><th>หน่วยงาน</th><th class="num">จอง</th><th class="num">รับ</th><th class="num">ไม่รับ</th><th class="num">ยกเลิก</th></tr>${list.map(([w, v]) => `<tr><td>${esc(w)}</td><td class="num">${v.n}</td><td class="num">${v.ok}</td><td class="num">${v.rej}</td><td class="num">${v.can}</td></tr>`).join('')}</table>` : '<div class="empty">ยังไม่มีข้อมูล</div>';
}

function reasonCounts(rows) {
  const m = {};
  rows.filter(r => CLOSED_NEG.includes(r.status) && r.reason).forEach(r => { m[r.reason] = (m[r.reason] || 0) + 1; });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}
const PALETTE = ['#8b5cf6', '#3b82f6', '#10b981', '#06b6d4', '#a855f7', '#22c55e', '#6366f1', '#14b8a6', '#f59e0b', '#f43f5e'];

function drawDashCharts(rows, f) {
  if (!chartBase()) return;
  const narrow = window.innerWidth < 760;
  const legend = (pos = 'bottom') => ({ position: narrow ? 'bottom' : pos, labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, padding: 12, font: { size: 12 } } });
  const xTicks = { maxRotation: 0, autoSkip: true, autoSkipPadding: 12, font: { size: 12 } };
  const units = S.units.filter(u => !f.unit || u.code === f.unit);
  const cu = $('#chUnit').getContext('2d');
  S.charts.unit = new Chart(cu, {
    type: 'bar', plugins: [shadowPlugin],
    data: { labels: units.map(u => u.name), datasets: Object.keys(STATUS).map(st => ({ label: STATUS[st].t, backgroundColor: grad(cu, STATUS[st].color), borderRadius: 6, borderSkipped: false, maxBarThickness: 46, data: units.map(u => rows.filter(r => r.unit === u.code && r.status === st).length) })) },
    options: { maintainAspectRatio: false, layout: { padding: { top: 22 } }, scales: { x: { stacked: true, grid: { display: false }, ticks: xTicks }, y: { stacked: true, beginAtZero: true, grace: '12%', ticks: { precision: 0 } } }, plugins: { legend: legend(), vals: { totals: true } } }
  });
  const rc = reasonCounts(rows);
  S.charts.reason = new Chart($('#chReason'), {
    type: 'doughnut', plugins: [shadowPlugin],
    data: { labels: rc.length ? rc.map(x => `${x[0]} · ${x[1]} (${pct(x[1], rc.reduce((a, b) => a + b[1], 0))}%)`) : ['ยังไม่มีข้อมูล'], datasets: [{ data: rc.length ? rc.map(x => x[1]) : [1], backgroundColor: rc.length ? PALETTE : ['#e2e8f0'], borderWidth: 3, borderColor: '#fff', hoverOffset: 14 }] },
    options: { maintainAspectRatio: false, cutout: '56%', layout: { padding: 12 }, plugins: { legend: legend('right'), vals: { center: 'ไม่รับ/ยกเลิก', empty: !rc.length } } }
  });
  const days = []; for (let d = f.from; d <= f.to && days.length < 400; d = addDays(d, 1)) days.push(d);
  const ct = $('#chTrend').getContext('2d');
  const area = ct.createLinearGradient(0, 0, 0, 250); area.addColorStop(0, 'rgba(20,184,166,.38)'); area.addColorStop(1, 'rgba(20,184,166,0)');
  S.charts.trend = new Chart(ct, {
    type: 'line', plugins: [shadowPlugin],
    data: {
      labels: days.map(d => { const x = parseDT(d); return x.getDate() + '/' + (x.getMonth() + 1); }),
      datasets: [
        { label: 'จอง', data: days.map(d => rows.filter(r => r.createdAt.startsWith(d)).length), borderColor: '#0d9488', backgroundColor: area, fill: true, tension: .35, pointRadius: 2.5, borderWidth: 3 },
        { label: 'ได้รับเข้า ICU', data: days.map(d => rows.filter(r => (r.admitAt || '').startsWith(d)).length), borderColor: '#22c55e', tension: .35, pointRadius: 2.5, borderWidth: 3 },
        { label: 'ไม่รับ/ยกเลิก', data: days.map(d => rows.filter(r => CLOSED_NEG.includes(r.status) && r.createdAt.startsWith(d)).length), borderColor: '#f43f5e', tension: .35, pointRadius: 2.5, borderWidth: 3 }
      ]
    },
    options: { maintainAspectRatio: false, layout: { padding: { top: 18 } }, interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, ticks: xTicks }, y: { beginAtZero: true, grace: '15%', ticks: { precision: 0 } } }, plugins: { legend: legend() } }
  });
  // ช่วงเวลา (4 ชั่วโมง/ช่วง เพื่อไม่ให้ป้ายแน่น)
  const slots = ['00-04', '04-08', '08-12', '12-16', '16-20', '20-24'];
  const hc = $('#chHour').getContext('2d');
  S.charts.hour = new Chart(hc, {
    type: 'bar', plugins: [shadowPlugin],
    data: { labels: slots.map(x => x + ' น.'), datasets: [{ label: 'จำนวนจอง', data: slots.map((_, i) => rows.filter(r => { const d = parseDT(r.createdAt); return d && Math.floor(d.getHours() / 4) === i; }).length), backgroundColor: grad(hc, '#8b5cf6'), borderRadius: 8, maxBarThickness: 40 }] },
    options: { maintainAspectRatio: false, layout: { padding: { top: 20 } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, font: { size: 11 } } }, y: { beginAtZero: true, grace: '12%', ticks: { precision: 0 } } }, plugins: { legend: { display: false } } }
  });
  const wm = {}; rows.forEach(r => wm[r.fromWard] = (wm[r.fromWard] || 0) + 1);
  const wl = Object.entries(wm).sort((a, b) => b[1] - a[1]).slice(0, 6);
  S.charts.ward = new Chart($('#chWard'), {
    type: 'polarArea', plugins: [shadowPlugin],
    data: { labels: wl.length ? wl.map(x => `${x[0]} ${pct(x[1], rows.length)}%`) : ['ยังไม่มีข้อมูล'], datasets: [{ data: wl.length ? wl.map(x => x[1]) : [1], backgroundColor: (wl.length ? PALETTE : ['#e2e8f0']).map(c => c + 'cc'), borderColor: '#fff', borderWidth: 2 }] },
    options: { maintainAspectRatio: false, scales: { r: { ticks: { display: false }, grid: { color: '#e2e8f0' } } }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, usePointStyle: true, padding: 8, font: { size: 11.5 } } }, vals: { empty: !wl.length } } }
  });
  const ru = units.filter(u => rows.some(r => r.unit === u.code));
  const rc2 = $('#chResp').getContext('2d');
  S.charts.resp = new Chart(rc2, {
    type: 'bar', plugins: [shadowPlugin],
    data: { labels: ru.map(u => u.name), datasets: [
      { label: 'จอง→ตอบกลับ', data: ru.map(u => +(avg(rows.filter(r => r.unit === u.code && r.respondAt).map(r => hrs(r.createdAt, r.respondAt))) || 0).toFixed(1)), backgroundColor: '#06b6d4', borderRadius: 6, maxBarThickness: 16 },
      { label: 'จอง→ได้เตียง', data: ru.map(u => +(avg(rows.filter(r => r.unit === u.code && r.admitAt).map(r => hrs(r.createdAt, r.admitAt))) || 0).toFixed(1)), backgroundColor: '#f59e0b', borderRadius: 6, maxBarThickness: 16 }] },
    options: { maintainAspectRatio: false, indexAxis: 'y', layout: { padding: { right: 26 } }, scales: { x: { beginAtZero: true, grace: '18%' }, y: { grid: { display: false }, ticks: { font: { size: 12 } } } }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, usePointStyle: true, padding: 10, font: { size: 11.5 } } } } }
  });
}

/* ======================================================================
   ลายเซ็นอิเล็กทรอนิกส์
   ====================================================================== */
function sigHTML(k, label, req, pre) {
  return `<div class="sigbox" data-sig="${k}" data-img="${esc(pre && pre.img || '')}">
    <div class="sig-top"><span class="fld-label">✍️ ${esc(label)}${req ? '<b class="req">*</b>' : ''}</span>
      <div class="sig-tools"><label class="btn sm">📎 แนบรูปลายเซ็น<input type="file" accept="image/*" hidden data-sfile></label><button type="button" class="btn sm" data-sclear>ล้าง</button></div></div>
    <div class="sig-pad"><canvas></canvas><span class="sig-hint">เซ็นชื่อในกรอบนี้ (นิ้ว / ปากกา / เมาส์)</span><span class="sig-line"></span></div>
    <input class="sig-name" data-sname placeholder="( ชื่อ - สกุล ตัวบรรจง )" value="${esc(pre && pre.name || '')}">
  </div>`;
}
function initSigs(root) { $$('.sigbox', root).forEach(initSig); }
function initSig(box) {
  const cv = $('canvas', box), W = 600, H = 170; cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const setPen = () => { ctx.lineWidth = 2.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b2a6b'; ctx.fillStyle = '#0b2a6b'; };
  setPen();
  box._ink = false;
  const mark = () => { box._ink = true; box.classList.add('has-ink'); };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  let drawing = false, last;
  cv.addEventListener('pointerdown', e => { e.preventDefault(); drawing = true; cv.setPointerCapture(e.pointerId); last = pos(e); ctx.beginPath(); ctx.arc(last[0], last[1], 1.3, 0, 7); ctx.fill(); mark(); });
  cv.addEventListener('pointermove', e => { if (!drawing) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; });
  ['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, () => drawing = false));
  $('[data-sclear]', box).onclick = () => { ctx.clearRect(0, 0, W, H); box._ink = false; box.classList.remove('has-ink'); };
  $('[data-sfile]', box).onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image();
    img.onload = () => { ctx.clearRect(0, 0, W, H); const s = Math.min(W / img.width, H / img.height); const w = img.width * s, h = img.height * s; ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); mark(); URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(f); e.target.value = '';
  };
  if (box.dataset.img) { const img = new Image(); img.onload = () => { ctx.drawImage(img, 0, 0, W, H); mark(); }; img.src = box.dataset.img; }
  box.getSig = () => ({ name: $('[data-sname]', box).value.trim(), img: box._ink ? exportSig(cv) : '' });
}
function exportSig(cv) {
  let d = cv.toDataURL('image/png');
  if (d.length > 45000) {
    const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(cv, 0, 0);
    for (let q = 0.85; q > 0.2; q -= 0.15) { d = c.toDataURL('image/jpeg', q); if (d.length <= 45000) break; }
  }
  return d;
}

/* ======================================================================
   แบบฟอร์มจองเตียง (หน้าตาตามใบจองกระดาษของแต่ละหน่วย)
   ====================================================================== */
async function pgNew(arg) {
  if (arg && arg.unit) return renderForm(arg.unit, arg.prefill, arg.mode);
  const [units, stats] = await Promise.all([call('units', {}, { silent: true }), call('stats', { filter: { from: today(), to: today() } }, { silent: true })]);
  S.units = units;
  main().innerHTML = `
    <div class="page-head"><div><h2>จองเตียง ICU</h2><p class="muted">เลือกหน่วย ICU ที่ต้องการจอง ระบบจะเปิดใบจองของหน่วยนั้น</p></div></div>
    <div class="unit-pick">${units.filter(u => !(S.user.role === 'icu' && S.user.unit === u.code)).map(u => {
      const free = u.capacity - u.occupied, q = stats.filter(r => r.unit === u.code && ACTIVE.includes(r.status)).length;
      const draft = getDraft(u.code);
      return `<button class="unit-card u${unitIdx(u.code)}" data-u="${u.code}"><div class="n">${esc(u.name)}</div><div class="f">${esc(u.fullName)}</div>
        <div class="s"><span>🛏 ว่าง ${Math.max(0, free)}/${u.capacity}</span><span>⏳ คิวรอ ${q}</span>${draft ? '<span>💾 มีร่าง</span>' : ''}</div></button>`;
    }).join('')}</div>`;
  $$('.unit-card').forEach(b => b.onclick = () => renderForm(b.dataset.u));
}

/* -- ร่างใบจอง (เก็บในเครื่อง) -- */
const draftKey = unit => `icubed_draft_${S.user.username}_${unit}`;
function getDraft(unit) { try { return JSON.parse(localStorage.getItem(draftKey(unit))); } catch (e) { return null; } }
function setDraft(unit, d) { try { localStorage.setItem(draftKey(unit), JSON.stringify(d)); return true; } catch (e) { return false; } }
function delDraft(unit) { localStorage.removeItem(draftKey(unit)); }

function sections(fields) {
  const out = []; let cur = null;
  fields.forEach(f => { if (f.type === 'h') { cur = { h: f, fields: [] }; out.push(cur); } else { if (!cur) { cur = { h: { label: '', color: 'slate' }, fields: [] }; out.push(cur); } cur.fields.push(f); } });
  return out;
}
const showAttr = f => f.showIf ? ` data-showk="${f.showIf.k}" data-showv="${esc(f.showIf.eq)}"` : '';

function fieldHTML(f, v, pre) {
  const w = f.w || 'full', req = f.req ? '<b class="req">*</b>' : '';
  const lab = f.label ? `<span>${esc(f.label)}${req}</span>` : (f.req ? `<span>เลือกอย่างน้อย 1 ข้อ${req}</span>` : '');
  const wrap = (inner, cls = w) => `<div class="fld ${cls}" data-f="${f.k}" data-type="${f.type}"${showAttr(f)}>${lab}${inner}</div>`;
  const id = 'f_' + f.k;
  switch (f.type) {
    case 'textarea': return wrap(`<textarea rows="${f.rows || 2}" data-in>${esc(v || '')}</textarea>`, 'full');
    case 'select': return wrap(`<select data-in>${f.options.map(([val, t]) => `<option value="${val}" ${(v || 'normal') === val ? 'selected' : ''}>${t}</option>`).join('')}</select>`);
    case 'datetime': return wrap(`<input type="datetime-local" data-in value="${esc(toInputDT(v))}">`);
    case 'text': case 'number': case 'date': case 'time':
      return wrap(`<input type="${f.type}" data-in value="${esc(v || '')}" ${f.type === 'number' ? 'step="any"' : ''}>`);
    case 'ward':
      return S.user.role === 'admin'
        ? wrap(`<input data-in id="fromWardIn" value="${esc(pre.fromWard || '')}" placeholder="ผู้ดูแลระบุหน่วยงานแทน">`)
        : wrap(`<input data-in readonly value="${esc(pre.fromWard || myUnitLabel())}">`);
    case 'icu': return `<div class="fld ${w}"${showAttr(f)}><span>${esc(f.label)}</span><input class="icu-ph" disabled placeholder="🏥 ICU เป็นผู้บันทึก"></div>`;
    case 'icusig': return `<div class="sig-wait"${showAttr(f)}><b>✍️ ${esc(f.label)}</b>เจ้าหน้าที่ ICU ลงชื่อเมื่อตอบรับ / ส่งออก</div>`;
    case 'sig': return `<div data-f="${f.k}" data-type="sig"${showAttr(f)}>${sigHTML(f.k, f.label, f.req, { name: v, img: pre.signatures && pre.signatures[f.k] && pre.signatures[f.k].img })}</div>`;
    case 'lines': {
      const arr = Array.isArray(v) ? v : [];
      return wrap(`<div class="lines">${Array.from({ length: f.n || 4 }, (_, i) => `<div class="ln"><b>${i + 1}</b><input type="text" value="${esc(arr[i] || '')}"></div>`).join('')}</div>`, 'full');
    }
    case 'checks': case 'radio': {
      const val = v || {}, sel = f.type === 'checks' ? (val.sel || []) : [val.sel];
      const t = f.type === 'checks' ? 'checkbox' : 'radio';
      return wrap(`<div class="opts">${f.options.map(o => `<label class="chk"><input type="${t}" name="${id}" value="${esc(o)}" ${sel.includes(o) ? 'checked' : ''}>${esc(o)}</label>`).join('')}
        ${f.other ? `<div class="other-row"><label class="chk"><input type="${t}" name="${id}" value="อื่นๆ" ${sel.includes('อื่นๆ') ? 'checked' : ''}>อื่นๆ ระบุ</label><input type="text" data-other placeholder="ระบุ" value="${esc(val.other || '')}"></div>` : ''}</div>`, w === 'q' || w === 'half' ? w : 'full');
    }
    case 'drugs': {
      const arr = Array.isArray(v) ? v : [], get = n => arr.find(x => x.name === n && !x.other) || null;
      const oth = arr.find(x => x.other) || null;
      return wrap(`<table class="drug-tbl">${f.options.map(o => { const d = get(o); return `<tr data-drug="${esc(o)}"><td><label class="chk"><input type="checkbox" ${d ? 'checked' : ''}>${esc(o)}</label></td><td><input type="text" data-conc placeholder="(…:…) ${DRUG_HINT}" value="${esc(d ? d.conc : '')}"></td><td><input type="text" data-rate placeholder="rate … ml/h" value="${esc(d ? d.rate : '')}"></td></tr>`; }).join('')}
        ${f.other ? `<tr data-drug-other><td><input type="text" data-name placeholder="อื่นๆ ระบุชื่อยา" value="${esc(oth ? oth.name : '')}"></td><td><input type="text" data-conc placeholder="(…:…)" value="${esc(oth ? oth.conc : '')}"></td><td><input type="text" data-rate placeholder="rate … ml/h" value="${esc(oth ? oth.rate : '')}"></td></tr>` : ''}</table>`, 'full');
    }
    case 'checkdetail': {
      const val = v || {};
      return wrap(f.options.map(o => `<div class="cd-row" data-opt="${esc(o)}"><label class="chk"><input type="checkbox" ${o in val ? 'checked' : ''}>${esc(o)}</label><input type="text" placeholder="รายละเอียด / วันที่" value="${esc(val[o] || '')}"></div>`).join(''), 'full');
    }
  }
  return '';
}
const DRUG_HINT = 'เช่น 4:250';

function readField(root, f) {
  const el = root.querySelector(`[data-f="${f.k}"]`); if (!el) return '';
  switch (f.type) {
    case 'checks': { const oi = $('[data-other]', el); return { sel: $$('input:checked', el).map(i => i.value), other: oi ? oi.value.trim() : '' }; }
    case 'radio': { const c = $('input:checked', el), oi = $('[data-other]', el); return { sel: c ? c.value : '', other: oi ? oi.value.trim() : '' }; }
    case 'drugs': {
      const out = $$('tr[data-drug]', el).filter(tr => $('input[type=checkbox]', tr).checked).map(tr => ({ name: tr.dataset.drug, conc: $('[data-conc]', tr).value.trim(), rate: $('[data-rate]', tr).value.trim() }));
      const o = $('tr[data-drug-other]', el);
      if (o && $('[data-name]', o).value.trim()) out.push({ name: $('[data-name]', o).value.trim(), conc: $('[data-conc]', o).value.trim(), rate: $('[data-rate]', o).value.trim(), other: true });
      return out;
    }
    case 'checkdetail': {
      const out = {};
      $$('.cd-row', el).forEach(r => { const cb = $('input[type=checkbox]', r), t = $('input[type=text]', r); if (cb.checked || t.value.trim()) out[r.dataset.opt] = t.value.trim(); });
      return out;
    }
    case 'lines': { const a = $$('input', el).map(i => i.value.trim()); while (a.length && !a[a.length - 1]) a.pop(); return a; }
    case 'sig': return $('.sigbox', el).getSig();
    default: { const i = $('[data-in]', el); return i ? i.value.trim() : ''; }
  }
}

function isEmpty(f, v) {
  if (f.type === 'checks') return !v.sel.length;
  if (f.type === 'radio') return !v.sel;
  if (f.type === 'drugs' || f.type === 'lines') return !v.length;
  if (f.type === 'checkdetail') return !Object.keys(v).length;
  if (f.type === 'sig') return !v.name;
  return !v;
}

function fmtVal(f, v) {
  if (v == null || v === '') return '';
  switch (f.type) {
    case 'checks': return !v.sel || !v.sel.length ? '' : v.sel.map(s => s === 'อื่นๆ' ? 'อื่นๆ: ' + (v.other || '-') : s).join(', ');
    case 'radio': return v.sel ? (v.sel === 'อื่นๆ' ? 'อื่นๆ: ' + v.other : v.sel) : '';
    case 'drugs': return (v || []).map(d => d.name + (d.conc ? ` (${d.conc})` : '') + (d.rate ? ` rate ${d.rate} ml/h` : '')).join(', ');
    case 'checkdetail': return Object.entries(v || {}).map(([k, x]) => k + (x ? ': ' + x : '')).join(', ');
    case 'lines': return (v || []).filter(Boolean).map((x, i) => `${i + 1}) ${x}`).join(' ');
    case 'date': case 'datetime': return fmtDT(v);
    case 'select': { const o = f.options.find(x => x[0] === v); return o ? o[1] : v; }
    default: return String(v);
  }
}

function shown(f, getVal) {
  if (!f.showIf) return true;
  const v = getVal(f.showIf.k);
  return !!v && (v.sel === f.showIf.eq || v === f.showIf.eq);
}

function renderForm(unit, pre, mode) {
  const schema = UNIT_FORMS[unit];
  if (!schema) return toast('ไม่พบแบบฟอร์มของหน่วย ' + unit, 'err');
  pre = pre || { bookAt: nowLocal(), priority: 'normal', formJson: '{}', signatures: {} };
  const form = JSON.parse(pre.formJson || '{}');
  const val = k => isCore(k) ? pre[k] : form[k];
  const draft = mode ? null : getDraft(unit);
  const isEdit = mode === 'edit';

  main().innerHTML = `
    <div class="page-head"><div><h2>${isEdit ? 'แก้ไขใบจอง ' + esc(pre.id) : 'กรอกใบจองเตียง ' + esc(unitName(unit))}</h2><p class="muted">กรอกตามใบจองของหน่วย ช่องที่มี <b class="req">*</b> จำเป็นต้องกรอก · ช่องลายตารางเป็นส่วนที่ ICU บันทึก</p></div>
      <button class="btn" id="backBtn">← ${isEdit ? 'กลับ' : 'เลือกหน่วยอื่น'}</button></div>
    ${draft ? `<div class="draft-bar"><span>💾 มีร่างใบจองที่บันทึกไว้เมื่อ <b>${fmtDT(draft.savedAt)}</b> (${esc(draft.data.patientName || 'ยังไม่ระบุชื่อ')})</span><button class="btn sm primary" id="loadDraft">เปิดร่าง</button><button class="btn sm" id="dropDraft">ลบร่าง</button></div>` : ''}
    <form class="paper" id="bkForm" novalidate>
      <div class="paper-head"><div class="logo"><svg viewBox="0 0 32 32" width="30" height="30"><path d="M7 21v-9m0 5h18v4m-14-7h9a3 3 0 0 1 3 3" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg></div>
        <div><h1>${esc(schema.title)}</h1><div class="sub">${esc(CFG.HOSPITAL)} · จองเข้า <b>${esc(unitName(unit))}</b></div></div>
        <div class="rev">${schema.revised ? esc(schema.revised) + '<br>' : ''}${isEdit ? 'เลขที่ ' + esc(pre.id) : 'ใบจองใหม่'}</div></div>
      ${sections(schema.fields).map(sec => `<section class="psec c-${sec.h.color || 'slate'}"${showAttr(sec.h)}>
          ${sec.h.label ? `<div class="psec-h"><span class="ic">${sec.h.icon || '•'}</span>${esc(sec.h.label)}</div>` : ''}
          <div class="psec-b">${sec.fields.some(f => f.type === 'sig' || f.type === 'icusig') && sec.fields.every(f => f.type === 'sig' || f.type === 'icusig')
            ? `<div class="sigs">${sec.fields.map(f => fieldHTML(f, val(f.k), pre)).join('')}</div>`
            : `<div class="form-grid">${sec.fields.map(f => (f.type === 'sig' || f.type === 'icusig') ? `<div class="half">${fieldHTML(f, val(f.k), pre)}</div>` : fieldHTML(f, val(f.k), pre)).join('')}</div>`}</div>
        </section>`).join('')}
      <div class="paper-actions">
        <button type="button" class="btn left" id="cancelForm">ยกเลิก</button>
        ${isEdit ? '' : '<button type="button" class="btn violet" id="saveDraft">💾 บันทึกร่าง</button>'}
        <button class="btn primary">${isEdit ? '✔ บันทึกการแก้ไข' : '📨 ส่งใบจองเตียง'}</button>
      </div>
    </form>`;
  const root = $('#bkForm');
  initSigs(root);
  const refresh = () => $$('[data-showk]', root).forEach(el => {
    const c = $(`[data-f="${el.dataset.showk}"] input:checked`, root);
    el.classList.toggle('hidden', !(c && c.value === el.dataset.showv));
  });
  root.addEventListener('change', refresh);
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.matches('[data-other]') && t.value) { const c = t.closest('.other-row').querySelector('input[value="อื่นๆ"]'); if (c && !c.checked) { c.checked = true; refresh(); } }
    if (t.matches('[data-conc],[data-rate]') && t.value) { const c = t.closest('tr').querySelector('input[type=checkbox]'); if (c) c.checked = true; }
    if (t.closest('.cd-row') && t.type === 'text' && t.value) t.closest('.cd-row').querySelector('input[type=checkbox]').checked = true;
  });
  refresh();
  $('#backBtn').onclick = $('#cancelForm').onclick = () => isEdit ? (go('list'), showBooking(pre.id)) : go('new');
  if (draft) {
    $('#loadDraft').onclick = () => { renderForm(unit, draft.data, 'draft'); toast('เปิดร่างใบจองแล้ว', 'ok'); };
    $('#dropDraft').onclick = () => { delDraft(unit); renderForm(unit); };
  }

  const collect = () => {
    const data = { unit, form: {}, signatures: {} }, lines = [], missing = [], warn = [], bad = [];
    const getVal = k => { const f = schema.fields.find(x => x.k === k); return f ? readField(root, f) : ''; };
    $$('.missing', root).forEach(el => el.classList.remove('missing'));
    schema.fields.forEach(f => {
      if (!f.k || ['h', 'icu', 'icusig'].includes(f.type)) return;
      if (!shown(f, getVal)) return;
      const v = readField(root, f), el = root.querySelector(`[data-f="${f.k}"]`);
      const name = f.label || 'ข้อบ่งชี้';
      if (f.type === 'ward') { if (S.user.role === 'admin') { data.fromWard = v; if (!v) { missing.push(name); bad.push(el); } } return; }
      if (f.req && isEmpty(f, v)) { missing.push(name); bad.push(el); }
      if ((f.type === 'checks' || f.type === 'radio') && v.sel && v.sel.includes && v.sel.includes('อื่นๆ') && !v.other) { missing.push(name + ' (ระบุอื่นๆ)'); bad.push(el); }
      if (f.type === 'sig') {
        if (f.req && CFG.REQUIRE_SIGNATURE && !v.img) { missing.push('ลายเซ็น ' + f.label); bad.push(el); }
        if (!v.img) warn.push(`ยังไม่ได้ลงลายเซ็น: ${f.label}`);
        else if (!v.name) warn.push(`ยังไม่ระบุชื่อตัวบรรจง: ${f.label}`);
        data.signatures[f.k] = v;
        if (isCore(f.k)) data[f.k] = v.name; else data.form[f.k] = v.name;
        if (v.name) lines.push(`${f.label}: ${v.name}${v.img ? ' (ลงลายเซ็นแล้ว)' : ''}`);
        return;
      }
      if (!f.req && isEmpty(f, v) && ['text', 'number', 'date', 'time', 'datetime', 'textarea'].includes(f.type)) warn.push(`ยังไม่กรอก: ${name}`);
      if (f.type === 'drugs') v.filter(d => !d.rate).forEach(d => warn.push(`${name}: ${d.name} ยังไม่ระบุ rate`));
      if (f.type === 'checkdetail') Object.entries(v).filter(([, d]) => !d).forEach(([k]) => warn.push(`${name || 'รายการ'}: ${k} ยังไม่ระบุรายละเอียด`));
      if (isCore(f.k)) data[f.k] = v; else data.form[f.k] = v;
      const t = fmtVal(f, v); if (t) lines.push(`${name}: ${t}`);
    });
    bad.forEach(el => el && el.classList.add('missing'));
    data.summary = lines.join('\n');
    return { data, missing, warn, bad };
  };
  const asPrefill = data => Object.assign({}, data, { formJson: JSON.stringify(data.form), signatures: data.signatures, fromWard: data.fromWard || pre.fromWard });

  if ($('#saveDraft')) $('#saveDraft').onclick = () => {
    const { data } = collect();
    $$('.missing', root).forEach(el => el.classList.remove('missing'));
    if (setDraft(unit, { savedAt: nowLocal(), data: asPrefill(data) })) toast('💾 บันทึกร่างไว้ในเครื่องนี้แล้ว', 'ok');
    else toast('บันทึกร่างไม่สำเร็จ (พื้นที่เบราว์เซอร์เต็ม)', 'err');
  };
  const send = data => run(async () => {
    if (isEdit) { await call('updateBooking', { id: pre.id, data }); closeModal(); toast('บันทึกการแก้ไขแล้ว', 'ok'); await go('track'); showBooking(pre.id); }
    else {
      const r = await call('createBooking', { data });
      delDraft(unit); closeModal();
      await go(S.user.role === 'icu' ? 'list' : 'track');
      const ok = await swAlert('success', 'ส่งใบจองเรียบร้อย', `เลขที่ใบจอง<div class="sw-big">${esc(r.id)}</div>ระบบแจ้ง ${esc(unitName(unit))} แล้ว ติดตามสถานะได้ที่หน้า "ติดตามการจองของฉัน"`,
        { showDenyButton: true, denyButtonText: '📄 ดูใบจอง', confirmButtonText: 'ตกลง', customClass: Object.assign({}, SW_BASE.customClass, { denyButton: 'btn blue' }) });
      if (ok.isDenied) showBooking(r.id);
    }
  });
  root.onsubmit = e => {
    e.preventDefault();
    const { data, missing, warn, bad } = collect();
    if (missing.length) {
      swAlert('warning', 'กรอกข้อมูลไม่ครบ', `กรุณากรอกช่องที่มีกรอบสีแดง<ul class="sw-list">${missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul>`)
        .then(() => { if (bad[0]) bad[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      return;
    }
    // หน้าตรวจสอบก่อนส่ง: แสดงใบจองตามที่จะบันทึก + รายการที่ยังไม่ครบ
    const preview = Object.assign(asPrefill(data), {
      id: isEdit ? pre.id : '(ร่าง — ยังไม่ส่ง)', status: 'PENDING', createdAt: isEdit ? pre.createdAt : nowLocal().replace('T', ' '),
      createdBy: S.user.username, fromWard: data.fromWard || pre.fromWard || myUnitLabel(),
      bookAt: data.bookAt, signatures: Object.fromEntries(Object.entries(data.signatures).filter(([, v]) => v.img))
    });
    const box = openModal(`
      <div class="mhead"><div><h3>🔎 ตรวจสอบใบจองก่อน${isEdit ? 'บันทึก' : 'ส่ง'}</h3><p class="muted" style="margin:2px 0 0">ตรวจทานข้อมูลด้านล่างให้ถูกต้องครบถ้วน แล้วกดยืนยัน</p></div><button class="icon-btn" data-close>✕</button></div>
      ${warn.length ? `<div class="warn-box"><b>⚠️ ช่องที่ยังไม่ได้กรอก (${warn.length})</b> — ส่งได้ แต่แนะนำให้กรอกให้ครบ<ul>${warn.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`
        : '<div class="ok-box">✅ กรอกข้อมูลครบทุกช่องแล้ว</div>'}
      <div class="doc-wrap">${docHTML(preview)}</div>
      <div class="mfoot"><button class="btn" data-close>← กลับไปแก้ไข</button><button class="btn primary" id="confirmSend">✔ ยืนยัน${isEdit ? 'บันทึก' : 'ส่งใบจอง'}</button></div>`, true);
    $('#confirmSend', box).onclick = () => send(data);
  };
}

/* ======================================================================
   ใบจองแบบเอกสาร (ใช้ทั้งหน้าดูรายละเอียด พิมพ์ และ PDF)
   ====================================================================== */
const BOX_ON = '☑', BOX_OFF = '☐';
const PAGE = { W: 718, H: 1040 };   // พื้นที่พิมพ์ A4 ขอบ 10 มม. (190 × 277 มม. ที่ 96 dpi)
const LOGO = '<svg viewBox="0 0 32 32" width="34" height="34"><rect width="32" height="32" rx="8" fill="#0f766e"/><path d="M7 21v-9m0 5h18v4m-14-7h9a3 3 0 0 1 3 3" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg>';

function docHTML(b) {
  const schema = UNIT_FORMS[b.unit] || { title: b.unit, fields: [] };
  const form = JSON.parse(b.formJson || '{}');
  const sigs = b.signatures || {};
  const val = k => isCore(k) ? b[k] : form[k];
  const dv = t => `<div class="dv ${t ? '' : 'empty-v'}">${t ? esc(t) : '&nbsp;'}</div>`;
  const cell = (f, inner, w) => `<div class="dc ${w || f.w || 'full'}">${f.label ? `<div class="dl">${esc(f.label)}</div>` : ''}${inner}</div>`;
  const sigCell = (label, s, at) => `<div class="dsig">${s && s.img ? `<img src="${s.img}" alt="">` : '<div class="blank"></div>'}<div class="ln">${esc(label)}</div><div class="nm">( ${esc(s && s.name || '..............................................')} )</div>${at ? `<div class="at">${fmtDT(at)}</div>` : ''}</div>`;
  const cols = opts => Math.max(...opts.map(o => o.length)) <= 24 ? 3 : 2;

  const field = f => {
    const v = val(f.k);
    switch (f.type) {
      case 'checks': case 'radio': {
        const sel = f.type === 'checks' ? ((v && v.sel) || []) : [v && v.sel];
        const opts = f.options.concat(f.other ? ['อื่นๆ'] : []);
        return cell(f, `<div class="cb c${cols(opts)}">${opts.map(o => { const on = sel.includes(o); return `<div class="${on ? 'on' : ''}"><span class="box">${on ? BOX_ON : BOX_OFF}</span><span>${esc(o)}${o === 'อื่นๆ' ? (on && v.other ? ' ระบุ: ' + esc(v.other) : ' ระบุ ........................') : ''}</span></div>`; }).join('')}</div>`, f.w === 'half' ? 'half' : 'full');
      }
      case 'drugs': {
        const arr = Array.isArray(v) ? v : [];
        const rows = f.options.map(o => [o, arr.find(x => x.name === o && !x.other)]).concat(f.other ? [['อื่นๆ', arr.find(x => x.other)]] : []);
        return cell(f, `<table class="dt"><colgroup><col style="width:46%"><col style="width:24%"><col></colgroup>${rows.map(([n, d]) => `<tr class="${d ? 'on' : ''}"><td><span class="box">${d ? BOX_ON : BOX_OFF}</span> ${esc(d && d.other ? 'อื่นๆ: ' + d.name : n)}</td><td>(${esc(d && d.conc || '…… : ……')})</td><td>rate ${esc(d && d.rate || '……')} ml/h</td></tr>`).join('')}</table>`, 'full');
      }
      case 'checkdetail': {
        const o = v || {};
        return cell(f, `<table class="dt"><colgroup><col style="width:38%"><col></colgroup>${f.options.map(k => `<tr class="${k in o ? 'on' : ''}"><td><span class="box">${k in o ? BOX_ON : BOX_OFF}</span> ${esc(k)}</td><td class="fill">${esc(o[k] || '')}</td></tr>`).join('')}</table>`, 'full');
      }
      case 'lines': return cell(f, `<div class="lines2">${Array.from({ length: f.n || 4 }, (_, i) => `<div class="dv">${i + 1}) ${esc((v || [])[i] || '')}</div>`).join('')}</div>`, 'full');
      case 'sig': return `<div class="dc half">${sigCell(f.label, Object.assign({ name: v }, sigs[f.k]), sigs[f.k] && sigs[f.k].signedAt)}</div>`;
      case 'icusig': { const s = sigs[f.k] || (f.k === 'sender' && b.dischargeBy ? { name: b.dischargeBy } : null); return `<div class="dc half">${sigCell(f.label, s, s && s.signedAt)}</div>`; }
      case 'ward': return cell(f, dv(b.fromWard));
      case 'icu': return cell(f, dv(/At$/.test(f.k) ? fmtDT(b[f.k]) : b[f.k]));
      case 'textarea': return cell(f, `<div class="dv ta">${esc(fmtVal(f, v)) || '&nbsp;'}</div>`, 'full');
      default: return cell(f, dv(fmtVal(f, v)));
    }
  };
  const secs = sections(schema.fields).filter(s => shown(s.h, val)).map(s => {
    const fs = s.fields.filter(f => shown(f, val));
    return `<div class="d-sec c-${s.h.color || 'slate'}">${s.h.label ? `<div class="d-sh">${esc(s.h.label)}</div>` : ''}<div class="d-grid">${fs.map(field).join('')}</div></div>`;
  }).join('');
  const hasReceiver = schema.fields.some(f => f.k === 'receiver');
  const st = STATUS[b.status] ? STATUS[b.status].t : b.status;
  const neg = CLOSED_NEG.includes(b.status);
  const icu = `<div class="d-sec c-teal icu-sec"><div class="d-sh">ส่วนของหน่วย ${esc(unitName(b.unit))} (บันทึกโดย ICU)</div><div class="d-grid">
      <div class="dc q"><div class="dl">สถานะ</div><div class="dv"><b>${esc(st)}</b></div></div>
      <div class="dc q"><div class="dl">${neg && b.status === 'CANCELLED' ? 'ยกเลิกเมื่อ' : 'ตอบกลับเมื่อ'}</div>${dv(fmtDT(b.respondAt || b.cancelAt))}</div>
      <div class="dc q"><div class="dl">${b.status === 'CANCELLED' ? 'ยกเลิกโดย' : 'ตอบกลับโดย'}</div>${dv(b.status === 'CANCELLED' ? b.cancelBy : b.respondBy)}</div>
      <div class="dc q"><div class="dl">เตียงที่จัดให้</div>${dv(b.plannedBed)}</div>
      <div class="dc q"><div class="dl">นัดย้าย</div>${dv(fmtDT(b.plannedAt))}</div>
      <div class="dc q"><div class="dl">รับเข้า ICU เมื่อ</div>${dv(fmtDT(b.admitAt))}</div>
      <div class="dc q"><div class="dl">ย้ายออกเมื่อ</div>${dv(fmtDT(b.dischargeAt))}</div>
      <div class="dc q"><div class="dl">เหตุผลการย้ายออก</div>${dv(b.dischargeReason)}</div>
      ${neg ? `<div class="dc full"><div class="dl">เหตุผล${b.status === 'REJECTED' ? 'การไม่รับ' : 'การยกเลิก'}</div>${dv(reasonText(b))}</div>` : ''}
      <div class="dc ${hasReceiver ? 'full' : 'half'}"><div class="dl">หมายเหตุ ICU</div>${dv(b.responseNote)}</div>
      ${hasReceiver ? '' : `<div class="dc half">${sigCell('ผู้รับข้อมูล (ICU)', sigs.receiver, sigs.receiver && sigs.receiver.signedAt)}</div>`}
    </div></div>`;
  return `<div class="doc">
    <div class="d-head"><div class="hl">${LOGO}<div><b>${esc(CFG.HOSPITAL)}</b><br><span>${esc(CFG.APP_NAME)}</span></div></div>
      <div class="hr">เลขที่ <b>${esc(b.id)}</b><br>${b.priority === 'urgent' ? '<b class="urg">⚠ ด่วน</b> · ' : ''}จองเข้า <b>${esc(unitName(b.unit))}</b></div></div>
    <h1>${esc(schema.title)}</h1>
    <div class="d-sub">หน่วยงานที่ขอจอง <b>${esc(b.fromWard)}</b> · บันทึกเมื่อ ${fmtDT(b.createdAt)} โดย ${esc(b.createdBy)}${schema.revised ? ' · ' + esc(schema.revised) : ''}</div>
    ${secs}${icu}
    <div class="foot"><span>${esc(CFG.APP_NAME)} · ${esc(CFG.HOSPITAL)}</span><span>พิมพ์เมื่อ ${fmtDT(nowLocal())}</span></div></div>`;
}

/* จัดใบจองให้พอดี A4: ถ้าเกิน 1 หน้าไม่มาก ย่อตัวอักษรให้จบในหน้าเดียว (ไม่เล็กกว่า 10.5px) */
async function fitDoc(b) {
  let stage = $('#pdfStage'); if (!stage) { stage = document.createElement('div'); stage.id = 'pdfStage'; document.body.appendChild(stage); }
  stage.style.width = PAGE.W + 'px';
  stage.innerHTML = docHTML(b);
  const doc = stage.firstElementChild;
  try { await document.fonts.ready; } catch (e) { }
  await Promise.all($$('img', doc).map(i => i.decode ? i.decode().catch(() => { }) : null));
  let fs = 13; doc.style.fontSize = fs + 'px';
  const h = doc.scrollHeight;
  if (h > PAGE.H && h <= PAGE.H * 1.35) {
    fs = Math.max(10.5, 13 * PAGE.H / h);
    for (let i = 0; i < 8; i++) { doc.style.fontSize = fs + 'px'; if (doc.scrollHeight <= PAGE.H || fs <= 10.5) break; fs -= 0.25; }
  }
  doc.classList.toggle('one-page', doc.scrollHeight <= PAGE.H);
  return { stage, doc, fs };
}

async function printBooking(b) {
  loading(true);
  try {
    const { doc, stage } = await fitDoc(b);
    $('#printArea').innerHTML = ''; $('#printArea').appendChild(doc); stage.innerHTML = '';
    setPrintPage('portrait');
  } finally { loading(false); }
  setTimeout(() => window.print(), 120);
}
function setPrintPage(o) {
  let st = $('#pageStyle'); if (!st) { st = document.createElement('style'); st.id = 'pageStyle'; document.head.appendChild(st); }
  st.textContent = `@page{size:A4 ${o};margin:10mm}`;
}

async function savePDF(b) {
  loading(true);
  try {
    if (!window.html2pdf) await loadScript(PDF_LIB);
    const sy = window.scrollY; window.scrollTo(0, 0);
    const { doc, stage } = await fitDoc(b);
    await html2pdf().set({
      margin: 10, filename: `ใบจอง-${b.unit}-${b.id}.pdf`, image: { type: 'jpeg', quality: 0.97 },
      html2canvas: { scale: 2.2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
      pagebreak: { mode: ['css', 'legacy'], avoid: ['.d-sh', '.dc', 'tr', '.dsig', '.cb > div'] }
    }).from(doc).toPdf().get('pdf').then(pdf => {
      const n = pdf.internal.getNumberOfPages();
      for (let i = 1; i <= n; i++) { pdf.setPage(i); pdf.setFontSize(8); pdf.setTextColor(120); pdf.text(`${b.id}   ${i} / ${n}`, 200, 292, { align: 'right' }); }
    }).save();
    stage.innerHTML = ''; window.scrollTo(0, sy);
    toast('⬇ บันทึกไฟล์ PDF แล้ว', 'ok');
  } catch (e) {
    console.error(e);
    toast('สร้าง PDF ไม่สำเร็จ — เปิดหน้าพิมพ์แทน แล้วเลือก "บันทึกเป็น PDF"', 'err');
    printBooking(b);
  } finally { loading(false); }
}

/* ======================================================================
   ติดตามการจองของฉัน
   ====================================================================== */
function stepsOf(b) {
  const s = [
    { t: 'ส่งใบจอง', at: b.createdAt, ic: '📨', st: 'done' },
    { t: 'ICU ตอบรับ', at: b.respondAt, ic: '✔', st: b.respondAt ? 'done' : '' },
    { t: 'ย้ายเข้า ICU', at: b.admitAt, ic: '🛏', st: b.admitAt ? 'done' : '' },
    { t: 'ย้ายออกจาก ICU', at: b.dischargeAt, ic: '🏁', st: b.dischargeAt ? 'done' : '' }
  ];
  if (b.status === 'PENDING') s[1].st = 'now';
  if (b.status === 'ACCEPTED') s[2].st = 'now';
  if (b.status === 'REJECTED') { s[1] = { t: 'ICU ไม่รับ', at: b.respondAt, ic: '✖', st: 'bad' }; s.length = 2; }
  if (b.status === 'CANCELLED') { s[1] = { t: 'ยกเลิกการจอง', at: b.cancelAt, ic: '↩', st: 'bad' }; s.length = 2; }
  return s;
}
function stepperHTML(b) {
  return `<div class="stepper">${stepsOf(b).map(s => `<div class="step ${s.st}"><div class="dot">${s.ic}</div><b>${s.t}</b>${s.at ? fmtDT(s.at) : (s.st === 'now' ? 'กำลังดำเนินการ' : '—')}</div>`).join('')}</div>`;
}

async function pgTrack() {
  const q = S.trackQ || '';
  main().innerHTML = `${helloHTML()}
    <div class="page-head"><div><h2>ติดตามการจองของฉัน</h2><p class="muted">สถานะใบจองของ ${esc(myUnitLabel())} — อัปเดตอัตโนมัติทุก ${CFG.REFRESH_SEC} วินาที</p></div>
      <button class="btn primary" id="newBtn">➕ จองเตียงใหม่</button></div>
    <div class="filters"><label class="fld" style="min-width:300px"><span>ค้นหา ชื่อ / HN / เลขที่ใบจอง</span><input id="tQ" value="${esc(q)}" placeholder="พิมพ์แล้วกด Enter"></label><button class="btn" id="tRef">🔄 รีเฟรช</button></div>
    <div id="tBody"><div class="empty">กำลังโหลด…</div></div>`;
  $('#newBtn').onclick = () => go('new');
  $('#tQ').onkeydown = e => { if (e.key === 'Enter') { S.trackQ = e.target.value.trim(); go('track'); } };
  $('#tRef').onclick = () => go('track');
  const [rows, units] = await Promise.all([
    call('listBookings', { filter: { mine: true, from: q ? '' : addDays(today(), -14), includeActive: true, q } }, { silent: true }),
    call('units', {}, { silent: true })]);
  S.units = units;
  const act = rows.filter(r => ACTIVE.includes(r.status)), rest = rows.filter(r => !ACTIVE.includes(r.status));
  const card = b => {
    const u = units.find(x => x.code === b.unit) || { capacity: 0, occupied: 0 };
    const neg = CLOSED_NEG.includes(b.status);
    return `<div class="track ${neg ? 'neg' : ''}">
      <div class="th"><div><div class="row1" style="display:flex;gap:6px;flex-wrap:wrap">${chip(b.status)}<span class="chip unit">${esc(unitName(b.unit))}</span>${b.priority === 'urgent' ? '<span class="chip urgent">ด่วน</span>' : ''}${b.queue ? `<span class="chip q">คิวที่ ${b.queue}</span>` : ''}</div>
        <div class="pt" style="margin-top:6px">${esc(b.patientName)} <small class="muted">HN ${esc(b.hn)}</small></div><div class="muted" style="font-size:13.5px">เลขที่ ${esc(b.id)} · Dx: ${esc(b.diagnosis)}</div></div>
        ${ACTIVE.includes(b.status) ? `<div style="text-align:right"><div class="muted" style="font-size:13px">เตียงว่าง ${esc(unitName(b.unit))}</div><div style="font-size:26px;font-weight:800;color:${u.capacity - u.occupied > 0 ? '#15803d' : '#be123c'}">${Math.max(0, u.capacity - u.occupied)}<small class="muted" style="font-size:14px"> / ${u.capacity}</small></div></div>` : ''}</div>
      ${stepperHTML(b)}
      <div class="info">
        ${b.status === 'PENDING' ? `<span>⏳ รอ ICU ตอบรับมาแล้ว <b>${fmtDur(hrs(b.createdAt))}</b></span>` : ''}
        ${b.status === 'ACCEPTED' ? `<span>🛏 เตียงที่จัดให้: <b>${esc(b.plannedBed || '-')}</b></span>${b.plannedAt ? `<span>🕑 นัดย้าย: <b>${fmtDT(b.plannedAt)}</b></span>` : ''}` : ''}
        ${b.status === 'ADMITTED' ? `<span>🛏 รับเข้าเตียง <b>${esc(b.plannedBed || '-')}</b> เมื่อ ${fmtDT(b.admitAt)}</span>` : ''}
        ${b.status === 'DISCHARGED' ? `<span>🏁 ย้ายออก ${fmtDT(b.dischargeAt)} — ${esc(b.dischargeReason)}</span>` : ''}
        ${neg ? `<span>เหตุผล: <b>${esc(reasonText(b))}</b></span>` : ''}
        ${b.responseNote ? `<span>💬 ICU: ${esc(b.responseNote)}</span>` : ''}
        ${b.respondBy ? `<span>ตอบกลับโดย ${esc(b.respondBy)}</span>` : ''}
      </div>
      <div class="acts"><button class="btn sm" data-open="${b.id}">📄 ดูใบจอง</button><button class="btn sm" data-pdf="${b.id}">⬇ PDF</button><button class="btn sm" data-print="${b.id}">🖨 พิมพ์</button>
        ${b.status === 'PENDING' ? `<button class="btn sm" data-edit="${b.id}">✎ แก้ไข</button>` : ''}${ACTIVE.includes(b.status) ? `<button class="btn sm red" data-cancel="${b.id}">ยกเลิกการจอง</button>` : ''}</div>
    </div>`;
  };
  $('#tBody').innerHTML = rows.length
    ? (act.length ? `<h3 style="margin:4px 0 12px">🔄 กำลังดำเนินการ (${act.length})</h3>${act.map(card).join('')}` : '')
      + (rest.length ? `<h3 style="margin:18px 0 12px">📁 ปิดแล้ว (${rest.length})</h3>${rest.map(card).join('')}` : '')
    : `<div class="card empty">ยังไม่มีการจองใน 14 วันที่ผ่านมา<br><br><button class="btn primary" onclick="go('new')">➕ จองเตียงใหม่</button></div>`;
  const byId = id => rows.find(r => r.id === id);
  $$('[data-open]').forEach(x => x.onclick = () => showBooking(x.dataset.open));
  $$('[data-pdf]').forEach(x => x.onclick = () => run(async () => savePDF(await call('getBooking', { id: x.dataset.pdf }))));
  $$('[data-print]').forEach(x => x.onclick = () => run(async () => printBooking(await call('getBooking', { id: x.dataset.print }))));
  $$('[data-edit]').forEach(x => x.onclick = () => run(async () => doAction('edit', await call('getBooking', { id: x.dataset.edit }))));
  $$('[data-cancel]').forEach(x => x.onclick = () => doAction('cancel', byId(x.dataset.cancel)));
}

/* ======================================================================
   รายการจอง
   ====================================================================== */
const LIST_TABS = [['ACTIVE', 'กำลังดำเนินการ', 'PENDING,ACCEPTED'], ['PENDING', 'รอตอบรับ', 'PENDING'], ['ACCEPTED', 'รอย้าย', 'ACCEPTED'], ['ADMITTED', 'อยู่ใน ICU', 'ADMITTED'], ['REJECTED', 'ไม่รับ', 'REJECTED'], ['CANCELLED', 'ยกเลิก', 'CANCELLED'], ['DISCHARGED', 'ย้ายออก', 'DISCHARGED'], ['ALL', 'ทั้งหมด', '']];

async function pgList() {
  S.listF = S.listF || { tab: 'ACTIVE', unit: S.user.role === 'icu' ? S.user.unit : '', from: addDays(today(), -30), to: today(), q: '' };
  const f = S.listF;
  main().innerHTML = `
    <div class="page-head"><div><h2>รายการจองเตียง</h2><p class="muted">${S.user.role === 'icu' ? 'การจองเข้า ' + esc(unitName(S.user.unit)) + ' และการจองที่หน่วยท่านส่งไป' : S.user.role === 'ward' ? 'การจองของหน่วยงาน ' + esc(S.user.unit) : 'การจองทั้งหมด'}</p></div>
      ${S.user.role !== 'viewer' ? '<button class="btn primary" id="newBtn">➕ จองเตียงใหม่</button>' : ''}</div>
    <div class="filters card">
      <label class="fld"><span>ค้นหา ชื่อ / HN / AN / เลขที่</span><input id="lQ" value="${esc(f.q)}" placeholder="พิมพ์แล้วกด Enter"></label>
      <label class="fld"><span>หน่วย ICU</span><select id="lUnit"><option value="">ทุกหน่วย</option>${S.units.map(u => `<option value="${u.code}" ${f.unit === u.code ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <label class="fld"><span>จองตั้งแต่</span><input type="date" id="lFrom" value="${f.from}"></label>
      <label class="fld"><span>ถึง</span><input type="date" id="lTo" value="${f.to}"></label>
      <button class="btn" id="lRefresh">🔄 รีเฟรช</button>
    </div>
    <div class="tabs" id="lTabs"></div>
    <div id="lBody"><div class="empty">กำลังโหลด…</div></div>`;
  if ($('#newBtn')) $('#newBtn').onclick = () => go('new');
  const reload = () => { f.q = $('#lQ').value.trim(); f.unit = $('#lUnit').value; f.from = $('#lFrom').value; f.to = $('#lTo').value; go('list'); };
  $('#lQ').onkeydown = e => { if (e.key === 'Enter') reload(); };
  ['#lUnit', '#lFrom', '#lTo'].forEach(s => $(s).onchange = reload);
  $('#lRefresh').onclick = reload;

  const rows = await call('listBookings', { filter: { from: f.from, to: f.to, unit: f.unit, q: f.q, includeActive: true } }, { silent: true });
  $('#lTabs').innerHTML = LIST_TABS.map(([k, t, st]) => {
    const n = st ? rows.filter(r => st.split(',').includes(r.status)).length : rows.length;
    return `<button class="tab ${f.tab === k ? 'on' : ''}" data-t="${k}">${t}<span class="n">${n}</span></button>`;
  }).join('');
  $$('#lTabs .tab').forEach(b => b.onclick = () => { f.tab = b.dataset.t; go('list'); });
  const st = LIST_TABS.find(x => x[0] === f.tab)[2];
  let list = st ? rows.filter(r => st.split(',').includes(r.status)) : rows;
  if (['ACTIVE', 'PENDING', 'ACCEPTED'].includes(f.tab)) list = list.slice().sort((a, b) => (a.unit + String(a.queue).padStart(4, '0')).localeCompare(b.unit + String(b.queue).padStart(4, '0')));
  $('#lBody').innerHTML = list.length ? `<div class="blist">${list.map(bookingCard).join('')}</div>` : '<div class="card empty">ไม่มีรายการ</div>';
  $$('#lBody .bk').forEach(el => el.onclick = e => { if (e.target.closest('[data-act]')) return; showBooking(el.dataset.id); });
  $$('#lBody [data-act]').forEach(b => b.onclick = () => run(async () => {
    const act = b.dataset.act, base = rows.find(r => r.id === b.dataset.id);
    doAction(act, ['edit', 'print', 'pdf'].includes(act) ? await call('getBooking', { id: base.id }) : base);
  }));
}

function bookingCard(b) {
  const waitH = hrs(b.createdAt);
  const late = b.status === 'PENDING' && waitH > CFG.PENDING_ALERT_HOURS;
  let sub = '';
  if (b.status === 'PENDING') sub = `<span class="wait ${late ? 'late' : ''}">⏳ รอมาแล้ว ${fmtDur(waitH)}</span>`;
  else if (b.status === 'ACCEPTED') sub = `<span class="wait">เตียง ${esc(b.plannedBed || '-')} ${b.plannedAt ? '· นัดย้าย ' + fmtDT(b.plannedAt) : ''}</span>`;
  else if (b.status === 'ADMITTED') sub = `<span class="wait">รับเข้า ${fmtDT(b.admitAt)} · เตียง ${esc(b.plannedBed || '-')}</span>`;
  else if (CLOSED_NEG.includes(b.status)) sub = `<span class="wait">เหตุผล: ${esc(reasonText(b))}</span>`;
  else if (b.status === 'DISCHARGED') sub = `<span class="wait">ย้ายออก ${fmtDT(b.dischargeAt)} · ${esc(b.dischargeReason)}</span>`;
  return `<div class="bk s-${b.status} ${late ? 'late' : ''}" data-id="${b.id}">
    <div>
      <div class="row1">${chip(b.status)}<span class="chip unit">${esc(unitName(b.unit))}</span>${b.priority === 'urgent' ? '<span class="chip urgent">ด่วน</span>' : ''}<span class="id">${esc(b.id)}</span></div>
      <div class="pt">${esc(b.patientName)} <small class="muted">HN ${esc(b.hn)}${b.age ? ' · อายุ ' + esc(b.age) : ''}</small></div>
      <div class="dx">Dx: ${esc(b.diagnosis)}</div>
      <div class="muted" style="font-size:13px">จาก <b>${esc(b.fromWard)}</b> · จองเมื่อ ${fmtDT(b.createdAt)}</div>
    </div>
    <div class="side">${b.queue ? `<span class="chip q">คิวที่ ${b.queue}</span>` : ''}${sub}<div class="acts">${quickActs(b)}</div></div>
  </div>`;
}

const isUnitStaff = b => S.user.role === 'admin' || (S.user.role === 'icu' && S.user.unit === b.unit);
const isRequester = b => S.user.role === 'admin' || b.fromWard === S.user.unit || b.createdBy === S.user.username;

function quickActs(b, full) {
  const a = [];
  if (isUnitStaff(b)) {
    if (b.status === 'PENDING') a.push(['accept', '✔ ตอบรับ', 'green'], ['reject', '✖ ไม่รับ', 'red']);
    if (b.status === 'ACCEPTED') a.push(['admit', '🛏 รับเข้าแล้ว', 'blue'], ['reject', '✖ ไม่รับ', 'red']);
    if (b.status === 'ADMITTED') a.push(['discharge', '↗ ย้ายออก', 'violet']);
  }
  if (isRequester(b)) {
    if (full && b.status === 'PENDING') a.push(['edit', '✎ แก้ไข', '']);
    if (ACTIVE.includes(b.status) && !(isUnitStaff(b) && S.user.role !== 'admin')) a.push(['cancel', 'ยกเลิกการจอง', 'red']);
  }
  if (full) a.push(['pdf', '⬇ บันทึก PDF', ''], ['print', '🖨 พิมพ์', '']);
  return a.map(([k, t, c]) => `<button class="btn sm ${c}" data-act="${k}" data-id="${b.id}">${t}</button>`).join('');
}

/* ---------- รายละเอียด ---------- */
async function showBooking(id) {
  const b = await call('getBooking', { id });
  const box = openModal(`
    <div class="mhead"><div><div style="display:flex;gap:6px;flex-wrap:wrap">${chip(b.status)}<span class="chip unit">${esc(unitName(b.unit))}</span>${b.priority === 'urgent' ? '<span class="chip urgent">ด่วน</span>' : ''}${b.queue ? `<span class="chip q">คิวที่ ${b.queue}</span>` : ''}</div>
      <h3 style="margin-top:8px">${esc(b.patientName)} <small class="muted">HN ${esc(b.hn)}</small></h3></div>
      <button class="icon-btn" data-close>✕</button></div>
    ${stepperHTML(b)}
    <div class="mfoot" style="margin:0 0 14px">${quickActs(b, true)}</div>
    <div class="doc-wrap">${docHTML(b)}</div>`, true);
  $$('[data-act]', box).forEach(btn => btn.onclick = () => doAction(btn.dataset.act, b));
}

/* ---------- action dialogs ---------- */
function reasonPicker(list) {
  return `<div class="opts" style="grid-template-columns:repeat(auto-fill,minmax(165px,1fr))">${list.concat('อื่นๆ').map(r => `<label class="chk"><input type="radio" name="reason" value="${esc(r)}">${esc(r)}</label>`).join('')}</div>
    <input type="text" name="reasonOther" placeholder="ระบุเหตุผลอื่นๆ / รายละเอียดเพิ่มเติม" style="margin-top:8px">`;
}

function doAction(act, b) {
  if (act === 'print') return printBooking(b);
  if (act === 'pdf') return savePDF(b);
  if (act === 'edit') { closeModal(); return go('new', { unit: b.unit, prefill: b, mode: 'edit' }); }
  const me = { name: S.user.displayName };
  const head = `<p class="muted" style="margin:0 0 12px">${esc(b.patientName)} · HN ${esc(b.hn)} · ${esc(b.fromWard)} → ${esc(unitName(b.unit))}</p>`;
  const sig = f => f.querySelector('.sigbox') ? f.querySelector('.sigbox').getSig() : null;
  const cfg = {
    accept: { t: '✔ ตอบรับการจองเตียง', btn: 'ยืนยันตอบรับ', cls: 'green', body: `
      <div class="grid g2" style="gap:12px"><label class="fld"><span>เตียงที่จัดให้</span><input name="plannedBed" placeholder="เช่น เตียง 5"></label>
      <label class="fld"><span>เวลานัดย้าย (ถ้ามี)</span><input type="datetime-local" name="plannedAt"></label></div>
      <label class="fld" style="margin-top:12px"><span>หมายเหตุถึงหน่วยงาน</span><textarea name="note" rows="2" placeholder="เช่น เตรียม transport ventilator"></textarea></label>
      <div style="margin-top:12px">${sigHTML('receiver', 'ลงชื่อผู้รับข้อมูล (ICU)', false, me)}</div>`,
      send: f => call('respond', { id: b.id, decision: 'accept', plannedBed: f.plannedBed.value, plannedAt: f.plannedAt.value, note: f.note.value, sig: sig(f) }) },
    reject: { t: '✖ ไม่รับการจองเตียง', btn: 'ยืนยันไม่รับ', cls: 'red', body: `<div class="fld"><span>เหตุผลการไม่รับ <b class="req">*</b></span>${reasonPicker(S.reasons)}</div>
      <label class="fld" style="margin-top:12px"><span>หมายเหตุ</span><textarea name="note" rows="2"></textarea></label>`,
      send: f => call('respond', { id: b.id, decision: 'reject', reason: (f.querySelector('[name=reason]:checked') || {}).value, reasonOther: f.reasonOther.value, note: f.note.value }) },
    cancel: { t: '↩ ยกเลิกการจองเตียง', btn: 'ยืนยันยกเลิก', cls: 'red', body: `<div class="fld"><span>เหตุผลการยกเลิก <b class="req">*</b></span>${reasonPicker(S.reasons)}</div>
      <label class="fld" style="margin-top:12px"><span>หมายเหตุ</span><textarea name="note" rows="2"></textarea></label>`,
      send: f => call('cancelBooking', { id: b.id, reason: (f.querySelector('[name=reason]:checked') || {}).value, reasonOther: f.reasonOther.value, note: f.note.value }) },
    admit: { t: '🛏 บันทึกรับผู้ป่วยเข้า ICU', btn: 'บันทึกรับเข้า', cls: 'blue', body: `
      <div class="grid g2" style="gap:12px"><label class="fld"><span>วัน/เวลาที่รับเข้า</span><input type="datetime-local" name="admitAt" value="${nowLocal()}"></label>
      <label class="fld"><span>เตียง</span><input name="bed" value="${esc(b.plannedBed || '')}"></label></div>
      ${b.status === 'PENDING' ? `<div style="margin-top:12px">${sigHTML('receiver', 'ลงชื่อผู้รับข้อมูล (ICU)', false, me)}</div>` : ''}
      <p class="muted" style="margin:10px 0 0">ระบบจะเพิ่มจำนวนเตียงที่ใช้ของ ${esc(unitName(b.unit))} ให้อัตโนมัติ</p>`,
      send: f => call('admit', { id: b.id, admitAt: f.admitAt.value, bed: f.bed.value, sig: sig(f) }) },
    discharge: { t: '↗ บันทึกย้ายผู้ป่วยออกจาก ICU', btn: 'บันทึกย้ายออก', cls: 'violet', body: `
      <label class="fld"><span>วัน/เวลาที่ย้ายออก</span><input type="datetime-local" name="dischargeAt" value="${nowLocal()}"></label>
      <div class="fld" style="margin-top:12px"><span>เหตุผลการย้ายออก <b class="req">*</b></span>${reasonPicker(S.dischargeReasons)}</div>
      <div style="margin-top:12px">${sigHTML('sender', 'แพทย์ / พยาบาลผู้ส่งออก', false, me)}</div>`,
      send: f => { const r = (f.querySelector('[name=reason]:checked') || {}).value; return call('discharge', { id: b.id, dischargeAt: f.dischargeAt.value, reason: r === 'อื่นๆ' ? 'อื่นๆ: ' + f.reasonOther.value : r, sig: sig(f) }); } }
  }[act];
  const box = openModal(`<div class="mhead"><h3>${cfg.t}</h3><button class="icon-btn" data-close>✕</button></div>${head}
    <form id="actForm">${cfg.body}<div class="mfoot"><button type="button" class="btn" data-close>ปิด</button><button class="btn ${cfg.cls}">${cfg.btn}</button></div></form>`);
  const f = $('#actForm', box);
  initSigs(f);
  if (f.reasonOther) f.reasonOther.oninput = () => { if (f.reasonOther.value && !f.querySelector('[name=reason]:checked')) f.querySelector('[name=reason][value="อื่นๆ"]').checked = true; };
  f.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      if (['reject', 'cancel'].includes(act)) {
        const r = (f.querySelector('[name=reason]:checked') || {}).value;
        if (!r) return swAlert('warning', 'กรุณาเลือกเหตุผล', 'เลือกเหตุผลอย่างน้อย 1 ข้อก่อนยืนยัน');
        if (r === 'อื่นๆ' && !f.reasonOther.value.trim()) return swAlert('warning', 'กรุณาระบุเหตุผลอื่นๆ', 'พิมพ์เหตุผลในช่อง "ระบุเหตุผลอื่นๆ"');
        if (!await swConfirm(act === 'reject' ? 'ยืนยันไม่รับการจอง?' : 'ยืนยันยกเลิกการจอง?', `${esc(b.patientName)} · HN ${esc(b.hn)}<br>เหตุผล: <b>${esc(r === 'อื่นๆ' ? f.reasonOther.value : r)}</b>`, act === 'reject' ? 'ไม่รับ' : 'ยกเลิกการจอง', 'warning', true)) return;
      }
      await cfg.send(f);
      closeModal(); toast(cfg.t.replace(/^\S+ /, '') + ' เรียบร้อย', 'ok');
      poll(); go(S.page === 'new' ? 'list' : S.page);
    });
  };
}

/* ======================================================================
   ข้อมูลรับ / ไม่รับเตียง
   ====================================================================== */
async function pgReport() {
  S.repF = S.repF || { from: addDays(today(), -29), to: today(), unit: S.user.role === 'icu' ? S.user.unit : '', tab: 'ALL' };
  const f = S.repF;
  main().innerHTML = `
    <div class="page-head"><div><h2>ข้อมูลการรับเตียง / ไม่รับเตียง</h2><p class="muted">รายการที่ ICU ตอบกลับแล้ว พร้อมเหตุผลการไม่รับและการยกเลิก</p></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="rptPrint">🖨 พิมพ์รายงาน</button><button class="btn primary" id="csvBtn">⬇ ส่งออก Excel</button></div></div>
    <div class="filters card">
      <label class="fld"><span>ตั้งแต่วันที่</span><input type="date" id="rFrom" value="${f.from}"></label>
      <label class="fld"><span>ถึงวันที่</span><input type="date" id="rTo" value="${f.to}"></label>
      <label class="fld"><span>หน่วย ICU</span><select id="rUnit"><option value="">ทุกหน่วย</option>${S.units.map(u => `<option value="${u.code}" ${f.unit === u.code ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
    </div>
    <div id="rBody"><div class="empty">กำลังโหลด…</div></div>`;
  const reload = () => { f.from = $('#rFrom').value; f.to = $('#rTo').value; f.unit = $('#rUnit').value; go('report'); };
  ['#rFrom', '#rTo', '#rUnit'].forEach(s => $(s).onchange = reload);

  const all = (await call('listBookings', { filter: { from: f.from, to: f.to, unit: f.unit } }, { silent: true })).filter(r => r.status !== 'PENDING');
  const ok = all.filter(r => OK_STATUSES.includes(r.status)), rej = all.filter(r => r.status === 'REJECTED'), can = all.filter(r => r.status === 'CANCELLED');
  const tabs = [['ALL', 'ทั้งหมด', all], ['OK', 'รับเตียง', ok], ['REJ', 'ไม่รับ', rej], ['CAN', 'ยกเลิกโดยผู้จอง', can]];
  const list = tabs.find(t => t[0] === f.tab)[2];
  const rc = reasonCounts(all), maxR = rc.length ? rc[0][1] : 1, negN = rej.length + can.length;
  const others = rej.concat(can).filter(x => x.reason === 'อื่นๆ');
  $('#rBody').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="v">${all.length}</div><div class="l">ตอบกลับ/ปิดแล้ว</div><span class="i">📝</span></div>
      <div class="kpi green"><div class="v">${ok.length}</div><div class="l">รับเตียง (${pct(ok.length, all.length)}%)</div><span class="i">✅</span></div>
      <div class="kpi red"><div class="v">${rej.length}</div><div class="l">ไม่รับ (${pct(rej.length, all.length)}%)</div><span class="i">⛔</span></div>
      <div class="kpi gray"><div class="v">${can.length}</div><div class="l">ยกเลิกโดยผู้จอง</div><span class="i">↩️</span></div>
    </div>
    <div class="grid g2" style="margin-bottom:18px">
      <div class="card"><h3>สรุปเหตุผลการไม่รับ / ยกเลิก</h3>
        ${rc.length ? `<table class="tbl"><tr><th>เหตุผล</th><th class="num">ไม่รับ</th><th class="num">ยกเลิก</th><th class="num">รวม</th><th style="width:36%">สัดส่วน</th></tr>
        ${rc.map(([r, n]) => `<tr><td>${esc(r)}</td><td class="num">${rej.filter(x => x.reason === r).length}</td><td class="num">${can.filter(x => x.reason === r).length}</td><td class="num"><b>${n}</b></td><td><div class="hbar"><div class="b" style="width:${n * 100 / maxR}%"></div><small>${pct(n, negN)}%</small></div></td></tr>`).join('')}</table>` : '<div class="empty">ยังไม่มีรายการไม่รับ/ยกเลิก</div>'}
        ${others.length ? `<p class="muted" style="margin:12px 0 0"><b>รายละเอียด "อื่นๆ":</b> ${others.map(x => esc(x.reasonOther)).join(' · ')}</p>` : ''}
      </div>
      <div class="card"><h3>เหตุผลแยกตามหน่วย ICU</h3><div class="chart-box"><canvas id="chRU"></canvas></div></div>
    </div>
    <div class="tabs">${tabs.map(([k, t, l]) => `<button class="tab ${f.tab === k ? 'on' : ''}" data-t="${k}">${t}<span class="n">${l.length}</span></button>`).join('')}</div>
    <div class="card tbl-wrap" style="padding:6px">${list.length ? `<table class="tbl"><tr><th>เลขที่</th><th>วันที่จอง</th><th>ผู้ป่วย</th><th>HN</th><th>จาก</th><th>ICU</th><th>ผล</th><th>เหตุผล / เตียง</th><th>ตอบกลับโดย</th><th class="num">ใช้เวลา</th></tr>
      ${list.map(b => `<tr class="click" data-id="${b.id}"><td>${esc(b.id)}</td><td>${fmtDT(b.createdAt)}</td><td>${esc(b.patientName)}</td><td>${esc(b.hn)}</td><td>${esc(b.fromWard)}</td><td>${esc(unitName(b.unit))}</td><td>${chip(b.status)}</td>
        <td>${CLOSED_NEG.includes(b.status) ? esc(reasonText(b)) : 'เตียง ' + esc(b.plannedBed || '-')}</td><td>${esc(b.status === 'CANCELLED' ? b.cancelBy : b.respondBy)}</td><td class="num">${fmtDur(hrs(b.createdAt, b.respondAt || b.cancelAt))}</td></tr>`).join('')}</table>` : '<div class="empty">ไม่มีรายการ</div>'}</div>`;
  $$('#rBody .tab').forEach(t => t.onclick = () => { f.tab = t.dataset.t; go('report'); });
  $$('#rBody tr.click').forEach(tr => tr.onclick = () => showBooking(tr.dataset.id));
  $('#csvBtn').onclick = () => exportXLSX(list, all, `ICU-booking_${f.from}_${f.to}`, f);
  $('#rptPrint').onclick = () => printReport(list, all, f, tabs.find(t => t[0] === f.tab)[1]);
  if (chartBase() && rc.length) {
    const units = S.units.filter(u => all.some(r => r.unit === u.code && CLOSED_NEG.includes(r.status)));
    const cx = $('#chRU').getContext('2d');
    S.charts.ru = new Chart(cx, {
      type: 'bar', plugins: [shadowPlugin],
      data: { labels: units.map(u => u.name), datasets: rc.map(([r], i) => ({ label: r, backgroundColor: PALETTE[i % PALETTE.length], borderRadius: 7, borderSkipped: false, barPercentage: .75, categoryPercentage: .9, data: units.map(u => all.filter(x => x.unit === u.code && CLOSED_NEG.includes(x.status) && x.reason === r).length) })) },
      options: { maintainAspectRatio: false, indexAxis: 'y', layout: { padding: { right: 44 } }, scales: { x: { stacked: true, grace: '15%', ticks: { precision: 0 } }, y: { stacked: true, grid: { display: false } } }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, usePointStyle: true } }, vals: { totals: true } } }
    });
  } else if ($('#chRU')) $('#chRU').parentElement.innerHTML = '<div class="empty">ยังไม่มีข้อมูล</div>';
}

/* ---------- ส่งออก Excel (.xlsx) ---------- */
const EXPORT_COLS = [['id', 'เลขที่ใบจอง'], ['createdAt', 'วันที่บันทึก'], ['bookAt', 'วันที่/เวลาที่จอง'], ['fromWard', 'หน่วยงานที่ขอจอง'], ['unit', 'ICU'], ['priority', 'ความเร่งด่วน'],
  ['patientName', 'ชื่อผู้ป่วย'], ['age', 'อายุ'], ['hn', 'HN'], ['an', 'AN'], ['bed', 'เตียงเดิม'], ['diagnosis', 'Diagnosis'], ['underlying', 'Underlying'], ['requestDoctor', 'แพทย์ผู้จอง'],
  ['status', 'สถานะ'], ['respondAt', 'ตอบกลับเมื่อ'], ['respondBy', 'ตอบกลับโดย'], ['plannedBed', 'เตียงที่จัดให้'], ['plannedAt', 'นัดย้าย'], ['reason', 'เหตุผลไม่รับ/ยกเลิก'], ['reasonOther', 'เหตุผลเพิ่มเติม'],
  ['responseNote', 'หมายเหตุ ICU'], ['admitAt', 'รับเข้า ICU'], ['dischargeAt', 'ย้ายออก'], ['dischargeReason', 'เหตุผลย้ายออก'], ['dischargeBy', 'ผู้ส่งออก'], ['cancelAt', 'ยกเลิกเมื่อ'], ['cancelBy', 'ยกเลิกโดย'],
  ['_wait', 'จอง→ตอบกลับ (ชม.)'], ['_admit', 'จอง→ได้เตียง (ชม.)'], ['summary', 'รายละเอียดใบจองทั้งหมด']];

function exportVal(r, k) {
  if (k === 'status') return STATUS[r.status] ? STATUS[r.status].t : r.status;
  if (k === 'unit') return unitName(r.unit);
  if (k === 'priority') return r.priority === 'urgent' ? 'ด่วน' : 'ปกติ';
  if (k === '_wait') { const h = hrs(r.createdAt, r.respondAt || r.cancelAt); return r.respondAt || r.cancelAt ? +h.toFixed(1) : ''; }
  if (k === '_admit') return r.admitAt ? +hrs(r.createdAt, r.admitAt).toFixed(1) : '';
  return r[k] == null ? '' : String(r[k]);
}

function sheetFrom(XLSX, header, rows, opt = {}) {
  const ws = XLSX.utils.aoa_to_sheet([header].concat(rows));
  ws['!cols'] = header.map((h, i) => {
    const len = Math.max(String(h).length + 2, ...rows.map(r => String(r[i] ?? '').split('\n').reduce((m, x) => Math.max(m, x.length), 0)));
    return { wch: Math.min(opt.max || 45, Math.max(8, Math.ceil(len * 1.05))) };
  });
  if (rows.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: header.length - 1 } }) };
  return ws;
}

async function exportXLSX(rows, all, name, f) {
  if (!rows.length) return toast('ไม่มีรายการให้ส่งออก', 'err');
  loading(true);
  try {
    if (!window.XLSX) await loadScript(XLSX_LIB);
    const wb = XLSX.utils.book_new();
    // 1) รายการทั้งหมด
    XLSX.utils.book_append_sheet(wb, sheetFrom(XLSX, EXPORT_COLS.map(c => c[1]), rows.map(r => EXPORT_COLS.map(([k]) => exportVal(r, k))), { max: 60 }), 'รายการจอง');
    // 2) สรุป
    const rc = reasonCounts(all), ok = all.filter(r => OK_STATUSES.includes(r.status)).length, rej = all.filter(r => r.status === 'REJECTED').length, can = all.filter(r => r.status === 'CANCELLED').length;
    const sum = [['ช่วงวันที่', `${fmtDT(f.from)} – ${fmtDT(f.to)}`], ['หน่วย ICU', f.unit ? unitName(f.unit) : 'ทุกหน่วย'], ['ตอบกลับ/ปิดแล้ว', all.length], ['รับเตียง', ok], ['ไม่รับ', rej], ['ยกเลิกโดยผู้จอง', can], ['อัตราการตอบรับ (%)', pct(ok, ok + rej)], [], ['เหตุผลการไม่รับ/ยกเลิก', 'จำนวน']].concat(rc)
      .concat([[], ['หน่วย ICU', 'จอง', 'รับ', 'ไม่รับ', 'ยกเลิก']]).concat(S.units.map(u => { const x = all.filter(r => r.unit === u.code); return [u.name, x.length, x.filter(r => OK_STATUSES.includes(r.status)).length, x.filter(r => r.status === 'REJECTED').length, x.filter(r => r.status === 'CANCELLED').length]; }).filter(r => r[1]));
    const ws = XLSX.utils.aoa_to_sheet([[`สรุปการจองเตียง ICU — ${CFG.HOSPITAL}`]].concat(sum));
    ws['!cols'] = [{ wch: 30 }, { wch: 26 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, 'สรุป');
    // 3) แยกชีทตามหน่วย: ทุกช่องของใบจองหน่วยนั้นเป็นคอลัมน์
    S.units.forEach(u => {
      const list = rows.filter(r => r.unit === u.code), schema = UNIT_FORMS[u.code];
      if (!list.length || !schema) return;
      const fields = schema.fields.filter(x => x.k && !['h', 'icu', 'icusig', 'ward'].includes(x.type) && !['patientName', 'hn', 'priority'].includes(x.k));
      const seen = new Set(), uniq = fields.filter(x => !seen.has(x.k) && seen.add(x.k));
      const head = ['เลขที่ใบจอง', 'วันที่บันทึก', 'หน่วยงานที่ขอจอง', 'ชื่อผู้ป่วย', 'HN', 'ความเร่งด่วน', 'สถานะ'].concat(uniq.map(x => x.label || 'ข้อบ่งชี้'), ['เตียงที่จัดให้', 'รับเข้า ICU', 'ย้ายออก', 'เหตุผลไม่รับ/ยกเลิก']);
      const data = list.map(r => {
        const form = JSON.parse(r.formJson || '{}');
        return [r.id, r.createdAt, r.fromWard, r.patientName, r.hn, exportVal(r, 'priority'), exportVal(r, 'status')]
          .concat(uniq.map(x => { const v = isCore(x.k) ? r[x.k] : form[x.k]; return x.type === 'sig' ? (v || '') : fmtVal(x, v); }),
            [r.plannedBed, r.admitAt, r.dischargeAt, CLOSED_NEG.includes(r.status) ? reasonText(r) : '']);
      });
      XLSX.utils.book_append_sheet(wb, sheetFrom(XLSX, head, data, { max: 50 }), ('ใบจอง ' + u.name).slice(0, 31));
    });
    XLSX.writeFile(wb, name + '.xlsx', { compression: true });
    toast('⬇ ส่งออกไฟล์ Excel แล้ว', 'ok');
  } catch (e) {
    console.error(e); toast('สร้างไฟล์ Excel ไม่สำเร็จ — ส่งออกเป็น CSV แทน', 'err'); exportCSV(rows, name + '.csv');
  } finally { loading(false); }
}

function exportCSV(rows, name) {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [EXPORT_COLS.map(c => q(c[1])).join(',')].concat(rows.map(r => EXPORT_COLS.map(([k]) => q(k === 'hn' || k === 'an' ? (r[k] ? '="' + r[k] + '"' : '') : exportVal(r, k))).join(',')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- พิมพ์รายงาน (A4 แนวนอน) ---------- */
function printReport(list, all, f, tabName) {
  const ok = all.filter(r => OK_STATUSES.includes(r.status)).length, rej = all.filter(r => r.status === 'REJECTED').length, can = all.filter(r => r.status === 'CANCELLED').length;
  const rc = reasonCounts(all);
  $('#printArea').innerHTML = `<div class="rpt">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0f766e;padding-bottom:4px;margin-bottom:6px">
      <div><h1>รายงานการรับเตียง / ไม่รับเตียง ICU</h1><div class="sub" style="margin:0">${esc(CFG.HOSPITAL)} · ${f.unit ? esc(unitName(f.unit)) : 'ทุกหน่วย ICU'} · ${fmtDT(f.from)} – ${fmtDT(f.to)} · รายการ: ${esc(tabName)}</div></div>
      <div class="sub" style="margin:0">พิมพ์เมื่อ ${fmtDT(nowLocal())} โดย ${esc(S.user.displayName)}</div></div>
    <div class="k"><div>ตอบกลับ/ปิดแล้ว<b>${all.length}</b></div><div>รับเตียง<b>${ok} (${pct(ok, all.length)}%)</b></div><div>ไม่รับ<b>${rej} (${pct(rej, all.length)}%)</b></div><div>ยกเลิกโดยผู้จอง<b>${can}</b></div>
      <div style="flex:2">เหตุผลไม่รับ/ยกเลิก<br>${rc.length ? rc.map(([r, n]) => `${esc(r)} <b style="display:inline;font-size:11px">${n}</b>`).join(' · ') : '-'}</div></div>
    <table><thead><tr><th>#</th><th>เลขที่</th><th>วันที่จอง</th><th>ผู้ป่วย</th><th>HN</th><th>Diagnosis</th><th>จาก</th><th>ICU</th><th>ผล</th><th>เหตุผล / เตียง</th><th>ตอบกลับโดย</th><th>ใช้เวลา</th></tr></thead>
    <tbody>${list.map((b, i) => `<tr><td>${i + 1}</td><td style="white-space:nowrap">${esc(b.id)}</td><td style="white-space:nowrap">${fmtDT(b.createdAt)}</td><td>${esc(b.patientName)}</td><td>${esc(b.hn)}</td><td>${esc(b.diagnosis)}</td><td>${esc(b.fromWard)}</td><td>${esc(unitName(b.unit))}</td>
      <td style="white-space:nowrap">${esc(STATUS[b.status].t)}</td><td>${CLOSED_NEG.includes(b.status) ? esc(reasonText(b)) : 'เตียง ' + esc(b.plannedBed || '-')}</td><td>${esc(b.status === 'CANCELLED' ? b.cancelBy : b.respondBy)}</td><td style="white-space:nowrap">${fmtDur(hrs(b.createdAt, b.respondAt || b.cancelAt))}</td></tr>`).join('')}</tbody></table>
    ${list.length ? '' : '<p>ไม่มีรายการ</p>'}</div>`;
  setPrintPage('landscape');
  setTimeout(() => window.print(), 120);
}

/* ======================================================================
   สถานะเตียง
   ====================================================================== */
async function pgBeds() {
  const [units, rows] = await Promise.all([call('units', {}, { silent: true }), call('stats', { filter: { from: today(), to: today() } }, { silent: true })]);
  S.units = units;
  const active = rows.filter(r => ACTIVE.includes(r.status));
  const canEdit = u => S.user.role === 'admin' || (S.user.role === 'icu' && S.user.unit === u.code);
  main().innerHTML = `
    <div class="page-head"><div><h2>สถานะเตียง ICU</h2><p class="muted">หน่วย ICU ปรับจำนวนเตียงที่ใช้อยู่ได้ตลอด (ระบบเพิ่ม/ลดให้อัตโนมัติเมื่อบันทึกรับเข้า/ย้ายออก)</p></div></div>
    ${bedBoard(units, active)}
    <div class="card" style="margin-top:20px"><h3>ปรับจำนวนเตียง</h3><div class="tbl-wrap"><table class="tbl">
      <tr><th>หน่วย</th><th>ชื่อเต็ม</th><th>เตียงทั้งหมด</th><th>ใช้อยู่</th><th>อัปเดตล่าสุด</th><th></th></tr>
      ${units.map(u => `<tr data-u="${u.code}"><td><b>${esc(u.name)}</b></td><td>${esc(u.fullName)}</td>
        <td><input type="number" min="0" class="cap" value="${u.capacity}" style="width:90px" ${canEdit(u) ? '' : 'disabled'}></td>
        <td><div style="display:flex;gap:6px;align-items:center">${canEdit(u) ? '<button class="btn sm" data-d="-1">−</button>' : ''}<input type="number" min="0" class="occ" value="${u.occupied}" style="width:80px" ${canEdit(u) ? '' : 'disabled'}>${canEdit(u) ? '<button class="btn sm" data-d="1">+</button>' : ''}</div></td>
        <td><small class="muted">${u.updatedAt ? fmtDT(u.updatedAt) + ' · ' + esc(u.updatedBy) : '-'}</small></td>
        <td>${canEdit(u) ? '<button class="btn sm primary save">บันทึก</button>' : ''}</td></tr>`).join('')}
    </table></div></div>`;
  $$('tr[data-u]').forEach(tr => {
    $$('[data-d]', tr).forEach(b => b.onclick = () => { const i = $('.occ', tr); i.value = Math.max(0, (+i.value || 0) + (+b.dataset.d)); });
    const s = $('.save', tr);
    if (s) s.onclick = () => run(async () => { S.units = await call('updateUnit', { code: tr.dataset.u, capacity: $('.cap', tr).value, occupied: $('.occ', tr).value }); toast('บันทึกสถานะเตียงแล้ว', 'ok'); go('beds'); });
  });
}

/* ======================================================================
   ผู้ดูแลระบบ
   ====================================================================== */
async function pgAdmin(tab) {
  S.admTab = tab || S.admTab || 'users';
  main().innerHTML = `<div class="page-head"><div><h2>ผู้ใช้งาน & ตั้งค่า</h2><p class="muted">จัดการบัญชีหน่วยงาน เหตุผลการไม่รับ และประวัติการใช้งาน</p></div></div>
    <div class="tabs">${[['users', '👥 บัญชีผู้ใช้'], ['reasons', '📝 เหตุผลการไม่รับ'], ['logs', '🕘 ประวัติการใช้งาน']].map(([k, t]) => `<button class="tab ${S.admTab === k ? 'on' : ''}" data-t="${k}">${t}</button>`).join('')}</div>
    <div id="aBody"><div class="empty">กำลังโหลด…</div></div>`;
  $$('.tabs .tab').forEach(t => t.onclick = () => go('admin', t.dataset.t));
  const body = $('#aBody');
  if (S.admTab === 'users') {
    const users = await call('listUsers', {}, { silent: true });
    body.innerHTML = `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap"><h3 style="margin:0">บัญชีผู้ใช้ (${users.length})</h3><button class="btn primary" id="addUser">➕ เพิ่มผู้ใช้</button></div>
      <p class="muted" style="margin-top:0">• <b>หอผู้ป่วย/หน่วยงาน</b> = กรอกใบจองและติดตามสถานะ &nbsp;• <b>หน่วย ICU</b> = ตอบรับ/ไม่รับการจองของหน่วยตนเอง &nbsp;• <b>ผู้บริหาร</b> = ดูข้อมูลทุกหน่วย</p>
      <div class="tbl-wrap"><table class="tbl"><tr><th>ชื่อผู้ใช้</th><th>ชื่อที่แสดง</th><th>สิทธิ์</th><th>หน่วยงาน</th><th>สถานะ</th><th></th></tr>
      ${users.map(u => `<tr><td><code>${esc(u.username)}</code></td><td>${esc(u.displayName)}</td><td>${ROLE_T[u.role] || u.role}</td><td>${esc(u.role === 'icu' ? unitName(u.unit) : u.unit)}</td>
        <td>${u.active === 'Y' ? '<span class="chip st-ADMITTED">ใช้งาน</span>' : '<span class="chip st-CANCELLED">ปิด</span>'}${u.mustChange === 'Y' ? ' <span class="chip st-PENDING">รหัสเริ่มต้น</span>' : ''}</td>
        <td><button class="btn sm" data-u="${esc(u.username)}">แก้ไข</button></td></tr>`).join('')}</table></div></div>`;
    $('#addUser').onclick = () => userDialog();
    $$('[data-u]', body).forEach(b => b.onclick = () => userDialog(users.find(u => u.username === b.dataset.u)));
  } else if (S.admTab === 'reasons') {
    body.innerHTML = `<div class="card" style="max-width:580px"><h3>เหตุผลการไม่รับ / ยกเลิกการจอง</h3><p class="muted">พิมพ์ 1 เหตุผลต่อ 1 บรรทัด ("อื่นๆ" พร้อมช่องให้พิมพ์จะแสดงท้ายรายการเสมอ)</p>
      <textarea id="rsn" rows="10">${esc(S.reasons.join('\n'))}</textarea><div class="mfoot"><button class="btn primary" id="saveRsn">บันทึก</button></div></div>`;
    $('#saveRsn').onclick = () => run(async () => { S.reasons = await call('saveReasons', { reasons: $('#rsn').value.split('\n').map(s => s.trim()).filter(Boolean) }); toast('บันทึกเหตุผลแล้ว', 'ok'); go('admin', 'reasons'); });
  } else {
    const logs = await call('getLogs', {}, { silent: true });
    const T = { login: 'เข้าสู่ระบบ', createBooking: 'จองเตียง', updateBooking: 'แก้ไขการจอง', cancelBooking: 'ยกเลิกการจอง', accept: 'ตอบรับ', reject: 'ไม่รับ', admit: 'รับเข้า ICU', discharge: 'ย้ายออก', updateUnit: 'ปรับเตียง', createUser: 'เพิ่มผู้ใช้', updateUser: 'แก้ไขผู้ใช้', saveReasons: 'แก้เหตุผล', changePassword: 'เปลี่ยนรหัสผ่าน' };
    body.innerHTML = `<div class="card tbl-wrap" style="padding:6px;max-height:70vh"><table class="tbl"><tr><th>เวลา</th><th>ผู้ใช้</th><th>การกระทำ</th><th>เลขที่จอง</th><th>รายละเอียด</th></tr>
      ${logs.map(l => `<tr><td style="white-space:nowrap">${fmtDT(l.time)}</td><td>${esc(l.username)}</td><td>${esc(T[l.action] || l.action)}</td><td>${esc(l.bookingId)}</td><td>${esc(l.detail)}</td></tr>`).join('')}</table></div>`;
  }
}

function userDialog(u) {
  const isNew = !u; u = u || { role: 'ward', active: 'Y' };
  const box = openModal(`<div class="mhead"><h3>${isNew ? '➕ เพิ่มผู้ใช้' : '✎ แก้ไขผู้ใช้ ' + esc(u.username)}</h3><button class="icon-btn" data-close>✕</button></div>
    <form id="uf" class="grid g2" style="gap:12px">
      <label class="fld"><span>ชื่อผู้ใช้ (a-z, 0-9)</span><input name="username" value="${esc(u.username || '')}" ${isNew ? '' : 'readonly'} required></label>
      <label class="fld"><span>ชื่อที่แสดง</span><input name="displayName" value="${esc(u.displayName || '')}"></label>
      <label class="fld"><span>สิทธิ์</span><select name="role">${Object.entries(ROLE_T).map(([k, t]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="fld" id="unitWrap"><span>หน่วยงาน</span><input name="unit" value="${esc(u.unit || '')}" placeholder="เช่น อายุรกรรมชาย 1"></label>
      <label class="fld"><span>${isNew ? 'รหัสผ่าน' : 'รีเซ็ตรหัสผ่าน (เว้นว่าง = ไม่เปลี่ยน)'}</span><input name="password" type="text" autocomplete="off" ${isNew ? 'required minlength="6"' : ''}></label>
      <label class="fld"><span>สถานะ</span><select name="active"><option value="Y" ${u.active === 'Y' ? 'selected' : ''}>ใช้งาน</option><option value="N" ${u.active === 'N' ? 'selected' : ''}>ปิดการใช้งาน</option></select></label>
      <div class="mfoot" style="grid-column:1/-1"><button type="button" class="btn" data-close>ยกเลิก</button><button class="btn primary">บันทึก</button></div>
    </form>`);
  const f = $('#uf', box);
  const syncUnit = () => {
    const w = $('#unitWrap', box), cur = f.unit.value;
    if (f.role.value === 'icu') w.innerHTML = `<span>หน่วย ICU</span><select name="unit">${S.units.map(x => `<option value="${x.code}" ${cur === x.code ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
    else if (f.unit.tagName === 'SELECT' || f.role.value === 'admin' || f.role.value === 'viewer') w.innerHTML = `<span>หน่วยงาน</span><input name="unit" value="${esc(f.role.value === 'admin' ? 'ADMIN' : f.role.value === 'viewer' ? (cur && !S.units.some(x => x.code === cur) && cur !== 'ADMIN' ? cur : 'ผู้บริหาร') : (S.units.some(x => x.code === cur) || cur === 'ADMIN' ? '' : cur))}" placeholder="เช่น อายุรกรรมชาย 1">`;
  };
  f.role.onchange = syncUnit; syncUnit();
  f.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      await call('saveUser', { data: { username: f.username.value, displayName: f.displayName.value, role: f.role.value, unit: f.unit.value, password: f.password.value, active: f.active.value } });
      closeModal(); toast('บันทึกผู้ใช้แล้ว', 'ok'); go('admin', 'users');
    });
  };
}

/* ======================================================================
   โหมดเดโม: ข้อมูลจำลอง 30 วัน (เก็บในเบราว์เซอร์ ไม่กระทบชีทจริง)
   ====================================================================== */
const DEMO_SEEDED = 'icubed_demo_seeded_v2';
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function fakeSig(r, i) {
  const c = document.createElement('canvas'); c.width = 300; c.height = 90; const x = c.getContext('2d');
  x.strokeStyle = ['#0b2a6b', '#1e3a8a', '#0f172a', '#1d4ed8'][i % 4]; x.lineWidth = 2.6; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); let px = 30, py = 55; x.moveTo(px, py);
  for (let k = 0; k < 9; k++) { const nx = px + 22 + r() * 14, ny = 25 + r() * 45; x.bezierCurveTo(px + 8, py - 30 * r(), nx - 8, ny + 30 * r(), nx, ny); px = nx; py = ny; }
  x.stroke(); x.beginPath(); x.moveTo(40, 70 + r() * 6); x.quadraticCurveTo(150, 60 + r() * 20, 260, 66); x.stroke();
  return c.toDataURL('image/png');
}
async function ensureDemoData(force) {
  const app = await API.demoApp();
  if (!force && localStorage.getItem(DEMO_SEEDED)) return;
  app.setup();
  const I = app.internal, r = rng(20261209), pick = a => a[Math.floor(r() * a.length)], ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  const pad2 = n => String(n).padStart(2, '0');
  const ts = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const addH = (d, h) => new Date(d.getTime() + h * 36e5);
  // ผู้ใช้เดโม
  const users = I.table_('Users');
  [['ward02', 'หอผู้ป่วยอายุรกรรมหญิง 2', 'ward', 'อายุรกรรมหญิง 2', 'ward1234'], ['surg01', 'หอผู้ป่วยศัลยกรรมชาย', 'ward', 'ศัลยกรรมชาย', 'ward1234'],
   ['ped01', 'หอผู้ป่วยกุมารเวชกรรม 1', 'ward', 'กุมารเวชกรรม 1', 'ward1234'], ['boss', 'หัวหน้าพยาบาล (ผู้บริหาร)', 'viewer', 'ฝ่ายการพยาบาล', 'view1234']]
    .forEach(([u, n, role, unit, pw]) => { if (!users.rows.some(x => x.username === u)) I.createUser_(users, { username: u, displayName: n, role, unit, password: pw }); });
  users.rows.forEach(u => I.update_(users, u, { mustChange: 'N' }));
  const bk = I.table_('Bookings');
  if (bk.rows.length && !force) { app.save(); localStorage.setItem(DEMO_SEEDED, '1'); return; }
  const units = I.table_('Units'), sigT = I.table_('Signatures'), logs = I.table_('Logs');
  const reasons = I.table_('Reasons').rows.filter(x => x.active !== 'N').map(x => x.reason);
  const WARDS = ['อายุรกรรมชาย 1', 'อายุรกรรมหญิง 2', 'ศัลยกรรมชาย', 'ศัลยกรรมหญิง', 'ER', 'ศัลยกรรมกระดูก', 'กุมารเวชกรรม 1', 'Cathlab', 'หอผู้ป่วยพิเศษ 5', 'อายุรกรรมชาย 3'];
  const FN = ['สมชาย', 'สมศรี', 'บุญมี', 'มาลี', 'ประเสริฐ', 'วันเพ็ญ', 'สุนทร', 'จันทร์เพ็ญ', 'ทองดี', 'อำไพ', 'วิชัย', 'ลำดวน', 'สมพร', 'คำปุ่น', 'ธนพล', 'ปิยะนุช', 'ด.ช.ภูมิ', 'ด.ญ.ใบเตย'];
  const LN = ['ใจดี', 'รักไทย', 'ศรีสุข', 'บุญเรือง', 'แสงทอง', 'พันธุ์ดี', 'มั่นคง', 'สายบุรี', 'ทองคำ', 'ชัยมงคล', 'ศรีบุรีรัมย์', 'นาคสุข'];
  const DOCS = ['นพ.ธีรวัฒน์ ใจกล้า', 'พญ.กมลชนก รักษ์ดี', 'นพ.อนุชา เก่งการ', 'พญ.สุภาวดี มีสุข', 'นพ.ปกรณ์ วงศ์ใหญ่', 'พญ.ณัฐธิดา สดใส'];
  const NURSES = ['พว.อรุณี แสงจันทร์', 'พว.กาญจนา ใจงาม', 'พว.ศิริพร ทองมา', 'พว.วนิดา บุญยืน'];
  const DX = { CVT: ['CAD s/p CABG', 'Severe AS s/p AVR', 'Aortic aneurysm s/p graft', 'Lung mass s/p lobectomy'], MICU: ['Septic shock with AKI', 'Severe pneumonia with respiratory failure', 'DKA with severe acidosis', 'Status epilepticus'],
    MIW: ['COPD with AE', 'Lobar pneumonia', 'Septic shock 1 organ failure', 'Asthma attack'], SICU: ['Perforated gut s/p ExLap', 'Multiple trauma', 'Severe TBI s/p craniotomy', 'Necrotizing pancreatitis'],
    CCU: ['STEMI anterior wall s/p PCI', 'NSTEMI with CHF', 'Complete heart block s/p TPM', 'Cardiogenic shock'], PICU: ['VSD s/p closure', 'Intussusception s/p reduction', 'Appendiceal abscess s/p appendectomy', 'Hydrocephalus s/p VP shunt'] };
  const UD = ['DM, HT', 'HT, DLP', 'CKD stage 3', 'COPD', '-', 'AF on warfarin'];
  const TXT = { operation: ['CABG', 'Exploratory laparotomy', 'VSD closure', 'Craniotomy', 'Lobectomy', 'AVR'], gm: ['PRC 2 U', 'PRC 1 U, FFP 2 U'], lab: ['Cr 2.1, K 5.8, Lactate 4.2', 'WBC 18,000, Hct 30%', 'pH 7.21, HCO3 10'],
    abg: ['pH 7.28 / PaCO2 50 / PaO2 60', 'pH 7.32 / PaCO2 45 / PaO2 70'], procedure: ['PCI LAD with DES', 'TPM insertion', 'CAG'], majorOp: ['Whipple operation', 'Esophagectomy'], fromUnit2: ['CCU', 'Cathlab'] };
  const unitCodes = units.rows.map(u => u.code), w = { MICU: 5, SICU: 4, CCU: 3, CVT: 2, MIW: 3, PICU: 2 };
  const bag = []; unitCodes.forEach(c => { for (let k = 0; k < (w[c] || 2); k++) bag.push(c); });
  const sigs = Array.from({ length: 6 }, (_, k) => fakeSig(r, k));
  const now = new Date(), list = [];
  for (let day = 29; day >= 0; day--) {
    const n = day <= 1 ? ri(3, 5) : ri(1, 4);
    for (let k = 0; k < n; k++) {
      const c = new Date(now); c.setDate(c.getDate() - day); c.setHours(ri(6, 23), ri(0, 59), ri(0, 59));
      if (c > now) c.setTime(now.getTime() - ri(10, 300) * 60000);
      list.push(c);
    }
  }
  list.sort((a, b) => a - b);
  // ให้มีรายการล่าสุด (รอตอบรับ/รอย้าย) ไว้ทดลองกดเสมอ
  list.slice(-6).forEach((d, k, arr) => d.setTime(now.getTime() - (arr.length - k) * ri(12, 30) * 60000));
  const perDay = {}, occ = {};
  list.forEach(created => {
    const unit = pick(bag), schema = UNIT_FORMS[unit], ageH = (now - created) / 36e5;
    const key = ts(created).slice(2, 10).replace(/-/g, ''); perDay[key] = (perDay[key] || 0) + 1;
    const id = `BK${key}-${String(perDay[key]).padStart(3, '0')}`;
    const ward = pick(WARDS.filter(x => !(unit === 'PICU') || x.includes('กุมาร') || r() < .2));
    const child = unit === 'PICU';
    const form = {}, lines = [];
    const core = { patientName: (child ? pick(['ด.ช.', 'ด.ญ.']) + pick(['ภูมิ', 'ใบเตย', 'ต้นกล้า', 'น้ำใส', 'ข้าวหอม']) : pick(FN.slice(0, 16)) ) + ' ' + pick(LN),
      age: String(child ? ri(1, 12) : ri(28, 86)), hn: String(ri(1000, 999999)).padStart(7, '0'), an: String(ri(6700000, 6799999)), bed: String(ri(1, 30)),
      diagnosis: pick(DX[unit] || ['Critical illness']), underlying: pick(UD), bookAt: ts(created).slice(0, 16), priority: r() < .3 ? 'urgent' : 'normal', requestDoctor: pick(DOCS) };
    schema.fields.forEach(f => {
      if (!f.k || CORE_KEYS.includes(f.k) || ['h', 'icu', 'icusig', 'ward'].includes(f.type)) return;
      let v;
      if (f.type === 'checks') { if (f.req || r() < .55) { const o = f.options.slice().sort(() => r() - .5); v = { sel: o.slice(0, f.req ? ri(1, 2) : 1), other: '' }; } }
      else if (f.type === 'radio') v = { sel: f.k === 'caseType' ? (r() < .7 ? 'Emergency' : 'Elective') : pick(f.options), other: '' };
      else if (f.type === 'drugs') { if (r() < .65) v = f.options.slice().sort(() => r() - .5).slice(0, ri(1, 2)).map(n => ({ name: n, conc: pick(['4:250', '8:250', '250:250', '']), rate: String(ri(3, 30)) })); }
      else if (f.type === 'checkdetail') { if (r() < .5) { v = {}; v[pick(f.options)] = pick(['ตามแผนการรักษา', 'ทำแล้ว ' + fmtDT(ts(created).slice(0, 10)), 'EF 45%']); } }
      else if (f.type === 'lines') v = ['เฝ้าระวัง V/S ทุก 1 ชม.', 'ประเมิน pain score', 'ดูแลแผล/สายระบาย'].slice(0, ri(1, 3));
      else if (f.type === 'number') v = String(f.k === 'apache' ? ri(8, 32) : ri(4, 40));
      else if (f.type === 'date') v = ts(created).slice(0, 10);
      else if (f.type === 'time') v = pad2(ri(7, 16)) + ':00';
      else if (f.type === 'sig') v = f.k.startsWith('informant') ? pick(NURSES) : pick(NURSES);
      else if (TXT[f.k]) v = pick(TXT[f.k]);
      else if (['surgeon', 'attending'].includes(f.k)) v = pick(DOCS);
      if (v !== undefined) { form[f.k] = v; const t = fmtVal(f, v); if (t) lines.push(`${f.label || 'ข้อบ่งชี้'}: ${t}`); }
    });
    // สถานะตามอายุของใบจอง
    let st;
    const x = r();
    if (ageH < 3) st = x < .65 ? 'PENDING' : 'ACCEPTED';
    else if (ageH < 24) st = x < .2 ? 'PENDING' : x < .45 ? 'ACCEPTED' : x < .8 ? 'ADMITTED' : x < .92 ? 'REJECTED' : 'CANCELLED';
    else st = x < .55 ? 'DISCHARGED' : x < .7 ? 'ADMITTED' : x < .88 ? 'REJECTED' : 'CANCELLED';
    const o = Object.assign({ id, createdAt: ts(created), createdBy: ward === 'อายุรกรรมชาย 1' ? 'ward01' : ward === 'ER' ? 'er' : 'ward02', fromWard: ward, unit, status: st,
      summary: lines.join('\n'), formJson: JSON.stringify(form) }, core);
    const icuUser = unit.toLowerCase();
    const resp = addH(created, .2 + r() * 3.5);
    if (['ACCEPTED', 'ADMITTED', 'DISCHARGED'].includes(st)) Object.assign(o, { respondAt: ts(resp), respondBy: icuUser, plannedBed: 'เตียง ' + ri(1, 10), responseNote: r() < .3 ? pick(['เตรียม transport ventilator', 'ส่งผล lab ล่าสุดมาด้วย', 'รอทำความสะอาดเตียง 30 นาที']) : '' });
    if (st === 'ACCEPTED' && r() < .6) o.plannedAt = ts(addH(resp, 1 + r() * 3)).slice(0, 16);
    if (['ADMITTED', 'DISCHARGED'].includes(st)) { const ad = addH(resp, .5 + r() * 5); if (ad > now) { o.status = st = 'ACCEPTED'; } else { o.admitAt = ts(ad).slice(0, 16); o.admitBy = icuUser; } }
    if (st === 'DISCHARGED') { const dc = addH(parseDT(o.admitAt), 24 * (1 + r() * 5)); if (dc > now) o.status = st = 'ADMITTED'; else Object.assign(o, { dischargeAt: ts(dc).slice(0, 16), dischargeReason: pick(S.dischargeReasons.length ? S.dischargeReasons : ['หายดีขึ้น', 'ต้องการเตียงสำหรับผู้ป่วยอื่น', 'ส่งต่อ (Refer)']), dischargeBy: pick(NURSES) }); }
    if (st === 'REJECTED') { const rs = r() < .15 ? 'อื่นๆ' : pick(reasons); Object.assign(o, { respondAt: ts(resp), respondBy: icuUser, reason: rs, reasonOther: rs === 'อื่นๆ' ? pick(['เตียงเต็ม ส่งต่อ รพ.ศูนย์', 'แพทย์เจ้าของไข้ขอดูอาการต่อ']) : '' }); }
    if (st === 'CANCELLED') { const rs = pick(reasons); Object.assign(o, { cancelAt: ts(addH(created, .5 + r() * 6)), cancelBy: o.createdBy, reason: rs }); }
    o.updatedAt = o.dischargeAt || o.admitAt || o.respondAt || o.cancelAt || o.createdAt;
    if (st === 'ADMITTED') occ[unit] = (occ[unit] || 0) + 1;
    I.insert_(bk, o);
    if (r() < .8) I.insert_(sigT, { bookingId: id, field: 'requestDoctor', name: core.requestDoctor, img: pick(sigs), signedAt: o.createdAt, signedBy: o.createdBy });
    if (o.respondAt && st !== 'REJECTED') I.insert_(sigT, { bookingId: id, field: 'receiver', name: pick(NURSES), img: pick(sigs), signedAt: o.respondAt, signedBy: icuUser });
    I.insert_(logs, { time: o.createdAt, username: o.createdBy, action: 'createBooking', bookingId: id, detail: `${unit} / ${core.patientName} / HN ${core.hn}` });
    if (o.respondAt) I.insert_(logs, { time: o.respondAt, username: icuUser, action: st === 'REJECTED' ? 'reject' : 'accept', bookingId: id, detail: o.reason || o.plannedBed || '' });
  });
  units.rows.forEach(u => { const cap = +u.capacity || 8; I.update_(units, u, { occupied: Math.min(cap, (occ[u.code] || 0) + ri(1, Math.max(1, cap - 4))), updatedAt: ts(now), updatedBy: 'demo' }); });
  app.save();
  localStorage.setItem(DEMO_SEEDED, '1');
}
async function resetDemo() {
  if (!await swConfirm('รีเซ็ตข้อมูลเดโม?', 'ข้อมูลทดลองทั้งหมดในเบราว์เซอร์นี้จะถูกลบ แล้วสร้างข้อมูลจำลองชุดใหม่', 'รีเซ็ต', 'warning', true)) return;
  ['icubed_demo_db', DEMO_SEEDED, 'icubed_token_demo'].forEach(k => localStorage.removeItem(k));
  location.reload();
}
function setMode(mode) {
  if (mode === 'demo') localStorage.setItem('icubed_mode', 'demo'); else localStorage.removeItem('icubed_mode');
  location.reload();
}

/* ---------- start ---------- */
(function boot() {
  document.body.classList.toggle('demo', DEMO);
  $$('.app-name').forEach(e => e.textContent = CFG.APP_NAME);
  $$('.hosp-name').forEach(e => e.textContent = CFG.HOSPITAL);
  document.title = CFG.APP_NAME;
  $('#nurseHero').innerHTML = NURSE_SVG;
  // สลับโหมดใช้งานจริง / เดโม (มีให้เลือกเมื่อเชื่อมฐานข้อมูลจริงแล้ว)
  const ms = $('#modeSwitch');
  if (!CFG.API_URL) ms.classList.add('hidden');
  $$('button', ms).forEach(b => {
    const on = (b.dataset.mode === 'demo') === DEMO;
    b.classList.toggle('on', on); b.classList.toggle('demo', b.dataset.mode === 'demo');
    b.onclick = () => { if (!on) setMode(b.dataset.mode); };
  });
  $('#eyeBtn').onclick = () => { const i = $('#loginForm [name=password]'); i.type = i.type === 'password' ? 'text' : 'password'; };
  $('#quickLogin').innerHTML = [['admin', 'admin1234', '👑 ผู้ดูแลระบบ', 'q-admin'], ['micu', 'icu1234', '🏥 MICU', 'q-icu'], ['ccu', 'icu1234', '🫀 CCU', 'q-icu'], ['sicu', 'icu1234', '🩺 SICU', 'q-icu'],
    ['ward01', 'ward1234', '🛏️ หอผู้ป่วย', 'q-ward'], ['er', 'ward1234', '🚑 ER', 'q-ward'], ['boss', 'view1234', '📊 ผู้บริหาร', 'q-view']]
    .map(([u, p, t, c]) => `<button type="button" class="${c}" data-u="${u}" data-p="${p}">${t}</button>`).join('') + '<button type="button" class="q-reset" id="demoReset">🔄 รีเซ็ตข้อมูล</button>';
  $$('#quickLogin [data-u]').forEach(b => b.onclick = () => { const f = $('#loginForm'); f.username.value = b.dataset.u; f.password.value = b.dataset.p; doLogin(b.dataset.u, b.dataset.p); });
  $('#demoReset').onclick = resetDemo;
  $('.demo-pill').textContent = '🎮 โหมดเดโม';
  $('.demo-pill').style.cursor = 'pointer';
  $('.demo-pill').title = 'กดเพื่อออกจากโหมดเดโม';
  $('.demo-pill').onclick = async () => {
    if (!CFG.API_URL) return swAlert('info', 'โหมดเดโม', 'ยังไม่ได้เชื่อมฐานข้อมูลจริง (ใส่ API_URL ใน js/config.js)');
    if (await swConfirm('ออกจากโหมดเดโม?', 'กลับไปใช้งานจริงกับฐานข้อมูล Google Sheet', 'ใช้งานจริง')) { localStorage.removeItem('icubed_token_demo'); setMode('live'); }
  };
  if (localStorage.getItem(TK)) run(async () => { if (DEMO) await ensureDemoData(); await afterLogin(); }).then(() => { if (!S.user) showLogin(); });
  else showLogin();
})();
