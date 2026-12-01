// ===== CenterStudy: клиенттік бөлік =====
const API = location.protocol === "file:" ? "http://localhost:3000/api" : "/api";
const PER_PAGE = 10;
const STATUSES = [["Қатысты", "att_present"], ["Қатыспады", "att_absent"], ["Себепті", "att_excused"]];
const statusName = v => t((STATUSES.find(s => s[0] === v) || [, v])[1]);

let token = (() => { try { return localStorage.getItem("cs_token") || ""; } catch (e) { return ""; } })();
let user = null;
let groups = [], students = [], moveHistory = [], users = [], stats = null, teachers = [];
let tab = "students";
let authMode = "login";

const $ = id => document.getElementById(id);
const appEl = $("app"), authEl = $("auth"), view = $("view"), statsEl = $("stats"), tabsEl = $("tabs");

function pad(n) { return String(n).padStart(2, "0"); }
function isoDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function today() { return isoDate(new Date()); }
function addDays(iso, n) { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoDate(d); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function fmtDate(s) { const p = String(s).slice(0, 10).split("-"); return p.length === 3 ? p[2] + "." + p[1] + "." + p[0] : s; }
function initials(n) { return String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase(); }
const isAdmin = () => user && user.role === "admin";
const isTeacher = () => user && user.role === "teacher";
const canManage = () => user && (user.role === "admin" || user.role === "manager");
const canJournal = () => user && (user.role === "admin" || user.role === "teacher");
function count(id) { return students.filter(s => s.group === id).length; }

// ---------- Белгішелер ----------
const ICONS = {
  students: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  groups: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  journal: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M8 7h8M8 11h6"/>',
  analytics: '<path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  move: '<path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users: '<path d="M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  debt: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
  seat: '<path d="M5 12V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5M3 12h18v4H3zM6 16v4M18 16v4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  check: '<path d="M20 6L9 17l-5-5"/>'
};
function icon(name, size) {
  return '<svg class="i" width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
}

// ---------- Серверге сұраныстар ----------
async function api(path, opts) {
  opts = opts || {};
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  let res;
  try {
    res = await fetch(API + path, { method: opts.method || "GET", headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  } catch (e) {
    return { ok: false, status: 0, data: { error: "network" } };
  }
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (res.status === 401 && !path.startsWith("/auth/login") && user) { toast(t("err_auth_required"), "err"); logoutLocal(); }
  return { ok: res.ok, status: res.status, data };
}
const errText = d => t("err_" + ((d && d.error) || "server"), d && d.params);

// ---------- Хабарламалар және модальды терезе ----------
function toast(text, kind) {
  const el = document.createElement("div");
  el.className = "toast " + (kind || "ok");
  el.textContent = text;
  $("toasts").appendChild(el);
  setTimeout(() => el.classList.add("hide"), 3200);
  setTimeout(() => el.remove(), 3700);
}
let modalOnClose = null;
function openModal(title, html, opts) {
  opts = opts || {};
  $("modal-title").textContent = title;
  $("modal-body").innerHTML = html;
  $("modal").querySelector(".modal-box").className = "modal-box" + (opts.wide ? " wide" : "");
  $("modal").hidden = false;
  document.body.classList.add("no-scroll");
  modalOnClose = opts.onClose || null;
  setTimeout(() => { const f = $("modal-body").querySelector("input,select"); if (f) f.focus(); }, 40);
}
function closeModal() {
  if ($("modal").hidden) return;
  $("modal").hidden = true;
  document.body.classList.remove("no-scroll");
  const cb = modalOnClose; modalOnClose = null;
  if (cb) cb();
}
$("modal-x").addEventListener("click", closeModal);
$("modal").addEventListener("mousedown", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
function confirmBox(text) {
  return new Promise(resolve => {
    let done = false;
    openModal(t("confirm"), '<p class="confirm-text">' + esc(text) + '</p><div class="row end"><button class="btn ghost" id="cf_no" type="button">' + t("no") + '</button><button class="btn danger" id="cf_yes" type="button">' + t("yes") + '</button></div>',
      { onClose: () => { if (!done) resolve(false); } });
    $("cf_yes").onclick = () => { done = true; closeModal(); resolve(true); };
    $("cf_no").onclick = () => { done = true; closeModal(); resolve(false); };
  });
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-lang]");
  if (!b) return;
  setLang(b.dataset.lang);
  if (user) renderApp(); else renderAuth();
});

// =====================================================================
//                         КІРУ ЖӘНЕ ТІРКЕЛУ
// =====================================================================
async function renderAuth() {
  document.title = "CenterStudy — " + t(authMode === "login" ? "login" : "register");
  appEl.hidden = true;
  authEl.hidden = false;
  const reg = authMode === "register";
  if (reg && !teachers.length) {
    const r = await api("/public/teachers");
    if (r.ok) teachers = r.data;
  }
  const field = (id, label, type, ph, ac) => '<div class="fld"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + type + '" placeholder="' + esc(ph) + '" autocomplete="' + ac + '"></div>';
  const passField = (id, label, ac, ph) => '<div class="fld"><label for="' + id + '">' + label + '</label><div class="pw"><input id="' + id + '" type="password" placeholder="' + esc(ph) + '" autocomplete="' + ac + '"><button type="button" class="pw-eye" data-eye="' + id + '" aria-label="' + t("show_pass") + '">' + icon("eye", 17) + '</button></div></div>';

  authEl.innerHTML =
  '<section class="auth-hero">' +
    '<h1 class="auth-brand">CenterStudy<small>' + t("brand_sub") + '</small></h1>' +
    '<div><h2>' + t("auth_title") + '</h2><p>' + t("auth_text") + '</p><ul class="auth-feats">' +
      '<li><span>' + icon("students", 20) + '</span>' + t("auth_f1") + '</li>' +
      '<li><span>' + icon("journal", 20) + '</span>' + t("auth_f2") + '</li>' +
      '<li><span>' + icon("analytics", 20) + '</span>' + t("auth_f3") + '</li></ul></div>' +
    '<div class="auth-foot">© ' + new Date().getFullYear() + ' CenterStudy</div>' +
  '</section>' +
  '<section class="auth-main"><div class="auth-top">' + langSwitchHTML() + '</div>' +
    '<div class="auth-card">' +
      '<div class="seg" role="tablist"><button type="button" data-mode="login" aria-selected="' + !reg + '">' + t("login") + '</button><button type="button" data-mode="register" aria-selected="' + reg + '">' + t("register") + '</button></div>' +
      '<h2>' + t(reg ? "register_title" : "login_title") + '</h2><p class="auth-sub">' + t(reg ? "register_sub" : "login_sub") + '</p>' +
      '<form id="af" novalidate>' +
        (reg ? field("au_name", t("full_name"), "text", t("name_ph"), "name") : "") +
        field("au_email", t("email"), "email", "name@mail.kz", "email") +
        (reg ? field("au_phone", t("phone") + ' <span class="opt">(' + t("optional") + ')</span>', "tel", t("phone_ph"), "tel") : "") +
        (reg ? '<div class="grid2"><div class="fld"><label for="au_role">' + t("reg_role") + '</label><select id="au_role"><option value="manager">' + t("role_manager") + '</option><option value="teacher">' + t("role_teacher") + '</option></select></div>' +
               '<div class="fld" id="au_teacher_box" hidden><label for="au_teacher">' + t("reg_teacher") + '</label><select id="au_teacher">' + teachers.map(x => '<option>' + esc(x) + '</option>').join("") + '</select></div></div>' : "") +
        passField("au_pass", t("password"), reg ? "new-password" : "current-password", reg ? t("pass_ph") : "••••••••") +
        (reg ? passField("au_pass2", t("password2"), "new-password", "••••••••") + '<div class="pw-meter" id="pw_meter"><i></i><i></i><i></i><i></i></div>' : "") +
        '<div class="msg" id="au_msg" role="alert"></div>' +
        '<button class="btn block" type="submit" id="au_btn">' + t(reg ? "do_register" : "do_login") + '</button>' +
      '</form>' +
      '<p class="auth-switch">' + t(reg ? "have_account" : "no_account") + ' <a href="#" data-mode="' + (reg ? "login" : "register") + '">' + t(reg ? "login" : "register") + '</a></p>' +
      (reg ? "" : '<p class="demo">' + t("demo_hint") + '</p>') +
    '</div></section>';

  authEl.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", e => { e.preventDefault(); authMode = b.dataset.mode; renderAuth(); }));
  authEl.querySelectorAll("[data-eye]").forEach(b => b.addEventListener("click", () => { const i = $(b.dataset.eye); i.type = i.type === "password" ? "text" : "password"; }));
  if (reg) {
    $("au_role").addEventListener("change", () => { $("au_teacher_box").hidden = $("au_role").value !== "teacher"; });
    $("au_pass").addEventListener("input", () => {
      const v = $("au_pass").value;
      const sc = (v.length >= 8) + /[a-zа-яәғқңөұүһі]/i.test(v) + /\d/.test(v) + (/[^a-zа-яәғқңөұүһі\d]/i.test(v) || v.length >= 12);
      $("pw_meter").dataset.score = v ? sc : 0;
    });
  }
  $("af").addEventListener("submit", async e => {
    e.preventDefault();
    const m = $("au_msg");
    const show = s => { m.className = "msg err"; m.textContent = s; };
    const email = $("au_email").value.trim(), pass = $("au_pass").value;
    let body;
    if (reg) {
      const name = $("au_name").value.trim();
      if (name.length < 2) return show(t("err_name_short"));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return show(t("err_email_bad"));
      if (pass.length < 8 || !/\d/.test(pass) || !/[^\d\s]/.test(pass)) return show(t("err_password_weak"));
      if (pass !== $("au_pass2").value) return show(t("pass_mismatch"));
      body = { full_name: name, email, phone: $("au_phone").value.trim(), password: pass, role: $("au_role").value, teacher_name: $("au_teacher").value };
    } else {
      if (!email || !pass) return show(t("err_fill_all"));
      body = { email, password: pass };
    }
    const btn = $("au_btn"); btn.disabled = true; btn.classList.add("loading");
    const r = await api(reg ? "/auth/register" : "/auth/login", { method: "POST", body });
    btn.disabled = false; btn.classList.remove("loading");
    if (!r.ok) return show(r.status === 0 ? t("server_down") : errText(r.data));
    token = r.data.token; user = r.data.user;
    try { localStorage.setItem("cs_token", token); } catch (err) {}
    tab = "students";
    startApp();
  });
  setTimeout(() => { const f = $(reg ? "au_name" : "au_email"); if (f) f.focus(); }, 30);
}

function logoutLocal() {
  token = ""; user = null; groups = []; students = []; moveHistory = []; users = []; stats = null;
  try { localStorage.removeItem("cs_token"); } catch (e) {}
  closeModal();
  authMode = "login";
  renderAuth();
}
async function logout() { await api("/auth/logout", { method: "POST" }); logoutLocal(); }

// =====================================================================
//                               ҚОСЫМША
// =====================================================================
function startApp() {
  authEl.hidden = true;
  authEl.innerHTML = "";
  appEl.hidden = false;
  renderApp();
  loadData();
}

async function loadData() {
  const reqs = [api("/groups"), api("/students")];
  if (canManage()) reqs.push(api("/history"));
  const [g, s, h] = await Promise.all(reqs);
  if (!user) return;
  if (!g.ok || !s.ok) {
    view.innerHTML = '<div class="panel"><div class="msg err">' + esc(g.status === 0 ? t("server_down") : errText(g.data)) + '</div></div>';
    return;
  }
  groups = g.data; students = s.data; moveHistory = h && h.ok ? h.data : [];
  if (isAdmin() && tab === "users") await loadUsers();
  render();
}
async function loadUsers() { const r = await api("/users"); if (r.ok) users = r.data; }

function tabList() {
  const l = [["students", "students"], ["groups", "groups"], ["journal", "journal"], ["analytics", "analytics"]];
  if (canManage()) l.push(["add", "add"], ["move", "move"], ["history", "history"]);
  if (isAdmin()) l.push(["users", "users"]);
  return l;
}

function renderApp() {
  $("brand-sub").textContent = t("brand_sub");
  $("hdr-lang").innerHTML = langSwitchHTML();
  $("me").innerHTML = '<div class="avatar">' + esc(initials(user.full_name)) + '</div><div class="me-info"><b title="' + esc(user.full_name) + '">' + esc(user.full_name) + '</b><span class="role-pill ' + user.role + '">' + t("role_" + user.role) + (isTeacher() && user.teacher_name ? " · " + esc(user.teacher_name) : "") + '</span></div>' +
    '<button class="icon-btn" id="logout" type="button" title="' + t("logout") + '" aria-label="' + t("logout") + '">' + icon("logout") + '</button>';
  $("logout").onclick = logout;
  tickClock();
  render();
}

function render() {
  if (!user) return;
  const list = tabList();
  if (!list.some(x => x[0] === tab)) tab = "students";
  document.title = "CenterStudy — " + t("tab_" + tab);
  tabsEl.innerHTML = list.map(x => '<button role="tab" data-t="' + x[0] + '" aria-selected="' + (tab === x[0]) + '">' + icon(x[1], 16) + '<span>' + t("tab_" + x[0]) + '</span></button>').join("");
  statsEl.hidden = tab === "analytics" || tab === "users";
  if (!statsEl.hidden) renderStats();
  ({ students: viewStudents, groups: viewGroups, journal: viewJournal, analytics: viewAnalytics, add: viewAdd, move: viewMove, history: viewHistory, users: viewUsers }[tab])();
}

tabsEl.addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  tab = b.dataset.t;
  if (tab === "users") await loadUsers();
  render();
});

