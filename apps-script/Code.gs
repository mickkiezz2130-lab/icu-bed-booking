/**
 * ระบบบริหารจองเตียงผู้ป่วยใน ICU — Backend (Google Apps Script)
 * ------------------------------------------------------------------
 * วิธีติดตั้งโดยย่อ (ดูรายละเอียดใน README.md)
 *  1) สร้าง Google Sheet ใหม่ > ส่วนขยาย > Apps Script > วางโค้ดไฟล์นี้ทั้งหมด
 *  2) เลือกฟังก์ชัน setup แล้วกด "เรียกใช้" (อนุญาตสิทธิ์) ระบบจะสร้างชีทและบัญชีเริ่มต้นให้
 *  3) การทำให้ใช้งานได้ > การทำให้ใช้งานได้รายการใหม่ > เว็บแอป
 *     - ดำเนินการในฐานะ: ฉัน  - ผู้มีสิทธิ์เข้าถึง: ทุกคน
 *  4) คัดลอก URL เว็บแอป ไปใส่ใน js/config.js (API_URL)
 */

var CONFIG = {
  SHEET_ID: '1wg-xdMasA1nv7DbVN30RDr0YSM5ZSQB77ncowR9L0Ak', // Google Sheet ที่เก็บข้อมูล (เว้นว่าง = ใช้ชีทที่ผูกกับสคริปต์)
  TZ: 'Asia/Bangkok',
  SESSION_SECONDS: 21600,    // อายุการเข้าสู่ระบบ 6 ชั่วโมง (ต่ออายุอัตโนมัติเมื่อใช้งาน)
  MAX_LOGIN_FAIL: 5,         // ใส่รหัสผิดเกินนี้ ล็อก 10 นาที
  DEFAULT_PASSWORD_ICU: 'icu1234',
  DEFAULT_PASSWORD_ADMIN: 'admin1234'
};

var SCHEMA = {
  Bookings: ['id', 'createdAt', 'createdBy', 'fromWard', 'unit', 'priority',
    'patientName', 'age', 'hn', 'an', 'bed', 'diagnosis', 'underlying', 'bookAt', 'requestDoctor',
    'summary', 'formJson', 'status',
    'respondAt', 'respondBy', 'plannedBed', 'plannedAt', 'reason', 'reasonOther', 'responseNote',
    'admitAt', 'admitBy', 'dischargeAt', 'dischargeReason', 'dischargeBy', 'cancelAt', 'cancelBy', 'updatedAt',
    'source', 'icuBed', 'losReason', 'losReasonOther', 'losNote', 'losAt', 'losBy'],
  Users: ['username', 'passwordHash', 'salt', 'displayName', 'role', 'unit', 'active', 'mustChange', 'updatedAt'],
  Units: ['code', 'name', 'fullName', 'capacity', 'occupied', 'active', 'updatedAt', 'updatedBy', 'losLimit'],
  LosReasons: ['reason', 'active'],
  Reasons: ['reason', 'active'],
  Logs: ['time', 'username', 'action', 'bookingId', 'detail'],
  Signatures: ['bookingId', 'field', 'name', 'img', 'signedAt', 'signedBy']
};

/* ---------- ชื่อชีท / ชื่อคอลัมน์ / ค่าในชีท เป็นภาษาไทย ---------- */
var SHEET_TH = { Bookings: 'ใบจองเตียง', Users: 'ผู้ใช้งาน', Units: 'หน่วย ICU', Reasons: 'เหตุผลการไม่รับ', Logs: 'ประวัติการใช้งาน', Signatures: 'ลายเซ็น', LosReasons: 'สาเหตุครองเตียงนาน' };
var LABEL_TH = {
  Bookings: { id: 'เลขที่ใบจอง', createdAt: 'วันเวลาที่บันทึก', createdBy: 'ผู้บันทึก', fromWard: 'หน่วยงานที่ขอจอง', unit: 'ICU ที่จอง', priority: 'ความเร่งด่วน',
    patientName: 'ชื่อ-สกุล ผู้ป่วย', age: 'อายุ', hn: 'HN', an: 'AN', bed: 'เตียงเดิม', diagnosis: 'Diagnosis', underlying: 'Underlying disease', bookAt: 'วันเวลาที่จอง', requestDoctor: 'แพทย์ผู้จอง',
    summary: 'รายละเอียดใบจอง', formJson: 'ข้อมูลแบบฟอร์ม (ระบบ)', status: 'สถานะ',
    respondAt: 'ตอบกลับเมื่อ', respondBy: 'ตอบกลับโดย', plannedBed: 'เตียงที่จัดให้', plannedAt: 'นัดย้าย', reason: 'เหตุผลไม่รับ/ยกเลิก', reasonOther: 'เหตุผลเพิ่มเติม', responseNote: 'หมายเหตุ ICU',
    admitAt: 'รับเข้า ICU เมื่อ', admitBy: 'รับเข้าโดย', dischargeAt: 'ย้ายออกเมื่อ', dischargeReason: 'เหตุผลการย้ายออก', dischargeBy: 'ผู้ส่งออก', cancelAt: 'ยกเลิกเมื่อ', cancelBy: 'ยกเลิกโดย', updatedAt: 'แก้ไขล่าสุด',
    source: 'ที่มา', icuBed: 'เตียง ICU', losReason: 'สาเหตุครองเตียงนาน', losReasonOther: 'สาเหตุครองเตียงนาน (ระบุ)', losNote: 'หมายเหตุครองเตียง', losAt: 'บันทึกสาเหตุเมื่อ', losBy: 'บันทึกสาเหตุโดย' },
  Users: { username: 'ชื่อผู้ใช้', passwordHash: 'รหัสผ่าน (เข้ารหัส)', salt: 'salt (ระบบ)', displayName: 'ชื่อที่แสดง', role: 'สิทธิ์', unit: 'หน่วยงาน', active: 'สถานะบัญชี', mustChange: 'รหัสผ่าน', updatedAt: 'แก้ไขล่าสุด' },
  Units: { code: 'รหัสหน่วย', name: 'ชื่อหน่วย', fullName: 'ชื่อเต็ม', capacity: 'จำนวนเตียงทั้งหมด', occupied: 'เตียงที่ใช้อยู่', active: 'สถานะ', updatedAt: 'แก้ไขล่าสุด', updatedBy: 'แก้ไขโดย', losLimit: 'เกณฑ์ครองเตียงนาน (วัน)' },
  Reasons: { reason: 'เหตุผล', active: 'สถานะ' },
  LosReasons: { reason: 'สาเหตุ', active: 'สถานะ' },
  Logs: { time: 'เวลา', username: 'ผู้ใช้', action: 'การกระทำ', bookingId: 'เลขที่ใบจอง', detail: 'รายละเอียด' },
  Signatures: { bookingId: 'เลขที่ใบจอง', field: 'ช่องลายเซ็น', name: 'ชื่อผู้ลงนาม', img: 'รูปลายเซ็น (ระบบ)', signedAt: 'ลงนามเมื่อ', signedBy: 'บันทึกโดย' }
};
var VALUE_TH = {
  status: { PENDING: 'รอตอบรับ', ACCEPTED: 'ตอบรับแล้ว (รอย้าย)', ADMITTED: 'รับเข้า ICU แล้ว', DISCHARGED: 'ย้ายออกจาก ICU', REJECTED: 'ไม่รับ', CANCELLED: 'ยกเลิกการจอง' },
  priority: { urgent: 'ด่วน', normal: 'ปกติ' },
  role: { admin: 'ผู้ดูแลระบบ', icu: 'หน่วย ICU', ward: 'หอผู้ป่วย/หน่วยงาน', viewer: 'ผู้บริหาร' },
  active: { Y: 'ใช้งาน', N: 'ปิดใช้งาน' },
  mustChange: { Y: 'ต้องเปลี่ยนรหัส', N: 'เปลี่ยนแล้ว' },
  source: { booking: 'จองผ่านระบบ', direct: 'รับตรง (ไม่ผ่านการจอง)' },
  field: { requestDoctor: 'แพทย์ผู้จอง', receiver: 'ผู้รับข้อมูล (ICU)', sender: 'ผู้ส่งออก (ICU)', informant: 'ผู้ให้ข้อมูล', informant1: 'ผู้ให้ข้อมูล (หัตถการ)', informant2: 'ผู้ให้ข้อมูล (ส่วนที่ 2)', nurse: 'Nurse' },
  action: { login: 'เข้าสู่ระบบ', createBooking: 'จองเตียง', updateBooking: 'แก้ไขใบจอง', cancelBooking: 'ยกเลิกการจอง', accept: 'ตอบรับ', reject: 'ไม่รับ', admit: 'รับเข้า ICU',
    discharge: 'ย้ายออก', updateUnit: 'ปรับจำนวนเตียง', createUser: 'เพิ่มผู้ใช้', updateUser: 'แก้ไขผู้ใช้', saveReasons: 'แก้ไขเหตุผล', changePassword: 'เปลี่ยนรหัสผ่าน',
    directAdmit: 'รับผู้ป่วยตรง', moveBed: 'ย้ายเตียง', setLos: 'บันทึกสาเหตุครองเตียงนาน', saveLosReasons: 'แก้ไขสาเหตุครองเตียงนาน' }
};
// สีพาสเทล: หัวคอลัมน์ (เข้ม) / แถวข้อมูล (อ่อน) วนตามลำดับคอลัมน์
var PASTEL_HEAD = ['#9fd8f5', '#b5e6b5', '#ffd59e', '#d7bdf2', '#a7e6e1', '#f9b9cf', '#cfe6a3', '#fff2a1', '#bcc7f7', '#f7c6a8'];
var PASTEL_ROW = ['#eef8fd', '#f0faf0', '#fff7ec', '#f7f0fd', '#ecfaf8', '#fdf0f5', '#f6fbec', '#fffcea', '#f0f2fe', '#fdf3ec'];
var TAB_COLOR = { Bookings: '#0d9488', Users: '#7c3aed', Units: '#2563eb', Reasons: '#e11d48', Logs: '#64748b', Signatures: '#d97706', LosReasons: '#16a34a' };
var COL_WIDTH = { summary: 320, formJson: 160, img: 140, diagnosis: 240, underlying: 180, patientName: 170, fullName: 300, detail: 320, passwordHash: 120, salt: 90, reasonOther: 180, responseNote: 180, fromWard: 150, dischargeReason: 170, losReason: 200, losReasonOther: 180, losNote: 200 };

