/* Temporary, read-only diagnostics. Render only a bounded, redacted snapshot. */
(() => {
  "use strict";
  const type = v => v === undefined ? "缺失" : v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
  const slug = v => typeof v === "string" && /^[A-Za-z0-9_-]+$/.test(v);
  function domain(v) {
    if (typeof v !== "string") return type(v);
    try {
      const u = new URL(v);
      if (!["https:", "http:", "wss:", "ws:"].includes(u.protocol)) return "非 Web 地址";
      return u.origin + (u.pathname !== "/" ? "/…" : "") + (u.search ? "?…" : "") + (u.hash ? "#…" : "");
    } catch { return v === "" ? '""' : "非完整 URL（原文隐藏）"; }
  }
  const flagText = v => [true, false, 0, 1, "true", "false", "0", "1", ""].includes(v) ? JSON.stringify(v) : type(v);
  function snapshot(obj) {
    let budget = 1200;
    function visit(v, path, depth) {
      const key = path.split(".").pop();
      if (path === "response.data.data.dr" && Array.isArray(v)) return v.slice(0, 8).map(domain);
      if (path === "response.data.isReviewPkg") return typeof v === "boolean" ? v : flagText(v);
      if (/token|secret|key|passw|auth|cookie|session|credential|account|email|phone|address|blacklist|whitelist|user.?id|device.?id|^id$|(?:Id|Ids|ID|IDs)$|^ip$/i.test(key)) return "[已脱敏]";
      if (v === null || typeof v === "boolean" || typeof v === "number") return v;
      if (typeof v === "string") return v ? "[字符串已脱敏，长度 " + v.length + "]" : "";
      if (depth >= 6 || budget <= 0) return "[已截断]";
      const array = Array.isArray(v);
      const out = array ? [] : Object.create(null);
      const entries = Object.entries(v);
      for (let i = 0; i < entries.length; i++) {
        if (--budget < 0 || i >= (array ? 12 : 256)) {
          if (array) out.push("[其余项已省略]"); else out["…"] = "[其余字段已省略]";
          break;
        }
        const [k, value] = entries[i];
        if (!array && !/^[a-zA-Z_][a-zA-Z0-9_]{0,79}$/.test(k)) { out["…"] = "[动态键已隐藏]"; continue; }
        out[k] = visit(value, path + "." + k, depth + 1);
      }
      return out;
    }
    return JSON.stringify(visit(obj, "response", 0), null, 2);
  }
  window.createStrategyReport = function (api) {
    const source = document.getElementById("strategy-source"), fields = document.getElementById("strategy-fields");
    const json = document.getElementById("strategy-json");
    const copy = document.getElementById("strategy-copy-user"), hint = document.getElementById("strategy-user-source");
    const manual = document.getElementById("strategy-manual-user");
    let userID = "", originHint = "";
    function setUser(id, label, description) {
      userID = id; originHint = description;
      copy.disabled = !id; copy.textContent = label; hint.textContent = description;
      manual.value = ""; manual.hidden = true;
    }
    function scalarID(v) {
      if (typeof v === "string") return v.trim();
      return Number.isSafeInteger(v) ? String(v) : "";
    }
    function selectUser(p, requestID) {
      // Only inspect current-user fields, never lists of users or the customer-service account.
      for (const [base, obj] of [["response.data", p], ["response.data.userInfo", p?.userInfo],
        ["response.data.data", p?.data], ["response.data.data.userInfo", p?.data?.userInfo]]) {
        for (const key of ["userId", "userid", "userID", "user_id"]) {
          const id = scalarID(obj?.[key]);
          if (id) return setUser(id, "复制策略返回的 User ID", "取自 " + base + "." + key);
        }
      }
      const id = scalarID(requestID);
      setUser(id, id ? "复制策略请求使用的 User ID" : "复制策略返回的 User ID",
        id ? "未读到返回的 User ID；按钮复制本次请求的 http_headers.user_id（来自认证接口）。" : "本次未取得 User ID。");
    }
    copy.addEventListener("click", async () => {
      const value = userID;
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
        if (userID === value) hint.textContent = "已复制。" + originHint;
      } catch {
        if (userID !== value) return;
        manual.hidden = false; manual.value = value; manual.focus(); manual.select();
        hint.textContent = "系统未允许自动复制，请长按下方 ID 复制。" + originHint;
      }
    });
    let pathLine = "配置接口尚未返回";
    const endpoint = "POST " + api.config.strategyPath;
    return {
      failed() {
        setUser("", "复制策略返回的 User ID", "本次策略请求失败。");
        source.textContent = endpoint + "：本次请求失败；下方若有 JSON，为最近一次成功解密的响应。";
      },
      inspect(event) {
        if (event.kind === "settings") {
          const item = Array.isArray(event.items) && event.items.find(v => v?.name === "app_ext_data");
          const value = item?.data?.config_h5app_urlpath;
          pathLine = "配置（不在策略 JSON 内）\nsettings.items.find(x => x.name === 'app_ext_data')?.data?.config_h5app_urlpath\n"
            + (!item ? "找不到 app_ext_data" : slug(value) ? "通过：" + value.slice(0, 120) + " [string]"
              : "未通过：" + (typeof value === "string" && /^[a-zA-Z0-9_ /.-]{0,120}$/.test(value) ? JSON.stringify(value) + " " : "")
                + type(value) + "；需要非空路径段，仅限字母、数字、_、-");
          return;
        }
        const r = event.envelope, p = r.data, flag = p?.isReviewPkg, dr = p?.data?.dr;
        if (r.code === 0) selectUser(p, event.requestUserID);
        else setUser("", "复制策略返回的 User ID", "本次策略请求未成功。");
        const lines = ["策略：response = 解密后的 JSON；policy = response.data",
          "response.code = " + (typeof r.code === "number" ? r.code : flagText(r.code)) + " [" + type(r.code) + "]（要求数字 0）",
          "response.data = " + type(p) + "；response.data.data = " + type(p?.data),
          "response.data.isReviewPkg = " + flagText(flag) + " [" + type(flag) + "] → "
            + (flag === true ? "进入协议分支" : flag === false ? "进入活动分支" : "未通过：要求 boolean，不接受字符串"),
          pathLine, "策略：response.data.data.dr = " + type(dr) + (Array.isArray(dr) ? "，长度 " + dr.length : "")];
        if (flag !== false) lines.push("以下活动入口字段本次不参与分流。");
        for (const [i, name, protocols, fallback] of [[0, "活动页", ["https:"]], [1, "消息服务", ["https:", "wss:"], api.config.messagingURL],
          [2, "事件服务", ["https:"], api.config.eventsURL]]) {
          const raw = Array.isArray(dr) ? dr[i] : undefined, actual = raw || fallback;
          const url = api.validURL(actual, protocols);
          const valid = url && (i !== 0 || (!url.search && !url.hash && url.origin !== location.origin));
          lines.push("response.data.data.dr[" + i + "] (" + name + ") = " + domain(raw) + " [" + type(raw) + "]"
            + (!raw && fallback ? " → 使用配置默认值 " + domain(fallback) : "")
            + (flag === false ? (valid ? " · 通过" : " · 未通过") : " · 未使用"));
        }
        lines.push("response.data.userServiceAccountId（可选客服标识）：" + type(p?.userServiceAccountId)
          + "；不用于决定分流，缺失不阻塞启动。");
        source.textContent = endpoint + " · 最近一次解密响应（" + new Date().toLocaleTimeString() + "）";
        fields.textContent = lines.join("\n\n");
        json.textContent = snapshot(r);
      }
    };
  };
})();
