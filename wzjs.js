// BUSH 2.5.0 — Supabase 后端 + 结构化前端（数据驱动的搜索/快捷入口）
// 多端邮箱登录 + 记录实时同步（Realtime）+ 私有文件收发（Storage）
// publishable key 本身是公开的，数据安全靠数据库 RLS 与存储策略：每人只能访问自己的数据。
var SUPABASE_URL = "https://nbshrgtqrozddoqkogel.supabase.co";
var SUPABASE_KEY = "sb_publishable_RqzMkDsPFSstTPBsyN-Llw_nEWCTsJr";
var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

var currentUser = null;
var realtimeChannel = null;
var publicChannel = null;
// 聊天框：mine=自己的多端同步（需登录），public=通用聊天（免登录）
var chatTab = localStorage.getItem("bush-chat-tab") === "mine" ? "mine" : "public";
var lastPublicSendAt = 0;

// ---------- 搜索引擎（配置驱动） ----------
var ENGINES = [
  { id: "bing",   label: "bing",   action: "https://www.bing.com/search",       param: "q" },
  { id: "google", label: "google", action: "https://www.google.com/search",     param: "q" },
  { id: "baidu",  label: "百度",    action: "https://www.baidu.com/s",           param: "wd" },
  { id: "petal",  label: "花瓣",    action: "https://www.petalsearch.com/search", param: "query" },
  { id: "sogou",  label: "搜狗",    action: "https://www.sogou.com/web",         param: "query" }
];
var currentEngine = ENGINES[0];
(function initSearch() {
  var pills = document.getElementById("engine-pills");
  var form = document.getElementById("search-form");
  var input = document.getElementById("search-input");
  function apply(engine) {
    currentEngine = engine;
    form.action = engine.action;
    input.name = engine.param;
    input.placeholder = "你要 " + engine.label + " 干点啥";
    Array.prototype.forEach.call(pills.children, function (p) {
      p.classList.toggle("active", p.dataset.id === engine.id);
    });
    try { localStorage.setItem("bush-engine", engine.id); } catch (e) {}
  }
  ENGINES.forEach(function (engine) {
    var pill = document.createElement("button");
    pill.type = "button";
    pill.className = "engine-pill";
    pill.dataset.id = engine.id;
    pill.textContent = engine.label;
    pill.addEventListener("click", function () { apply(engine); input.focus(); });
    pills.appendChild(pill);
  });
  var saved = null;
  try { saved = localStorage.getItem("bush-engine"); } catch (e) {}
  apply(ENGINES.filter(function (e) { return e.id === saved; })[0] || ENGINES[0]);
})();

// ---------- 快捷入口（账号自定义） ----------
// 网址只存在账号里（Supabase links 表，多端同步）；未登录不显示任何网址。
var myLinks = null;      // null = 未登录/用默认
var manageMode = false;
var editingLinkId = null;
var linkKeyword = "";

async function loadLinks() {
  if (!currentUser) { myLinks = null; renderLinks(); return; }
  var res = await sb.from("links")
    .select("id,group_name,title,url,sort")
    .order("sort", { ascending: true })
    .order("created_at", { ascending: true });
  if (res.error) { console.error(res.error); return; }
  myLinks = res.data;
  renderLinks();
}

function renderLinks() {
  var wrap = document.getElementById("shortcut-groups");
  wrap.textContent = "";
  var rows = myLinks || [];
  var groups = [], byGroup = {};
  rows.forEach(function (r) {
    if (linkKeyword && r.title.toLowerCase().indexOf(linkKeyword) < 0) return;
    if (!byGroup[r.group_name]) { byGroup[r.group_name] = []; groups.push(r.group_name); }
    byGroup[r.group_name].push(r);
  });
  // 分组下拉提示
  var dl = document.getElementById("link-groups");
  dl.textContent = "";
  var seen = {};
  rows.forEach(function (r) {
    if (seen[r.group_name]) return;
    seen[r.group_name] = 1;
    var opt = document.createElement("option");
    opt.value = r.group_name;
    dl.appendChild(opt);
  });
  if (!groups.length) {
    var p = document.createElement("p");
    p.className = "no-match";
    if (!currentUser && !linkKeyword) return; // 未登录已有上方提示，不重复
    p.textContent = linkKeyword ? "没有匹配的入口" : "还没有网址，点「管理」添加";
    wrap.appendChild(p);
    return;
  }
  groups.forEach(function (name) {
    var title = document.createElement("div");
    title.className = "group-title";
    title.textContent = name;
    wrap.appendChild(title);
    var grid = document.createElement("div");
    grid.className = "group-grid";
    byGroup[name].forEach(function (r) { grid.appendChild(linkCard(r)); });
    wrap.appendChild(grid);
  });
}