var REV_ = {};
function encode_(k, v) { var m = VALUE_TH[k]; return m && m.hasOwnProperty(v) ? m[v] : v; }
function decode_(k, v) {
  var m = VALUE_TH[k]; if (!m) return v;
  if (!REV_[k]) { REV_[k] = {}; Object.keys(m).forEach(function (x) { REV_[k][m[x]] = x; }); }
  return REV_[k].hasOwnProperty(v) ? REV_[k][v] : v;
}
function labelToKey_(name) {
  var L = LABEL_TH[name] || {}, m = {};
  Object.keys(L).forEach(function (k) { m[L[k]] = k; m[k] = k; });
  return m;
}

var DEFAULT_UNITS = [
  ['CVT', 'ICU CVT', 'หอผู้ป่วยวิกฤตศัลยกรรมหัวใจและทรวงอก (ICU CVT)', 8],
  ['MICU', 'MICU', 'หอผู้ป่วยวิกฤตอายุรกรรม (Medical ICU)', 10],
  ['ICCU', 'ICCU', 'หอผู้ป่วยวิกฤต (ICCU)', 10],
  ['MIW', 'MIW', 'หอผู้ป่วยกึ่งวิกฤตอายุรกรรม (Medical Intermediate Ward)', 10],
  ['SICU', 'SICU', 'หอผู้ป่วยวิกฤตศัลยกรรม (Surgical ICU)', 10],
  ['CCU', 'CCU', 'หอผู้ป่วยวิกฤตอายุรกรรมหัวใจ (CCU)', 8],
  ['PICU', 'PICU', 'หอผู้ป่วยหนักกุมารเวชกรรม (PICU)', 8]
];

var DEFAULT_REASONS = ['อาการดีขึ้น', 'OFF ETT แล้ว', 'NR', 'ย้าย IM', 'D/C', 'ไม่สมัครอยู่'];
var DEFAULT_LOS_REASONS = ['รอหอผู้ป่วยรับย้าย', 'หย่าเครื่องช่วยหายใจไม่ได้', 'ติดเชื้อ/ภาวะแทรกซ้อน', 'อาการไม่คงที่', 'รอผ่าตัด/หัตถการ', 'รอญาติตัดสินใจ/ส่งต่อ'];
// เกณฑ์ครองเตียงนาน (วัน) — อ้างอิง: Persistent critical illness ≥10 วัน (Iwashyna 2016; Nakai 2025)
// และหลังผ่าตัดหัวใจ ICU stay >48 ชม. สัมพันธ์กับอัตราตายที่สูงขึ้น (Crit Care Med 2019) — ปรับรายหน่วยได้
var DEFAULT_LOS_LIMIT = 10;
var UNIT_LOS_LIMIT = { CVT: 3 };
var DISCHARGE_REASONS = ['หายดีขึ้น', 'ต้องการเตียงสำหรับผู้ป่วยอื่น', 'ส่งต่อ (Refer)', 'เสียชีวิต'];
var ROLES = ['admin', 'icu', 'ward', 'viewer'];
var ACTIVE_STATUS = ['PENDING', 'ACCEPTED'];

/* =========================== HTTP =========================== */

