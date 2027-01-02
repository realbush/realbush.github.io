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
  // 每个账号默认带采购英语练习和 MRO 学习，可在管理里删掉，删了不会再自动加回
  try {
    var ownPages = [
      { key: "english", title: "采购英语练习",
        url: "https://realbush.github.io/english/", sort: 0 },
      { key: "mro", title: "MRO 学习",
        url: "https://realbush.github.io/mro/", sort: 1 }
    ];
    var toSeed = [];
    ownPages.forEach(function (p) {
      var seedKey = "bush-seeded-" + p.key + "-" + currentUser.id;
      var exists = myLinks.some(function (r) { return r.url.indexOf(p.url) >= 0; });
      if (exists) localStorage.setItem(seedKey, "1");
      else if (!localStorage.getItem(seedKey) && (!myLinks.length || p.key === "mro")) {
        localStorage.setItem(seedKey, "1");
        toSeed.push({ group_name: "工具", title: p.title, url: p.url, sort: p.sort });
      }
    });
    if (toSeed.length) {
      var ins = await sb.from("links").insert(toSeed);
      if (!ins.error) {
        var again = await sb.from("links")
          .select("id,group_name,title,url,sort")
          .order("sort", { ascending: true })
          .order("created_at", { ascending: true });
        if (!again.error) myLinks = again.data;
      }
    }
  } catch (e) {}
  renderLinks();
}