function linkCard(r) {
  var cell = document.createElement("div");
  cell.className = "hang-wrap";
  var a = document.createElement("a");
  a.className = "hang";
  a.href = r.url;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = r.title;
  a.title = r.url;
  cell.appendChild(a);
  if (manageMode && myLinks && r.id) {
    var ops = document.createElement("div");
    ops.className = "hang-ops";
    [["↑", function () { moveLink(r, -1); }],
     ["↓", function () { moveLink(r, 1); }],
     ["改", function () { startEditLink(r); }],
     ["删", function () { deleteLink(r); }]].forEach(function (op) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "mini-btn" + (op[0] === "删" ? " danger" : "");
      b.textContent = op[0];
      b.addEventListener("click", op[1]);
      ops.appendChild(b);
    });
    cell.appendChild(ops);
  }
  return cell;
}

async function moveLink(r, dir) {
  var same = myLinks.filter(function (x) { return x.group_name === r.group_name; });
  var i = same.indexOf(r), j = i + dir;
  if (j < 0 || j >= same.length) return;
  var other = same[j];
  await sb.from("links").update({ sort: other.sort }).eq("id", r.id);
  await sb.from("links").update({ sort: r.sort }).eq("id", other.id);
  loadLinks();
}

function startEditLink(r) {
  editingLinkId = r.id;
  document.getElementById("link-group").value = r.group_name;
  document.getElementById("link-title").value = r.title;
  document.getElementById("link-url").value = r.url;
  document.getElementById("link-save").textContent = "保存修改";
  document.getElementById("link-editor").hidden = false;
  document.getElementById("link-title").focus();
}

async function deleteLink(r) {
  if (!confirm("删除网址「" + r.title + "」？")) return;
  var res = await sb.from("links").delete().eq("id", r.id);
  if (res.error) toast("删除失败：" + res.error.message);
  else loadLinks();
}

function normalizeUrl(u) {
  u = u.trim();
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  return u;
}

(function bindLinks() {
  renderLinks();
  document.getElementById("link-filter").addEventListener("input", function (e) {
    linkKeyword = e.target.value.trim().toLowerCase();
    renderLinks();
  });
  var manageBtn = document.getElementById("manage-links");
  manageBtn.addEventListener("click", function () {
    if (!currentUser) { toast("登录后可自定义自己的网址"); openlogin(); return; }
    manageMode = !manageMode;
    manageBtn.classList.toggle("active", manageMode);
    manageBtn.textContent = manageMode ? "完成" : "管理";
    document.getElementById("link-editor").hidden = !manageMode;
    document.getElementById("links-hint").textContent = manageMode
      ? "在上方添加网址；卡片下可上移/下移/改/删，改动自动同步到其他设备"
      : "这是你账号的网址，多端同步";
    if (!manageMode) resetLinkEditor();
    renderLinks();
  });
  function resetLinkEditor() {
    editingLinkId = null;
    document.getElementById("link-title").value = "";
    document.getElementById("link-url").value = "";
    document.getElementById("link-save").textContent = "添加";
  }
  document.getElementById("link-cancel").addEventListener("click", resetLinkEditor);
  document.getElementById("link-editor").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!currentUser) { openlogin(); return; }
    var row = {
      group_name: document.getElementById("link-group").value.trim() || "常用",
      title: document.getElementById("link-title").value.trim(),
      url: normalizeUrl(document.getElementById("link-url").value)
    };
    if (!row.title || !row.url) return;
    var res;
    if (editingLinkId) {
      res = await sb.from("links").update(row).eq("id", editingLinkId);
    } else {
      row.sort = myLinks && myLinks.length
        ? Math.max.apply(null, myLinks.map(function (x) { return x.sort; })) + 1 : 0;
      res = await sb.from("links").insert(row);
    }
    if (res.error) { toast("保存失败：" + res.error.message); return; }
    toast(editingLinkId ? "已保存" : "已添加");
    resetLinkEditor();
    loadLinks();
  });
})();