function doGet() {
  return out_({ ok: true, app: 'ICU Bed Booking API', time: now_() });
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (x) { return out_({ ok: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' }); }
  return out_(handle_(req));
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  try {
    ensureSetup_();
    var action = String(req.action || '');
    if (action === 'ping') return { ok: true, data: { time: now_() } };
    if (action === 'login') return { ok: true, data: login_(req) };
    var user = auth_(req.token);
    // บัญชีที่ยังใช้รหัสผ่านชั่วคราว: ต้องเปลี่ยนรหัสก่อนจึงใช้งานส่วนอื่นได้
    if (user.mustChange && ['init', 'changePassword', 'logout'].indexOf(action) < 0)
      throw fail_('กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อนเริ่มใช้งาน', 'MUSTCHANGE');
    var fn = ROUTES[action];
    if (!fn) throw new Error('ไม่รู้จักคำสั่ง: ' + action);
    return { ok: true, data: fn(user, req) };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || '' };
  }
}

var ROUTES = {
  init: init_,
  logout: logout_,
  units: function () { return listUnits_(); },
  listBookings: listBookings_,
  getBooking: getBooking_,
  stats: stats_,
  poll: poll_,
  createBooking: createBooking_,
  updateBooking: updateBooking_,
  cancelBooking: cancelBooking_,
  respond: respond_,
  admit: admit_,
  discharge: discharge_,
  updateUnit: updateUnit_,
  changePassword: changePassword_,
  listUsers: listUsers_,
  saveUser: saveUser_,
  saveUsersBulk: saveUsersBulk_,
  saveReasons: saveReasons_,
  getLogs: getLogs_,
  directAdmit: directAdmit_,
  moveBed: moveBed_,
  setLos: setLos_,
  bedMap: bedMap_,
  census: census_,
  saveLosReasons: saveLosReasons_
};

/* =========================== Setup =========================== */

function setup() {
  var ss = ss_();
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = sheet_(name);
    var want = SCHEMA[name], L = LABEL_TH[name] || {};
    if (!sh) sh = ss.insertSheet(SHEET_TH[name] || name);
    else if (SHEET_TH[name] && sh.getName() !== SHEET_TH[name]) sh.setName(SHEET_TH[name]);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, want.length).setValues([want.map(function (k) { return L[k] || k; })]);
    } else {
      // เปลี่ยนหัวคอลัมน์เดิมเป็นภาษาไทย และเพิ่มคอลัมน์ที่ขาด (กรณีอัปเดตเวอร์ชัน)
      var map = labelToKey_(name);
      var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return map[String(h)] || String(h); });
      want.forEach(function (k) { if (head.indexOf(k) < 0) head.push(k); });
      sh.getRange(1, 1, 1, head.length).setValues([head.map(function (k) { return L[k] || k; })]);
    }
    styleSheet_(sh, name);
  });
  // ลบแผ่นงานว่างเริ่มต้น
  ['Sheet1', 'แผ่นงาน1', 'ชีต1'].forEach(function (n) {
    var x = ss.getSheetByName(n);
    if (x && x.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(x);
  });

  var units = table_('Units');
  // เพิ่มหน่วยที่ยังไม่มี (เช่น ICCU) โดยไม่แตะหน่วยเดิม
  DEFAULT_UNITS.forEach(function (u) {
    if (!units.rows.some(function (r) { return r.code === u[0]; }))
      insert_(units, { code: u[0], name: u[1], fullName: u[2], capacity: u[3], occupied: 0, active: 'Y', updatedAt: now_(), updatedBy: 'setup' });
  });
  units.rows.forEach(function (r) { if (!r.losLimit) update_(units, r, { losLimit: UNIT_LOS_LIMIT[r.code] || DEFAULT_LOS_LIMIT }); });
  var losR = table_('LosReasons');
  if (!losR.rows.length) DEFAULT_LOS_REASONS.forEach(function (r) { insert_(losR, { reason: r, active: 'Y' }); });
  var reasons = table_('Reasons');
  if (!reasons.rows.length) {
    DEFAULT_REASONS.forEach(function (r) { insert_(reasons, { reason: r, active: 'Y' }); });
  }
  var users = table_('Users');
  if (!users.rows.length) {
    createUser_(users, { username: 'admin', displayName: 'ผู้ดูแลระบบ', role: 'admin', unit: 'ADMIN', password: CONFIG.DEFAULT_PASSWORD_ADMIN });
    DEFAULT_UNITS.forEach(function (u) {
      createUser_(users, { username: u[0].toLowerCase(), displayName: 'พยาบาล ' + u[1], role: 'icu', unit: u[0], password: CONFIG.DEFAULT_PASSWORD_ICU });
    });
    createUser_(users, { username: 'ward01', displayName: 'หอผู้ป่วยอายุรกรรมชาย 1', role: 'ward', unit: 'อายุรกรรมชาย 1', password: 'ward1234' });
    createUser_(users, { username: 'er', displayName: 'ห้องอุบัติเหตุฉุกเฉิน', role: 'ward', unit: 'ER', password: 'ward1234' });
  } else {
    // ผู้ใช้ของหน่วยที่เพิ่มใหม่
    DEFAULT_UNITS.forEach(function (u) {
      var un = u[0].toLowerCase();
      if (!users.rows.some(function (r) { return r.username === un; }))
        createUser_(users, { username: un, displayName: 'พยาบาล ' + u[1], role: 'icu', unit: u[0], password: CONFIG.DEFAULT_PASSWORD_ICU });
    });
  }
  return 'ติดตั้งเรียบร้อย';
}

// จัดรูปแบบชีท: หัวคอลัมน์ตัวหนาพื้นพาสเทลเข้ม, ทุกคอลัมน์ไล่สีพาสเทลอ่อนลงมาทุกแถว, ความสูงแถวเท่ากัน
function styleSheet_(sh, name) {
  var n = sh.getLastColumn(), rows = Math.max(sh.getMaxRows(), 500);
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  var map = labelToKey_(name);
  var keys = sh.getRange(1, 1, 1, n).getValues()[0].map(function (h) { return map[String(h)] || String(h); });
  sh.getRange(1, 1, 1, n).setBackgrounds([keys.map(function (k, i) { return PASTEL_HEAD[i % PASTEL_HEAD.length]; })])
    .setFontWeight('bold').setFontColor('#1f2d3d').setFontSize(11).setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true)
    .setBorder(true, true, true, true, true, true, '#ffffff', SpreadsheetApp.BorderStyle.SOLID);
  sh.setRowHeight(1, 40);
  paintRows_(sh, n, 2, rows - 1);
  sh.setFrozenRows(1);
  if (name === 'Bookings' || name === 'Users' || name === 'Units') sh.setFrozenColumns(1);
  keys.forEach(function (k, i) { sh.setColumnWidth(i + 1, COL_WIDTH[k] || (k.length > 8 ? 140 : 115)); });
  if (TAB_COLOR[name]) sh.setTabColor(TAB_COLOR[name]);
}
function paintRows_(sh, n, start, count) {
  if (count <= 0) return;
  var bg = [], row = [];
  for (var i = 0; i < n; i++) row.push(PASTEL_ROW[i % PASTEL_ROW.length]);
  for (var r = 0; r < count; r++) bg.push(row);
  sh.getRange(start, 1, count, n).setBackgrounds(bg).setNumberFormat('@').setFontColor('#263238').setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP)
    .setBorder(null, null, null, null, true, true, '#ffffff', SpreadsheetApp.BorderStyle.SOLID);
  sh.setRowHeightsForced(start, count, 26);
}

function sheet_(name) {
  var ss = ss_();
  return ss.getSheetByName(SHEET_TH[name] || name) || ss.getSheetByName(name);
}

function ensureSetup_() {
  if (Object.keys(SCHEMA).some(function (n) { return !sheet_(n); })) setup();
}

/* =========================== Sheet helpers =========================== */

