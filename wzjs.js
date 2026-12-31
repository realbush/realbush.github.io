// BUSH 2.1.0 — Supabase 后端
// 多端邮箱登录 + 记录实时同步（Realtime）+ 私有文件收发（Storage）
// publishable key 本身是公开的，数据安全靠数据库 RLS 与存储策略：每人只能访问自己的数据。
var SUPABASE_URL = "https://nbshrgtqrozddoqkogel.supabase.co";
var SUPABASE_KEY = "sb_publishable_RqzMkDsPFSstTPBsyN-Llw_nEWCTsJr";
var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

var currentUser = null;
var realtimeChannel = null;

// ---------- 搜索引擎 ----------
function SE() {
  var engines = ["google", "baidu", "bing", "qetal", "sogou"];
  var selected = document.getElementById("Search-Engines").value;
  engines.forEach(function (name) {
    document.getElementById(name).type = name === selected ? "text" : "hidden";
  });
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

function nowTimeStr() {
  var d = new Date();
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  return (d.getMonth() + 1) + "." + d.getDate() + "/" +
    pad(d.getHours()) + ":" + pad(d.getMinutes());
}

// ---------- 登录 / 注册 / 注销 ----------
function openlogin() { document.getElementById("login-modal").style.display = "block"; }
function closelogin() { document.getElementById("login-modal").style.display = "none"; }
function opensignup() { document.getElementById("signup-modal").style.display = "block"; }
function closesignup() { document.getElementById("signup-modal").style.display = "none"; }

async function login() {
  var email = document.getElementById("username-in").value.trim();
  var password = document.getElementById("password-in").value;
  if (!email || !password) { alert("请输入邮箱和密码"); return; }
  var res = await sb.auth.signInWithPassword({ email: email, password: password });
  if (res.error) { alert("登录失败：" + res.error.message); return; }
  closelogin();
}

async function signup() {
  var email = document.getElementById("username-up").value.trim();
  var password = document.getElementById("password-up").value;
  if (!email || !password) { alert("请输入邮箱和密码"); return; }
  if (password.length < 6) { alert("密码至少 6 位"); return; }
  var res = await sb.auth.signUp({ email: email, password: password });
  if (res.error) { alert("注册失败：" + res.error.message); return; }
  closesignup();
  if (!res.data.session) alert("注册成功，请登录");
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
    document.getElementById("files-bar").style.display = "flex";
    loadRecords();
    loadFiles();
    subscribeRealtime();
  } else {
    userEl.style.display = "none";
    document.getElementById("login-button").style.display = "block";
    document.getElementById("signup-button").style.display = "block";
    document.getElementById("signout-button").style.display = "none";
    document.getElementById("files-bar").style.display = "none";
    document.getElementById("massages_out").textContent = "";
    document.getElementById("files-list").textContent = "";
    if (realtimeChannel) { sb.removeChannel(realtimeChannel); realtimeChannel = null; }
  }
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
  var out = document.getElementById("massages_out");
  out.textContent = "";
  out.appendChild(document.createTextNode(currentUser.email));
  records.forEach(function (r) {
    out.appendChild(document.createElement("br"));
    // textContent 渲染，记录里的 HTML 不会被执行
    out.appendChild(document.createTextNode((r.time || "") + " | " + (r.value || "")));
  });
  ToBottom();
}

function subscribeRealtime() {
  if (realtimeChannel) sb.removeChannel(realtimeChannel);
  realtimeChannel = sb.channel("records-" + currentUser.id)
    .on("postgres_changes",
      { event: "*", schema: "public", table: "records", filter: "user_id=eq." + currentUser.id },
      function () { loadRecords(); loadFiles(); })
    .subscribe();
}

async function addRecord(text) {
  var res = await sb.from("records").insert({ time: nowTimeStr(), value: text });
  if (res.error) alert("保存失败：" + res.error.message);
  else loadRecords();
}

async function deleteRecord(matchText) {
  var q = sb.from("records").select("id").order("created_at", { ascending: false }).limit(1);
  if (matchText) q = q.eq("value", matchText);
  var res = await q;
  if (res.error) { alert("删除失败：" + res.error.message); return; }
  if (!res.data.length) { alert("未找到"); return; }
  var del = await sb.from("records").delete().eq("id", res.data[0].id);
  if (del.error) alert("删除失败：" + del.error.message);
  else loadRecords();
}

// 输入框：回车发送；'-' 删最新一条，'-内容' 删最新一条匹配内容
(function bindInput() {
  var IN = document.getElementById("in");
  IN.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (!currentUser) { openlogin(); return; }
    var text = IN.value;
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
    if (r.error) alert("删除失败：" + r.error.message);
    else loadFiles();
  });
  row.appendChild(del);
  return row;
}

async function downloadFile(name) {
  var r = await sb.storage.from("files")
    .createSignedUrl(currentUser.id + "/" + name, 120, { download: displayName(name) });
  if (r.error || !r.data) { alert("获取下载链接失败"); return; }
  window.open(r.data.signedUrl, "_blank");
}

async function uploadFiles(fileList) {
  if (!currentUser) { openlogin(); return; }
  var files = Array.prototype.slice.call(fileList || []);
  for (var i = 0; i < files.length; i++) {
    var file = files[i];
    if (file.size > 50 * 1024 * 1024) {
      alert(file.name + " 超过 50MB，免费版传不了");
      continue;
    }
    var path = currentUser.id + "/" + Date.now() + "_" + encodeName(file.name);
    var r = await sb.storage.from("files").upload(path, file);
    if (r.error) {
      alert("上传失败 " + file.name + "：" + r.error.message);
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
    if (e.dataTransfer && e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
  });
  document.addEventListener("paste", function (e) {
    if (!currentUser) return;
    var files = e.clipboardData && e.clipboardData.files;
    if (files && files.length) uploadFiles(files);
  });
  // 回到页面时刷新文件列表（兜底）
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && currentUser) { loadRecords(); loadFiles(); }
  });
})();

// 自动滚动到底部
function ToBottom() {
  var messages = document.getElementById("massages_out");
  messages.scrollTop = messages.scrollHeight;
}