// ---------- Toast ----------
var toastTimer = null;
function toast(msg) {
  var el = document.getElementById("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
}

// ---------- 时钟 ----------
function shijian() {
  var now = new Date();
  document.getElementById("time").textContent = now.toLocaleTimeString();
  var dateEl = document.getElementById("date");
  if (dateEl) {
    dateEl.textContent = now.toLocaleDateString("zh-CN", {
      year: "numeric", month: "long", day: "numeric", weekday: "long"
    });
  }
  setTimeout(shijian, 1000);
}
shijian();

function nowTimeStr() {
  var d = new Date();
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  return (d.getMonth() + 1) + "." + d.getDate() + "/" +
    pad(d.getHours()) + ":" + pad(d.getMinutes());
}

// ---------- 登录 / 注册 / 注销 ----------
function openlogin() { document.getElementById("login-modal").hidden = false; }
function closelogin() { document.getElementById("login-modal").hidden = true; }
function opensignup() { document.getElementById("signup-modal").hidden = false; }
function closesignup() { document.getElementById("signup-modal").hidden = true; }
(function bindModals() {
  document.getElementById("login-button").addEventListener("click", openlogin);
  document.getElementById("signup-button").addEventListener("click", opensignup);
  document.getElementById("signout-button").addEventListener("click", signout);
  document.getElementById("goto-signup").addEventListener("click", function () { closelogin(); opensignup(); });
  document.getElementById("goto-login").addEventListener("click", function () { closesignup(); openlogin(); });
  document.querySelectorAll(".modal").forEach(function (modal) {
    modal.addEventListener("click", function (e) {
      if (e.target === modal || e.target.hasAttribute("data-close")) modal.hidden = true;
    });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closelogin(); closesignup(); }
  });
  document.getElementById("login-form").addEventListener("submit", function (e) {
    e.preventDefault(); login();
  });
  document.getElementById("signup-form").addEventListener("submit", function (e) {
    e.preventDefault(); signup();
  });
})();

async function login() {
  var email = document.getElementById("username-in").value.trim();
  var password = document.getElementById("password-in").value;
  if (!email || !password) { toast("请输入邮箱和密码"); return; }
  var res = await sb.auth.signInWithPassword({ email: email, password: password });
  if (res.error) { toast("登录失败：" + res.error.message); return; }
  closelogin();
}

async function signup() {
  var email = document.getElementById("username-up").value.trim();
  var password = document.getElementById("password-up").value;
  if (!email || !password) { toast("请输入邮箱和密码"); return; }
  if (password.length < 6) { toast("密码至少 6 位"); return; }
  var res = await sb.auth.signUp({ email: email, password: password });
  if (res.error) { toast("注册失败：" + res.error.message); return; }
  closesignup();
  if (!res.data.session) toast("注册成功，请登录");
}

async function signout() {
  await sb.auth.signOut();
  location.reload();
}

// ---------- 登录状态 ----------
function userstate(user) {
  currentUser = user;
  var userEl = document.getElementById("user");
  if (user) {
    userEl.style.display = "block";
    userEl.textContent = user.email;
    document.getElementById("login-button").style.display = "none";
    document.getElementById("signup-button").style.display = "none";
    document.getElementById("signout-button").style.display = "block";
    setSyncStatus(true);
    applyChatTab();
    loadRecords();
    loadFiles();
    loadLinks();
    document.getElementById("links-hint").textContent = "这是你账号的网址，点「管理」可增删改，多端同步";
    subscribeRealtime();
  } else {
    userEl.style.display = "none";
    document.getElementById("login-button").style.display = "block";
    document.getElementById("signup-button").style.display = "block";
    document.getElementById("signout-button").style.display = "none";
    setSyncStatus(false);
    applyChatTab();
    document.getElementById("files-count").textContent = "";
    myLinks = null;
    manageMode = false;
    document.getElementById("manage-links").classList.remove("active");
    document.getElementById("manage-links").textContent = "管理";
    document.getElementById("link-editor").hidden = true;
    document.getElementById("links-hint").textContent = "未登录不显示网址，登录后显示你账号下的";
    renderLinks();
    document.getElementById("files-list").textContent = "";
    loadPublicMessages();
    if (realtimeChannel) { sb.removeChannel(realtimeChannel); realtimeChannel = null; }
  }
}

function setSyncStatus(online) {
  var el = document.getElementById("sync-status");
  el.classList.toggle("online", online);
  el.lastChild.textContent = online ? "已连接 · 实时同步" : "未登录";
}