function isBushPage(r) {
  return r.url.indexOf("realbush.github.io/english") >= 0 ||
         r.url.indexOf("realbush.github.io/mro") >= 0;
}
function renderLinks() {
  var wrap = document.getElementById("shortcut-groups");
  wrap.textContent = "";
  var rows = myLinks || (currentUser ? [] : [
    {group_name:"通用",title:"采购英语练习",url:"https://realbush.github.io/english/",sort:0},
    {group_name:"通用",title:"MRO 学习",url:"https://realbush.github.io/mro/",sort:1}]);
  var shown = rows.filter(function (r) {
    return !linkKeyword || r.title.toLowerCase().indexOf(linkKeyword) >= 0;
  });
  // 不分组平铺；自己的嵌入页面（采购英语练习、MRO 学习）排最前面
  shown.sort(function (a, b) {
    var own = (isBushPage(b) ? 1 : 0) - (isBushPage(a) ? 1 : 0);
    return own || ((a.sort || 0) - (b.sort || 0));
  });
  if (!shown.length) {
    var p = document.createElement("p");
    p.className = "no-match";
    if (!currentUser && !linkKeyword) return;
    p.textContent = linkKeyword ? "没有匹配的入口" : "还没有网址，点「管理」添加";
    wrap.appendChild(p);
    return;
  }
  var grid = document.createElement("div");
  grid.className = "group-grid";
  shown.forEach(function (r) { grid.appendChild(linkCard(r)); });
  wrap.appendChild(grid);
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
  if (isBushPage(r)) {
    var badge = document.createElement("span");
    badge.className = "bush-badge";
    badge.textContent = "BUSH";
    a.appendChild(badge);
  }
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
  var linksPanel = document.getElementById("links-panel");
  var linksToggle = document.getElementById("links-toggle");
  linksToggle.addEventListener("click", function () {
    var collapsed = linksPanel.classList.toggle("collapsed");
    linksToggle.setAttribute("aria-expanded", String(!collapsed));
    linksToggle.setAttribute("aria-label", collapsed ? "展开快捷入口" : "收起快捷入口");
  });
  var manageBtn = document.getElementById("manage-links");
  manageBtn.addEventListener("click", function () {
    if (!currentUser) { toast("登录后可自定义自己的网址"); openlogin(); return; }
    linksPanel.classList.remove("collapsed");
    linksToggle.setAttribute("aria-expanded", "true");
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
  document.getElementById("user").addEventListener("click", async function () {
    if (!currentUser) return;
    var name = prompt(myUsername ? "修改你的名字（不能和别人重复）" : "设置你的名字（不能和别人重复）",
      myUsername || "");
    if (name === null) return;
    name = name.trim();
    if (!name) { toast("名字不能为空"); return; }
    if (await saveUsername(name)) toast("名字已保存");
  });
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

var myUsername = null;
async function usernameTaken(name) {
  var res = await sb.from("profiles").select("id")
    .ilike("username", name.replace(/[%_\\]/g, "\\$&")).limit(1);
  if (res.error) return null;
  return res.data.length > 0;
}
async function saveUsername(name) {
  var taken = await usernameTaken(name);
  if (taken === null) { toast("名字检查失败，稍后再试"); return false; }
  if (taken && name.toLowerCase() !== (myUsername || "").toLowerCase()) {
    toast("这个名字已被占用，换一个"); return false;
  }
  var res = await sb.from("profiles")
    .upsert({ id: currentUser.id, username: name });
  if (res.error) { toast("名字保存失败：" + res.error.message); return false; }
  myUsername = name;
  showUsername();
  return true;
}
function showUsername() {
  var userEl = document.getElementById("user");
  if (!currentUser) return;
  userEl.textContent = myUsername || currentUser.email.split("@")[0];
  userEl.title = myUsername ? currentUser.email + "（点名字可改）" : "点这里设置你的名字";
}
async function loadProfile() {
  myUsername = null;
  showUsername();
  var res = await sb.from("profiles").select("username")
    .eq("id", currentUser.id).maybeSingle();
  if (!res.error && res.data) myUsername = res.data.username;
  showUsername();
}

async function signup() {
  var name = document.getElementById("name-up").value.trim();
  var email = document.getElementById("username-up").value.trim();
  var password = document.getElementById("password-up").value;
  if (!name) { toast("请填你的名字"); return; }
  if (!email || !password) { toast("请输入邮箱和密码"); return; }
  if (password.length < 6) { toast("密码至少 6 位"); return; }
  var taken = await usernameTaken(name);
  if (taken === null) { toast("名字检查失败，稍后再试"); return; }
  if (taken) { toast("这个名字已被占用，换一个"); return; }
  var res = await sb.auth.signUp({ email: email, password: password,
    options: { data: { username: name } } });
  if (res.error) { toast("注册失败：" + res.error.message); return; }
  closesignup();
  if (res.data.session && res.data.user) {
    currentUser = res.data.user;
    await saveUsername(name);
    toast("注册成功，欢迎 " + name);
  } else {
    toast("注册成功，请登录");
  }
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
    loadProfile();
    document.getElementById("login-button").style.display = "none";
    document.getElementById("signup-button").style.display = "none";
    document.getElementById("signout-button").style.display = "block";
    setSyncStatus(true);
    applyChatTab();
    loadRecords();
    loadFiles();
    loadLinks();
    document.getElementById("cockpit").hidden = false;
    initCalendar();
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
    document.getElementById("links-hint").textContent = "通用入口 · 登录后显示你账号的网址";
    renderLinks();
    document.getElementById("cockpit").hidden = true;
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

// ---------- 日历（2.9.0，登录后显示） ----------
var calendarStarted = false;
function initCalendar() {
  if (calendarStarted) return;
  calendarStarted = true;
(function(){
  "use strict";
  var $=function(id){return document.getElementById(id);};
  function pad(n){return (n<10?"0":"")+n;}
  function keyOf(d){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());}
  function todayKey(){return keyOf(new Date());}
  var WEEK_NAMES=["周日","周一","周二","周三","周四","周五","周六"];
  var TYPE_COLORS={"工作":"#fbbf24","生活":"#34d399","出行":"#fb7185"};
  var PERIOD_ORDER={"上午":0,"下午":1,"晚上":2,"全天":3};

  var EVENTS={
    "2027-01-01":[{text:"元旦",type:"festival"}],
    "2027-01-15":[{text:"腊八",type:"festival"}],
    "2027-01-31":[{text:"调休",type:"work"}],
    "2027-02-03":[{text:"回家出发",type:"home"}],
    "2027-02-04":[{text:"立春",type:"festival"}],
    "2027-02-05":[{text:"除夕",type:"home"}],
    "2027-02-06":[{text:"春节",type:"home"}],
    "2027-02-13":[{text:"假期结束",type:"home"}],
    "2027-02-14":[{text:"调休",type:"work"}],
    "2027-02-20":[{text:"元宵",type:"festival"}]
  };

  // 手机日历里读到的每年重复事项
  function eventsFor(key,d){
    var list=(EVENTS[key]||[]).slice();
    if(d.getMonth()===10&&d.getDate()===16)
      list.push({text:"结婚纪念日",type:"home"});
    return list;
  }

  var SEED={
    "2027-01-02":[["确认返程","出行","下午"],["整理行李","生活","晚上"]],
    "2027-01-03":[["回海盐","出行","下午"]],
    "2027-02-01":[["行李清单","出行","晚上"]],
    "2027-02-02":[["行李装车","出行","晚上"]],
    "2027-02-03":[["出发回平乡","出行","上午"]],
    "2027-02-05":[["除夕团年","生活","晚上"]],
    "2027-02-06":[["春节拜年","生活","上午"]],
    "2027-02-13":[["返程窗口","出行","全天"]]
  };

  var TODO_KEY="bush-cockpit-todos-v2";
  function loadTodos(){
    try{
      var data=JSON.parse(localStorage.getItem(TODO_KEY));
      if(data&&typeof data==="object")return data;
    }catch(e){}
    return {};
  }
  function saveTodos(data){
    try{localStorage.setItem(TODO_KEY,JSON.stringify(data));}catch(e){}
  }
  function seedOnce(){
    try{
      if(localStorage.getItem("bush-cockpit-seeded-v5"))return;
      var data=loadTodos();
      Object.keys(SEED).forEach(function(day){
        if(!data[day])data[day]=[];
        SEED[day].forEach(function(t){
          data[day].push({text:t[0],type:t[1],period:t[2],done:false,seed:true});
        });
      });
      saveTodos(data);
      localStorage.setItem("bush-cockpit-seeded-v5","1");
    }catch(e){}
  }

  // 天气：Open-Meteo，过去7天+未来16天，带缓存
  var WEATHER_TEXT={0:"晴",1:"多云",2:"多云",3:"阴",45:"雾",48:"雾凇",51:"毛雨",53:"毛雨",55:"毛雨",56:"冻毛雨",57:"冻毛雨",61:"小雨",63:"中雨",65:"大雨",66:"冻雨",67:"冻雨",71:"小雪",73:"中雪",75:"大雪",77:"雪粒",80:"阵雨",81:"阵雨",82:"暴雨",85:"阵雪",86:"阵雪",95:"雷雨",96:"雷雨雹",99:"雷雨雹"};
  var weatherByDate={},weatherLoaded=false;
  try{
    var cached=JSON.parse(localStorage.getItem("bush-cockpit-weather-cache"));
    if(cached&&cached.map){weatherByDate=cached.map;weatherLoaded=true;}
  }catch(e){}
  function fetchWeather(lat,lon,label){
    
    var url="https://api.open-meteo.com/v1/forecast?latitude="+lat.toFixed(3)+
      "&longitude="+lon.toFixed(3)+
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"+
      "&timezone=Asia%2FShanghai&past_days=7&forecast_days=16";
    fetch(url).then(function(r){return r.json();}).then(function(data){
      var d=data.daily||{},map={};
      (d.time||[]).forEach(function(day,i){
        map[day]={text:WEATHER_TEXT[d.weather_code[i]]||"—",
          max:d.temperature_2m_max[i],min:d.temperature_2m_min[i],
          rain:d.precipitation_probability_max[i]};
      });
      weatherByDate=map;weatherLoaded=true;
      try{localStorage.setItem("bush-cockpit-weather-cache",JSON.stringify({map:map,at:Date.now()}));}catch(e){}
      
      render();
    }).catch(function(){
      if(!fetchWeather.retried){
        fetchWeather.retried=true;
        setTimeout(function(){fetchWeather(lat,lon,label);},2000);
      }else{
        
      }
    });
  }
  function weatherText(key,full){
    var w=weatherByDate[key];
    if(!w)return weatherLoaded?"—":"…";
    var temp=Math.round(w.max)+"°/"+Math.round(w.min)+"°";
    if(!full)return w.text+Math.round(w.max);
    return w.text+" "+temp+(typeof w.rain==="number"&&w.rain>=20?" · 雨"+w.rain+"%":"");
  }

  // 状态：默认周视图（内容看得清），月视图看概览
  var mode="month";
  try{
    var savedMode=localStorage.getItem("bush-cockpit-mode-v9");
    if(savedMode==="month"||savedMode==="week")mode=savedMode;
  }catch(e){}
  var anchor=new Date();anchor.setHours(0,0,0,0);
  var picked=null,editingKey=null;

  function mondayOf(d){
    var x=new Date(d.getFullYear(),d.getMonth(),d.getDate());
    x.setDate(x.getDate()-((x.getDay()+6)%7));
    return x;
  }
  function addDays(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);}

  function render(){
    var tw=$("ck-today-weather");
    if(tw)tw.textContent=weatherText(todayKey(),true);
    $("ck-mode-week").classList.toggle("active",mode==="week");
    $("ck-mode-month").classList.toggle("active",mode==="month");
    if(mode==="week")renderWeek();else renderMonth();
  }

  function renderWeek(){
    var start=mondayOf(anchor),end=addDays(start,6);
    $("ck-title").textContent=(start.getMonth()+1)+"/"+start.getDate()+" — "+(end.getMonth()+1)+"/"+end.getDate();
    $("ck-hint").textContent="点圆圈划掉/恢复，点「+ 填待办」直接填在那天。切到「月」看整月概览。";
    var todos=loadTodos();
    var table=document.createElement("div");table.className="ck-week-table";
    var focusInput=null;

    for(var i=0;i<7;i++){
      (function(d){
        var key=keyOf(d);
        var row=document.createElement("div");
        row.className="ck-day-row"+(key===todayKey()?" today":"")+(key===picked?" picked":"");

        var side=document.createElement("div");side.className="ck-day-side";
        var dateEl=document.createElement("div");dateEl.className="ck-day-date";
        dateEl.textContent=(d.getMonth()+1)+"/"+d.getDate();
        var wk=document.createElement("div");wk.className="ck-day-week";
        wk.textContent=WEEK_NAMES[d.getDay()]+(key===todayKey()?" · 今天":"");
        var we=document.createElement("div");we.className="ck-day-weather";
        we.textContent=weatherText(key,true);
        side.appendChild(dateEl);side.appendChild(wk);side.appendChild(we);
        eventsFor(key,d).forEach(function(ev){
          var chip=document.createElement("span");
          chip.className="ck-event "+ev.type;chip.textContent=ev.text;
          side.appendChild(chip);
        });

        var main=document.createElement("div");main.className="ck-day-main";
        var list=(todos[key]||[]).slice();
        list.sort(function(a,b){
          return PERIOD_ORDER[a.period||"全天"]-PERIOD_ORDER[b.period||"全天"];
        });
        if(!list.length){
          var empty=document.createElement("div");empty.className="ck-empty";
          empty.textContent="没安排";
          main.appendChild(empty);
        }
        list.forEach(function(item){
          var idx=(todos[key]||[]).indexOf(item);
          var t=document.createElement("div");
          t.className="ck-task"+(item.done?" done":"");
          var check=document.createElement("button");
          check.type="button";check.className="ck-check";
          check.textContent=item.done?"✓":"";
          check.setAttribute("aria-label",item.done?"恢复":"划掉");
          function toggle(){
            var data=loadTodos();data[key][idx].done=!data[key][idx].done;
            saveTodos(data);render();
          }
          check.addEventListener("click",toggle);
          var text=document.createElement("span");
          text.className="ck-task-text";text.textContent=item.text;
          text.addEventListener("click",toggle);
          var meta=document.createElement("span");meta.className="ck-meta";
          var dot=document.createElement("span");dot.className="ck-type-dot";
          dot.style.background=TYPE_COLORS[item.type||"生活"]||"#fff";
          meta.appendChild(dot);
          meta.appendChild(document.createTextNode(
            (item.type||"生活")+((item.period&&item.period!=="全天")?" · "+item.period:"")));
          var del=document.createElement("button");
          del.type="button";del.className="ck-del";del.textContent="×";
          del.setAttribute("aria-label","删除");
          del.addEventListener("click",function(){
            var data=loadTodos();data[key].splice(idx,1);
            if(!data[key].length)delete data[key];
            saveTodos(data);render();
          });
          t.appendChild(check);t.appendChild(text);t.appendChild(meta);t.appendChild(del);
          main.appendChild(t);
        });

        if(editingKey===key){
          var form=document.createElement("form");form.className="ck-form";
          var input=document.createElement("input");
          input.type="text";input.maxLength=80;input.placeholder="填待办…";
          var typeSel=document.createElement("select");
          ["工作","生活","出行"].forEach(function(v){
            var o=document.createElement("option");o.value=v;o.textContent=v;typeSel.appendChild(o);
          });
          var periodSel=document.createElement("select");
          ["全天","上午","下午","晚上"].forEach(function(v){
            var o=document.createElement("option");o.value=v;o.textContent=v;periodSel.appendChild(o);
          });
          var ok=document.createElement("button");ok.type="submit";ok.textContent="填上";
          var cancel=document.createElement("button");
          cancel.type="button";cancel.className="cancel";cancel.textContent="收起";
          cancel.addEventListener("click",function(){editingKey=null;render();});
          form.appendChild(input);form.appendChild(typeSel);form.appendChild(periodSel);
          form.appendChild(ok);form.appendChild(cancel);
          form.addEventListener("submit",function(e){
            e.preventDefault();
            var text=input.value.trim();
            if(!text){editingKey=null;render();return;}
            var data=loadTodos();
            if(!data[key])data[key]=[];
            data[key].push({text:text,type:typeSel.value,period:periodSel.value,done:false});
            saveTodos(data);render();
          });
          main.appendChild(form);
          focusInput=input;
        }else{
          var add=document.createElement("button");
          add.type="button";add.className="ck-add";add.textContent="+ 填待办";
          add.addEventListener("click",function(){editingKey=key;render();});
          main.appendChild(add);
        }

        row.appendChild(side);row.appendChild(main);
        table.appendChild(row);
      })(addDays(start,i));
    }

    var box=$("ck-table");box.textContent="";box.appendChild(table);
    if(focusInput)focusInput.focus();
  }

  function renderMonth(){
    $("ck-title").textContent=anchor.getFullYear()+"年"+(anchor.getMonth()+1)+"月";
    $("ck-hint").textContent="点任意一天，看那一周。";
    var todos=loadTodos();
    var wrap=document.createElement("div");
    var weekdays=document.createElement("div");weekdays.className="ck-weekdays";
    ["一","二","三","四","五","六","日"].forEach(function(w){
      var d=document.createElement("div");d.textContent=w;weekdays.appendChild(d);
    });
    wrap.appendChild(weekdays);
    var grid=document.createElement("div");grid.className="ck-month-grid";
    var start=mondayOf(new Date(anchor.getFullYear(),anchor.getMonth(),1));

    for(var i=0;i<42;i++){
      (function(d){
        var key=keyOf(d);
        var cell=document.createElement("button");
        cell.type="button";
        cell.className="ck-cell"+(d.getMonth()!==anchor.getMonth()?" other":"")+
          (key===todayKey()?" today":"");
        var num=document.createElement("span");num.className="ck-cell-num";
        num.textContent=d.getDate();
        cell.appendChild(num);
        eventsFor(key,d).forEach(function(ev){
          var chip=document.createElement("span");
          chip.className="ck-event "+ev.type;
          chip.textContent={"值守开始":"开始","值守结束":"结束","回家出发":"出发","结婚纪念日":"纪念日"}[ev.text]||ev.text;
          chip.title=ev.text;
          cell.appendChild(chip);
        });
        var list=todos[key]||[];
        var undone=list.filter(function(t){return !t.done;});
        undone.slice(0,2).forEach(function(t){
          var kw=document.createElement("span");kw.className="ck-keyword";
          var kwLen=window.innerWidth>=768?8:2;
          kw.textContent=t.text.length>kwLen?t.text.slice(-kwLen):t.text;
          kw.title=t.text;
          kw.style.color=TYPE_COLORS[t.type||"生活"]||"#fff";
          cell.appendChild(kw);
        });
        if(undone.length>2){
          var more=document.createElement("span");more.className="ck-keyword more";
          more.textContent="+"+(undone.length-2);
          cell.appendChild(more);
        }
        cell.addEventListener("click",function(){
          anchor=new Date(d);picked=key;setMode("week");
        });
        grid.appendChild(cell);
      })(addDays(start,i));
    }
    wrap.appendChild(grid);
    var box=$("ck-table");box.textContent="";box.appendChild(wrap);
  }

  function setMode(m){
    mode=m;editingKey=null;
    try{localStorage.setItem("bush-cockpit-mode-v9",m);}catch(e){}
    render();
  }
  $("ck-mode-week").addEventListener("click",function(){setMode("week");});
  $("ck-mode-month").addEventListener("click",function(){setMode("month");});
  $("ck-prev").addEventListener("click",function(){
    if(mode==="week")anchor=addDays(anchor,-7);
    else anchor=new Date(anchor.getFullYear(),anchor.getMonth()-1,1);
    editingKey=null;render();
  });
  $("ck-next").addEventListener("click",function(){
    if(mode==="week")anchor=addDays(anchor,7);
    else anchor=new Date(anchor.getFullYear(),anchor.getMonth()+1,1);
    editingKey=null;render();
  });

  seedOnce();
  // v0.8：清掉已预填的车类和每日重复内容，只留关键事项
  try{
    if(!localStorage.getItem("bush-cockpit-clean-v9")){
      var drop={"比亚迪签到":1,"替班值守":1,"电话畅通":1,"车况检查":1,
        "车辆检查":1,"调休上班":1,"早休息":1,"补休整理":1,"值守交接":1,"值守结束":1};
      var data8=loadTodos();
      Object.keys(data8).forEach(function(day){
        data8[day]=data8[day].filter(function(t){
          return !(t.seed&&(t.type==="车"||drop[t.text]));
        });
        data8[day].forEach(function(t){if(t.type==="车")t.type="生活";});
        if(!data8[day].length)delete data8[day];
      });
      saveTodos(data8);
      localStorage.setItem("bush-cockpit-clean-v9","1");
    }
  }catch(e){}
  render();
  // 天气只用你的定位：先用上次定位缓存立刻显示，再更新定位
  try{
    var savedCoords=JSON.parse(localStorage.getItem("bush-cockpit-coords"));
    if(savedCoords&&savedCoords.lat)fetchWeather(savedCoords.lat,savedCoords.lon,"我这里");
  }catch(e){}
  if(navigator.geolocation){
    navigator.geolocation.getCurrentPosition(function(pos){
      try{localStorage.setItem("bush-cockpit-coords",
        JSON.stringify({lat:pos.coords.latitude,lon:pos.coords.longitude}));}catch(e){}
      fetchWeather(pos.coords.latitude,pos.coords.longitude,"我这里");
    },function(){},{timeout:10000});
  }
})();
}
