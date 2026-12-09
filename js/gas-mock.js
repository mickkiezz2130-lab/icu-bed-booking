/* จำลอง Google Apps Script (SpreadsheetApp, CacheService ฯลฯ) สำหรับ "โหมดทดลอง"
   ใช้รันไฟล์ apps-script/Code.gs ตัวจริงในเบราว์เซอร์ เก็บข้อมูลไว้ใน localStorage
   (เมื่อใส่ API_URL ใน config.js แล้ว ไฟล์นี้จะไม่ถูกใช้) */
(function (root) {
  'use strict';

  function sha256(bytes) {
    var K = [], H = [], n = 2, c = 0;
    function isP(x) { for (var i = 2; i * i <= x; i++) if (x % i === 0) return false; return true; }
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (c < 64) { if (isP(n)) { if (c < 8) H[c] = frac(Math.pow(n, 1 / 2)); K[c] = frac(Math.pow(n, 1 / 3)); c++; } n++; }
    var l = bytes.length, words = [], i;
    var m = bytes.slice(); m.push(0x80);
    while ((m.length % 64) !== 56) m.push(0);
    var bits = l * 8;
    for (i = 7; i >= 0; i--) m.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 255);
    for (i = 0; i < m.length; i += 4) words.push((m[i] << 24) | (m[i + 1] << 16) | (m[i + 2] << 8) | m[i + 3]);
    function rr(x, y) { return (x >>> y) | (x << (32 - y)); }
    for (var j = 0; j < words.length; j += 16) {
      var w = words.slice(j, j + 16), a = H.slice();
      for (i = 0; i < 64; i++) {
        if (i >= 16) {
          var w15 = w[i - 15], w2 = w[i - 2];
          w[i] = (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0;
        }
        var t1 = (a[7] + (rr(a[4], 6) ^ rr(a[4], 11) ^ rr(a[4], 25)) + ((a[4] & a[5]) ^ (~a[4] & a[6])) + K[i] + w[i]) | 0;
        var t2 = ((rr(a[0], 2) ^ rr(a[0], 13) ^ rr(a[0], 22)) + ((a[0] & a[1]) ^ (a[0] & a[2]) ^ (a[1] & a[2]))) | 0;
        a = [(t1 + t2) | 0].concat(a.slice(0, 7)); a[4] = (a[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) H[i] = (H[i] + a[i]) | 0;
    }
    var out = [];
    H.forEach(function (h) { for (var s = 24; s >= 0; s -= 8) { var b = (h >>> s) & 255; out.push(b > 127 ? b - 256 : b); } });
    return out;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function makeServices(store) {
    var state = store.load() || { sheets: {}, cache: {} };

    function Range(data, r, c, nr, nc) {
      this.getValues = function () {
        var out = [];
        for (var i = 0; i < nr; i++) {
          var row = data[r - 1 + i] || [], o = [];
          for (var j = 0; j < nc; j++) o.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]);
          out.push(o);
        }
        return out;
      };
      this.setValues = function (vals) {
        for (var i = 0; i < nr; i++) {
          while (data.length < r + i) data.push([]);
          var row = data[r - 1 + i];
          for (var j = 0; j < nc; j++) row[c - 1 + j] = vals[i][j];
        }
        return this;
      };
      var self = this;
      ['setNumberFormat', 'setFontWeight', 'setBackground', 'setBackgrounds', 'setFontColor', 'setFontSize', 'setHorizontalAlignment', 'setVerticalAlignment',
        'setWrap', 'setWrapStrategy', 'setBorder'].forEach(function (m) { self[m] = function () { return self; }; });
    }

    function Sheet(name) {
      var data = state.sheets[name], self = this;
      this.getName = function () { return name; };
      this.setName = function (n) { state.sheets[n] = data; delete state.sheets[name]; name = n; return self; };
      this.getMaxRows = function () { return Math.max(1000, data.length); };
      ['insertRowsAfter', 'setColumnWidth', 'setRowHeight', 'setRowHeightsForced', 'setFrozenColumns', 'setTabColor'].forEach(function (m) { self[m] = function () { return self; }; });
      this.getLastRow = function () { return data.length; };
      this.getLastColumn = function () { return data.reduce(function (m, r) { return Math.max(m, r.length); }, 0); };
      this.getRange = function (r, c, nr, nc) { return new Range(data, r, c, nr || 1, nc || 1); };
      this.setFrozenRows = function () { return this; };
    }

    var spreadsheet = {
      getSheetByName: function (n) { return state.sheets[n] ? new Sheet(n) : null; },
      insertSheet: function (n) { state.sheets[n] = []; return new Sheet(n); },
      getSheets: function () { return Object.keys(state.sheets).map(function (n) { return new Sheet(n); }); },
      deleteSheet: function (sh) { delete state.sheets[sh.getName()]; }
    };

    var cache = {
      get: function (k) { var e = state.cache[k]; if (!e) return null; if (e.x < Date.now()) { delete state.cache[k]; return null; } return e.v; },
      put: function (k, v, s) { state.cache[k] = { v: String(v), x: Date.now() + (s || 600) * 1000 }; },
      remove: function (k) { delete state.cache[k]; }
    };

    var services = {
      SpreadsheetApp: { getActiveSpreadsheet: function () { return spreadsheet; }, openById: function () { return spreadsheet; },
        WrapStrategy: { CLIP: 'CLIP', WRAP: 'WRAP', OVERFLOW: 'OVERFLOW' }, BorderStyle: { SOLID: 'SOLID' } },
      CacheService: { getScriptCache: function () { return cache; } },
      LockService: { getScriptLock: function () { return { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {} }; } },
      ContentService: {
        MimeType: { JSON: 'JSON' },
        createTextOutput: function (s) { return { setMimeType: function () { return this; }, getContent: function () { return s; } }; }
      },
      Utilities: {
        DigestAlgorithm: { SHA_256: 'SHA_256' },
        Charset: { UTF_8: 'UTF_8' },
        getUuid: function () {
          if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
          return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (ch) { var r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3 | 8)).toString(16); });
        },
        computeDigest: function (alg, str) { return sha256(Array.prototype.slice.call(new TextEncoder().encode(String(str)))); },
        formatDate: function (d, tz, fmt) {
          var t = new Date(d.getTime() + 7 * 3600 * 1000); // Asia/Bangkok
          var Y = t.getUTCFullYear();
          return fmt.replace('yyyy', Y).replace('yy', String(Y).slice(2)).replace('MM', pad(t.getUTCMonth() + 1)).replace('dd', pad(t.getUTCDate()))
            .replace('HH', pad(t.getUTCHours())).replace('mm', pad(t.getUTCMinutes())).replace('ss', pad(t.getUTCSeconds()));
        }
      }
    };
    return { services: services, state: state, save: function () { store.save(state); } };
  }

  function boot(code, store) {
    var env = makeServices(store);
    var names = Object.keys(env.services);
    var factory = new Function(names.join(','), code + '\n;return { handle_: handle_, setup: setup, internal: { table_: table_, insert_: insert_, update_: update_, createUser_: createUser_ } };');
    var api = factory.apply(null, names.map(function (k) { return env.services[k]; }));
    return {
      handle_: function (req) { var r = api.handle_(req); env.save(); return r; },
      setup: function () { var r = api.setup(); env.save(); return r; },
      internal: api.internal, save: env.save,
      state: env.state
    };
  }

  function localStore(key) {
    return {
      load: function () { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } },
      save: function (s) { try { localStorage.setItem(key, JSON.stringify(s)); } catch (e) { /* เต็ม */ } }
    };
  }

  var GasMock = { boot: boot, localStore: localStore, sha256: sha256 };
  if (typeof module !== 'undefined' && module.exports) module.exports = GasMock;
  root.GasMock = GasMock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