sb.auth.getSession().then(function (res) {
  userstate(res.data.session ? res.data.session.user : null);
});
sb.auth.onAuthStateChange(function (_event, session) {
  var user = session ? session.user : null;
  if ((user && user.id) !== (currentUser && currentUser.id)) userstate(user);
});

// ---------- 记录 ----------
async function loadRecords() {
  if (!currentUser) return;
  var res = await sb.from("records")
    .select("id,time,value,created_at")
    .order("created_at", { ascending: true })
    .limit(1000);
  if (res.error) { console.error(res.error); return; }
  renderRecords(res.data);
}

function renderRecords(records) {
  if (effectiveTab() !== "mine" || !currentUser) return;
  var out = document.getElementById("massages_out");
  out.textContent = "";
  records.forEach(function (r) {
    var row = document.createElement("div");
    row.className = "msg";
    var time = document.createElement("span");
    time.className = "msg-time";
    time.textContent = r.time || "";
    var text = document.createElement("span");
    text.className = "msg-text";
    if ((r.value || "").indexOf("📎 ") === 0) {
      var clipIcon = document.createElement("span");
      clipIcon.className = "clip-icon";
      clipIcon.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
      text.appendChild(clipIcon);
      text.appendChild(document.createTextNode(r.value.slice(3)));
    } else {
      text.textContent = r.value || ""; // textContent 渲染，记录里的 HTML 不会被执行
    }
    var actions = document.createElement("span");
    actions.className = "msg-actions";
    var copy = document.createElement("button");
    copy.type = "button"; copy.className = "mini-btn"; copy.textContent = "复制";
    copy.addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(r.value || "");
      toast("已复制");
    });
    var del = document.createElement("button");
    del.type = "button"; del.className = "mini-btn danger"; del.textContent = "删除";
    del.addEventListener("click", async function () {
      var res = await sb.from("records").delete().eq("id", r.id);
      if (res.error) toast("删除失败：" + res.error.message);
      else loadRecords();
    });
    actions.appendChild(copy);
    actions.appendChild(del);
    row.appendChild(time);
    row.appendChild(text);
    row.appendChild(actions);
    out.appendChild(row);
  });
  ToBottom();
}

function subscribeRealtime() {
  if (realtimeChannel) sb.removeChannel(realtimeChannel);
  realtimeChannel = sb.channel("records-" + currentUser.id)
    .on("postgres_changes",
      { event: "*", schema: "public", table: "records", filter: "user_id=eq." + currentUser.id },
      function () { loadRecords(); loadFiles(); })
    .on("postgres_changes",
      { event: "*", schema: "public", table: "links", filter: "user_id=eq." + currentUser.id },
      function () { loadLinks(); })
    .subscribe();
}

async function addRecord(text) {
  var res = await sb.from("records").insert({ time: nowTimeStr(), value: text });
  if (res.error) toast("保存失败：" + res.error.message);
  else loadRecords();
}

async function deleteRecord(matchText) {
  var q = sb.from("records").select("id").order("created_at", { ascending: false }).limit(1);
  if (matchText) q = q.eq("value", matchText);
  var res = await q;
  if (res.error) { toast("删除失败：" + res.error.message); return; }
  if (!res.data.length) { toast("未找到"); return; }
  var del = await sb.from("records").delete().eq("id", res.data[0].id);
  if (del.error) toast("删除失败：" + del.error.message);
  else loadRecords();
}

// 输入区：回车或点发送；'-' 删最新一条，'-内容' 删最新一条匹配内容
(function bindInput() {
  var IN = document.getElementById("in");
  document.getElementById("composer").addEventListener("submit", function (event) {
    event.preventDefault();
    var text = IN.value;
    if (effectiveTab() === "public") {
      if (text.trim() !== "") { IN.value = ""; sendPublicMessage(text.trim()); }
      return;
    }
    if (!currentUser) { openlogin(); return; }
    if (text.charAt(0) === "-") {
      IN.value = "";
      deleteRecord(text.slice(1));
    } else if (text.trim() !== "") {
      IN.value = "";
      addRecord(text);
    }
  });
})();

// ---------- 文件收发 ----------
function fmtSize(n) {
  if (n == null) return "";
  if (n < 1024) return n + " B";
  if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
  return (n / 1048576).toFixed(1) + " MB";
}