function renderStats() {
  const total = students.length, debt = students.filter(s => s.debt).length;
  const cap = groups.reduce((a, g) => a + Number(g.cap), 0);
  const card = (cls, ico, lbl, val) => '<div class="stat-card ' + cls + '"><div class="stat-ico">' + icon(ico, 20) + '</div><div><div class="lbl">' + lbl + '</div><div class="val">' + val + '</div></div></div>';
  statsEl.innerHTML = card("c1", "students", t("st_total"), total) + card("c2", "debt", t("st_debt"), debt) + card("c3", "seat", t("st_free"), Math.max(cap - total, 0)) + card("c4", "groups", t("st_groups"), groups.length);
}

const MONTHS = {
  kk: ["қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан"],
  ru: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
};
const WDAYS = { kk: ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сб"], ru: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
function tickClock() {
  const d = new Date(), el = $("clock");
  if (!el) return;
  const date = lang === "en" ? MONTHS.en[d.getMonth()] + " " + d.getDate() : d.getDate() + " " + MONTHS[lang][d.getMonth()];
  el.textContent = WDAYS[lang][d.getDay()] + ", " + date + " · " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
setInterval(tickClock, 20000);

// ---------- Беттерге бөлу ----------
const PAGE = { students: 1, history: 1, users: 1 };
function paginate(rows, key) {
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  if (PAGE[key] > pages) PAGE[key] = pages;
  return { slice: rows.slice((PAGE[key] - 1) * PER_PAGE, PAGE[key] * PER_PAGE), pages, page: PAGE[key] };
}
function pagerHTML(pg, key) {
  if (pg.pages <= 1) return "";
  let h = '<div class="pager" data-pager="' + key + '"><button class="pg" data-p="' + (pg.page - 1) + '"' + (pg.page === 1 ? " disabled" : "") + '>‹ ' + t("prev") + '</button>';
  for (let i = 1; i <= pg.pages; i++) h += '<button class="pg" data-p="' + i + '"' + (i === pg.page ? ' aria-current="page"' : "") + '>' + i + '</button>';
  return h + '<button class="pg" data-p="' + (pg.page + 1) + '"' + (pg.page === pg.pages ? " disabled" : "") + '>' + t("next") + ' ›</button></div>';
}
function bindPager(box, key, redraw) {
  box.querySelectorAll('[data-pager="' + key + '"] button').forEach(b => b.addEventListener("click", () => { PAGE[key] = Number(b.dataset.p); redraw(); }));
}

// =====================================================================
//                              ТЫҢДАУШЫЛАР
// =====================================================================
const F = { q: "", group: "all", debt: "all" };
function groupOptions(sel, withAll) {
  return (withAll ? '<option value="all">' + t("all_groups") + '</option>' : "") +
    groups.map(g => '<option value="' + esc(g.id) + '"' + (sel === g.id ? " selected" : "") + '>' + esc(g.id) + ' — ' + esc(g.course) + '</option>').join("");
}

function viewStudents() {
  view.innerHTML =
  '<div class="panel toolbar">' +
    '<div class="grow"><label for="q">' + t("search") + '</label><div class="input-ico">' + icon("search", 16) + '<input id="q" type="search" value="' + esc(F.q) + '" placeholder="' + t("search_ph") + '"></div></div>' +
    '<div><label for="fg">' + t("filter_group") + '</label><select id="fg">' + groupOptions(F.group, true) + '</select></div>' +
    '<div><label for="fd">' + t("pay_status") + '</label><select id="fd">' +
      [["all", "all"], ["debt", "f_debt"], ["normal", "f_normal"]].map(([v, k]) => '<option value="' + v + '"' + (F.debt === v ? " selected" : "") + '>' + t(k) + '</option>').join("") + '</select></div>' +
    '<button class="btn ghost" id="reset" type="button">' + t("reset") + '</button>' +
    '<button class="btn ghost" id="csv" type="button">' + icon("download", 16) + ' ' + t("export_csv") + '</button>' +
  '</div><div class="panel scroll" id="s_res"></div>';
  $("q").addEventListener("input", () => { F.q = $("q").value; PAGE.students = 1; updateStudents(); });
  $("fg").addEventListener("change", () => { F.group = $("fg").value; PAGE.students = 1; updateStudents(); });
  $("fd").addEventListener("change", () => { F.debt = $("fd").value; PAGE.students = 1; updateStudents(); });
  $("reset").onclick = () => { F.q = ""; F.group = "all"; F.debt = "all"; PAGE.students = 1; viewStudents(); };
  $("csv").onclick = exportCSV;
  updateStudents();
}
function filteredStudents() {
  const q = F.q.trim().toLowerCase();
  return students.filter(s => (F.group === "all" || s.group === F.group) && (F.debt === "all" || (F.debt === "debt") === s.debt) && (!q || s.name.toLowerCase().includes(q)));
}
function updateStudents() {
  const rows = filteredStudents(), pg = paginate(rows, "students");
  let h = '<div class="count">' + t("found") + ': <b>' + rows.length + '</b></div>';
  if (!rows.length) h += '<div class="empty"><div class="empty-ico">' + icon("search", 34) + '</div>' + t("nothing") + '</div>';
  else {
    h += '<table><thead><tr><th>' + t("col_no") + '</th><th>' + t("col_name") + '</th><th>' + t("col_group") + '</th><th>' + t("col_pay") + '</th>' + (canManage() ? '<th>' + t("col_action") + '</th>' : '') + '</tr></thead><tbody>';
    pg.slice.forEach(s => {
      h += '<tr><td class="mute">' + s.id + '</td><td><div class="u-cell"><span class="avatar sm">' + esc(initials(s.name)) + '</span><b>' + esc(s.name) + '</b></div></td><td><span class="tag">' + esc(s.group) + '</span></td>' +
        '<td>' + (s.debt ? '<span class="tag debt"><i class="dot"></i>' + t("has_debt") + '</span>' : '<span class="tag ok"><i class="dot"></i>' + t("settled") + '</span>') + '</td>' +
        (canManage() ? '<td class="actions">' + (s.debt ? '<button class="btn btn-sm" data-pay="' + s.id + '">' + t("pay_btn") + '</button>' : '<button class="btn btn-sm ghost" data-debt="' + s.id + '">' + t("set_debt") + '</button>') +
          '<button class="icon-btn sm" data-edit="' + s.id + '" title="' + t("edit") + '">' + icon("edit", 15) + '</button><button class="icon-btn sm danger" data-del="' + s.id + '" title="' + t("delete") + '">' + icon("trash", 15) + '</button></td>' : '') + '</tr>';
    });
    h += '</tbody></table>' + pagerHTML(pg, "students");
  }
  const box = $("s_res"); box.innerHTML = h;
  box.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => setDebt(b.dataset.pay, false));
  box.querySelectorAll("[data-debt]").forEach(b => b.onclick = () => setDebt(b.dataset.debt, true));
  box.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editStudent(Number(b.dataset.edit)));
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => deleteStudent(Number(b.dataset.del)));
  bindPager(box, "students", updateStudents);
}
async function setDebt(id, debt) {
  const r = await api("/students/" + id + (debt ? "/debt" : "/pay"), { method: "PUT" });
  if (r.ok) { toast(t("saved")); loadData(); } else toast(errText(r.data), "err");
}
function editStudent(id) {
  const s = students.find(x => x.id === id);
  openModal(t("edit_student"), '<form id="es" novalidate><label for="es_n">' + t("a_name") + '</label><input id="es_n" value="' + esc(s.name) + '"><div class="msg" id="es_m"></div><div class="row end"><button class="btn ghost" type="button" id="es_c">' + t("cancel") + '</button><button class="btn" type="submit">' + t("save") + '</button></div></form>');
  $("es_c").onclick = closeModal;
  $("es").addEventListener("submit", async e => {
    e.preventDefault();
    const r = await api("/students/" + id, { method: "PUT", body: { name: $("es_n").value.trim() } });
    if (r.ok) { closeModal(); toast(t("saved")); loadData(); } else { $("es_m").className = "msg err"; $("es_m").textContent = errText(r.data); }
  });
}
async function deleteStudent(id) {
  const s = students.find(x => x.id === id);
  if (!(await confirmBox(t("confirm_del_student", { name: s.name })))) return;
  const r = await api("/students/" + id, { method: "DELETE" });
  if (r.ok) { toast(t("delete") + ": " + s.name); loadData(); } else toast(errText(r.data), "err");
}
function exportCSV() {
  const q = v => '"' + String(v).replace(/"/g, '""') + '"';
  const lines = [[t("col_no"), t("col_name"), t("col_group"), t("col_pay")].map(q).join(";")].concat(
    filteredStudents().map(s => [s.id, s.name, s.group, s.debt ? t("has_debt") : t("settled")].map(q).join(";")));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = "students.csv"; a.click(); URL.revokeObjectURL(a.href);
}

// =====================================================================
//                                  ТОПТАР
// =====================================================================
function viewGroups() {
  let h = (isAdmin() ? '<div class="panel toolbar"><div class="grow"></div><button class="btn" id="g_add" type="button">' + icon("add", 16) + ' ' + t("add_group") + '</button></div>' : '') +
    '<div class="group-cards">';
  groups.forEach(g => {
    const c = count(g.id), cap = Number(g.cap), full = c >= cap, pct = Math.min(100, Math.round(c / cap * 100));
    h += '<div class="g-card' + (full ? ' is-full' : '') + '"><div class="g-top"><span class="tag">' + esc(g.id) + '</span>' + (full ? '<span class="tag debt">' + t("full") + '</span>' : '') +
      (isAdmin() ? '<span class="g-act"><button class="icon-btn sm" data-gedit="' + esc(g.id) + '" title="' + t("edit") + '">' + icon("edit", 15) + '</button><button class="icon-btn sm danger" data-gdel="' + esc(g.id) + '" title="' + t("delete") + '">' + icon("trash", 15) + '</button></span>' : '') +
      '</div><h3>' + esc(g.course) + '</h3><p class="mute">' + t("col_teacher") + ': <b>' + esc(g.teacher) + '</b></p>' +
      '<div class="g-fill"><span>' + c + ' / ' + cap + '</span><span>' + pct + '%</span></div><div class="bar' + (full ? ' full' : '') + '"><i style="width:' + pct + '%"></i></div></div>';
  });
  h += '</div>';
  view.innerHTML = h;
  if (isAdmin()) {
    $("g_add").onclick = () => groupForm(null);
    view.querySelectorAll("[data-gedit]").forEach(b => b.onclick = () => groupForm(groups.find(g => g.id === b.dataset.gedit)));
    view.querySelectorAll("[data-gdel]").forEach(b => b.onclick = async () => {
      if (!(await confirmBox(t("confirm_del_group", { id: b.dataset.gdel })))) return;
      const r = await api("/groups/" + encodeURIComponent(b.dataset.gdel), { method: "DELETE" });
      if (r.ok) { toast(t("delete") + ": " + b.dataset.gdel); loadData(); } else toast(errText(r.data), "err");
    });
  }
}
function groupForm(g) {
  const v = g || { id: "", course: "", teacher: "", cap: 12 };
  openModal(g ? t("edit_group") + " · " + g.id : t("add_group"),
    '<form id="gf" novalidate><div class="grid">' +
    '<div><label for="gf_id">' + t("g_id") + ' *</label><input id="gf_id" value="' + esc(v.id) + '" placeholder="' + t("g_id_ph") + '"' + (g ? " disabled" : "") + '></div>' +
    '<div><label for="gf_cap">' + t("g_cap") + ' *</label><input id="gf_cap" type="number" min="1" max="200" value="' + v.cap + '"></div>' +
    '<div><label for="gf_course">' + t("g_course") + ' *</label><input id="gf_course" value="' + esc(v.course) + '" placeholder="' + t("g_course_ph") + '"></div>' +
    '<div><label for="gf_teacher">' + t("g_teacher") + ' *</label><input id="gf_teacher" value="' + esc(v.teacher) + '" placeholder="' + t("g_teacher_ph") + '"></div>' +
    '</div><div class="msg" id="gf_m"></div><div class="row end"><button class="btn ghost" type="button" id="gf_c">' + t("cancel") + '</button><button class="btn" type="submit">' + t("save") + '</button></div></form>');
  $("gf_c").onclick = closeModal;
  $("gf").addEventListener("submit", async e => {
    e.preventDefault();
    const body = { id: $("gf_id").value.trim(), course: $("gf_course").value.trim(), teacher: $("gf_teacher").value.trim(), cap: Number($("gf_cap").value) };
    const r = g ? await api("/groups/" + encodeURIComponent(g.id), { method: "PUT", body }) : await api("/groups", { method: "POST", body });
    if (r.ok) { closeModal(); toast(g ? t("saved") : t("group_added")); loadData(); }
    else { $("gf_m").className = "msg err"; $("gf_m").textContent = errText(r.data); }
  });
}

// =====================================================================
//                                  ЖУРНАЛ
// =====================================================================
const J = { group: "", date: today() };
async function viewJournal() {
  if (!J.group || !groups.some(g => g.id === J.group)) J.group = groups.length ? groups[0].id : "";
  view.innerHTML =
  '<div class="panel toolbar">' +
    '<div class="grow"><label for="j_g">' + t("j_group") + '</label><select id="j_g">' + groups.map(g => '<option value="' + esc(g.id) + '"' + (J.group === g.id ? " selected" : "") + '>' + esc(g.id) + ' — ' + esc(g.course) + ' (' + esc(g.teacher) + ')</option>').join("") + '</select></div>' +
    '<div><label for="j_d">' + t("j_date") + '</label><input type="date" id="j_d" max="' + today() + '" value="' + J.date + '"></div>' +
    (canJournal() ? '<button class="btn" id="j_all" type="button">' + icon("check", 16) + ' ' + t("save_all") + '</button>' : '') +
  '</div><div class="panel scroll" id="j_res"><div class="empty">' + t("loading") + '</div></div>';
  $("j_g").addEventListener("change", () => { J.group = $("j_g").value; viewJournal(); });
  $("j_d").addEventListener("change", () => { J.date = $("j_d").value || today(); viewJournal(); });
  if (canJournal()) $("j_all").onclick = saveAllJournal;
  if (!J.group) { $("j_res").innerHTML = '<div class="empty">' + t("j_empty") + '</div>'; return; }

  const r = await api("/journal?group=" + encodeURIComponent(J.group) + "&date=" + J.date);
  if (tab !== "journal") return;
  const saved = {}; if (r.ok) r.data.forEach(x => { saved[x.student_id] = x; });
  const list = students.filter(s => s.group === J.group);
  const ro = !canJournal();
  let h = ro ? '<div class="note warn-note">' + t("j_readonly") + '</div>' : '';
  if (!list.length) h += '<div class="empty">' + t("j_empty") + '</div>';
  else {
    h += '<table><thead><tr><th>' + t("col_no") + '</th><th>' + t("col_name") + '</th><th>' + t("col_att") + '</th><th>' + t("col_grade") + '</th>' + (ro ? '' : '<th>' + t("col_action") + '</th>') + '</tr></thead><tbody>';
    list.forEach((s, i) => {
      const v = saved[s.id] || {};
      h += '<tr data-sid="' + s.id + '"><td class="mute">' + (i + 1) + '</td><td><b>' + esc(s.name) + '</b>' + (saved[s.id] ? ' <span class="tag ok sm-tag">' + t("saved_mark") + '</span>' : '') + '</td>' +
        '<td><div class="att" role="radiogroup">' + STATUSES.map(([val, key], k) => '<label class="att-opt a' + k + '"><input type="radio" name="st_' + s.id + '" value="' + val + '"' + ((v.status || "Қатысты") === val ? " checked" : "") + (ro ? " disabled" : "") + '><span>' + t(key) + '</span></label>').join("") + '</div></td>' +
        '<td><input class="grade" type="number" id="gr_' + s.id + '" min="1" max="5" placeholder="' + t("grade_ph") + '" value="' + (v.grade == null ? "" : v.grade) + '"' + (ro ? " disabled" : "") + '></td>' +
        (ro ? '' : '<td><button class="btn btn-sm" data-js="' + s.id + '">' + t("save") + '</button></td>') + '</tr>';
    });
    h += '</tbody></table>';
  }
  const box = $("j_res"); box.innerHTML = h;
  box.querySelectorAll("[data-js]").forEach(b => b.onclick = async () => {
    const res = await saveJournalRow(Number(b.dataset.js));
    if (res === true) { toast(t("j_saved_one", { name: students.find(s => s.id === Number(b.dataset.js)).name })); viewJournal(); }
  });
  box.querySelectorAll('input[type=radio]').forEach(rb => rb.addEventListener("change", () => {
    const sid = rb.name.slice(3); if (rb.value === "Қатыспады") $("gr_" + sid).value = "";
  }));
}
function journalRowData(sid) {
  const st = (document.querySelector('input[name="st_' + sid + '"]:checked') || {}).value || "Қатысты";
  const g = $("gr_" + sid).value.trim();
  return { studentId: sid, groupId: J.group, date: J.date, status: st, grade: g === "" ? null : Number(g) };
}
function validateJournal(d) {
  if (d.grade !== null && (!Number.isInteger(d.grade) || d.grade < 1 || d.grade > 5)) return t("err_grade_bad");
  if (d.status === "Қатыспады" && d.grade !== null) return t("err_grade_absent");
  if (d.date > today()) return t("err_future_date");
  return null;
}
async function saveJournalRow(sid) {
  const d = journalRowData(sid), err = validateJournal(d);
  if (err) { toast(students.find(s => s.id === sid).name + ": " + err, "err"); return false; }
  const r = await api("/journal/save", { method: "POST", body: d });
  if (!r.ok) { toast(errText(r.data), "err"); return false; }
  return true;
}
async function saveAllJournal() {
  const ids = [...view.querySelectorAll("tr[data-sid]")].map(tr => Number(tr.dataset.sid));
  let n = 0;
  for (const id of ids) if (await saveJournalRow(id) === true) n++;
  if (n) toast(t("j_saved", { n }));
  viewJournal();
}

// =====================================================================
//                       ЖАҢА ТЫҢДАУШЫ / АУЫСТЫРУ / ТАРИХ
// =====================================================================
function viewAdd() {
  view.innerHTML = '<div class="panel"><form id="fa" novalidate><div class="grid">' +
    '<div><label for="a_n">' + t("a_name") + '</label><input id="a_n" placeholder="' + t("a_name_ph") + '"></div>' +
    '<div><label for="a_g">' + t("a_group") + '</label><select id="a_g">' + groups.map(g => { const c = count(g.id); return '<option value="' + esc(g.id) + '"' + (c >= g.cap ? " disabled" : "") + '>' + esc(g.id) + ' (' + esc(g.course) + ') — ' + c + '/' + g.cap + '</option>'; }).join("") + '</select></div>' +
    '</div><div class="row"><button class="btn" type="submit">' + icon("add", 16) + ' ' + t("add_btn") + '</button></div><div class="msg" id="a_m"></div></form></div>';
  $("fa").addEventListener("submit", async e => {
    e.preventDefault();
    const m = $("a_m"), name = $("a_n").value.trim(), gid = $("a_g").value, g = groups.find(x => x.id === gid);
    const show = (s, c) => { m.className = "msg " + c; m.textContent = s; };
    if (name.length < 2) return show(t("err_fill_all"), "err");
    if (!g || count(gid) >= g.cap) return show(t("no_seats"), "err");
    const r = await api("/students", { method: "POST", body: { name, group: gid } });
    if (r.ok) { await loadData(); toast(t("added_ok")); const m2 = $("a_m"); if (m2) { m2.className = "msg ok"; m2.textContent = t("added_ok"); } }
    else show(errText(r.data), "err");
  });
}

function viewMove() {
  view.innerHTML = '<div class="panel"><form id="fm" novalidate><div class="grid">' +
    '<div><label for="m_s">' + t("m_student") + '</label><select id="m_s">' + students.map(s => '<option value="' + s.id + '">' + esc(s.name) + ' — ' + esc(s.group) + (s.debt ? ' ⚠' : '') + '</option>').join("") + '</select></div>' +
    '<div><label for="m_cur">' + t("m_current") + '</label><input id="m_cur" readonly></div>' +
    '<div><label for="m_g">' + t("m_new") + '</label><select id="m_g"><option value="">' + t("m_choose") + '</option>' + groups.map(g => '<option value="' + esc(g.id) + '">' + esc(g.id) + ' (' + esc(g.course) + ') — ' + count(g.id) + '/' + g.cap + '</option>').join("") + '</select></div>' +
    '<div><label for="m_r">' + t("m_reason") + '</label><input id="m_r" placeholder="' + t("m_reason_ph") + '"></div></div>' +
    '<div class="row"><button class="btn" type="submit">' + icon("move", 16) + ' ' + t("move_btn") + '</button><button class="btn ghost" type="button" id="m_c">' + t("cancel") + '</button></div>' +
    '<div class="msg" id="m_m" role="status"></div></form><p class="note">' + t("m_note") + '</p></div>';
  const sync = () => { const st = students.find(x => x.id == $("m_s").value); $("m_cur").value = st ? st.group : ""; };
  $("m_s").addEventListener("change", sync); sync();
  const show = (s, c) => { const m = $("m_m"); m.className = "msg " + c; m.textContent = s; };
  $("m_c").onclick = () => { $("m_g").value = ""; $("m_r").value = ""; $("m_m").className = "msg"; };
  $("fm").addEventListener("submit", async e => {
    e.preventDefault();
    const st = students.find(x => x.id == $("m_s").value), g = groups.find(x => x.id === $("m_g").value);
    if (!st) return show(t("err_fill_all"), "err");
    if (!g) return show(t("m_need_group"), "err");
    if (g.id === st.group) return show(t("m_same"), "err");
    if (count(g.id) >= g.cap) return show(t("m_full", { id: g.id }), "err");
    if (st.debt) return show(t("m_debt"), "err");
    const r = await api("/students/move", { method: "POST", body: { studentId: st.id, newGroup: g.id, why: $("m_r").value } });
    if (r.ok) { await loadData(); viewMove(); show(t("m_ok", { name: st.name, from: st.group, to: g.id }), "ok"); toast(t("saved")); }
    else show(errText(r.data), "err");
  });
}

function viewHistory() {
  const pg = paginate(moveHistory, "history");
  let h = '<div class="panel scroll">';
  if (!moveHistory.length) h += '<div class="empty"><div class="empty-ico">' + icon("history", 34) + '</div>' + t("h_empty") + '</div>';
  else {
    h += '<table><thead><tr><th>' + t("h_date") + '</th><th>' + t("h_student") + '</th><th>' + t("h_from") + '</th><th>' + t("h_to") + '</th><th>' + t("h_why") + '</th><th>' + t("h_who") + '</th></tr></thead><tbody>';
    pg.slice.forEach(x => { h += '<tr><td class="nowrap mute">' + esc(x.date) + '</td><td><b>' + esc(x.name) + '</b></td><td><span class="tag debt">' + esc(x.from) + '</span></td><td><span class="tag ok">' + esc(x.to) + '</span></td><td>' + esc(x.why) + '</td><td>' + esc(x.who) + '</td></tr>'; });
    h += '</tbody></table>' + pagerHTML(pg, "history");
  }
  view.innerHTML = h + '</div>';
  bindPager(view, "history", viewHistory);
}

// =====================================================================
//                         ПАЙДАЛАНУШЫЛАР (әкімші)
// =====================================================================
function viewUsers() {
  const pg = paginate(users, "users");
  let h = '<div class="panel scroll"><div class="count">' + t("tab_users") + ': <b>' + users.length + '</b></div><table><thead><tr><th>' + t("col_name") + '</th><th>' + t("u_email") + '</th><th>' + t("u_phone") + '</th><th>' + t("u_role") + '</th><th>' + t("u_reg") + '</th><th>' + t("col_action") + '</th></tr></thead><tbody>';
  pg.slice.forEach(u => {
    const me = u.id === user.id;
    h += '<tr><td><div class="u-cell"><span class="avatar sm">' + esc(initials(u.full_name)) + '</span><b>' + esc(u.full_name) + '</b>' + (me ? ' <span class="tag sm-tag">' + t("you") + '</span>' : '') + '</div></td><td>' + esc(u.email) + '</td><td class="nowrap">' + esc(u.phone || "—") + '</td>' +
      '<td>' + (me ? '<span class="role-pill ' + u.role + '">' + t("role_" + u.role) + '</span>' : '<select class="role-sel" data-urole="' + u.id + '">' + ["admin", "manager", "teacher"].map(r => '<option value="' + r + '"' + (u.role === r ? " selected" : "") + '>' + t("role_" + r) + '</option>').join("") + '</select>' + (u.role === "teacher" && u.teacher_name ? '<div class="mute small">' + esc(u.teacher_name) + '</div>' : '')) + '</td>' +
      '<td class="nowrap mute">' + fmtDate(u.created_at) + '</td><td>' + (me ? '—' : '<button class="icon-btn sm danger" data-udel="' + u.id + '" title="' + t("delete") + '">' + icon("trash", 15) + '</button>') + '</td></tr>';
  });
  view.innerHTML = h + '</tbody></table>' + pagerHTML(pg, "users") + '</div>';
  view.querySelectorAll("[data-urole]").forEach(sel => sel.onchange = async () => {
    const id = sel.dataset.urole, role = sel.value;
    let teacher_name = null;
    if (role === "teacher") {
      teacher_name = await new Promise(res => {
        let done = false;
        const names = [...new Set(groups.map(g => g.teacher))];
        openModal(t("u_teacher_for"), '<select id="tn">' + names.map(n => '<option>' + esc(n) + '</option>').join("") + '</select><div class="row end"><button class="btn" id="tn_ok" type="button">' + t("save") + '</button></div>', { onClose: () => { if (!done) res(undefined); } });
        $("tn_ok").onclick = () => { done = true; const v = $("tn").value; closeModal(); res(v); };
      });
      if (teacher_name === undefined) return viewUsers();
    }
    const r = await api("/users/" + id + "/role", { method: "PUT", body: { role, teacher_name } });
    if (r.ok) { toast(t("saved")); await loadUsers(); viewUsers(); } else { toast(errText(r.data), "err"); viewUsers(); }
  });
  view.querySelectorAll("[data-udel]").forEach(b => b.onclick = async () => {
    const u = users.find(x => x.id === Number(b.dataset.udel));
    if (!(await confirmBox(t("confirm_del_user", { name: u.full_name })))) return;
    const r = await api("/users/" + u.id, { method: "DELETE" });
    if (r.ok) { toast(t("delete") + ": " + u.full_name); await loadUsers(); viewUsers(); } else toast(errText(r.data), "err");
  });
  bindPager(view, "users", viewUsers);
}

// =====================================================================
//                         АНАЛИТИКА ЖӘНЕ ДИАГРАММАЛАР
// =====================================================================
let statDays = 30;
const chartMode = {};
function chartKeys() { return isTeacher() ? ["fill", "att", "grade", "pay"] : ["fill", "pay", "att", "grade", "moves"]; }

async function viewAnalytics() {
  view.innerHTML =
  '<div class="panel toolbar"><div><label>' + t("period") + '</label><div class="chips" id="an_chips">' +
    [[30, "d30"], [90, "d90"], [365, "d365"]].map(([d, k]) => '<button type="button" class="chip" data-d="' + d + '" aria-pressed="' + (statDays === d) + '">' + t(k) + '</button>').join("") +
  '</div></div><div class="grow"></div><button class="btn" id="an_all" type="button">' + icon("expand", 16) + ' ' + t("open_window") + '</button></div>' +
  '<div class="kpis" id="an_kpi"><div class="empty">' + t("loading") + '</div></div><div class="charts" id="an_charts"></div>';
  $("an_chips").querySelectorAll("[data-d]").forEach(b => b.onclick = () => { statDays = Number(b.dataset.d); viewAnalytics(); });
  $("an_all").onclick = openAllCharts;
  const r = await api("/stats?days=" + statDays);
  if (tab !== "analytics") return;
  if (!r.ok) { $("an_kpi").innerHTML = '<div class="msg err">' + esc(errText(r.data)) + '</div>'; return; }
  stats = r.data;
  const T = stats.totals;
  const k = (lbl, val) => '<div class="kpi"><div class="lbl">' + lbl + '</div><div class="val">' + val + '</div></div>';
  $("an_kpi").innerHTML = k(t("k_students"), T.students) + k(t("k_fill"), (T.cap ? Math.round(T.students / T.cap * 100) : 0) + "%") +
    k(t("k_debt"), (T.students ? Math.round(T.debt / T.students * 100) : 0) + "%") + k(t("k_lessons"), T.lessons) +
    k(t("k_avg"), T.avg_grade ? fmtNum(T.avg_grade) : "—") + (isTeacher() ? "" : k(t("k_moves"), T.moves));
  $("an_charts").innerHTML = chartKeys().map(key => chartCard(key, false)).join("");
  bindCharts($("an_charts"));
  drawCharts($("an_charts"));
}
function chartCard(key, big) {
  const tbl = chartMode[key] === "table";
  return '<div class="chart-card' + (key === "fill" && !big ? " span2" : "") + '" data-chart="' + key + '"><div class="ch-head"><div><h4>' + t("ch_" + key) + '</h4><p>' + t("ch_" + key + "_sub") + '</p></div>' +
    '<div class="ch-tools"><button class="chip sm" data-mode type="button" aria-pressed="' + tbl + '">' + (tbl ? t("chart") : t("table")) + '</button>' +
    (big ? '' : '<button class="icon-btn sm" data-expand type="button" title="' + t("expand") + '">' + icon("expand", 15) + '</button>') + '</div></div><div class="ch-body"></div></div>';
}
function bindCharts(root) {
  root.querySelectorAll(".chart-card").forEach(card => {
    const key = card.dataset.chart;
    card.querySelector("[data-mode]").onclick = () => {
      chartMode[key] = chartMode[key] === "table" ? "chart" : "table";
      const b = card.querySelector("[data-mode]");
      b.textContent = chartMode[key] === "table" ? t("chart") : t("table");
      b.setAttribute("aria-pressed", chartMode[key] === "table");
      drawChart(card);
    };
    const ex = card.querySelector("[data-expand]");
    if (ex) ex.onclick = () => openChart(key);
  });
}
function drawCharts(root) { root.querySelectorAll(".chart-card").forEach(drawChart); }
function drawChart(card) {
  const body = card.querySelector(".ch-body");
  body.innerHTML = chartHTML(card.dataset.chart, Math.max(260, Math.floor(body.clientWidth || 500)), !!card.closest(".modal"));
}
function chartHTML(key, width, big) {
  const S = stats, tbl = chartMode[key] === "table", none = '<div class="empty">' + t("no_data") + '</div>';
  if (key === "fill") {
    if (!S.byGroup.length) return none;
    if (tbl) return chartTable([t("col_group"), t("col_course"), t("col_teacher"), t("tab_students"), t("col_seats"), "%"], S.byGroup.map(g => [g.id, g.course, g.teacher, g.students, g.cap, Math.round(g.students / g.cap * 100) + "%"]));
    const items = S.byGroup.map(g => { const p = Math.round(Number(g.students) / Number(g.cap) * 100); return { label: g.id, value: p, text: g.students + "/" + g.cap, color: p >= 100 ? CH.bad : CH.primary, tip: g.id + " · " + g.course + "\n" + g.students + " / " + g.cap + " (" + p + "%)" }; });
    return chartHBar(items, width, { max: 100, step: 25, unit: "%", labelW: 80, right: 54 });
  }
  if (key === "pay") {
    const debt = Number(S.totals.debt), paid = Number(S.totals.students) - debt;
    if (!S.totals.students) return none;
    const items = [{ label: t("settled"), value: paid, color: CH.ok }, { label: t("has_debt"), value: debt, color: CH.bad }].map(i => ({ ...i, pct: Math.round(i.value / S.totals.students * 100), tip: i.label + "\n" + i.value + " " + t("people") }));
    if (tbl) return chartTable([t("col_pay"), t("tab_students"), "%"], items.map(i => [i.label, i.value, i.pct + "%"]));
    return donutBlock(items, width, big, t("people"));
  }
  if (key === "att") {
    const total = S.attendance.reduce((a, x) => a + Number(x.count), 0);
    if (!total) return none;
    const colors = [CH.ok, CH.bad, CH.warn];
    const items = STATUSES.map(([v, k], i) => { const c = Number((S.attendance.find(x => x.status === v) || {}).count || 0); return { label: t(k), value: c, color: colors[i], pct: Math.round(c / total * 100), tip: t(k) + "\n" + c + " " + t("records") }; });
    if (tbl) return chartTable([t("col_att"), t("records"), "%"], items.map(i => [i.label, i.value, i.pct + "%"]));
    return donutBlock(items, width, big, t("records"));
  }
  if (key === "grade") {
    const rows = S.byGroup.filter(g => g.avg_grade != null);
    if (!rows.length) return none;
    if (tbl) return chartTable([t("col_group"), t("col_course"), t("k_avg")], rows.map(g => [g.id, g.course, fmtNum(Number(g.avg_grade))]));
    return chartColumns(rows.map(g => ({ label: g.id, value: Number(g.avg_grade), tip: g.id + " · " + g.course + "\n" + t("k_avg") + ": " + fmtNum(Number(g.avg_grade)) })), width, { max: 5, step: 1, height: big ? 340 : 230 });
  }
  if (key === "moves") {
    const map = {}; S.moves.forEach(m => { map[String(m.day).slice(0, 10)] = Number(m.count); });
    const days = Math.min(S.days, 60), items = [];
    for (let d = addDays(today(), -(days - 1)); d <= today(); d = addDays(d, 1)) items.push({ label: d.slice(8, 10) + "." + d.slice(5, 7), value: map[d] || 0, mark: d === today(), tip: fmtDate(d) + "\n" + (map[d] || 0) + " " + t("moves_n") });
    if (tbl) return chartTable([t("h_date"), t("moves_n")], items.filter(i => i.value).map(i => [i.tip.split("\n")[0], i.value]));
    if (!items.some(i => i.value)) return none;
    return chartColumns(items, width, { height: big ? 340 : 220 });
  }
  return "";
}
function donutBlock(items, width, big, centerLbl) {
  const size = Math.round(big ? Math.min(300, width * 0.5) : Math.min(200, width * 0.46));
  return '<div class="donut-wrap">' + chartDonut(items, size, centerLbl) + '<ul class="donut-legend">' +
    items.map(i => '<li><i class="sw" style="background:' + i.color + '"></i><span>' + esc(i.label) + '</span><b>' + i.value + '</b><em>' + i.pct + '%</em></li>').join("") + '</ul></div>';
}
function openChart(key) {
  openModal(t("ch_" + key), '<div class="modal-charts single">' + chartCard(key, true) + '</div>', { wide: true });
  bindCharts($("modal-body")); requestAnimationFrame(() => drawCharts($("modal-body")));
}
function openAllCharts() {
  if (!stats) return;
  openModal(t("tab_analytics"), '<div class="modal-charts">' + chartKeys().map(k => chartCard(k, true)).join("") + '</div>', { wide: true });
  bindCharts($("modal-body")); requestAnimationFrame(() => drawCharts($("modal-body")));
}
let rsT;
window.addEventListener("resize", () => {
  clearTimeout(rsT);
  rsT = setTimeout(() => {
    if (!stats) return;
    if (!$("modal").hidden) drawCharts($("modal-body"));
    if (tab === "analytics" && $("an_charts")) drawCharts($("an_charts"));
  }, 150);
});

// =====================================================================
(async function boot() {
  if (!token) return renderAuth();
  const r = await api("/auth/me");
  if (r.ok) { user = r.data.user; startApp(); }
  else if (r.status === 0) { await renderAuth(); const m = $("au_msg"); if (m) { m.className = "msg err"; m.textContent = t("server_down"); } }
  else logoutLocal();
})();