function ss_() {
  return CONFIG.SHEET_ID ? SpreadsheetApp.openById(CONFIG.SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function table_(name) {
  var sh = sheet_(name), map = labelToKey_(name);
  var lr = sh.getLastRow(), lc = sh.getLastColumn();
  var head = lc ? sh.getRange(1, 1, 1, lc).getValues()[0].map(function (h) { return map[String(h)] || String(h); }) : [];
  var vals = lr > 1 ? sh.getRange(2, 1, lr - 1, lc).getValues() : [];
  var rows = [];
  vals.forEach(function (r, i) {
    if (r.every(function (c) { return c === '' || c === null; })) return; // ข้ามแถวว่าง
    var o = { _row: i + 2 };
    head.forEach(function (k, j) { o[k] = decode_(k, cell_(r[j])); });
    rows.push(o);
  });
  return { sh: sh, head: head, rows: rows, name: name };
}

function cell_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  return String(v);
}

function safe_(v) {
  var s = (v === null || v === undefined) ? '' : String(v);
  if (/^[=+@]/.test(s)) s = ' ' + s; // กันการตีความเป็นสูตร
  return s;
}

function insert_(t, obj) {
  var row = t.head.map(function (k) { return safe_(encode_(k, obj[k])); });
  var r = t.sh.getLastRow() + 1;
  if (r > t.sh.getMaxRows()) { var add = 300; t.sh.insertRowsAfter(t.sh.getMaxRows(), add); paintRows_(t.sh, t.head.length, r, add); }
  t.sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  var o = { _row: r };
  t.head.forEach(function (k, j) { o[k] = obj[k] === undefined || obj[k] === null ? '' : String(safe_(obj[k])); });
  t.rows.push(o);
  return o;
}

function update_(t, rowObj, patch) {
  Object.keys(patch).forEach(function (k) { if (t.head.indexOf(k) >= 0) rowObj[k] = safe_(patch[k]); });
  var row = t.head.map(function (k) { return rowObj[k] === undefined ? '' : encode_(k, rowObj[k]); });
  t.sh.getRange(rowObj._row, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  return rowObj;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function now_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd HH:mm:ss'); }

function normDT_(s) {
  if (!s) return '';
  s = String(s).replace('T', ' ');
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.slice(0, 16) : s.slice(0, 20);
}

function str_(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 500); }

function log_(user, action, id, detail) {
  try { insert_(table_('Logs'), { time: now_(), username: user ? user.username : '-', action: encode_('action', action), bookingId: id || '', detail: str_(detail, 1000) }); }
  catch (e) { /* ไม่ให้ log ล้มทั้งคำสั่ง */ }
}

function strip_(o) { var c = {}; Object.keys(o).forEach(function (k) { if (k !== '_row') c[k] = o[k]; }); return c; }

function fail_(msg, code) { var e = new Error(msg); e.code = code || ''; return e; }

/* =========================== Auth =========================== */

function hash_(pw, salt) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8);
  return raw.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function createUser_(t, d) {
  var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  return insert_(t, {
    username: d.username, passwordHash: hash_(d.password, salt), salt: salt,
    displayName: d.displayName, role: d.role, unit: d.unit, active: 'Y', mustChange: 'Y', updatedAt: now_()
  });
}

function login_(req) {
  var un = str_(req.username, 40).toLowerCase(), pw = String(req.password || '');
  if (!un || !pw) throw fail_('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
  var cache = CacheService.getScriptCache(), fk = 'F_' + un;
  var fails = Number(cache.get(fk) || 0);
  if (fails >= CONFIG.MAX_LOGIN_FAIL) throw fail_('ใส่รหัสผ่านผิดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่');
  var u = table_('Users').rows.filter(function (r) { return r.username.toLowerCase() === un; })[0];
  if (!u || u.active !== 'Y' || hash_(pw, u.salt) !== u.passwordHash) {
    cache.put(fk, String(fails + 1), 600);
    throw fail_('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  cache.remove(fk);
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  var sess = { username: u.username, displayName: u.displayName, role: u.role, unit: u.unit, mustChange: u.mustChange === 'Y' };
  cache.put('S_' + token, JSON.stringify(sess), CONFIG.SESSION_SECONDS);
  log_(sess, 'login', '', '');
  return { token: token, user: sess };
}

function auth_(token) {
  if (!token) throw fail_('กรุณาเข้าสู่ระบบ', 'AUTH');
  var cache = CacheService.getScriptCache(), key = 'S_' + token;
  var s = cache.get(key);
  if (!s) throw fail_('หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่', 'AUTH');
  cache.put(key, s, CONFIG.SESSION_SECONDS);
  var u = JSON.parse(s);
  u.token = token;
  return u;
}

function logout_(u) {
  CacheService.getScriptCache().remove('S_' + u.token);
  return true;
}

function need_(u, roles) {
  if (roles.indexOf(u.role) < 0) throw fail_('ไม่มีสิทธิ์ใช้งานส่วนนี้');
}

function init_(u) {
  var me = table_('Users').rows.filter(function (r) { return r.username === u.username; })[0] || {};
  return {
    user: { username: u.username, displayName: u.displayName, role: u.role, unit: u.unit, mustChange: me.mustChange === 'Y' },
    units: listUnits_(),
    reasons: table_('Reasons').rows.filter(function (r) { return r.active !== 'N'; }).map(function (r) { return r.reason; }),
    dischargeReasons: DISCHARGE_REASONS,
    losReasons: table_('LosReasons').rows.filter(function (r) { return r.active !== 'N'; }).map(function (r) { return r.reason; }),
    serverTime: now_()
  };
}

function changePassword_(u, req) {
  var np = String(req.newPassword || '');
  if (np.length < 6) throw fail_('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
  if (np === String(req.oldPassword || '')) throw fail_('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม');
  if (np.toLowerCase() === String(u.username).toLowerCase() || [CONFIG.DEFAULT_PASSWORD_ICU, CONFIG.DEFAULT_PASSWORD_ADMIN, 'ward1234', '123456', '12345678'].indexOf(np) >= 0)
    throw fail_('รหัสผ่านนี้คาดเดาง่ายเกินไป กรุณาตั้งใหม่');
  return withLock_(function () {
    var t = table_('Users');
    var me = t.rows.filter(function (r) { return r.username === u.username; })[0];
    if (!me || hash_(String(req.oldPassword || ''), me.salt) !== me.passwordHash) throw fail_('รหัสผ่านเดิมไม่ถูกต้อง');
    var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    update_(t, me, { passwordHash: hash_(np, salt), salt: salt, mustChange: 'N', updatedAt: now_() });
    // อัปเดต session ปัจจุบันให้ใช้งานต่อได้ทันที
    var c = CacheService.getScriptCache(), s = c.get('S_' + u.token);
    if (s) { var o = JSON.parse(s); o.mustChange = false; c.put('S_' + u.token, JSON.stringify(o), CONFIG.SESSION_SECONDS); }
    log_(u, 'changePassword', '', '');
    return true;
  });
}

/* =========================== Units =========================== */

// จำนวนเตียงที่ใช้ = ผู้ป่วยที่อยู่ใน ICU จริง (สถานะรับเข้า) ทั้งจองผ่านระบบและรับตรง
function listUnits_(bookings) {
  var occ = {};
  (bookings || table_('Bookings').rows).forEach(function (b) { if (b.status === 'ADMITTED') occ[b.unit] = (occ[b.unit] || 0) + 1; });
  return table_('Units').rows.filter(function (r) { return r.active !== 'N'; }).map(function (r) {
    return { code: r.code, name: r.name, fullName: r.fullName, capacity: Number(r.capacity) || 0, occupied: occ[r.code] || 0,
      losLimit: Number(r.losLimit) || DEFAULT_LOS_LIMIT, updatedAt: r.updatedAt, updatedBy: r.updatedBy };
  });
}

function updateUnit_(u, req) {
  var code = str_(req.code, 20);
  if (!(u.role === 'admin' || (u.role === 'icu' && u.unit === code))) throw fail_('แก้ไขได้เฉพาะหน่วยงานของตนเอง');
  return withLock_(function () {
    var t = table_('Units');
    var r = t.rows.filter(function (x) { return x.code === code; })[0];
    if (!r) throw fail_('ไม่พบหน่วยงาน');
    var cap = Math.max(1, Math.min(60, parseInt(req.capacity, 10) || 0));
    var inUse = table_('Bookings').rows.filter(function (b) { return b.unit === code && b.status === 'ADMITTED'; });
    if (inUse.length > cap) throw fail_('มีผู้ป่วยอยู่ ' + inUse.length + ' ราย ไม่สามารถลดจำนวนเตียงต่ำกว่านี้ได้');
    var high = inUse.filter(function (b) { return Number(b.icuBed) > cap; })[0];
    if (high) throw fail_('เตียง ' + high.icuBed + ' ยังมีผู้ป่วย กรุณาย้ายเตียงก่อนลดจำนวนเตียง');
    var lim = Math.max(1, Math.min(90, parseInt(req.losLimit, 10) || DEFAULT_LOS_LIMIT));
    update_(t, r, { capacity: cap, losLimit: lim, occupied: inUse.length, updatedAt: now_(), updatedBy: u.username });
    log_(u, 'updateUnit', '', code + ' เตียงทั้งหมด ' + cap + ' · เกณฑ์ครองเตียงนาน ' + lim + ' วัน');
    return listUnits_();
  });
}

function adjustOcc_(code, delta, u) {
  var t = table_('Units');
  var r = t.rows.filter(function (x) { return x.code === code; })[0];
  if (!r) return;
  var cap = Number(r.capacity) || 0;
  var occ = Math.max(0, Math.min(cap, (Number(r.occupied) || 0) + delta));
  update_(t, r, { occupied: occ, updatedAt: now_(), updatedBy: u.username });
}

/* =========================== Bookings =========================== */

function canSee_(u, b) {
  if (u.role === 'admin' || u.role === 'viewer') return true;
  if (u.role === 'icu' && b.unit === u.unit) return true;
  return b.fromWard === u.unit || b.createdBy === u.username;
}
function isUnitStaff_(u, b) { return u.role === 'admin' || (u.role === 'icu' && u.unit === b.unit); }
function isRequester_(u, b) { return u.role === 'admin' || b.fromWard === u.unit || b.createdBy === u.username; }

function queueMap_(rows) {
  var map = {}, byUnit = {};
  rows.filter(function (b) { return ACTIVE_STATUS.indexOf(b.status) >= 0; }).forEach(function (b) {
    (byUnit[b.unit] = byUnit[b.unit] || []).push(b);
  });
  Object.keys(byUnit).forEach(function (k) {
    byUnit[k].sort(function (a, b) {
      var pa = a.priority === 'urgent' ? 0 : 1, pb = b.priority === 'urgent' ? 0 : 1;
      return pa - pb || (a.createdAt < b.createdAt ? -1 : 1);
    }).forEach(function (b, i) { map[b.id] = i + 1; });
  });
  return map;
}

function listBookings_(u, req) {
  var f = req.filter || {};
  var all = table_('Bookings').rows;
  var q = queueMap_(all);
  var rows = all.filter(function (b) { return canSee_(u, b); });
  if (f.from) rows = rows.filter(function (b) { return b.createdAt.slice(0, 10) >= f.from || (f.includeActive && ACTIVE_STATUS.indexOf(b.status) >= 0); });
  if (f.to) rows = rows.filter(function (b) { return b.createdAt.slice(0, 10) <= f.to; });
  if (f.unit) rows = rows.filter(function (b) { return b.unit === f.unit; });
  if (f.mine) rows = rows.filter(function (b) { return b.fromWard === u.unit || b.createdBy === u.username; });
  if (f.status) { var st = String(f.status).split(','); rows = rows.filter(function (b) { return st.indexOf(b.status) >= 0; }); }
  if (f.q) {
    var s = String(f.q).toLowerCase();
    rows = rows.filter(function (b) { return (b.patientName + ' ' + b.hn + ' ' + b.an + ' ' + b.id + ' ' + b.fromWard).toLowerCase().indexOf(s) >= 0; });
  }
  rows.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  return rows.slice(0, Number(f.limit) || 1500).map(function (b) { var o = strip_(b); o.queue = q[b.id] || ''; return o; });
}

function getBooking_(u, req) {
  var all = table_('Bookings').rows;
  var b = all.filter(function (x) { return x.id === req.id; })[0];
  if (!b || !canSee_(u, b)) throw fail_('ไม่พบข้อมูลการจอง');
  var o = strip_(b); o.queue = queueMap_(all)[b.id] || '';
  o.signatures = {};
  table_('Signatures').rows.forEach(function (s) {
    if (s.bookingId === b.id && s.img) o.signatures[s.field] = { name: s.name, img: s.img, signedAt: s.signedAt, signedBy: s.signedBy };
  });
  return o;
}

// ข้อมูลสรุปสำหรับแดชบอร์ด (ไม่มีชื่อผู้ป่วย/HN)
function stats_(u, req) {
  var f = req.filter || {};
  return table_('Bookings').rows.filter(function (b) {
    var d = b.createdAt.slice(0, 10);
    var inRange = (!f.from || d >= f.from) && (!f.to || d <= f.to);
    return inRange || ACTIVE_STATUS.indexOf(b.status) >= 0;
  }).map(function (b) {
    return { id: b.id, createdAt: b.createdAt, fromWard: b.fromWard, unit: b.unit, priority: b.priority, status: b.status,
      reason: b.reason, reasonOther: b.reasonOther, respondAt: b.respondAt, admitAt: b.admitAt, dischargeAt: b.dischargeAt, cancelAt: b.cancelAt };
  });
}

// ใช้ตรวจการเปลี่ยนแปลงเพื่อแจ้งเตือน
function poll_(u) {
  var rows = table_('Bookings').rows;
  var pending = rows.filter(function (b) { return b.status === 'PENDING' && (u.role === 'admin' || (u.role === 'icu' && b.unit === u.unit)); })
    .map(function (b) { return b.id; });
  var since = Utilities.formatDate(new Date(new Date().getTime() - 7 * 864e5), CONFIG.TZ, 'yyyy-MM-dd');
  var mine = rows.filter(function (b) { return b.createdAt.slice(0, 10) >= since && (b.fromWard === u.unit || b.createdBy === u.username); })
    .map(function (b) { return { id: b.id, status: b.status, patientName: b.patientName, unit: b.unit }; });
  return { pending: pending, mine: mine, time: now_() };
}

function bookingFields_(d) {
  var form = d.form || {};
  var json = JSON.stringify(form);
  if (json.length > 45000) throw fail_('ข้อมูลแบบฟอร์มยาวเกินไป');
  return {
    priority: d.priority === 'urgent' ? 'urgent' : 'normal',
    patientName: str_(d.patientName, 120), age: str_(d.age, 20), hn: str_(d.hn, 30), an: str_(d.an, 30), bed: str_(d.bed, 30),
    diagnosis: str_(d.diagnosis, 1000), underlying: str_(d.underlying, 1000), bookAt: normDT_(d.bookAt) || now_().slice(0, 16),
    requestDoctor: str_(d.requestDoctor, 120), summary: str_(d.summary, 20000), formJson: json
  };
}

// บันทึกลายเซ็น (รูป PNG/JPEG แบบ base64) แยกชีท — 1 แถวต่อ 1 ช่องลายเซ็น
function saveSigs_(u, bookingId, sigs) {
  if (!sigs || typeof sigs !== 'object') return;
  var keys = Object.keys(sigs).slice(0, 10);
  if (!keys.length) return;
  var t = table_('Signatures');
  checkSigs_(sigs);
  keys.forEach(function (k) {
    var s = sigs[k] || {}, img = String(s.img || '');
    var field = str_(k, 40);
    var row = t.rows.filter(function (r) { return r.bookingId === bookingId && r.field === field; })[0];
    var data = { bookingId: bookingId, field: field, name: str_(s.name, 120), img: img, signedAt: now_(), signedBy: u.username };
    if (row) { if (row.img !== img || row.name !== data.name) update_(t, row, data); }
    else if (img) insert_(t, data);
  });
}

function checkSigs_(sigs) {
  if (!sigs || typeof sigs !== 'object') return;
  Object.keys(sigs).forEach(function (k) {
    var img = String((sigs[k] || {}).img || '');
    if (img && (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(img) || img.length > 48000)) throw fail_('รูปลายเซ็นไม่ถูกต้องหรือมีขนาดใหญ่เกินไป');
  });
}

function validateBooking_(d) {
  checkSigs_(d.signatures);
  if (!str_(d.patientName)) throw fail_('กรุณากรอกชื่อผู้ป่วย');
  if (!str_(d.hn)) throw fail_('กรุณากรอก HN');
  if (!str_(d.diagnosis)) throw fail_('กรุณากรอก Diagnosis');
}

function createBooking_(u, req) {
  var d = req.data || {};
  validateBooking_(d);
  var unit = str_(d.unit, 20);
  if (!listUnits_().some(function (x) { return x.code === unit; })) throw fail_('ไม่พบหน่วยงาน ICU ที่เลือก');
  var fromWard = (u.role === 'admin' && str_(d.fromWard)) ? str_(d.fromWard, 80) : u.unit;
  if (u.role === 'icu' && u.unit === unit) throw fail_('ไม่สามารถจองเตียงเข้าหน่วยงานของตนเองได้');
  return withLock_(function () {
    var t = table_('Bookings');
    var dup = t.rows.filter(function (b) { return b.hn === str_(d.hn) && b.unit === unit && ACTIVE_STATUS.indexOf(b.status) >= 0; })[0];
    if (dup) throw fail_('ผู้ป่วย HN ' + d.hn + ' มีการจอง ' + unit + ' ที่ยังไม่ปิดอยู่แล้ว (เลขที่ ' + dup.id + ')');
    var prefix = 'BK' + Utilities.formatDate(new Date(), CONFIG.TZ, 'yyMMdd') + '-';
    var seq = t.rows.filter(function (b) { return b.id.indexOf(prefix) === 0; }).length + 1;
    var id = prefix + ('00' + seq).slice(-3);
    var o = bookingFields_(d);
    o.id = id; o.createdAt = now_(); o.createdBy = u.username; o.fromWard = fromWard; o.unit = unit;
    o.status = 'PENDING'; o.updatedAt = o.createdAt; o.source = 'booking';
    insert_(t, o);
    saveSigs_(u, id, d.signatures);
    log_(u, 'createBooking', id, unit + ' / ' + o.patientName + ' / HN ' + o.hn);
    return { id: id };
  });
}

function findBooking_(t, id) {
  var b = t.rows.filter(function (x) { return x.id === id; })[0];
  if (!b) throw fail_('ไม่พบข้อมูลการจอง ' + id);
  return b;
}

function updateBooking_(u, req) {
  var d = req.data || {};
  validateBooking_(d);
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isRequester_(u, b)) throw fail_('แก้ไขได้เฉพาะหน่วยงานที่จอง');
    if (b.status !== 'PENDING') throw fail_('แก้ไขได้เฉพาะรายการที่ยังรอตอบรับ');
    var p = bookingFields_(d); p.updatedAt = now_();
    update_(t, b, p);
    saveSigs_(u, b.id, d.signatures);
    log_(u, 'updateBooking', b.id, '');
    return true;
  });
}

function reasonCheck_(req) {
  var reason = str_(req.reason, 100), other = str_(req.reasonOther, 500);
  if (!reason) throw fail_('กรุณาเลือกเหตุผล');
  if (reason === 'อื่นๆ' && !other) throw fail_('กรุณาระบุเหตุผลอื่นๆ');
  return { reason: reason, reasonOther: other };
}

function cancelBooking_(u, req) {
  var r = reasonCheck_(req);
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isRequester_(u, b)) throw fail_('ยกเลิกได้เฉพาะหน่วยงานที่จอง');
    if (ACTIVE_STATUS.indexOf(b.status) < 0) throw fail_('รายการนี้ปิดไปแล้ว');
    update_(t, b, { status: 'CANCELLED', reason: r.reason, reasonOther: r.reasonOther, responseNote: str_(req.note, 500),
      cancelAt: now_(), cancelBy: u.username, updatedAt: now_() });
    log_(u, 'cancelBooking', b.id, r.reason + ' ' + r.reasonOther);
    return true;
  });
}