// 存储键只允许 ASCII，文件名用 base64url 编码存，展示时还原（中文名也能传）
function encodeName(name) {
  return btoa(unescape(encodeURIComponent(name)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function displayName(name) {
  var i = name.indexOf("_");
  var raw = i >= 0 ? name.slice(i + 1) : name;
  try {
    var b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    return decodeURIComponent(escape(atob(b64)));
  } catch (e) { return raw; }
}

async function loadFiles() {
  if (!currentUser) return;
  var res = await sb.storage.from("files").list(currentUser.id, {
    limit: 200, sortBy: { column: "created_at", order: "desc" }
  });
  var list = document.getElementById("files-list");
  list.textContent = "";
  if (res.error) { console.error(res.error); return; }
  var files = (res.data || []).filter(function (f) { return f.name !== ".emptyFolderPlaceholder"; });
  document.getElementById("files-count").textContent = files.length ? files.length + " 个" : "";
  if (!files.length) return;
  files.forEach(function (f) { list.appendChild(fileRow(f)); });
}

function fileRow(f) {
  var row = document.createElement("div");
  row.className = "file-row";
  var name = displayName(f.name);
  var isImage = /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);

  if (isImage) {
    var img = document.createElement("img");
    img.className = "file-thumb";
    img.alt = name;
    sb.storage.from("files")
      .createSignedUrl(currentUser.id + "/" + f.name, 3600)
      .then(function (r) { if (r.data) img.src = r.data.signedUrl; });
    img.addEventListener("click", function () { downloadFile(f.name); });
    row.appendChild(img);
  }

  var label = document.createElement("span");
  label.className = "file-name";
  label.textContent = name + (f.metadata && f.metadata.size != null ? "  (" + fmtSize(f.metadata.size) + ")" : "");
  label.title = name;
  row.appendChild(label);

  var dl = document.createElement("button");
  dl.type = "button";
  dl.className = "file-btn";
  dl.textContent = "下载";
  dl.addEventListener("click", function () { downloadFile(f.name); });
  row.appendChild(dl);

  var del = document.createElement("button");
  del.type = "button";
  del.className = "file-btn file-del";
  del.textContent = "删除";
  del.addEventListener("click", async function () {
    if (!confirm("删除文件 " + name + "？")) return;
    var r = await sb.storage.from("files").remove([currentUser.id + "/" + f.name]);
    if (r.error) toast("删除失败：" + r.error.message);
    else loadFiles();
  });
  row.appendChild(del);
  return row;
}

async function downloadFile(name) {
  var r = await sb.storage.from("files")
    .createSignedUrl(currentUser.id + "/" + name, 120, { download: displayName(name) });
  if (r.error || !r.data) { toast("获取下载链接失败"); return; }
  window.open(r.data.signedUrl, "_blank");
}

async function uploadFiles(fileList) {
  if (!currentUser) { openlogin(); return; }
  var files = Array.prototype.slice.call(fileList || []);
  for (var i = 0; i < files.length; i++) {
    var file = files[i];
    if (file.size > 50 * 1024 * 1024) {
      toast(file.name + " 超过 50MB，免费版传不了");
      continue;
    }
    var path = currentUser.id + "/" + Date.now() + "_" + encodeName(file.name);
    var r = await sb.storage.from("files").upload(path, file);
    if (r.error) {
      toast("上传失败 " + file.name + "：" + r.error.message);
    } else {
      // 发一条记录，其他设备实时收到后会自动刷新文件列表
      await addRecord("📎 " + file.name + " (" + fmtSize(file.size) + ")");
    }
  }
  loadFiles();
}

(function bindFiles() {
  var input = document.getElementById("file-input");
  document.getElementById("upload-button").addEventListener("click", function () {
    if (effectiveTab() !== "mine") { toast("通用聊天框只发文字，文件请切到「我的」"); return; }
    if (!currentUser) { openlogin(); return; }
    input.click();
  });
  input.addEventListener("change", function () {
    uploadFiles(input.files);
    input.value = "";
  });

  var zone = document.getElementById("massages");
  ["dragenter", "dragover"].forEach(function (ev) {
    zone.addEventListener(ev, function (e) {
      e.preventDefault();
      zone.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    zone.addEventListener(ev, function (e) {
      e.preventDefault();
      zone.classList.remove("dragging");
    });
  });
  zone.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files.length) {
      if (effectiveTab() !== "mine") { toast("通用聊天框只发文字，文件请切到「我的」"); return; }
      uploadFiles(e.dataTransfer.files);
    }
  });
  document.addEventListener("paste", function (e) {
    if (!currentUser || effectiveTab() !== "mine") return;
    var files = e.clipboardData && e.clipboardData.files;
    if (files && files.length) uploadFiles(files);
  });
  // 回到页面时刷新文件列表（兜底）
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { loadPublicMessages(); if (currentUser) { loadRecords(); loadFiles(); } }
  });
})();


