// BUSH 2.0.0
// 安全与代码修复：
// - 记录内容改用 textContent 渲染，防止存储型 XSS
// - 新记录设置仅本人可读写的 ACL
// - 登录不再重复调用；不再手动保存 sessionToken
// - 轮询从 1 秒改为 15 秒且页面不可见时暂停
// - 查询加排序与上限，避免超过 100 条被截断
// - 输入框监听只绑定一次，避免重复提交
var resultcount = 0;
var currentUsername = null;
var updateTimer = null;

// leancloud（前端 appKey 本身是公开的，数据安全靠 ACL 与后台权限配置）
AV.init({
  appId: "5r9cEk4P2ABVYozIf6nS6ZmO-gzGzoHsz",
  appKey: "DY1lYfRA7fDjPQKQXLCLk3L3",
  serverURL: "https://5r9cek4p.lc-cn-n1-shared.com"
});

// 搜索引擎
function SE() {
  var engines = ["google", "baidu", "bing", "qetal", "sogou"];
  var selected = document.getElementById("Search-Engines").value;
  engines.forEach(function (name) {
    document.getElementById(name).type = name === selected ? "text" : "hidden";
  });
}

// 时钟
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

// 登录系统
function openlogin() {
  document.getElementById("login-modal").style.display = "block";
}
function closelogin() {
  document.getElementById("login-modal").style.display = "none";
}
function login() {
  var username = document.getElementById("username-in").value.trim();
  var password = document.getElementById("password-in").value;
  if (!username || !password) {
    alert("请输入用户名和密码");
    return;
  }
  AV.User.logIn(username, password).then(function () {
    closelogin();
    userstate();
  }).catch(function (error) {
    alert(error.message);
  });
}

// 注册系统
function opensignup() {
  document.getElementById("signup-modal").style.display = "block";
}
function closesignup() {
  document.getElementById("signup-modal").style.display = "none";
}
function signup() {
  var username = document.getElementById("username-up").value.trim();
  var password = document.getElementById("password-up").value;
  if (!username || !password) {
    alert("请输入用户名和密码");
    return;
  }
  var user = new AV.User();
  user.setUsername(username);
  user.setPassword(password);
  user.signUp().then(function () {
    closesignup();
    userstate();
  }).catch(function (error) {
    alert(error.message);
  });
}

// 注销系统
function signout() {
  AV.User.logOut().then(function () {
    localStorage.removeItem("sessionToken");
    location.reload();
  }).catch(function (error) {
    alert(error.message);
  });
}

// 恢复登录状态：优先用 SDK 自己保存的当前用户；
// 兼容旧版本手动保存的 sessionToken，用完即删，不再长期存放在 localStorage。
function state() {
  if (AV.User.current()) {
    userstate();
    return;
  }
  var sessionToken = localStorage.getItem("sessionToken");
  if (sessionToken) {
    AV.User.become(sessionToken).then(function () {
      localStorage.removeItem("sessionToken");
      userstate();
    }).catch(function () {
      localStorage.removeItem("sessionToken");
    });
  }
}

// 更新用户信息
function userstate() {
  var currentUser = AV.User.current();
  if (!currentUser) return;
  var username = currentUser.get("username");
  currentUsername = username;
  var userEl = document.getElementById("user");
  userEl.style.display = "block";
  userEl.textContent = username;
  document.getElementById("login-button").style.display = "none";
  document.getElementById("signup-button").style.display = "none";
  document.getElementById("signout-button").style.display = "block";
  bush_massages_out(username);
  bush_massages_in();
  if (!updateTimer) {
    updateTimer = setTimeout(function () { update(username); }, 15000);
  }
}

// 获取展示信息（用 textContent 拼接，记录里的 HTML 不会被执行）
function bush_massages_out(username) {
  var out = document.getElementById("massages_out");
  var query = new AV.Query(username);
  query.ascending("createdAt");
  query.limit(1000);
  query.find().then(function (results) {
    resultcount = results.length;
    out.textContent = "";
    out.appendChild(document.createTextNode(username));
    results.forEach(function (record) {
      out.appendChild(document.createElement("br"));
      var line = (record.get("time") || "") + " | " + (record.get("value") || "");
      out.appendChild(document.createTextNode(line));
    });
    ToBottom();
  }).catch(function (error) {
    console.error(error);
  });
}

// 上传信息（监听只绑定一次）
function bush_massages_in() {
  var IN = document.getElementById("in");
  if (IN.dataset.bound) return;
  IN.dataset.bound = "1";
  IN.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    var username = currentUsername;
    if (!username) return;
    var text = IN.value;
    if (text.charAt(0) === "-") {
      // '-' 开头：删除。仅 '-' 删除最新一条，'-内容' 删除最新一条匹配内容
      var query = new AV.Query(username);
      query.descending("createdAt");
      if (text.slice(1) !== "") {
        query.equalTo("value", text.slice(1));
      }
      query.first().then(function (object) {
        if (!object) {
          alert("未找到");
          IN.value = "";
          return;
        }
        return object.destroy().then(function () {
          IN.value = "";
          bush_massages_out(username);
        });
      }).catch(function (error) {
        alert("删除失败: " + error.message);
      });
    } else if (text.trim() !== "") {
      var date = new Date();
      var pad = function (n) { return (n < 10 ? "0" : "") + n; };
      var time = (date.getMonth() + 1) + "." + date.getDate() + "/" +
        pad(date.getHours()) + ":" + pad(date.getMinutes());
      var TextObject = AV.Object.extend(username);
      var textObject = new TextObject();
      textObject.set("time", time);
      textObject.set("value", text);
      // 新记录仅本人可读写
      var currentUser = AV.User.current();
      if (currentUser) {
        var acl = new AV.ACL();
        acl.setPublicReadAccess(false);
        acl.setPublicWriteAccess(false);
        acl.setReadAccess(currentUser, true);
        acl.setWriteAccess(currentUser, true);
        textObject.setACL(acl);
      }
      textObject.save().then(function () {
        IN.value = "";
        bush_massages_out(username);
      }).catch(function (error) {
        alert("保存失败: " + error.message);
      });
    }
  });
}

// 实时更新：15 秒轮询一次，页面不可见时跳过查询
function update(username) {
  var schedule = function () {
    updateTimer = setTimeout(function () { update(username); }, 15000);
  };
  if (document.hidden || username !== currentUsername) {
    schedule();
    return;
  }
  var query = new AV.Query(username);
  query.count().then(function (count) {
    if (count !== resultcount) {
      bush_massages_out(username);
    }
  }).catch(function (error) {
    console.error(error);
  }).then(schedule, schedule);
}

// 自动滚动到底部
function ToBottom() {
  var messages = document.getElementById("massages_out");
  messages.scrollTop = messages.scrollHeight;
}

state();