function respond_(u, req) {
  var decision = req.decision;
  var r = decision === 'reject' ? reasonCheck_(req) : null;
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isUnitStaff_(u, b)) throw fail_('ตอบรับได้เฉพาะเจ้าหน้าที่ ' + b.unit);
    var ts = now_();
    if (decision === 'accept') {
      if (b.status !== 'PENDING') throw fail_('รายการนี้ไม่ได้อยู่ในสถานะรอตอบรับ');
      update_(t, b, { status: 'ACCEPTED', respondAt: ts, respondBy: u.username, plannedBed: str_(req.plannedBed, 30),
        plannedAt: normDT_(req.plannedAt), responseNote: str_(req.note, 500), updatedAt: ts });
      if (req.sig) saveSigs_(u, b.id, { receiver: req.sig });
      log_(u, 'accept', b.id, 'เตียง ' + str_(req.plannedBed));
    } else if (decision === 'reject') {
      if (ACTIVE_STATUS.indexOf(b.status) < 0) throw fail_('รายการนี้ปิดไปแล้ว');
      update_(t, b, { status: 'REJECTED', respondAt: b.respondAt || ts, respondBy: u.username, reason: r.reason, reasonOther: r.reasonOther,
        responseNote: str_(req.note, 500), updatedAt: ts });
      log_(u, 'reject', b.id, r.reason + ' ' + r.reasonOther);
    } else throw fail_('คำสั่งไม่ถูกต้อง');
    return true;
  });
}