// ---------- 通用聊天框（免登录，所有人可见） ----------
function myNickname() {
  var saved = (localStorage.getItem("bush-nick") || "").trim();
  if (saved) return saved.slice(0, 20);
  if (currentUser && currentUser.email) return currentUser.email.split("@")[0].slice(0, 20);
  var guest = localStorage.getItem("bush-guest-nick");
  if (!guest) {
    guest = "游客" + Math.floor(1000 + Math.random() * 9000);
    localStorage.setItem("bush-guest-nick", guest);
  }
  return guest;
}

function effectiveTab() { return currentUser ? chatTab : "public"; }

function applyChatTab() {
  // 未登录只能看通用框（不覆盖已保存的偏好）；登录后可自由切换
  var mine = effectiveTab() === "mine";
  document.getElementById("tab-mine").classList.toggle("active", mine);
  document.getElementById("tab-public").classList.toggle("active", !mine);
  document.getElementById("nick-row").hidden = mine;
  document.getElementById("files-block").style.display = mine ? "" : "none";
  document.getElementById("upload-button").style.display = mine ? "" : "none";
  document.getElementById("in").placeholder = mine
    ? "发消息给其他设备，回车发送"
    : "说点什么，所有人可见";
  document.getElementById("composer-hint").innerHTML = mine
    ? '拖拽或粘贴文件到此面板即可发送 · 单个 ≤50MB · 输入 <code>-</code> 删除最新一条'
    : "通用聊天框免登录 · 请勿发送隐私信息";
  var nick = document.getElementById("nick-input");
  if (!nick.value) nick.value = myNickname();
  if (mine) loadRecords(); else loadPublicMessages();
}

(function bindChatTabs() {
  document.getElementById("tab-mine").addEventListener("click", function () {
    if (!currentUser) { toast("登录后才有自己的聊天框"); openlogin(); return; }
    chatTab = "mine";
    localStorage.setItem("bush-chat-tab", chatTab);
    applyChatTab();
  });
  document.getElementById("tab-public").addEventListener("click", function () {
    chatTab = "public";
    localStorage.setItem("bush-chat-tab", chatTab);
    applyChatTab();
  });
  document.getElementById("nick-input").addEventListener("change", function (e) {
    var v = e.target.value.trim().slice(0, 20);
    if (v) localStorage.setItem("bush-nick", v);
    e.target.value = myNickname();
  });
})();

async function loadPublicMessages() {
  if (effectiveTab() !== "public") return;
  var res = await sb.from("public_messages")
    .select("id,nickname,value,created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (res.error) { console.error(res.error); return; }
  renderPublicMessages((res.data || []).slice().reverse());
}

function renderPublicMessages(rows) {
  if (effectiveTab() !== "public") return;
  var out = document.getElementById("massages_out");
  out.textContent = "";
  var nick = myNickname();
  rows.forEach(function (r) {
    var row = document.createElement("div");
    row.className = "msg" + (r.nickname === nick ? " own" : "");
    var who = document.createElement("span");
    who.className = "msg-nick";
    who.textContent = r.nickname || "游客";
    who.title = who.textContent;
    var text = document.createElement("span");
    text.className = "msg-text";
    text.textContent = r.value || "";
    var time = document.createElement("span");
    time.className = "msg-time";
    var d = new Date(r.created_at);
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    time.textContent = pad(d.getHours()) + ":" + pad(d.getMinutes());
    var actions = document.createElement("span");
    actions.className = "msg-actions";
    var copy = document.createElement("button");
    copy.type = "button"; copy.className = "mini-btn"; copy.textContent = "复制";
    copy.addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(r.value || "");
      toast("已复制");
    });
    actions.appendChild(copy);
    row.appendChild(who);
    row.appendChild(text);
    row.appendChild(time);
    row.appendChild(actions);
    out.appendChild(row);
  });
  ToBottom();
}

