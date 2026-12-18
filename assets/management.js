/* DIGIMON — Menu Management (User & Traffic) + telemetri traffic GAS.
   Dimuat SETELAH script utama index.html (memakai SESSION_TOKEN, AUTH_URL, refreshAccess_, jwtExpMs_,
   clearAuth_, showAppNotif). Semua izin tetap ditegakkan di server (Edge Function "admin"). */
(function () {
  'use strict';
  // Sesuaikan slug di akhir URL dengan Endpoint URL fungsi "admin" di dashboard Supabase.
  var ADMIN_URL = 'https://lhnwbupbqnewhlzdobcr.supabase.co/functions/v1/admin';
  var STATUSES = ['Active', 'Inactive', 'Pending', 'Locked', 'Rejected'];
  var ROLES = ['MITRA', 'TSEL', 'TELKOM GROUP', 'TIF', 'SDI', 'CONSTRUCTION', 'OPERATION', 'ADMINISTRATOR'];

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function notify(type, msg, title) { if (typeof showAppNotif === 'function') showAppNotif(type, msg, title); else alert(msg); }
  function claims() {
    try { return JSON.parse(atob(String(SESSION_TOKEN).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; }
  }
  function fmtDT(iso) {
    if (!iso) return '-'; var d = new Date(iso); if (isNaN(d)) return '-';
    return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtN(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function badge(s) { return '<span class="mg-badge ' + esc(s) + '">' + esc(s) + '</span>'; }
  function opts(list, sel, blank) {
    return (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(function (x) {
      return '<option value="' + esc(x) + '"' + (x === sel ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
  }

  // ---------- pemanggilan API admin (token diperbarui otomatis) ----------
  async function call(action, body) {
    async function post() {
      var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 20000);
      try {
        var r = await fetch(ADMIN_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ action: action, accessToken: SESSION_TOKEN }, body || {})), signal: ctrl.signal });
        return (await r.json().catch(function () { return null; })) || { success: false, message: 'Respons server tidak valid.' };
      } catch (e) { return { success: false, network: true, message: 'Tidak bisa terhubung ke server.' }; }
      finally { clearTimeout(t); }
    }
    if (jwtExpMs_(SESSION_TOKEN) - Date.now() < 60000) await refreshAccess_();
    var r = await post();
    if (r && r.code === 'UNAUTHORIZED') {
      var ok = await refreshAccess_();
      if (ok) r = await post(); else if (ok === false) { clearAuth_(); location.replace('login.html'); }
    }
    return r;
  }

  function pager(el, page, size, total, onGo) {
    var pages = Math.max(1, Math.ceil(total / size));
    el.innerHTML = '<span>' + fmtN(total) + ' data · halaman ' + page + ' / ' + pages + '</span><span>' +
      '<button class="mg-btn sm" data-g="-1"' + (page <= 1 ? ' disabled' : '') + '>‹ Sebelumnya</button> ' +
      '<button class="mg-btn sm" data-g="1"' + (page >= pages ? ' disabled' : '') + '>Berikutnya ›</button></span>';
    el.onclick = function (e) { var b = e.target.closest('button[data-g]'); if (b && !b.disabled) onGo(page + Number(b.dataset.g)); };
  }
  function tabs(root, onChange) {
    root.querySelector('.mg-tabs').onclick = function (e) {
      var b = e.target.closest('button[data-t]'); if (!b) return;
      root.querySelectorAll('.mg-tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
      onChange(b.dataset.t);
    };
  }

  // ---------- menu hanya untuk admin (tampilan saja; server tetap memeriksa) ----------
  function syncMenu() {
    var g = $('nav-mg-group'); if (g) g.style.display = claims().adm === true ? '' : 'none';
  }

  /* =====================================================================
     USER
     ===================================================================== */
  var U = { built: false, search: '', status: '', role: '', page: 1, size: 20, rows: {}, timer: null, apage: 1 };

  function buildUser() {
    if (U.built) return; U.built = true;
    $('page-mg-user').innerHTML =
      '<div class="mg-root">' +
        '<div class="mg-tabs"><button data-t="users" class="on">Pengguna</button><button data-t="audit">Riwayat Admin</button></div>' +
        '<section id="mgUsers">' +
          '<div class="mg-chips" id="mgChips"></div>' +
          '<div class="mg-toolbar"><input class="mg-input" id="mgSearch" placeholder="Cari nama, email, NIK, company, Telegram…" autocomplete="off">' +
          '<select class="mg-select" id="mgRole"></select><button class="mg-btn" id="mgReload">Muat ulang</button></div>' +
          '<div class="mg-wrap"><table class="mg-table"><thead><tr><th>Pengguna</th><th>NIK</th><th>Company</th><th>Role</th><th>Status</th><th>Telegram</th><th>Login Terakhir</th><th></th></tr></thead><tbody id="mgUBody"></tbody></table></div>' +
          '<div class="mg-pager" id="mgUPager"></div>' +
        '</section>' +
        '<section id="mgAudit" hidden><div class="mg-wrap"><table class="mg-table"><thead><tr><th>Waktu</th><th>Admin</th><th>Aksi</th><th>Target</th><th>Detail</th></tr></thead><tbody id="mgABody"></tbody></table></div><div class="mg-pager" id="mgAPager"></div></section>' +
      '</div>' +
      '<div class="mg-modal" id="mgModal" hidden><div class="mg-dialog mg-root" id="mgDialog"></div></div>';
    var root = $('page-mg-user');
    $('mgRole').innerHTML = opts(ROLES, '', 'Semua role');
    $('mgRole').onchange = function () { U.role = this.value; U.page = 1; loadUsers(); };
    $('mgReload').onclick = function () { loadUsers(); };
    $('mgSearch').oninput = function () { var v = this.value; clearTimeout(U.timer); U.timer = setTimeout(function () { U.search = v.trim(); U.page = 1; loadUsers(); }, 350); };
    $('mgChips').onclick = function (e) { var c = e.target.closest('.mg-chip'); if (!c) return; U.status = c.dataset.s; U.page = 1; loadUsers(); };
    $('mgUBody').onclick = function (e) { var b = e.target.closest('button[data-id]'); if (b) openUser(b.dataset.id); };
    $('mgModal').onclick = function (e) { if (e.target === this) closeModal(); };
    tabs(root, function (t) { $('mgUsers').hidden = t !== 'users'; $('mgAudit').hidden = t !== 'audit'; if (t === 'audit') loadAudit(); });
  }

  async function loadUsers() {
    var body = $('mgUBody'); body.innerHTML = '<tr><td colspan="8" class="mg-empty">Memuat…</td></tr>';
    var r = await call('users_list', { search: U.search, status: U.status, role: U.role, page: U.page, pageSize: U.size });
    if (!r.success) { body.innerHTML = '<tr><td colspan="8" class="mg-empty">' + esc(r.message || 'Gagal memuat.') + '</td></tr>'; return; }
    U.rows = {}; r.rows.forEach(function (u) { U.rows[u.id] = u; });
    var total = Object.keys(r.counts || {}).reduce(function (a, k) { return a + r.counts[k]; }, 0);
    $('mgChips').innerHTML = '<button class="mg-chip' + (U.status === '' ? ' on' : '') + '" data-s="">Semua (' + fmtN(total) + ')</button>' +
      STATUSES.map(function (s) { return '<button class="mg-chip' + (U.status === s ? ' on' : '') + '" data-s="' + s + '">' + s + ' (' + fmtN((r.counts || {})[s] || 0) + ')</button>'; }).join('');
    body.innerHTML = r.rows.length ? r.rows.map(function (u) {
      return '<tr><td><b>' + esc(u.full_name) + '</b>' + (u.is_admin ? ' <span class="mg-badge adm">Admin</span>' : '') + '<span class="sub">' + esc(u.email) + '</span></td>' +
        '<td>' + esc(u.nik) + '</td><td>' + esc(u.company) + (u.company_is_custom ? '<span class="sub">diinput manual</span>' : '') + '</td>' +
        '<td>' + esc(u.role) + '</td><td>' + badge(u.status) + '</td><td>' + (u.telegram ? '@' + esc(u.telegram) : '-') + '</td>' +
        '<td>' + fmtDT(u.last_login_at) + '</td><td><button class="mg-btn sm" data-id="' + esc(u.id) + '">Kelola</button></td></tr>';
    }).join('') : '<tr><td colspan="8" class="mg-empty">Tidak ada pengguna yang cocok.</td></tr>';
    pager($('mgUPager'), r.page, r.pageSize, r.total, function (p) { U.page = p; loadUsers(); });
  }

  function closeModal() { $('mgModal').hidden = true; }
  function openUser(id) {
    var u = U.rows[id]; if (!u) return;
    var me = claims().sub === u.id, locked = u.locked_until && new Date(u.locked_until) > new Date();
    $('mgDialog').innerHTML =
      '<div class="head"><div><h2>' + esc(u.full_name) + '</h2><span class="sub" style="color:var(--mg-mut);font-size:13px">' + esc(u.email) + '</span></div>' +
      '<button class="mg-btn sm" id="mgClose">Tutup</button></div>' +
      '<div class="mg-info"><div><span>NIK Employee</span>' + esc(u.nik) + '</div><div><span>Telegram</span>' + (u.telegram ? '@' + esc(u.telegram) : '-') + '</div>' +
      '<div><span>Company</span>' + esc(u.company) + '</div><div><span>Status saat ini</span>' + badge(u.status) + (u.is_admin ? ' <span class="mg-badge adm">Admin</span>' : '') + '</div>' +
      '<div><span>Terdaftar</span>' + fmtDT(u.created_at) + '</div><div><span>Login terakhir</span>' + fmtDT(u.last_login_at) + '</div>' +
      '<div><span>Password salah berturut</span>' + fmtN(u.failed_logins) + '</div><div><span>Dikunci sampai</span>' + (locked ? fmtDT(u.locked_until) : '-') + '</div></div>' +
      '<div class="mg-sect"><h4>Status &amp; Role Access</h4><div class="mg-form">' +
      '<select class="mg-select" id="mgSt">' + opts(STATUSES, u.status) + '</select><select class="mg-select" id="mgRl">' + opts(ROLES, u.role) + '</select>' +
      '<button class="mg-btn pri" id="mgSave">Simpan</button></div>' +
      '<p class="mg-note">Status selain Active mengeluarkan user dari semua sesi. Role baru berlaku saat token user diperbarui (maks. 1 jam).</p></div>' +
      '<div class="mg-sect"><h4>Tindakan</h4><div class="mg-actions">' +
      '<button class="mg-btn" id="mgUnlock">Buka kunci login</button>' +
      '<button class="mg-btn" id="mgReset">Reset password (kirim ke Telegram)</button>' +
      '<button class="mg-btn" id="mgRevoke">Paksa keluar (cabut sesi)</button>' +
      '<button class="mg-btn ' + (u.is_admin ? 'danger' : '') + '" id="mgAdm"' + (me && u.is_admin ? ' disabled title="Tidak bisa mencabut hak admin sendiri"' : '') + '>' + (u.is_admin ? 'Cabut hak admin' : 'Jadikan admin') + '</button>' +
      '</div></div>';
    $('mgModal').hidden = false;
    $('mgClose').onclick = closeModal;

    async function act(btn, action, body, confirmMsg, after) {
      if (confirmMsg && !window.confirm(confirmMsg)) return;
      btn.disabled = true; var r = await call(action, Object.assign({ userId: u.id }, body || {})); btn.disabled = false;
      if (r.success) { notify('success', r.message || 'Berhasil.', 'Management User'); if (after !== false) { closeModal(); loadUsers(); } }
      else notify('error', r.message || 'Gagal.', 'Management User');
    }
    $('mgSave').onclick = function () {
      var st = $('mgSt').value, rl = $('mgRl').value, body = {};
      if (st !== u.status) body.status = st; if (rl !== u.role) body.role = rl;
      if (!Object.keys(body).length) return notify('info', 'Tidak ada perubahan.', 'Management User');
      act(this, 'user_update', body, st !== u.status && st !== 'Active' && u.status === 'Active' ? 'Ubah status menjadi ' + st + '? User akan dikeluarkan dari semua sesi.' : '');
    };
    $('mgUnlock').onclick = function () { act(this, 'user_unlock'); };
    $('mgReset').onclick = function () { act(this, 'user_reset_password', null, 'Kirim password sementara ke Telegram ' + u.full_name + '? Password lama tidak berlaku lagi.'); };
    $('mgRevoke').onclick = function () { act(this, 'user_revoke', null, 'Keluarkan ' + u.full_name + ' dari semua perangkat?'); };
    $('mgAdm').onclick = function () { act(this, 'user_admin', { flag: !u.is_admin }, (u.is_admin ? 'Cabut hak admin ' : 'Jadikan admin: ') + u.full_name + '?'); };
  }

  async function loadAudit() {
    var body = $('mgABody'); body.innerHTML = '<tr><td colspan="5" class="mg-empty">Memuat…</td></tr>';
    var r = await call('audit_list', { page: U.apage, pageSize: 20 });
    if (!r.success) { body.innerHTML = '<tr><td colspan="5" class="mg-empty">' + esc(r.message || 'Gagal memuat.') + '</td></tr>'; return; }
    body.innerHTML = r.rows.length ? r.rows.map(function (a) {
      return '<tr><td>' + fmtDT(a.ts) + '</td><td>' + esc(a.actor || '-') + '</td><td><span class="mg-badge">' + esc(a.action) + '</span></td><td>' + esc(a.target || '-') +
        '</td><td class="mono">' + esc(a.detail ? JSON.stringify(a.detail) : '') + '</td></tr>'; }).join('') : '<tr><td colspan="5" class="mg-empty">Belum ada riwayat.</td></tr>';
    pager($('mgAPager'), r.page, r.pageSize, r.total, function (p) { U.apage = p; loadAudit(); });
  }

  /* =====================================================================
     TRAFFIC
     ===================================================================== */
  var T = { built: false, hours: 24, lpage: 1, auto: null, tab: 'sum' };

  function buildTraffic() {
    if (T.built) return; T.built = true;
    $('page-mg-traffic').innerHTML =
      '<div class="mg-root">' +
        '<div class="mg-tabs"><button data-t="sum" class="on">Ringkasan</button><button data-t="log">Log Request</button><button data-t="ctl">Kontrol</button></div>' +
        '<section id="mgTSum"><div class="mg-toolbar"><select class="mg-select" id="mgRange">' +
          '<option value="1">1 jam terakhir</option><option value="6">6 jam terakhir</option><option value="24" selected>24 jam terakhir</option><option value="168">7 hari terakhir</option><option value="720">30 hari terakhir</option></select>' +
          '<label style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="mgAuto" checked> Auto-refresh 30 dtk</label><button class="mg-btn" id="mgTReload">Muat ulang</button></div>' +
          '<div id="mgSumBody"><div class="mg-empty">Memuat…</div></div></section>' +
        '<section id="mgTLog" hidden><div class="mg-toolbar"><select class="mg-select" id="mgLSrc"><option value="">Semua sumber</option><option value="auth">auth</option><option value="register">register</option><option value="measure">measure (Measure OLO)</option><option value="gas">gas (data dashboard)</option></select>' +
          '<select class="mg-select" id="mgLRes"><option value="all">Semua hasil</option><option value="ok">Sukses</option><option value="error">Error / ditolak</option></select>' +
          '<input class="mg-input" id="mgLIp" placeholder="Filter IP (persis)"><button class="mg-btn pri" id="mgLGo">Terapkan</button></div>' +
          '<div class="mg-wrap"><table class="mg-table"><thead><tr><th>Waktu</th><th>Sumber</th><th>Aksi</th><th>Status</th><th class="num">ms</th><th>IP</th><th>User</th></tr></thead><tbody id="mgLBody"></tbody></table></div><div class="mg-pager" id="mgLPager"></div></section>' +
        '<section id="mgTCtl" hidden><div id="mgCtlBody"><div class="mg-empty">Memuat…</div></div></section>' +
      '</div>';
    var root = $('page-mg-traffic');
    $('mgRange').onchange = function () { T.hours = Number(this.value); loadSummary(); };
    $('mgTReload').onclick = function () { loadSummary(); };
    $('mgLGo').onclick = function () { T.lpage = 1; loadLogs(); };
    $('mgSumBody').onclick = function (e) {
      var b = e.target.closest('button[data-block]'); if (!b) return;
      blockIp(b.dataset.block, '', 60);
    };
    tabs(root, function (t) {
      T.tab = t; $('mgTSum').hidden = t !== 'sum'; $('mgTLog').hidden = t !== 'log'; $('mgTCtl').hidden = t !== 'ctl';
      if (t === 'sum') loadSummary(); if (t === 'log') loadLogs(); if (t === 'ctl') loadControl();
    });
    if (T.auto) clearInterval(T.auto);
    T.auto = setInterval(function () {
      var pg = $('page-mg-traffic');
      if (document.hidden || !pg || !pg.classList.contains('active-page') || T.tab !== 'sum' || !$('mgAuto').checked) return;
      loadSummary(true);
    }, 30000);
  }

  function chartSvg(series, bucket) {
    if (!series.length) return '<div class="mg-empty">Belum ada data pada rentang ini.</div>';
    var W = 720, H = 170, L = 38, R = 6, Tp = 8, B = 22, n = series.length, bw = (W - L - R) / n;
    var max = Math.max.apply(null, series.map(function (s) { return s.requests; })) || 1;
    function lab(iso) { var d = new Date(iso); return bucket === 'day' ? d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
    var g = '', i;
    for (i = 0; i <= 4; i++) { var y = Tp + (H - Tp - B) * i / 4; g += '<line class="mg-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text class="mg-axis" x="' + (L - 4) + '" y="' + (y + 4) + '" text-anchor="end">' + Math.round(max * (1 - i / 4)) + '</text>'; }
    var bars = series.map(function (s, k) {
      var h1 = (H - Tp - B) * s.requests / max, h2 = (H - Tp - B) * s.errors / max, x = L + k * bw + 1;
      return '<rect class="mg-bar" x="' + x + '" y="' + (H - B - h1) + '" width="' + Math.max(1, bw - 2) + '" height="' + h1 + '"><title>' + esc(lab(s.t)) + ': ' + s.requests + ' request, ' + s.errors + ' error</title></rect>' +
        (s.errors ? '<rect class="mg-bar-err" x="' + x + '" y="' + (H - B - h2) + '" width="' + Math.max(1, bw - 2) + '" height="' + h2 + '"/>' : ''); }).join('');
    var ticks = [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, k, a) { return a.indexOf(v) === k; }).map(function (k) {
      return '<text class="mg-axis" x="' + (L + k * bw + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(lab(series[k].t)) + '</text>'; }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Grafik jumlah request">' + g + bars + ticks + '</svg>';
  }

  async function loadSummary(silent) {
    var box = $('mgSumBody'); if (!silent) box.innerHTML = '<div class="mg-empty">Memuat…</div>';
    var r = await call('traffic_summary', { hours: T.hours });
    if (!r.success) { if (!silent) box.innerHTML = '<div class="mg-empty">' + esc(r.message || 'Gagal memuat.') + '</div>'; return; }
    var t = r.totals || {}, rate = t.requests ? (t.errors * 100 / t.requests) : 0;
    box.innerHTML =
      '<div class="mg-kpis"><div class="mg-kpi"><span>Total request</span><b>' + fmtN(t.requests) + '</b></div>' +
      '<div class="mg-kpi"><span>Error / ditolak</span><b' + (rate >= 10 ? ' class="warn"' : '') + '>' + fmtN(t.errors) + ' <small style="font-size:13px;font-weight:500">(' + rate.toFixed(1) + '%)</small></b></div>' +
      '<div class="mg-kpi"><span>Rata-rata latensi</span><b>' + fmtN(t.avg_ms) + ' ms</b></div><div class="mg-kpi"><span>P95 latensi</span><b>' + fmtN(t.p95_ms) + ' ms</b></div></div>' +
      '<div class="mg-card"><h3>Request per ' + (r.bucket === 'day' ? 'hari' : r.bucket === 'hour' ? 'jam' : 'menit') + ' <span class="mg-note" style="font-weight:400">(merah = error/ditolak)</span></h3><div class="mg-chart">' + chartSvg(r.series || [], r.bucket) + '</div></div>' +
      '<div class="mg-grid2"><div class="mg-card"><h3>Per sumber</h3><div class="mg-wrap"><table class="mg-table"><thead><tr><th>Sumber</th><th class="num">Request</th><th class="num">Error</th><th class="num">Avg ms</th><th class="num">P95 ms</th></tr></thead><tbody>' +
        ((r.by_source || []).map(function (s) { return '<tr><td><b>' + esc(s.source) + '</b></td><td class="num">' + fmtN(s.requests) + '</td><td class="num">' + fmtN(s.errors) + '</td><td class="num">' + fmtN(s.avg_ms) + '</td><td class="num">' + fmtN(s.p95_ms) + '</td></tr>'; }).join('') || '<tr><td colspan="5" class="mg-empty">Belum ada data.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="mg-card"><h3>Endpoint teratas</h3><div class="mg-wrap"><table class="mg-table"><thead><tr><th>Sumber · aksi</th><th class="num">Request</th><th class="num">Error</th><th class="num">Avg ms</th></tr></thead><tbody>' +
        ((r.top_actions || []).map(function (a) { return '<tr><td>' + esc(a.source) + ' · <b>' + esc(a.action) + '</b></td><td class="num">' + fmtN(a.requests) + '</td><td class="num">' + fmtN(a.errors) + '</td><td class="num">' + fmtN(a.avg_ms) + '</td></tr>'; }).join('') || '<tr><td colspan="4" class="mg-empty">Belum ada data.</td></tr>') + '</tbody></table></div></div></div>' +
      '<div class="mg-card"><h3>IP teratas</h3><div class="mg-wrap"><table class="mg-table"><thead><tr><th>IP</th><th class="num">Request</th><th class="num">Error</th><th>Terakhir</th><th></th></tr></thead><tbody>' +
        ((r.top_ips || []).map(function (p) { return '<tr><td class="mono">' + esc(p.ip) + (p.blocked ? ' <span class="mg-badge err">diblokir</span>' : '') + '</td><td class="num">' + fmtN(p.requests) + '</td><td class="num">' + fmtN(p.errors) + '</td><td>' + fmtDT(p.last_ts) + '</td><td>' + (p.blocked ? '' : '<button class="mg-btn sm danger" data-block="' + esc(p.ip) + '">Blokir 1 jam</button>') + '</td></tr>'; }).join('') || '<tr><td colspan="5" class="mg-empty">Belum ada data.</td></tr>') + '</tbody></table></div>' +
      '<p class="mg-note">Sumber <b>gas</b> = latensi panggilan data dashboard yang dilaporkan browser pengguna. Hanya sumber <b>auth</b> dan <b>register</b> yang bisa diblokir/dikontrol dari sini.</p></div>';
  }

  async function loadLogs() {
    var body = $('mgLBody'); body.innerHTML = '<tr><td colspan="7" class="mg-empty">Memuat…</td></tr>';
    var r = await call('traffic_logs', { source: $('mgLSrc').value, result: $('mgLRes').value, ip: $('mgLIp').value.trim(), page: T.lpage, pageSize: 25 });
    if (!r.success) { body.innerHTML = '<tr><td colspan="7" class="mg-empty">' + esc(r.message || 'Gagal memuat.') + '</td></tr>'; return; }
    body.innerHTML = r.rows.length ? r.rows.map(function (l) {
      return '<tr><td>' + fmtDT(l.ts) + '</td><td>' + esc(l.source) + '</td><td>' + esc(l.action) + '</td><td><span class="mg-badge ' + (l.ok ? 'ok' : 'err') + '">' + esc(l.status) + '</span></td>' +
        '<td class="num">' + fmtN(l.ms) + '</td><td class="mono">' + esc(l.ip || '-') + '</td><td>' + esc(l.user || '-') + '</td></tr>'; }).join('') : '<tr><td colspan="7" class="mg-empty">Tidak ada log yang cocok.</td></tr>';
    pager($('mgLPager'), r.page, r.pageSize, r.total, function (p) { T.lpage = p; loadLogs(); });
  }

  async function blockIp(ip, reason, minutes) {
    if (!window.confirm('Blokir IP ' + ip + (minutes ? ' selama ' + (minutes >= 60 ? (minutes / 60) + ' jam' : minutes + ' menit') : ' secara permanen') + '?')) return;
    var r = await call('ip_block', { ip: ip, reason: reason, minutes: minutes });
    notify(r.success ? 'success' : 'error', r.message || (r.success ? 'Berhasil.' : 'Gagal.'), 'Kontrol Traffic');
    if (r.success) { if (T.tab === 'ctl') loadControl(); else loadSummary(true); }
  }

  async function loadControl() {
    var box = $('mgCtlBody'); box.innerHTML = '<div class="mg-empty">Memuat…</div>';
    var r = await call('control_state', {});
    if (!r.success) { box.innerHTML = '<div class="mg-empty">' + esc(r.message || 'Gagal memuat.') + '</div>'; return; }
    box.innerHTML =
      '<div class="mg-card"><h3>Blokir IP</h3><div class="mg-form"><input class="mg-input" id="mgBIp" placeholder="Alamat IP, mis. 203.0.113.7"><input class="mg-input" id="mgBReason" placeholder="Alasan (opsional)">' +
        '<select class="mg-select" id="mgBDur"><option value="15">15 menit</option><option value="60" selected>1 jam</option><option value="1440">24 jam</option><option value="10080">7 hari</option><option value="0">Permanen</option></select>' +
        '<button class="mg-btn danger" id="mgBGo">Blokir</button></div>' +
        '<div class="mg-wrap"><table class="mg-table"><thead><tr><th>IP</th><th>Alasan</th><th>Oleh</th><th>Sejak</th><th>Berakhir</th><th></th></tr></thead><tbody>' +
        ((r.blocked || []).map(function (b) { return '<tr><td class="mono">' + esc(b.ip) + '</td><td>' + esc(b.reason || '-') + '</td><td>' + esc(b.by || '-') + '</td><td>' + fmtDT(b.created_at) + '</td><td>' + (b.expires_at ? fmtDT(b.expires_at) : 'Permanen') + '</td><td><button class="mg-btn sm" data-unb="' + esc(b.ip) + '">Buka blokir</button></td></tr>'; }).join('') || '<tr><td colspan="6" class="mg-empty">Tidak ada IP yang sedang diblokir.</td></tr>') + '</tbody></table></div>' +
        '<p class="mg-note">IP-mu saat ini: <b>' + esc(r.yourIp) + '</b> (tidak bisa diblokir). Berlaku untuk fungsi <b>auth</b> dan <b>register</b>; perubahan aktif dalam ±30 detik.</p></div>' +
      '<div class="mg-card"><h3>Saklar fitur</h3>' +
        (r.switches || []).map(function (s) { return '<div class="mg-sw"><div><b>' + esc(s.key) + '</b><small>' + esc(s.note || '') + '</small></div><label class="mg-toggle"><input type="checkbox" data-sw="' + esc(s.key) + '"' + (s.enabled ? ' checked' : '') + '><i></i></label></div>'; }).join('') +
        '<p class="mg-note">Matikan saklar untuk menolak fitur tersebut sementara (respons 503). Login sengaja tidak punya saklar agar admin tidak terkunci.</p></div>' +
      '<div class="mg-card"><h3>Reset batas permintaan</h3><p class="mg-note" style="margin:0 0 10px">Menghapus semua hitungan rate-limit dan membuka seluruh penguncian login karena salah password. Berguna setelah pengujian atau salah blokir.</p><button class="mg-btn" id="mgRL">Reset sekarang</button></div>';

    $('mgBGo').onclick = function () {
      var ip = $('mgBIp').value.trim(); if (!ip) return notify('warning', 'Isi alamat IP.', 'Kontrol Traffic');
      blockIp(ip, $('mgBReason').value.trim(), Number($('mgBDur').value));
    };
    box.onclick = async function (e) {
      var u = e.target.closest('button[data-unb]');
      if (u) { var x = await call('ip_unblock', { ip: u.dataset.unb }); notify(x.success ? 'success' : 'error', x.message || 'Gagal.', 'Kontrol Traffic'); if (x.success) loadControl(); }
    };
    box.querySelectorAll('input[data-sw]').forEach(function (cb) {
      cb.onchange = async function () {
        var x = await call('switch_set', { key: cb.dataset.sw, enabled: cb.checked });
        notify(x.success ? 'success' : 'error', x.message || 'Gagal.', 'Kontrol Traffic'); if (!x.success) cb.checked = !cb.checked;
      };
    });
    $('mgRL').onclick = async function () {
      if (!window.confirm('Reset semua batas permintaan dan penguncian login?')) return;
      var x = await call('rate_limit_reset', {}); notify(x.success ? 'success' : 'error', x.message || 'Gagal.', 'Kontrol Traffic');
    };
  }


  /* =====================================================================
     DATA — import EBIS (Retail, Datin, OLO), UNTSEL (sheet per tahun) dan LOP IHLD ke Google Sheet.
     File dibaca di browser, dikirim bertahap ke Edge Function "data-import" (Supabase),
     dan isi sheet tujuan DIGANTI total (dihapus lalu diisi data baru).
     Data diolah di browser (kolom dipilih/dihitung, District/Sub District/Branch/Cluster/WOK dari sheet MAPPING) sebelum dikirim.
     Tiap fitur (EBIS, UNTSEL, LOP IHLD) menulis ke spreadsheet Google yang berbeda.
     Backend: supabase/functions/data-import (hanya administrator).
     ===================================================================== */
  var D_SOURCES = [
    { key: 'RETAIL',  sheet: 'IMPORT | RETAIL', label: 'EBIS Retail', group: 'EBIS', spec: 'RETAIL' },
    { key: 'DATIN',   sheet: 'IMPORT | DATIN',  label: 'EBIS Datin', group: 'EBIS', spec: 'DATIN' },
    { key: 'OLO',     sheet: 'IMPORT | OLO',    label: 'EBIS OLO', group: 'EBIS', spec: 'OLO' },
    // UNTSEL: spreadsheet sendiri (terpisah dari EBIS), satu card per tahun (sheet "2023" .. "2027"; kunci server = UNTSEL_<tahun>)
    { key: 'UNTSEL_2023', sheet: '2023', label: 'UNTSEL 2023', group: 'UNTSEL', tabYear: true, spec: 'RETAIL' },
    { key: 'UNTSEL_2024', sheet: '2024', label: 'UNTSEL 2024', group: 'UNTSEL', tabYear: true, spec: 'RETAIL' },
    { key: 'UNTSEL_2025', sheet: '2025', label: 'UNTSEL 2025', group: 'UNTSEL', tabYear: true, spec: 'RETAIL' },
    { key: 'UNTSEL_2026', sheet: '2026', label: 'UNTSEL 2026', group: 'UNTSEL', tabYear: true, spec: 'RETAIL' },
    { key: 'UNTSEL_2027', sheet: '2027', label: 'UNTSEL 2027', group: 'UNTSEL', tabYear: true, spec: 'RETAIL' },
    // LOP IHLD: spreadsheet terpisah, 23 kolom terpilih dari file asli, ditulis langsung ke sheet tujuan
    // ALL UNTSEL (Master): gabungan semua tahun, spreadsheet Master sheet MASTER. Spesifikasi kolom & aturan sama dengan UNTSEL per tahun.
    { key: 'UNTSEL_MASTER', sheet: 'MASTER', label: 'ALL UNTSEL (Master)', group: 'UNTSEL', master: true, spec: 'RETAIL', maxCells: 9000000 },
    { key: 'LOPIHLD', sheet: 'DATA | IHLD',      label: 'LOP IHLD', group: 'LOP', lop: true, spec: 'LOP' }
  ];
  // Tautan sumber data (portal IHLD) untuk tombol "Download data" di tiap kartu; dibuka di tab baru.
  var D_DOWNLOAD = {
    RETAIL:  'https://ihld.telkom.co.id/d/planning-ebis-retail',
    DATIN:   'https://ihld.telkom.co.id/d/planning-ebis',
    OLO:     'https://ihld.telkom.co.id/d/planning-olo',
    UNTSEL_2023: 'https://ihld.telkom.co.id/d/unsc/list?id=7&type=telkomsel_regional&dashboard=planning&cell=unsc_order&area=telkomsel&tahun=%5B%222023%22%5D&cfu=%5B%221%22%2C%225%22%2C%223%22%5D&telkomsel_area_id=3&telkomsel_regional_id=7',
    UNTSEL_2024: 'https://ihld.telkom.co.id/d/unsc/list?id=7&type=telkomsel_regional&dashboard=planning&cell=unsc_order&area=telkomsel&tahun=%5B%222024%22%5D&cfu=%5B%221%22%2C%225%22%2C%223%22%5D&telkomsel_area_id=3&telkomsel_regional_id=7',
    UNTSEL_2025: 'https://ihld.telkom.co.id/d/unsc/list?id=7&type=telkomsel_regional&dashboard=planning&cell=unsc_order&area=telkomsel&tahun=%5B%222025%22%5D&cfu=%5B%221%22%2C%225%22%2C%223%22%5D&telkomsel_area_id=3&telkomsel_regional_id=7',
    UNTSEL_2026: 'https://ihld.telkom.co.id/d/unsc/list?id=7&type=telkomsel_regional&dashboard=planning&cell=unsc_order&area=telkomsel&tahun=%5B%222026%22%5D&cfu=%5B%221%22%2C%225%22%2C%223%22%5D&telkomsel_area_id=3&telkomsel_regional_id=7',
    UNTSEL_2027: 'https://ihld.telkom.co.id/d/unsc/list?id=7&type=telkomsel_regional&dashboard=planning&cell=unsc_order&area=telkomsel&tahun=%5B%222027%22%5D&cfu=%5B%221%22%2C%225%22%2C%223%22%5D&telkomsel_area_id=3&telkomsel_regional_id=7',
    UNTSEL_MASTER: 'https://ihld.telkom.co.id/d/history/archive/planning-unsc',
    LOPIHLD: 'https://ihld.telkom.co.id/d/history/archive/lop'
  };
  // Tiga fitur import terpisah, masing-masing satu tab dengan area & tombolnya sendiri.
  var D_GROUPS = [
    { id: 'EBIS',   label: 'Import EBIS',     desc: 'Retail, Datin, dan OLO — tiap sumber punya file & sheet sendiri.' },
    { id: 'UNTSEL', label: 'Import UNTSEL',   desc: 'Satu file = satu tahun. Tiap tahun (2023–2027) punya card dan sheet sendiri; ALL UNTSEL (Master) untuk gabungan semua tahun.' },
    { id: 'LOP',    label: 'Import LOP IHLD', desc: 'Dari file asli diambil 23 kolom, ke spreadsheet LOP IHLD.' }
  ];
  var D = { tab: 'EBIS', built: false, busy: false, parsing: false, files: {}, status: null };      // files[key] = { name, matrix, rows, cols }
  // File hasil olah > D_DIRECT_ABOVE sel ditulis langsung (tanpa staging) oleh server — harus sama dengan DIRECT_ABOVE di Edge Function.
  var D_DIRECT_ABOVE = 1500000;
  var D_MAX_CELLS = 4500000, D_MAX_COLS = 200, D_CHUNK_CELLS = 60000;
  var XLSX_SRC = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
  var XLSX_SRI = 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
  var xlsxPromise = null;

  function loadXlsx() {
    if (window.XLSX) return Promise.resolve();
    if (xlsxPromise) return xlsxPromise;
    xlsxPromise = new Promise(function (ok, fail) {
      var s = document.createElement('script');
      s.src = XLSX_SRC; s.integrity = XLSX_SRI; s.crossOrigin = 'anonymous';
      s.onload = function () { ok(); };
      s.onerror = function () { xlsxPromise = null; fail(new Error('Gagal memuat pustaka pembaca Excel/CSV (periksa koneksi internet).')); };
      document.head.appendChild(s);
    });
    return xlsxPromise;
  }

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function dtCell(v) {
    if (v == null) return '';
    if (v instanceof Date) {
      if (isNaN(v.getTime())) return '';
      var d = new Date(Math.round(v.getTime() / 1000) * 1000);
      var ymd = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
      return (d.getHours() || d.getMinutes() || d.getSeconds()) ? ymd + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) : ymd;
    }
    if (typeof v === 'number') return isFinite(v) ? v : '';
    if (typeof v === 'boolean') return v;
    return String(v);
  }

  // Import data berjalan lewat Edge Function "data-import" (Supabase -> Google Sheets API), BUKAN GAS.
  var DATA_URL = 'https://lhnwbupbqnewhlzdobcr.supabase.co/functions/v1/data-import';

  async function callData(action, body) {
    async function post() {
      var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 90000);
      try {
        var r = await fetch(DATA_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ action: action, accessToken: SESSION_TOKEN }, body || {})), signal: ctrl.signal });
        return (await r.json().catch(function () { return null; })) || { success: false, message: 'Respons server tidak valid.' };
      } catch (e) { return { success: false, network: true, message: 'Tidak bisa terhubung ke server.' }; }
      finally { clearTimeout(t); }
    }
    if (jwtExpMs_(SESSION_TOKEN) - Date.now() < 60000) await refreshAccess_();
    var r = await post();
    if (r && r.code === 'UNAUTHORIZED') {
      var ok = await refreshAccess_();
      if (ok) r = await post(); else if (ok === false) { clearAuth_(); location.replace('login.html'); }
    }
    return r;
  }

  // Pemetaan nama aksi lama -> action Edge Function. Gagal => throw (supaya withRetry bekerja).
  async function gas(fn, a) {
    a = a || [];
    var r;
    if (fn === 'getDataImportStatus')   r = await callData('status', {});
    else if (fn === 'dataImportBegin')  r = await callData('begin',  { key: a[0], rows: a[1], cols: a[2] });
    else if (fn === 'dataImportChunk')  r = await callData('chunk',  { key: a[0], importId: a[1], startRow: a[2], rows: a[3] });
    else if (fn === 'dataImportFinish') r = await callData('finish', { key: a[0], importId: a[1], fileName: a[2], rows: a[3], cols: a[4] });
    else if (fn === 'dataImportAbort')  r = await callData('abort',  { key: a[0], importId: a[1] });
    else if (fn === 'dataSyncStep')     r = await callData('syncStep', { year: a[0], startRow: a[1], commit: a[2], seen: a[3] });
    else throw new Error('Aksi tidak dikenal: ' + fn);
    if (!r || r.success === false) throw new Error((r && r.message) || 'Permintaan gagal.');
    return r;
  }

  // <TR-START>
  /* ---------------------------------------------------------------------
     OLAH DATA SEBELUM IMPORT — file asli (CSV / Excel) diolah di browser menjadi
     kolom hasil di bawah, baru dikirim ke Google Sheet. Tiap sumber punya spesifikasi
     kolom sendiri (TR_SPECS). Nama kolom di file dicocokkan tanpa peduli huruf
     besar/kecil, spasi ganda/di awal/di akhir, dan "_".

     Jenis kolom:
       src:['Nama Kolom', alias...]  Data langsung (alias pertama yang ada di file dipakai).
                                     Bila kolomnya TIDAK ADA di file, hasilnya "-".
       map:'district'|'sub'|'branch'|'cluster'|'wok'
                                     Dari sheet MAPPING (di spreadsheet yang sama dengan tujuan import) berdasarkan STO
       pick:[[kolom], [kolom], ...]  Bertingkat: ambil kolom pertama yang nilainya bukan "-"
                                     (dan tidak kosong). Bila semuanya "-", dipakai nilai
                                     kolom TERAKHIR. Kolom yang tidak ada di file dilewati
                                     (semua tidak ada -> "-"). blank = hasil "" bila semuanya kosong.
       constant:'teks'               Teks tetap
       stamp:true                    Waktu import (diisi saat tombol import dijalankan)
       kind:'odp'                    LOP IHLD: ODP Real; bila "-" pakai ODP Plan; kosong -> 0
       dashZero:true                 Nilai "-" diganti 0
       emptyZero:true                Nilai kosong (atau kolomnya tidak ada) diganti 0
       coord:true                    Koordinat: format teks Decimal Degrees (DD), mis. '-7.250445
     --------------------------------------------------------------------- */
  var TR_MAPIDX = { district: 1, sub: 2, branch: 3, cluster: 4, wok: 5 };   // urutan di respons server

  function trHead() {
    return [
      { out: 'Dibuat',       src: ['Dibuat'] },
      { out: 'District',     map: 'district' },
      { out: 'Sub District', map: 'sub' },
      { out: 'Branch',       map: 'branch' },
      { out: 'Cluster',      map: 'cluster' },
      { out: 'WOK',          map: 'wok' },
      { out: 'STO',          src: ['STO'], isSto: true }
    ];
  }
  // Kolom bersama Retail / Datin / OLO / UNTSEL (di antara kolom khusus tiap sumber)
  function trMid(statusCol) {
    return [
      { out: 'Latitude',  src: ['Latitude'],  coord: true },
      { out: 'Longitude', src: ['Longitude'], coord: true },
      { out: 'Segment',   src: ['Segment'] },
      { out: 'Source App', src: ['Source App'] },
      { out: 'Status Order', pick: [[statusCol], ['Validasi Planning']] },
      { out: 'iHLD LoP ID',  src: ['iHLD LoP ID'] },
      { out: 'Nama Proyek',  src: ['Nama Proyek'] },
      { out: 'Tipe Desain',  src: ['Tipe Desain', 'Tipe Design'] },
      { out: 'Total ODP',    src: ['ODP Total'],  emptyZero: true },      // kosong -> 0
      { out: 'Total Port',   src: ['Total Port'], emptyZero: true },      // kosong -> 0
      { out: 'Total BOQ',    src: ['Total BOQ'],   emptyZero: true },      // kosong / 0 -> 0
      { out: 'Capex per Port', src: ['Capex per Port'], dashZero: true }  // "-" -> 0
    ];
  }
  function trTail() {
    return [
      { out: 'Batch Program',   src: ['Batch Program'] },
      { out: 'ODP Go Live',     src: ['ODP Go Live'] },
      { out: 'Status Proyek',   src: ['Status Proyek'] }
    ];
  }
  function trEnd() {
    return [
      { out: 'Diperbarui Pada', src: ['Diperbarui Pada'] },
      { out: 'Export Pada',     stamp: true },
      { out: 'Tahun',           src: ['Tahun'] }
    ];
  }

  var TR_SPECS = {
    // EBIS Retail & UNTSEL (kolomnya sama)
    RETAIL: [].concat(
      trHead(),
      [{ out: 'Order ID', pick: [['Star Click ID'], ['Track ID'], ['Ticket ID']] }],
      trMid('Status Order'),
      [{ out: 'Nama CFU',      src: ['Nama CFU'] },
       { out: 'Jenis Program', src: ['Jenis Program'] }],
      trTail(),
      // Real Go Live diutamakan; bila kosong/"-" dipakai Tanggal Go Live Nimon
      [{ out: 'Tanggal Go Live', pick: [['Real Go Live'], ['Tanggal Go Live Nimon']], blank: true }],
      trEnd()
    ),
    DATIN: [].concat(
      trHead(),
      [{ out: 'Order ID', src: ['Service Account ID'] }],
      trMid('Status'),
      [{ out: 'Nama CFU',      src: ['CFU'] },
       { out: 'Jenis Program', src: ['Jenis Program'] }],
      trTail(),
      [{ out: 'Tanggal Go Live', src: ['Real Go Live'] }],
      trEnd()
    ),
    OLO: [].concat(
      trHead(),
      [{ out: 'Order ID', src: ['Nomor Order'] }],
      trMid('Status'),
      [{ out: 'Nama CFU',      src: ['Nama CFU'] },
       { out: 'Jenis Program', constant: 'OLO' }],
      trTail(),
      [{ out: 'Tanggal Go Live', src: ['Tanggal Go Live'] }],
      trEnd()
    ),
    // LOP IHLD: 23 kolom terpilih dari file asli (±58 kolom)
    LOP: [
      { out: 'Dibuat',            src: ['Dibuat'] },
      { out: 'District',          map: 'district' },
      { out: 'Sub District',      map: 'sub' },
      { out: 'Telkomsel Branch',  src: ['Telkomsel Branch'] },
      { out: 'Telkomsel Cluster', src: ['Telkomsel Cluster'] },
      { out: 'WOK',               src: ['WOK'] },
      { out: 'STO',               src: ['STO'], isSto: true },
      { out: 'Status Order',      src: ['Status Order'] },
      { out: 'iHLD LoP ID',       src: ['iHLD LoP ID'] },
      { out: 'Nama Proyek',       src: ['Nama Proyek'] },
      { out: 'Tipe Desain',       src: ['Tipe Desain', 'Tipe Design'] },
      { out: 'Total ODP',         kind: 'odp' },
      { out: 'Total Port',        src: ['Total Port'] },
      { out: 'Total BOQ',         src: ['Total BOQ'] },
      { out: 'Capex per Port',    src: ['Capex per Port'], dashZero: true },
      { out: 'Nama CFU',          src: ['Nama CFU'] },
      { out: 'Kategori',          src: ['Kategori'] },
      { out: 'Jenis Program',     src: ['Jenis Program'] },
      { out: 'Batch Program',     src: ['Batch Program'] },
      { out: 'ODP Go Live',       src: ['ODP Go Live'] },
      { out: 'Status Proyek',     src: ['Status Proyek'] },
      { out: 'Diperbarui Pada',   src: ['Diperbarui Pada'] },
      { out: 'Export Pada',       src: ['Export Pada'] }
    ]
  };
  var TR_CHUNK_ROWS = 5000;

  function lopNorm(h) { return String(h == null ? '' : h).replace(/[\u00a0\u200b\ufeff]/g, ' ').replace(/[_\s]+/g, ' ').trim().toUpperCase(); }
  function stoKey(v) { return String(v == null ? '' : v).replace(/[\u00a0\u200b\ufeff]/g, ' ').trim().toUpperCase().replace(/\s+/g, ' '); }
  function lopNum(v) {
    if (typeof v === 'number') return v;
    var s = String(v == null ? '' : v).replace(/\s/g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : v;
  }
  // Koordinat -> teks Decimal Degrees (DD): titik desimal, tanpa simbol derajat/huruf mata angin,
  // mis. -7.250445 dan 112.752090. Disimpan sebagai TEKS (diawali ' agar Google Sheets tidak mengubahnya
  // jadi angka/tanggal sesuai locale). Format lain (koma desimal, derajat-menit-detik, huruf N/S/E/W) dikonversi.
  function trCoord(v) {
    if (v === '' || v == null) return '';
    var s0 = String(v).replace(/[\u00a0\u200b\ufeff]/g, ' ').replace(/[\u2212\u2013\u2014]/g, '-').trim();
    if (s0 === '' || s0 === '-') return s0;
    var num = function (x) { return Number(String(x).replace(',', '.')); };
    var out = null, neg, m;
    m = s0.match(/^([NSEWnsew])?\s*([+-]?)\s*(\d+(?:[.,]\d+)?)\s*[°º]?\s*([NSEWnsew])?$/);   // sudah desimal (huruf arah di depan/belakang boleh)
    if (m) { neg = m[2] === '-' || /[SsWw]/.test((m[1] || '') + (m[4] || '')); out = (neg ? '-' : '') + m[3].replace(',', '.'); }
    else {
      m = s0.match(/^([+-]?)\s*(\d+(?:[.,]\d+)?)\s*[°º]\s*(\d+(?:[.,]\d+)?)\s*['′’]\s*(?:(\d+(?:[.,]\d+)?)\s*(?:["″”]|''|′′)?)?\s*([NSEWnsew])?$/);   // derajat-menit-detik
      if (m) {
        neg = m[1] === '-' || /[SsWw]/.test(m[5] || '');
        var dd = num(m[2]) + num(m[3]) / 60 + (m[4] ? num(m[4]) : 0) / 3600;
        out = (neg ? '-' : '') + dd.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
      }
    }
    return "'" + (out !== null ? out : s0);                      // tak dikenali: tetap teks apa adanya
  }
  // Nilai "tanda strip" untuk kolom dashZero: "-", "--", strip bentuk lain (– — − ‐), atau format
  // akuntansi Rupiah seperti "Rp -" / "Rp. -", dengan spasi di sekitarnya.
  function trDash(v) {
    return typeof v === 'string' && /^(?:rp\.?)?\s*[-\u2010-\u2015\u2212]+\s*$/i.test(v.replace(/[\u00a0\u200b\ufeff]/g, ' ').trim());
  }
  function trMissing(v) { var t = String(v == null ? '' : v).trim(); return t === '' || t === '-'; }
  function trStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
  }

  // Cocokkan header file dengan spesifikasi. Kolom yang tidak ada TIDAK membuat error:
  // data langsung -> "-" (i = -1). Hasil: { cols, missing, total, found, sto, stampCol }.
  // total/found = jumlah kolom sumber yang dibutuhkan / yang ditemukan (untuk pengaman salah file).
  function trResolve(spec, headRow) {
    var pos = {};
    headRow.forEach(function (h, i) { var k = lopNorm(h); if (k && !Object.prototype.hasOwnProperty.call(pos, k)) pos[k] = i; });
    function find(names) {
      for (var i = 0; i < names.length; i++) { var k = lopNorm(names[i]); if (Object.prototype.hasOwnProperty.call(pos, k)) return pos[k]; }
      return -1;
    }
    var missing = [], cols = [], sto = -1, stampCol = -1, total = 0, found = 0;
    function check(names, idx) { total++; if (idx >= 0) found++; else if (missing.indexOf(names[0]) < 0) missing.push(names[0]); return idx; }
    spec.forEach(function (c, n) {
      if (c.map)              { cols.push({ t: 'map', k: TR_MAPIDX[c.map] }); return; }
      if (c.stamp)            { cols.push({ t: 'stamp' }); stampCol = n; return; }
      if (c.constant !== undefined) { cols.push({ t: 'const', v: c.constant }); return; }
      if (c.kind === 'odp') {
        cols.push({ t: 'odp', real: check(['ODP Real'], find(['ODP Real'])), plan: check(['ODP Plan'], find(['ODP Plan'])) }); return;
      }
      if (c.pick) {
        var idxs = [];
        c.pick.forEach(function (g) { var i = check(g, find(g)); if (i >= 0) idxs.push(i); });
        cols.push({ t: 'pick', idxs: idxs, blank: !!c.blank }); return;
      }
      var i2 = check(c.src, find(c.src));
      if (c.isSto) sto = i2;
      cols.push({ t: 'src', i: i2, dashZero: !!c.dashZero, emptyZero: !!c.emptyZero, coord: !!c.coord });
    });
    return { cols: cols, missing: missing, total: total, found: found, sto: sto, stampCol: stampCol };
  }

  // Satu baris sumber -> satu baris hasil. map = { STO: [sto, district, sub, branch, cluster, wok] }.
  function trRow(row, res, map, stat) {
    var out = new Array(res.cols.length), nonEmpty = false, sto = stoKey(row[res.sto]), m = sto ? map[sto] : null;
    for (var c = 0; c < res.cols.length; c++) {
      var p = res.cols[c], v;
      if (p.t === 'map')   { out[c] = m ? (m[p.k] || '') : ''; continue; }
      if (p.t === 'stamp') { out[c] = ''; continue; }                    // diisi saat import
      if (p.t === 'const') { out[c] = p.v; continue; }
      if (p.t === 'odp') {
        var r = p.real >= 0 ? row[p.real] : '-', rs = (r == null ? '' : String(r)).trim();   // kolom tidak ada = "-"
        v = lopNum(dtCell(rs === '-' ? (p.plan >= 0 ? row[p.plan] : '-') : r));            // ODP Real "-" -> ODP Plan
        if (v === '' || (typeof v === 'string' && v.trim() === '-')) v = 0;   // kosong / "-" -> 0
        out[c] = v; if (v !== 0) nonEmpty = true; continue;
      }
      if (p.t === 'pick') {
        v = '-';                                                         // tidak ada kolom sama sekali = "-"
        for (var j = 0; j < p.idxs.length; j++) {
          var cand = dtCell(row[p.idxs[j]]);
          v = cand;                                                      // bila semua "-", nilai kolom terakhir yang dipakai
          if (!trMissing(cand)) break;
        }
        if (p.blank && trMissing(v)) v = '';
        out[c] = v; if (v !== '') nonEmpty = true; continue;
      }
      if (p.i < 0) v = p.emptyZero ? 0 : '-';                             // data langsung: kolom tidak ada di file -> "-" (kolom angka: 0)
      else { v = dtCell(row[p.i]); if (v !== '') nonEmpty = true; }
      if (p.emptyZero && typeof v === 'string' && /^(?:0+(?:[.,]0+)?)?$/.test(v.trim())) v = 0;   // kosong / 0 / 0,00 -> 0 (angka)
      if (p.dashZero && trDash(v)) v = 0;                                   // "-" (dan variasinya) -> 0
      if (p.coord) v = trCoord(v);
      out[c] = v;
    }
    if (!nonEmpty) return null;                                           // baris kosong
    if (!sto) stat.noSto++;
    else if (!m) { stat.miss++; if (stat.sample.length < 5 && stat.sample.indexOf(sto) < 0) stat.sample.push(sto); }
    return out;
  }

  async function parseTransformFile(file, s, onProgress) {
    var spec = TR_SPECS[s.spec];
    if (!spec) throw new Error('Spesifikasi kolom untuk ' + s.label + ' tidak ditemukan.');
    await loadXlsx();
    var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };

    if (onProgress) onProgress('Mengambil tabel MAPPING…');
    var mr = await callData('mapping', { key: srvKey(s) });
    if (!mr || mr.success === false) throw new Error((mr && mr.message) || 'Gagal mengambil sheet MAPPING.');
    var map = {};
    (mr.map || []).forEach(function (x) { map[stoKey(x[0])] = x; });

    if (onProgress) onProgress('Membaca file… file besar bisa memakan beberapa puluh detik, jangan tutup halaman ini.');
    await tick();
    var wb;
    if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
      wb = XLSX.read(await file.text(), { type: 'string', raw: true, dense: true });
    } else {
      wb = XLSX.read(await file.arrayBuffer(), {
        type: 'array', dense: true, cellDates: true,
        cellText: false, cellHTML: false, cellFormula: false, cellStyles: false, cellNF: false, sheetStubs: false
      });
    }
    var sheetName = wb.SheetNames[0], sheetCount = wb.SheetNames.length;
    var ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) throw new Error('File tidak berisi data.');
    var rng = XLSX.utils.decode_range(ws['!ref']);
    var lastC = rng.e.c;

    function slice(r0, r1) {
      return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false, range: { s: { r: r0, c: 0 }, e: { r: r1, c: lastC } } });
    }
    var head = slice(rng.s.r, rng.s.r)[0] || [];
    var res = trResolve(spec, head);
    // Pengaman salah file: sheet tujuan DIGANTI seluruhnya, jadi file yang hampir tidak cocok ditolak.
    if (res.total && res.found * 2 < res.total) {
      throw new Error('File sepertinya bukan file ' + s.label + ': hanya ' + res.found + ' dari ' + res.total + ' kolom yang dikenali. Tidak ditemukan: ' + res.missing.join(', ') + '.');
    }

    var total = rng.e.r - rng.s.r, stat = { miss: 0, noSto: 0, sample: [] };
    var matrix = [spec.map(function (c) { return c.out; })];
    for (var r0 = rng.s.r + 1; r0 <= rng.e.r; r0 += TR_CHUNK_ROWS) {
      var part = slice(r0, Math.min(rng.e.r, r0 + TR_CHUNK_ROWS - 1));
      for (var i = 0; i < part.length; i++) { var o = trRow(part[i], res, map, stat); if (o) matrix.push(o); }
      if (onProgress) onProgress('Memproses baris ' + fmtN(Math.min(r0 - rng.s.r + TR_CHUNK_ROWS - 1, total)) + ' / ' + fmtN(total) + '…');
      await tick();
    }
    wb = null; ws = null;                              // lepaskan memori file asli

    if (matrix.length < 2) throw new Error('File kosong atau hanya berisi header. Minimal 1 baris data.');
    var maxC = s.maxCells || D_MAX_CELLS;
    if (matrix.length * spec.length > maxC) throw new Error('File terlalu besar (' + fmtN(matrix.length * spec.length) + ' sel; batas ' + fmtN(maxC) + ').');

    var note = '';
    if (res.missing.length) note += '<br>⚠ Kolom tidak ada di file, diisi “-”: <b>' + esc(res.missing.join(', ')) + '</b>.';
    if (stat.miss) note += '<br>⚠ <b>' + fmtN(stat.miss) + '</b> baris memiliki STO yang tidak ada di sheet MAPPING (District, Sub District, Branch, Cluster, WOK dikosongkan), mis. ' + esc(stat.sample.join(', ')) + '.';
    if (stat.noSto) note += '<br>⚠ <b>' + fmtN(stat.noSto) + '</b> baris tanpa STO (District, Sub District, Branch, Cluster, WOK dikosongkan).';
    return { matrix: matrix, rows: matrix.length, cols: spec.length, sheetName: sheetName, sheetCount: sheetCount, noteHtml: note, stampCol: res.stampCol };
  }
  // <TR-END>

  // Kunci di server = key kartu (UNTSEL punya kartu per tahun: UNTSEL_2023 .. UNTSEL_2027).
  function srvKey(s) { return s.key; }
  function targetName(s) { return (s.tabYear || s.master) ? 'sheet ' + s.sheet : s.sheet; }
  function updateLabels(s) {
    var badge = $('dtSheet_' + s.key), go = $('dtGo_' + s.key);
    if (badge) badge.textContent = s.sheet;
    if (go) go.textContent = 'Import ke ' + targetName(s);
  }
  // Apakah import sumber ini ditulis langsung ke sheet tujuan (tanpa staging)?
  function dtDirect(s, f) { return !!s.lop || !!s.master || (!!f && f.rows * f.cols > D_DIRECT_ABOVE); }
  function srcNote(s) {
    var pre = 'Kolom diolah sebelum dikirim. ';
    var map = 'District, Sub District, Branch, Cluster, dan WOK diisi dari sheet MAPPING (di spreadsheet yang sama) berdasarkan STO. ';
    var big = 'File besar (lebih dari ' + fmtN(D_DIRECT_ABOVE) + ' sel hasil olah) ditulis langsung ke sheet tanpa staging.';
    var t;
    if (s.spec === 'LOP') {
      return '<p class="mg-note">Dari file asli hanya <b>23 kolom</b> yang diambil. District &amp; Sub District diisi dari sheet MAPPING (di spreadsheet yang sama) berdasarkan STO; Total ODP = ODP Real (bila “-” maka ODP Plan, kosong = 0); Capex per Port “-” = 0. Karena datanya besar, hasil <b>ditulis langsung</b> ke sheet tujuan (tanpa staging): bila koneksi putus di tengah jalan, ulangi import.</p>';
    }
    var rules = 'Latitude/Longitude = teks format Decimal Degrees (DD). Total ODP, Total Port & Total BOQ kosong atau 0 = 0. Capex per Port “-” = 0. ';
    if (s.spec === 'RETAIL') t = 'Order ID = Star Click ID, bila “-” pakai Track ID, bila “-” pakai Ticket ID. Status Order, bila “-” pakai Validasi Planning. Tanggal Go Live = Real Go Live, bila kosong pakai Tanggal Go Live Nimon. ';
    else if (s.spec === 'DATIN') t = 'Order ID = Service Account ID. Status Order = Status, bila “-” pakai Validasi Planning. ';
    else t = 'Order ID = Nomor Order. Status Order = Status, bila “-” pakai Validasi Planning. Jenis Program = “OLO”. ';
    return '<p class="mg-note">' + pre + map + t + rules + 'Export Pada = waktu import.' +
      (s.tabYear ? ' Satu file berisi data tahun ' + esc(s.sheet) + '; seluruh isi sheet ' + esc(s.sheet) + ' diganti.' : '') +
      (s.master ? ' Satu file berisi gabungan semua tahun; seluruh isi sheet MASTER (spreadsheet Master) diganti. Selalu <b>ditulis langsung</b> tanpa staging: bila koneksi putus di tengah jalan, ulangi import. Tombol <b>Sinkron</b> hanya <b>menambahkan</b> Order ID yang belum ada di Master dari sheet UNTSEL 2023–2027 (baris yang sudah ada tidak diubah).' : ' ' + big) + '</p>';
  }

  function dtCard(s) {
    return '<div class="mg-card dt-card" data-k="' + s.key + '"><h3>' + esc(s.label) + ' <span class="mg-badge" id="dtSheet_' + s.key + '">' + esc(s.sheet) + '</span>' +
      (D_DOWNLOAD[s.key] ? '<a class="mg-btn sm" id="dtDl_' + s.key + '" href="' + esc(D_DOWNLOAD[s.key]) + '" target="_blank" rel="noopener noreferrer" style="margin-left:auto;display:inline-flex;align-items:center;text-decoration:none" title="Buka halaman unduh data di portal IHLD (tab baru)">Download data</a>' : '') +
      '</h3>' +
      srcNote(s) +
      '<p class="mg-note" id="dtLast_' + s.key + '">Memuat status…</p>' +
      '<label class="dt-drop"><input type="file" id="dtFile_' + s.key + '" accept="' + (s.lop ? '.xlsx,.xls,.csv,text/csv' : '.csv,.xlsx,.xls,text/csv') + '"><span id="dtName_' + s.key + '">Pilih file CSV / Excel</span></label>' +
      '<div id="dtPrev_' + s.key + '"></div>' +
      '<div class="dt-bar" id="dtBarWrap_' + s.key + '" hidden><i id="dtBar_' + s.key + '"></i></div>' +
      '<p class="mg-note" id="dtMsg_' + s.key + '"></p>' +
      (s.master
        ? '<div class="mg-toolbar" style="margin:0"><button class="mg-btn pri" id="dtGo_' + s.key + '" disabled>Import ke ' + esc(targetName(s)) + '</button>' +
          '<button class="mg-btn" id="dtSync_' + s.key + '" title="Tambahkan Order ID baru dari sheet UNTSEL 2023–2027 ke Master (yang sudah ada tidak diubah)">Sinkron dari UNTSEL 2023–2027</button></div>'
        : '<button class="mg-btn pri" id="dtGo_' + s.key + '" disabled>Import ke ' + esc(s.sheet) + '</button>') + '</div>';
  }

  function dtGroupSources(id) { return D_SOURCES.filter(function (s) { return s.group === id; }); }

  function dtShowTab(id) {
    D.tab = id;
    D_GROUPS.forEach(function (g) {
      var all = $('dtAll_' + g.id); if (all) all.hidden = g.id !== id;     // tombol "Import semua" hanya untuk tab aktif
      $('dtPanel_' + g.id).hidden = g.id !== id;
      $('dtTab_' + g.id).classList.toggle('on', g.id === id);
    });
  }

  function buildData() {
    if (D.built) return; D.built = true;
    $('page-mg-data').innerHTML =
      '<div class="mg-root">' +
        '<div class="mg-card"><h3>Import Data</h3>' +
          '<p class="mg-note" style="margin:0 0 12px">Tiap fitur import berdiri sendiri: pilih tab, pilih file (baris 1 = header), lalu import. Saat import, <b>seluruh isi</b> sheet tujuan di Google Sheet <b>dihapus dan diganti</b> dengan data file. Sheet lama baru diganti setelah semua data baru selesai diterima, jadi kalau koneksi putus di tengah jalan data lama tetap aman (kecuali LOP IHLD, yang ditulis langsung karena ukurannya besar).</p>' +
          '<div class="mg-tabs" id="dtTabs" style="margin-bottom:12px">' + D_GROUPS.map(function (g) {
            return '<button type="button" data-g="' + g.id + '" id="dtTab_' + g.id + '"' + (g.id === D.tab ? ' class="on"' : '') + '>' + esc(g.label) + '</button>';
          }).join('') + '</div>' +
          '<div class="mg-toolbar">' + D_GROUPS.filter(function (g) { return dtGroupSources(g.id).length > 1; }).map(function (g) {
            return '<button class="mg-btn pri" id="dtAll_' + g.id + '" disabled' + (g.id === D.tab ? '' : ' hidden') + '>Import semua ' + esc(g.label.replace('Import ', '')) + ' yang sudah dipilih</button>';
          }).join('') + '<button class="mg-btn" id="dtReload">Muat ulang status</button></div></div>' +
        D_GROUPS.map(function (g) {
          var list = D_SOURCES.filter(function (s) { return s.group === g.id; });
          return '<section id="dtPanel_' + g.id + '"' + (g.id === D.tab ? '' : ' hidden') + '>' +
            '<p class="mg-note" style="margin:0 0 12px">' + esc(g.desc) + '</p>' +
            '<div class="dt-grid">' + list.map(dtCard).join('') + '</div></section>';
        }).join('') +
        '<div class="mg-modal" id="dtModal" hidden><div class="mg-dialog mg-root" id="dtDialog" role="dialog" aria-modal="true" aria-labelledby="dtDlgTitle"></div></div>' +
      '</div>';

    $('dtTabs').onclick = function (e) {
      var b = e.target.closest && e.target.closest('button[data-g]'); if (b) dtShowTab(b.dataset.g);
    };
    D_SOURCES.forEach(function (s) {
      $('dtFile_' + s.key).onchange = function () { pickFile(s, this); };
      $('dtGo_' + s.key).onclick = function () { runSingle(s); };
      if (s.master) $('dtSync_' + s.key).onclick = function () { syncMaster(s); };
      updateLabels(s);
    });
    D_GROUPS.forEach(function (g) { var b = $('dtAll_' + g.id); if (b) b.onclick = function () { runAll(g.id); }; });
    $('dtReload').onclick = loadDataStatus;
  }

  async function pickFile(s, input) {
    var f = input.files && input.files[0];
    D.files[s.key] = null; $('dtPrev_' + s.key).innerHTML = ''; $('dtMsg_' + s.key).textContent = '';
    if (!f) { $('dtName_' + s.key).textContent = 'Pilih file CSV / Excel'; refreshButtons(); return; }
    $('dtName_' + s.key).textContent = f.name;
    $('dtMsg_' + s.key).textContent = 'Membaca file…';
    D.parsing = true; refreshButtons();
    try {
      var r;
      r = await parseTransformFile(f, s, function (t) { $('dtMsg_' + s.key).textContent = t; });
      r.name = f.name; D.files[s.key] = r;
      var head = r.matrix[0], body = r.matrix.slice(1, 6), showCols = r.cols;      // tampilkan SEMUA kolom hasil (tabel bisa digulir)
      $('dtPrev_' + s.key).innerHTML =
        '<div class="mg-wrap dt-prev"><table class="mg-table"><thead><tr>' +
          head.slice(0, showCols).map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          body.map(function (row) { return '<tr>' + row.slice(0, showCols).map(function (c) { return '<td>' + esc(String(c).replace(/^'/, '')) + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div>';
      $('dtMsg_' + s.key).innerHTML = '<b>' + fmtN(r.rows - 1) + '</b> baris data · <b>' + fmtN(r.cols) + '</b> kolom' +
        ' (pratinjau 5 baris pertama)' +
        (r.sheetCount > 1 ? ' · hanya sheet pertama “' + esc(r.sheetName) + '” yang dibaca' : '') +
        (r.noteHtml || '');
    } catch (e) {
      input.value = ''; $('dtName_' + s.key).textContent = 'Pilih file CSV / Excel';
      $('dtMsg_' + s.key).textContent = '';
      await dtAlert('err', 'Gagal membaca file', '<p style="margin:0">' + esc(e.message || 'File tidak bisa dibaca.') + '</p>');
    }
    D.parsing = false;
    refreshButtons();
  }

  function refreshButtons() {
    var anyBy = {}, lock = D.busy || D.parsing;
    D_SOURCES.forEach(function (s) {
      var has = !!D.files[s.key]; if (has) anyBy[s.group] = true;
      $('dtGo_' + s.key).disabled = lock || !has;
      $('dtFile_' + s.key).disabled = lock;
      var sy = $('dtSync_' + s.key); if (sy) sy.disabled = lock;
    });
    D_GROUPS.forEach(function (g) { var b = $('dtAll_' + g.id); if (b) b.disabled = lock || !anyBy[g.id]; });
    $('dtReload').disabled = lock;
  }

  function setBar(key, pct, text) {
    $('dtBarWrap_' + key).hidden = false; $('dtBar_' + key).style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (text != null) $('dtMsg_' + key).textContent = text;
  }

  async function withRetry(fn, tries) {
    for (var i = 0; ; i++) {
      try { return await fn(); }
      catch (e) { if (i >= tries) throw e; await new Promise(function (r) { setTimeout(r, 1500 * (i + 1)); }); }
    }
  }

  // Satu sumber: begin -> chunk... -> finish. Lempar Error bila gagal.
  async function importOne(s) {
    var f = D.files[s.key], id = null, key = srvKey(s);      // key = kunci di server; s.key = id elemen di halaman
    if (f.stampCol >= 0) {                                    // kolom "Export Pada" = waktu import
      var stamp = trStamp();
      for (var ri = 1; ri < f.matrix.length; ri++) f.matrix[ri][f.stampCol] = stamp;
    }
    try {
      setBar(s.key, 2, dtDirect(s, f) ? 'Menyiapkan sheet tujuan…' : 'Menyiapkan sheet staging…');
      var b = await withRetry(function () { return gas('dataImportBegin', [key, f.rows, f.cols]); }, 1);
      if (!b || !b.success) throw new Error((b && b.message) || 'Gagal memulai import.');
      id = b.importId;

      var per = Math.max(100, Math.floor(D_CHUNK_CELLS / f.cols)), sent = 0;
      for (var start = 0; start < f.rows; start += per) {
        var part = f.matrix.slice(start, start + per);
        var r = await withRetry(function () { return gas('dataImportChunk', [key, id, start + 1, part]); }, 2);
        if (!r || !r.success) throw new Error((r && r.message) || 'Gagal mengirim data.');
        sent += part.length;
        setBar(s.key, 5 + 85 * sent / f.rows, 'Mengirim ' + fmtN(sent) + ' / ' + fmtN(f.rows) + ' baris…');
      }

      setBar(s.key, 94, dtDirect(s, f) ? 'Memeriksa hasil…' : 'Mengganti isi sheet…');
      var fin = await gas('dataImportFinish', [key, id, f.name, f.rows, f.cols]);
      if (!fin || !fin.success) throw new Error((fin && fin.message) || 'Gagal menyelesaikan import.');
      setBar(s.key, 100, '✓ ' + (fin.message || 'Import selesai.'));
      return fin;
    } catch (e) {
      if (id) { try { await gas('dataImportAbort', [key, id]); } catch (x) {} }
      setBar(s.key, 0, '✗ ' + (e.message || 'Import gagal.'));
      $('dtBarWrap_' + s.key).hidden = true;
      throw e;
    }
  }

  // ---- Modal (pengganti confirm()/alert() bawaan browser) ----
  // o = { tone: 'ok'|'err'|'warn'|'info', title, html, ok: 'label', cancel: 'label' (opsional) }
  // Mengembalikan Promise<boolean>: true = tombol utama, false = Batal / Esc / klik latar.
  function dtDialog(o) {
    return new Promise(function (resolve) {
      var m = $('dtModal'), d = $('dtDialog');
      var tone = o.tone || 'info';
      var color = { ok: '#12b76a', err: '#f04438', warn: '#f79009', info: '#2e90fa' }[tone];
      var icon = { ok: '✓', err: '✕', warn: '!', info: 'i' }[tone];
      d.innerHTML =
        '<div style="display:flex;gap:12px;align-items:flex-start">' +
          '<div aria-hidden="true" style="flex:none;width:36px;height:36px;border-radius:50%;background:' + color + '22;color:' + color + ';display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px">' + icon + '</div>' +
          '<div style="min-width:0;flex:1"><h2 id="dtDlgTitle">' + esc(o.title) + '</h2>' +
          '<div style="margin-top:8px;font-size:14px;line-height:1.5;overflow-wrap:anywhere">' + o.html + '</div></div></div>' +
        '<div class="mg-actions" style="justify-content:flex-end;margin-top:18px">' +
          (o.cancel ? '<button type="button" class="mg-btn" id="dtDlgNo">' + esc(o.cancel) + '</button>' : '') +
          '<button type="button" class="mg-btn pri" id="dtDlgOk">' + esc(o.ok || 'OK') + '</button></div>';
      var prev = document.activeElement;
      function close(v) {
        document.removeEventListener('keydown', onKey, true);
        m.onclick = null; m.hidden = true;
        if (prev && prev.focus) { try { prev.focus(); } catch (e) {} }
        resolve(v);
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
        else if (e.key === 'Tab') {                              // fokus tetap di dalam modal
          var bt = d.querySelectorAll('button'), first = bt[0], last = bt[bt.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
      $('dtDlgOk').onclick = function () { close(true); };
      if (o.cancel) $('dtDlgNo').onclick = function () { close(false); };
      m.onclick = function (e) { if (e.target === m) close(false); };
      document.addEventListener('keydown', onKey, true);
      m.hidden = false;
      $('dtDlgOk').focus();
    });
  }
  function dtList(items) {
    return '<ul style="margin:8px 0 0;padding-left:18px">' + items.map(function (t) { return '<li style="margin:4px 0">' + t + '</li>'; }).join('') + '</ul>';
  }
  function dtAlert(tone, title, html) { return dtDialog({ tone: tone, title: title, html: html, ok: 'OK' }); }

  function confirmDialog(list) {
    var direct = list.filter(function (s) { return dtDirect(s, D.files[s.key]); });
    return {
      tone: 'warn', title: 'Ganti isi sheet?', ok: 'Ya, import', cancel: 'Batal',
      html: '<p style="margin:0">Seluruh isi sheet berikut akan <b>dihapus dan diganti</b> data baru:</p>' +
        dtList(list.map(function (s) {
          var f = D.files[s.key];
          return '<b>' + esc(((s.tabYear || s.master) ? s.label + ', ' : '') + targetName(s)) + '</b> ← ' + esc(f.name) + ' (' + fmtN(f.rows - 1) + ' baris)';
        })) +
        (direct.length ? '<p style="margin:12px 0 0;color:var(--mg-mut)">Catatan: ' + esc(direct.map(function (s) { return s.label; }).join(', ')) + ' ditulis langsung ke sheet tujuan (data besar, tanpa staging). Bila gagal di tengah jalan, sheet bisa terisi sebagian dan import perlu diulang.</p>' : '')
    };
  }

  async function runList(list) {
    if (D.busy || !list.length) return;
    if (!(await dtDialog(confirmDialog(list)))) return;
    D.busy = true; refreshButtons();
    var done = [], failed = [], directFailed = false;
    for (var i = 0; i < list.length; i++) {
      try {
        var fin = await importOne(list[i]);
        done.push(esc(fin.message || (list[i].label + ' berhasil diimpor.')));
        D.files[list[i].key] = null; $('dtFile_' + list[i].key).value = '';
        $('dtName_' + list[i].key).textContent = 'Pilih file CSV / Excel'; $('dtPrev_' + list[i].key).innerHTML = '';
      } catch (e) {
        if (dtDirect(list[i], D.files[list[i].key])) directFailed = true;
        failed.push('<b>' + esc(list[i].label) + '</b>: ' + esc(e.message || 'gagal'));
      }
    }
    D.busy = false; refreshButtons();
    loadDataStatus();
    if (failed.length) {
      await dtAlert('err', 'Import gagal',
        (done.length ? '<p style="margin:0">' + done.length + ' sumber berhasil:</p>' + dtList(done) : '') +
        '<p style="margin:' + (done.length ? '12px' : '0') + ' 0 0">Gagal:</p>' + dtList(failed) +
        '<p style="margin:12px 0 0;color:var(--mg-mut)">' + (directFailed
          ? 'Sheet yang ditulis langsung (data besar) mungkin terisi sebagian: ulangi import. Sheet lain yang gagal tidak diubah.'
          : 'Sheet yang gagal tidak diubah.') + '</p>');
    } else {
      await dtAlert('ok', 'Import selesai', dtList(done));
    }
  }
  // ---- Sinkron Master: tambahkan Order ID baru dari sheet UNTSEL 2027..2023 ke ALL UNTSEL (Master) ----
  // Diproses per potongan baris di server (dipanggil berulang). Tahun terbaru lebih dulu: bila satu Order ID
  // ada di beberapa tahun dan belum ada di Master, baris dari tahun terbaru yang dipakai. Hanya menambah;
  // baris Master yang sudah ada tidak diubah. Aman diulang (langkah yang sudah ditulis dilewati).
  var SYNC_YEARS = ['2027', '2026', '2025', '2024', '2023'];
  var SYNC_SEEN_CAP = 150000;          // batas daftar Order ID baru yang dibawa bolak-balik pada pratinjau

  async function syncRun(s, commit) {
    var seen = [], approx = false, perYear = {}, tot = { scanned: 0, blank: 0, skipped: 0, existing: 0, added: 0 };
    for (var yi = 0; yi < SYNC_YEARS.length; yi++) {
      var y = SYNC_YEARS[yi], next = 1, t = perYear[y] = { scanned: 0, blank: 0, skipped: 0, existing: 0, added: 0 };
      while (next) {
        var cy = y, cn = next, cs = commit || approx ? [] : seen;
        var r = await withRetry(function () { return gas('dataSyncStep', [cy, cn, commit, cs]); }, 2);
        ['scanned', 'blank', 'skipped', 'existing', 'added'].forEach(function (k) { t[k] += r[k] || 0; tot[k] += r[k] || 0; });
        if (!commit && r.newIds && r.newIds.length) {
          if (!approx) { seen = seen.concat(r.newIds); if (seen.length > SYNC_SEEN_CAP) { approx = true; seen = []; } }
        }
        next = r.nextRow;
        var frac = next ? Math.min(1, (next - 1) / Math.max(1, r.sheetRows || 1)) : 1;
        setBar(s.key, 3 + 94 * (yi + frac) / SYNC_YEARS.length,
          (commit ? 'Menambahkan' : 'Memeriksa') + ' UNTSEL ' + y + '… ' + fmtN(next ? next - 1 : (r.sheetRows || 0)) + ' / ' + fmtN(r.sheetRows || 0) + ' baris');
      }
    }
    return { perYear: perYear, tot: tot, approx: approx };
  }

  function syncTable(res, addedLabel) {
    var head = '<th>Tahun</th><th class="num">Dibaca</th><th class="num">Sudah ada</th><th class="num">Dilewati*</th><th class="num">' + addedLabel + '</th>';
    var rows = SYNC_YEARS.map(function (y) {
      var t = res.perYear[y];
      return '<tr><td>' + y + '</td><td class="num">' + fmtN(t.scanned) + '</td><td class="num">' + fmtN(t.existing) + '</td><td class="num">' + fmtN(t.skipped) + '</td><td class="num"><b>' + fmtN(t.added) + '</b></td></tr>';
    }).join('');
    var T = res.tot;
    rows += '<tr><td><b>Total</b></td><td class="num"><b>' + fmtN(T.scanned) + '</b></td><td class="num"><b>' + fmtN(T.existing) + '</b></td><td class="num"><b>' + fmtN(T.skipped) + '</b></td><td class="num"><b>' + fmtN(T.added) + '</b></td></tr>';
    return '<div class="mg-wrap" style="margin-top:10px"><table class="mg-table"><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p style="margin:8px 0 0;font-size:12.5px;color:var(--mg-mut)">* Dilewati = Order ID kosong atau “-”.</p>';
  }

  async function syncMaster(s) {
    if (D.busy || D.parsing) return;
    D.busy = true; refreshButtons();
    var phase = 'pratinjau';
    try {
      setBar(s.key, 2, 'Memeriksa UNTSEL 2023–2027 terhadap Master…');
      var pre = await syncRun(s, false);
      $('dtBarWrap_' + s.key).hidden = true; $('dtMsg_' + s.key).textContent = '';
      var approxNote = pre.approx ? '<p style="margin:8px 0 0;font-size:12.5px;color:var(--mg-mut)">Angka “Akan ditambah” bisa sedikit lebih tinggi dari hasil akhir bila Order ID yang sama ada di beberapa tahun.</p>' : '';
      if (!pre.tot.added) {
        await dtAlert('info', 'Master sudah lengkap', '<p style="margin:0">Semua Order ID di sheet UNTSEL 2023–2027 sudah ada di Master. Tidak ada yang perlu ditambahkan.</p>' + syncTable(pre, 'Akan ditambah'));
        return;
      }
      var go = await dtDialog({
        tone: 'warn', title: 'Tambahkan data baru ke Master?', ok: 'Ya, tambahkan ' + fmtN(pre.tot.added) + ' order', cancel: 'Batal',
        html: '<p style="margin:0"><b>' + fmtN(pre.tot.added) + '</b> Order ID belum ada di Master dan akan <b>ditambahkan</b> di baris paling bawah. Baris Master yang sudah ada tidak diubah.</p>' + syncTable(pre, 'Akan ditambah') + approxNote
      });
      if (!go) return;
      phase = 'penambahan';
      setBar(s.key, 2, 'Menambahkan ke Master…');
      var res = await syncRun(s, true);
      setBar(s.key, 100, '✓ ' + fmtN(res.tot.added) + ' order ditambahkan ke Master.');
      await dtAlert('ok', 'Sinkronisasi selesai', '<p style="margin:0"><b>' + fmtN(res.tot.added) + '</b> order baru ditambahkan ke sheet MASTER.</p>' + syncTable(res, 'Ditambah'));
      loadDataStatus();
    } catch (e) {
      $('dtBarWrap_' + s.key).hidden = true; $('dtMsg_' + s.key).textContent = '';
      await dtAlert('err', 'Sinkronisasi gagal', '<p style="margin:0">' + esc(e.message || 'Terjadi kesalahan.') + '</p>' +
        (phase === 'penambahan' ? '<p style="margin:10px 0 0;color:var(--mg-mut)">Sebagian order mungkin sudah ditambahkan. Aman mengulang: Order ID yang sudah masuk tidak akan ditambahkan lagi.</p>' : ''));
      if (phase === 'penambahan') loadDataStatus();
    } finally {
      D.busy = false; refreshButtons();
    }
  }

  function runSingle(s) { if (D.files[s.key]) runList([s]); }
  function runAll(group) { runList(D_SOURCES.filter(function (s) { return s.group === group && D.files[s.key]; })); }

  function renderStatus(s) {
    var el = $('dtLast_' + s.key); if (!el || !D.status) return;
    var x = D.status.sources[srvKey(s)];
    if (!x) { el.textContent = 'Status tidak tersedia.'; return; }
    if (!x.exists) { el.innerHTML = '<span class="mg-badge err">Sheet tidak ditemukan</span>' + (x.error ? '<br>' + esc(x.error) : ''); return; }
    if (!s.tabYear && x.sheetName) { s.sheet = x.sheetName; updateLabels(s); }
    el.innerHTML = 'Sheet saat ini: <b>' + fmtN(x.rowsNow) + '</b> baris data · ' + fmtN(x.colsNow) + ' kolom<br>' +
      (x.last ? 'Import terakhir: ' + fmtDT(x.last.at) + ' oleh ' + esc(x.last.by) + ' · ' + esc(x.last.file || '-') + ' (' + fmtN(x.last.rows) + ' baris)' : 'Belum pernah diimpor lewat DIGIMON.');
  }

  async function loadDataStatus() {
    D_SOURCES.forEach(function (s) { var el = $('dtLast_' + s.key); if (el && !D.busy) el.textContent = 'Memuat status…'; });
    try {
      var r = await gas('getDataImportStatus', []);
      if (!r || !r.success) throw new Error((r && r.message) || 'Gagal memuat status.');
      D.status = r;
      D_SOURCES.forEach(renderStatus);
    } catch (e) {
      D_SOURCES.forEach(function (s) { var el = $('dtLast_' + s.key); if (el) el.textContent = e.message || 'Gagal memuat status.'; });
    }
  }

  /* =====================================================================
     TELEMETRI: latensi & error panggilan GAS (semua pengguna), dikirim berkala ke fungsi "auth"
     ===================================================================== */
  var queue = [];
  function rec(fn, ms, ok, code) {
    queue.push({ f: String(fn).slice(0, 60), ms: Math.round(ms), ok: !!ok, c: code || '' });
    if (queue.length > 200) queue.splice(0, queue.length - 200);
  }
  function flush(final) {
    if (!queue.length || typeof AUTH_URL === 'undefined' || !SESSION_TOKEN || jwtExpMs_(SESSION_TOKEN) < Date.now()) return;
    var entries = queue.splice(0, 50);
    try {
      fetch(AUTH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: !!final,
        body: JSON.stringify({ action: 'telemetry', accessToken: SESSION_TOKEN, entries: entries }) }).catch(function () {});
    } catch (e) { /* telemetri tidak boleh mengganggu aplikasi */ }
  }
  setInterval(function () { if (!document.hidden) flush(false); }, 30000);
  document.addEventListener('visibilitychange', function () { if (document.hidden) flush(true); });
  window.addEventListener('pagehide', function () { flush(true); });

  window.DGM_TM = { rec: rec, flush: flush };
  window.MG = {
    syncMenu: syncMenu,
    enterUser: function () { buildUser(); loadUsers(); },
    enterTraffic: function () { buildTraffic(); loadSummary(); },
    enterData: function () { buildData(); loadDataStatus(); }
  };
  syncMenu();
})();