function admit_(u, req) {
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isUnitStaff_(u, b)) throw fail_('บันทึกได้เฉพาะเจ้าหน้าที่ ' + b.unit);
    if (ACTIVE_STATUS.indexOf(b.status) < 0) throw fail_('รายการนี้ไม่ได้อยู่ในสถานะที่รับเข้าได้');
    var ts = now_(), bed = checkBed_(t, b.unit, req.icuBed, b.id);
    var at = normDT_(req.admitAt) || ts.slice(0, 16);
    if (at.slice(0, 10) < b.createdAt.slice(0, 10)) throw fail_('วันรับเข้าต้องไม่ก่อนวันจอง');
    update_(t, b, { status: 'ADMITTED', admitAt: at, admitBy: u.username, icuBed: bed, source: b.source || 'booking',
      respondAt: b.respondAt || ts, respondBy: b.respondBy || u.username, plannedBed: 'เตียง ' + bed, updatedAt: ts });
    if (req.sig && req.sig.img) saveSigs_(u, b.id, { receiver: req.sig });
    log_(u, 'admit', b.id, b.unit + ' เตียง ' + bed);
    return true;
  });
}

function discharge_(u, req) {
  var reason = str_(req.reason, 200);
  if (!reason) throw fail_('กรุณาเลือกเหตุผลการย้ายออก');
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isUnitStaff_(u, b)) throw fail_('บันทึกได้เฉพาะเจ้าหน้าที่ ' + b.unit);
    if (b.status !== 'ADMITTED') throw fail_('ผู้ป่วยรายนี้ไม่ได้อยู่ในสถานะรับเข้า ICU');
    var dc = normDT_(req.dischargeAt) || now_().slice(0, 16);
    if (b.admitAt && dc < b.admitAt) throw fail_('วันย้ายออกต้องไม่ก่อนวันรับเข้า (' + b.admitAt + ')');
    var p = { status: 'DISCHARGED', dischargeAt: dc, dischargeReason: reason, dischargeBy: req.sig ? str_(req.sig.name, 120) : '', updatedAt: now_() };
    if (req.losReason) { var lr = losCheck_(req); p.losReason = lr.reason; p.losReasonOther = lr.other; p.losNote = str_(req.losNote, 500); p.losAt = now_(); p.losBy = u.username; }
    update_(t, b, p);
    if (req.sig) saveSigs_(u, b.id, { sender: req.sig });
    log_(u, 'discharge', b.id, reason);
    return true;
  });
}