async function sendPublicMessage(text) {
  if (text.length > 500) { toast("通用聊天框单条最多 500 字"); return; }
  var now = Date.now();
  if (now - lastPublicSendAt < 2000) { toast("发太快了，歇两秒"); return; }
  lastPublicSendAt = now;
  var res = await sb.from("public_messages")
    .insert({ nickname: myNickname(), value: text });
  if (res.error) toast("发送失败：" + res.error.message);
  else loadPublicMessages();
}

(function subscribePublic() {
  publicChannel = sb.channel("public-messages")
    .on("postgres_changes",
      { event: "INSERT", schema: "public", table: "public_messages" },
      function () { loadPublicMessages(); })
    .subscribe();
  applyChatTab();
})();

// 自动滚动到底部
function ToBottom() {
  var messages = document.getElementById("massages_out");
  messages.scrollTop = messages.scrollHeight;
}

/* 开屏动画结束后移除，点击可跳过 */
(function () {
  var splash = document.getElementById("splash");
  if (!splash) return;
  var timer = setTimeout(function () { splash.classList.add("done"); }, 1500);
  splash.addEventListener("click", function () {
    clearTimeout(timer);
    splash.classList.add("done");
  });
})();

/* 跨年烟花：2026-12-31 全天预热 + 零点密集绽放，2027-01-01 00:30 后自动关闭 */
(function () {
  var START = new Date(2026, 11, 31, 0, 0, 0).getTime();
  var MIDNIGHT = new Date(2027, 0, 1, 0, 0, 0).getTime();
  var END = new Date(2027, 0, 1, 0, 30, 0).getTime();
  var now = Date.now();
  if (now < START || now > END) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var canvas = document.createElement("canvas");
  canvas.id = "fireworks";
  document.body.appendChild(canvas);
  var ctx = canvas.getContext("2d");
  var W, H;
  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener("resize", resize);

  var particles = [];
  var COLORS = ["#fbbf24", "#38bdf8", "#f472b6", "#a78bfa", "#34d399", "#f87171", "#e0f2fe"];
  function burst(x, y) {
    var color = COLORS[Math.floor(Math.random() * COLORS.length)];
    var n = 70 + Math.floor(Math.random() * 50);
    for (var i = 0; i < n; i++) {
      var a = (Math.PI * 2 * i) / n + Math.random() * 0.08;
      var sp = 1.6 + Math.random() * 3.6;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, decay: 0.008 + Math.random() * 0.01,
        color: Math.random() < 0.25 ? "#ffffff" : color,
        r: 1.4 + Math.random() * 1.8
      });
    }
  }
  function randomBurst() {
    burst(W * (0.12 + Math.random() * 0.76), H * (0.14 + Math.random() * 0.42));
  }
  document.addEventListener("click", function (e) { burst(e.clientX, e.clientY); });

  var chip = null, titleShown = false;
  if (now < MIDNIGHT) {
    chip = document.createElement("div");
    chip.id = "ny-countdown";
    document.body.appendChild(chip);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function tick() {
    var t = Date.now();
    if (t > END) {
      canvas.remove();
      if (chip) chip.remove();
      return;
    }
    if (chip) {
      if (t < MIDNIGHT) {
        var s = Math.floor((MIDNIGHT - t) / 1000);
        chip.textContent = "🎆 距离 2027 还有 " + pad(Math.floor(s / 3600)) + ":" + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60);
      } else { chip.remove(); chip = null; }
    }
    if (t >= MIDNIGHT && !titleShown) {
      titleShown = true;
      var title = document.createElement("div");
      title.id = "ny-title";
      title.textContent = "2027 · 新年快乐";
      document.body.appendChild(title);
      setTimeout(function () { title.remove(); }, 7200);
      for (var i = 0; i < 10; i++) setTimeout(randomBurst, i * 160);
    }
    setTimeout(tick, 500);
  }
  tick();

  var last = 0;
  function frame(ts) {
    if (Date.now() > END) return;
    ctx.clearRect(0, 0, W, H);
    var dense = Date.now() >= MIDNIGHT && Date.now() < MIDNIGHT + 90000;
    if (ts - last > (dense ? 420 : 2400)) { last = ts; randomBurst(); }
    particles = particles.filter(function (p) { return p.life > 0; });
    particles.forEach(function (p) {
      p.x += p.vx; p.y += p.vy;
      p.vy += 0.035; p.vx *= 0.985; p.vy *= 0.99;
      p.life -= p.decay;
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  setTimeout(randomBurst, 1700);
})();