/* =========================== ผังเตียง / ครองเตียง =========================== */

// ตรวจเลขเตียง: ต้องอยู่ในช่วง 1..จำนวนเตียง และไม่มีผู้ป่วยอื่นอยู่
function checkBed_(t, unit, bedNo, selfId) {
  var un = listUnits_(t.rows).filter(function (x) { return x.code === unit; })[0];
  if (!un) throw fail_('ไม่พบหน่วย ICU');
  var n = parseInt(bedNo, 10);
  if (!n || n < 1 || n > un.capacity) throw fail_('กรุณาเลือกเตียง 1–' + un.capacity);
  var busy = t.rows.filter(function (b) { return b.unit === unit && b.status === 'ADMITTED' && Number(b.icuBed) === n && b.id !== selfId; })[0];
  if (busy) throw fail_('เตียง ' + n + ' มีผู้ป่วยอยู่แล้ว (' + busy.patientName + ')');
  return String(n);
}
function losCheck_(req) {
  var r = str_(req.losReason, 100), o = str_(req.losReasonOther, 300);
  if (!r) throw fail_('กรุณาเลือกสาเหตุการครองเตียงนาน');
  if (r === 'อื่นๆ' && !o) throw fail_('กรุณาระบุสาเหตุอื่นๆ');
  return { reason: r, other: o };
}
function phiOK_(u, unit) { return u.role === 'admin' || u.role === 'viewer' || (u.role === 'icu' && u.unit === unit); }
function patientView_(u, b) {
  var ok = phiOK_(u, b.unit);
  return { id: b.id, unit: b.unit, icuBed: b.icuBed, status: b.status, source: b.source || 'booking', fromWard: b.fromWard, createdAt: b.createdAt,
    admitAt: b.admitAt, dischargeAt: b.dischargeAt, dischargeReason: b.dischargeReason, priority: b.priority,
    losReason: b.losReason, losReasonOther: b.losReasonOther, losNote: ok ? b.losNote : '',
    patientName: ok ? b.patientName : 'ผู้ป่วย', hn: ok ? b.hn : '', an: ok ? b.an : '', age: ok ? b.age : '', diagnosis: ok ? b.diagnosis : '', phi: ok };
}

// รับผู้ป่วยเข้า ICU โดยไม่ผ่านการจอง (รับตรงจาก OR/ER/Refer หรือผู้ป่วยที่อยู่ก่อนเริ่มใช้ระบบ)
function directAdmit_(u, req) {
  var d = req.data || {};
  var unit = u.role === 'admin' ? str_(d.unit, 20) : u.unit;
  if (!(u.role === 'admin' || (u.role === 'icu' && u.unit === unit))) throw fail_('รับผู้ป่วยได้เฉพาะเจ้าหน้าที่ ICU ของหน่วยนั้น');
  if (!str_(d.patientName)) throw fail_('กรุณากรอกชื่อผู้ป่วย');
  if (!str_(d.hn)) throw fail_('กรุณากรอก HN');
  if (!str_(d.diagnosis)) throw fail_('กรุณากรอก Diagnosis');
  var at = normDT_(d.admitAt) || now_().slice(0, 16);
  if (at > now_().slice(0, 16)) throw fail_('วันรับเข้าต้องไม่เป็นวันในอนาคต');
  return withLock_(function () {
    var t = table_('Bookings');
    var bed = checkBed_(t, unit, d.icuBed, '');
    var dup = t.rows.filter(function (b) { return b.hn === str_(d.hn) && b.status === 'ADMITTED'; })[0];
    if (dup) throw fail_('HN ' + d.hn + ' อยู่ใน ' + dup.unit + ' เตียง ' + dup.icuBed + ' แล้ว');
    var prefix = 'AD' + Utilities.formatDate(new Date(), CONFIG.TZ, 'yyMMdd') + '-';
    var id = prefix + ('00' + (t.rows.filter(function (b) { return b.id.indexOf(prefix) === 0; }).length + 1)).slice(-3);
    var ts = now_();
    insert_(t, { id: id, createdAt: ts, createdBy: u.username, fromWard: str_(d.fromWard, 80) || 'รับตรง', unit: unit, priority: 'normal',
      patientName: str_(d.patientName, 120), age: str_(d.age, 20), hn: str_(d.hn, 30), an: str_(d.an, 30), bed: '', diagnosis: str_(d.diagnosis, 1000),
      underlying: str_(d.underlying, 1000), bookAt: at, requestDoctor: str_(d.doctor, 120), summary: 'รับตรง: ' + (str_(d.fromWard, 80) || '-') + (d.note ? '\n' + str_(d.note, 500) : ''),
      formJson: '{}', status: 'ADMITTED', admitAt: at, admitBy: u.username, plannedBed: 'เตียง ' + bed, responseNote: str_(d.note, 500), updatedAt: ts, source: 'direct', icuBed: bed });
    log_(u, 'directAdmit', id, unit + ' เตียง ' + bed + ' / ' + d.patientName);
    return { id: id };
  });
}

function moveBed_(u, req) {
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isUnitStaff_(u, b)) throw fail_('ย้ายเตียงได้เฉพาะเจ้าหน้าที่ ' + b.unit);
    if (b.status !== 'ADMITTED') throw fail_('ผู้ป่วยไม่ได้อยู่ใน ICU');
    var old = b.icuBed, bed = checkBed_(t, b.unit, req.icuBed, b.id);
    update_(t, b, { icuBed: bed, plannedBed: 'เตียง ' + bed, updatedAt: now_() });
    log_(u, 'moveBed', b.id, 'เตียง ' + (old || '-') + ' → ' + bed);
    return true;
  });
}

function setLos_(u, req) {
  var r = losCheck_(req);
  return withLock_(function () {
    var t = table_('Bookings'), b = findBooking_(t, req.id);
    if (!isUnitStaff_(u, b)) throw fail_('บันทึกได้เฉพาะเจ้าหน้าที่ ' + b.unit);
    if (['ADMITTED', 'DISCHARGED'].indexOf(b.status) < 0) throw fail_('ผู้ป่วยรายนี้ยังไม่ได้รับเข้า ICU');
    update_(t, b, { losReason: r.reason, losReasonOther: r.other, losNote: str_(req.losNote, 500), losAt: now_(), losBy: u.username, updatedAt: now_() });
    log_(u, 'setLos', b.id, r.reason + ' ' + r.other);
    return true;
  });
}

// ผังเตียงปัจจุบันของทุกหน่วย (หรือหน่วยที่เลือก)
function bedMap_(u, req) {
  var rows = table_('Bookings').rows, units = listUnits_(rows);
  if (req.unit) units = units.filter(function (x) { return x.code === req.unit; });
  return units.map(function (un) {
    var inUnit = rows.filter(function (b) { return b.unit === un.code && b.status === 'ADMITTED'; });
    var beds = [];
    for (var i = 1; i <= un.capacity; i++) {
      var p = inUnit.filter(function (b) { return Number(b.icuBed) === i; })[0];
      beds.push({ no: i, patient: p ? patientView_(u, p) : null });
    }
    return { unit: un, beds: beds,
      unassigned: inUnit.filter(function (b) { var n = Number(b.icuBed); return !n || n > un.capacity; }).map(function (b) { return patientView_(u, b); }),
      waiting: rows.filter(function (b) { return b.unit === un.code && b.status === 'ACCEPTED'; }).map(function (b) { return patientView_(u, b); }) };
  });
}

// ข้อมูลสำหรับคำนวณอัตราครองเตียง: ผู้ป่วยที่อยู่ใน ICU ช่วงใดช่วงหนึ่งของช่วงวันที่
function census_(u, req) {
  var f = req.filter || {}, rows = table_('Bookings').rows;
  return {
    units: listUnits_(rows),
    stays: rows.filter(function (b) {
      if (!b.admitAt || (f.unit && b.unit !== f.unit)) return false;
      var a = b.admitAt.slice(0, 10), d = (b.dischargeAt || '9999').slice(0, 10);
      return (!f.to || a <= f.to) && (!f.from || d >= f.from);
    }).map(function (b) { return patientView_(u, b); })
  };
}

function saveLosReasons_(u, req) {
  need_(u, ['admin']);
  var list = (req.reasons || []).map(function (r) { return str_(r, 100); }).filter(function (r) { return r && r !== 'อื่นๆ'; });
  if (!list.length) throw fail_('ต้องมีสาเหตุอย่างน้อย 1 รายการ');
  return withLock_(function () {
    var t = table_('LosReasons');
    t.rows.forEach(function (r) { update_(t, r, { active: list.indexOf(r.reason) >= 0 ? 'Y' : 'N' }); });
    list.forEach(function (r) { if (!t.rows.some(function (x) { return x.reason === r; })) insert_(t, { reason: r, active: 'Y' }); });
    log_(u, 'saveLosReasons', '', list.join(', '));
    return list;
  });
}

/* =========================== Admin =========================== */

function listUsers_(u) {
  need_(u, ['admin']);
  return table_('Users').rows.map(function (r) {
    return { username: r.username, displayName: r.displayName, role: r.role, unit: r.unit, active: r.active, mustChange: r.mustChange, updatedAt: r.updatedAt };
  });
}

function saveUser_(u, req) {
  need_(u, ['admin']);
  var d = req.data || {};
  var un = str_(d.username, 30).toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(un)) throw fail_('ชื่อผู้ใช้ต้องเป็น a-z, 0-9, _ . - ยาว 3–30 ตัว');
  if (ROLES.indexOf(d.role) < 0) throw fail_('สิทธิ์ไม่ถูกต้อง');
  if (!str_(d.unit)) throw fail_('กรุณาระบุหน่วยงาน');
  if (d.role === 'icu' && !listUnits_().some(function (x) { return x.code === d.unit; })) throw fail_('ผู้ใช้ ICU ต้องเลือกรหัสหน่วย ICU');
  var pw = String(d.password || '');
  if (pw && pw.length < 6) throw fail_('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
  return withLock_(function () {
    var t = table_('Users');
    var ex = t.rows.filter(function (r) { return r.username === un; })[0];
    if (!ex) {
      if (!pw) throw fail_('กรุณากำหนดรหัสผ่านสำหรับผู้ใช้ใหม่');
      createUser_(t, { username: un, displayName: str_(d.displayName, 80) || un, role: d.role, unit: str_(d.unit, 80), password: pw });
      log_(u, 'createUser', '', un);
    } else {
      if (un === u.username && (d.active === 'N' || d.role !== 'admin')) throw fail_('ไม่สามารถปิดหรือลดสิทธิ์บัญชีของตนเองได้');
      var p = { displayName: str_(d.displayName, 80) || un, role: d.role, unit: str_(d.unit, 80), active: d.active === 'N' ? 'N' : 'Y', updatedAt: now_() };
      if (pw) { var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16); p.salt = salt; p.passwordHash = hash_(pw, salt); p.mustChange = 'Y'; }
      update_(t, ex, p);
      log_(u, 'updateUser', '', un + (pw ? ' (รีเซ็ตรหัสผ่าน)' : ''));
    }
    return listUsers_(u);
  });
}

// สร้างบัญชีหลายหน่วยงานพร้อมกัน (ข้ามชื่อผู้ใช้ที่มีอยู่แล้ว) ทุกบัญชีต้องเปลี่ยนรหัสเมื่อเข้าใช้ครั้งแรก
function saveUsersBulk_(u, req) {
  need_(u, ['admin']);
  var list = (req.users || []).slice(0, 200), units = listUnits_();
  return withLock_(function () {
    var t = table_('Users'), created = [], skipped = [];
    list.forEach(function (d) {
      var un = str_(d.username, 30).toLowerCase(), pw = String(d.password || ''), role = ROLES.indexOf(d.role) >= 0 ? d.role : 'ward';
      var why = !/^[a-z0-9_.-]{3,30}$/.test(un) ? 'ชื่อผู้ใช้ไม่ถูกต้อง' : pw.length < 6 ? 'รหัสผ่านสั้นเกินไป' : !str_(d.unit) ? 'ไม่ได้ระบุหน่วยงาน'
        : role === 'icu' && !units.some(function (x) { return x.code === d.unit; }) ? 'รหัสหน่วย ICU ไม่ถูกต้อง'
        : t.rows.some(function (r) { return r.username === un; }) ? 'มีชื่อผู้ใช้นี้แล้ว' : '';
      if (why) { skipped.push({ username: un || String(d.username || ''), reason: why }); return; }
      createUser_(t, { username: un, displayName: str_(d.displayName, 80) || str_(d.unit, 80), role: role, unit: str_(d.unit, 80), password: pw });
      created.push(un);
    });
    if (created.length) log_(u, 'createUser', '', 'สร้างหลายบัญชี: ' + created.join(', '));
    return { created: created, skipped: skipped };
  });
}

function saveReasons_(u, req) {
  need_(u, ['admin']);
  var list = (req.reasons || []).map(function (r) { return str_(r, 100); }).filter(function (r) { return r && r !== 'อื่นๆ'; });
  if (!list.length) throw fail_('ต้องมีเหตุผลอย่างน้อย 1 รายการ');
  return withLock_(function () {
    var t = table_('Reasons');
    t.rows.forEach(function (r) { update_(t, r, { active: list.indexOf(r.reason) >= 0 ? 'Y' : 'N' }); });
    list.forEach(function (r) { if (!t.rows.some(function (x) { return x.reason === r; })) insert_(t, { reason: r, active: 'Y' }); });
    log_(u, 'saveReasons', '', list.join(', '));
    return list;
  });
}

function getLogs_(u) {
  need_(u, ['admin']);
  var rows = table_('Logs').rows.map(strip_);
  return rows.slice(-500).reverse();
}
