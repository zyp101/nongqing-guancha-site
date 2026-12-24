/* 时间显示统一工具：所有带时区的时间先转 Asia/Shanghai（北京时间）再展示。
   无时区的日期时间（如 Open-Meteo current.time）按北京时间解释；纯日期原样返回。 */
(function () {
  "use strict";

  function parse(value) {
    if (value == null || value === "") return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    var s = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      var d0 = new Date(s + "T00:00:00+08:00");
      return isNaN(d0.getTime()) ? null : d0;
    }
    s = s.replace(" ", "T");
    if (!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) s += "+08:00";
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  var partsFmt = null;
  try {
    partsFmt = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    });
  } catch (e) { partsFmt = null; }

  function partsOf(d) {
    if (partsFmt) {
      var out = {};
      partsFmt.formatToParts(d).forEach(function (p) { out[p.type] = p.value; });
      if (out.hour === "24") out.hour = "00";
      return { y: out.year, m: out.month, d: out.day, h: out.hour, mi: out.minute };
    }
    // 极老浏览器兜底：按 UTC+8 手动偏移
    var t = new Date(d.getTime() + 8 * 3600000);
    function p2(n) { return ("0" + n).slice(-2); }
    return { y: String(t.getUTCFullYear()), m: p2(t.getUTCMonth() + 1), d: p2(t.getUTCDate()),
      h: p2(t.getUTCHours()), mi: p2(t.getUTCMinutes()) };
  }

  function fmtDateTime(value) {
    var d = parse(value);
    if (!d) return "—";
    var p = partsOf(d);
    return p.y + "-" + p.m + "-" + p.d + " " + p.h + ":" + p.mi;
  }

  function fmtDate(value) {
    if (value == null || value === "") return "—";
    var s = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var d = parse(s);
    if (!d) return "—";
    var p = partsOf(d);
    return p.y + "-" + p.m + "-" + p.d;
  }

  function ageHours(value, now) {
    var d = parse(value);
    if (!d) return null;
    var base = now == null ? Date.now() : (now instanceof Date ? now.getTime() : now);
    return (base - d.getTime()) / 3600000;
  }

  window.NQTime = { parse: parse, fmtDateTime: fmtDateTime, fmtDate: fmtDate, ageHours: ageHours };
})();

/* 数据访问层：按省拆分 + 版本参数 + 请求去重 + 定时刷新
   全国首屏只取省级摘要；省市下钻再取该省文件；同一文件只请求一次。
   每 6 小时检查一次 version.json，发现新构建则清空缓存并通知页面重绘；手动刷新可强制跳过版本比对。 */
(function () {
  "use strict";

  var REFRESH_MS = 6 * 60 * 60 * 1000;
  var cache = {};
  var ver = null;
  var lastCheck = Date.now();

  function loadVersion() {
    return fetch("data/version.json?_=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  function vurl(path, v) {
    var b = v && (v.build || v.maoqing || v.generated_at);
    return b ? path + (path.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(String(b)) : path;
  }

  function fetchJSON(path, v) {
    return fetch(vurl(path, v)).then(function (r) {
      if (!r.ok) throw new Error(path + " HTTP " + r.status);
      return r.json();
    });
  }

  // 像元长势当前数据源（最新期与历史期均从同源 pixel-growth / 历史期目录加载）。
  // 关键：首轮请求等到地图模块确定期次数据源后再发出，避免地图渲染、全国面板、
  // 灾害模块各自用不同版本参数重复拉取 meta/admin_index（原来各拉两遍）。
  var pixelBase = "data/pixel-growth/";
  var pixelVer = "";
  var pixelSourceWaiters = [];
  var pixelSourceReady = new Promise(function (res) { pixelSourceWaiters.push(res); });
  function markPixelSourceReady() {
    while (pixelSourceWaiters.length) pixelSourceWaiters.shift()();
  }
  // 兜底：若地图脚本异常未设置数据源，2 秒后也放行，避免其他面板永久空白。
  setTimeout(markPixelSourceReady, 2000);
  function pixelGet(key, rel) {
    var ck = "pg:" + key;
    if (!cache[ck]) {
      cache[ck] = pixelSourceReady.then(function () { return verP; }).then(function (v) {
        var base = pixelBase;
        var path = base + rel;
        // 单一版本参数：期次版本优先，否则用站点构建版本，避免出现两个 v= 导致缓存键分裂
        var qv = pixelVer || (base.indexOf("http") !== 0 && v && v.build);
        if (qv) path += (path.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(String(qv));
        return fetch(path).then(function (r) {
          if (!r.ok) throw new Error(path + " HTTP " + r.status);
          return r.json();
        });
      }).catch(function (e) { delete cache[ck]; throw e; });
    }
    return cache[ck];
  }

  var verP = loadVersion().then(function (v) { ver = v || {}; return ver; });

  function get(key, path) {
    if (!cache[key]) {
      cache[key] = verP.then(function (v) { return fetchJSON(path, v); })
        .catch(function (e) { delete cache[key]; throw e; });
    }
    return cache[key];
  }

  // 检查版本；有新构建时清空缓存并派发 dataupdate，由各模块重新拉取渲染
  function refresh(force) {
    lastCheck = Date.now();
    return loadVersion().then(function (v) {
      if (!v) return false;
      var same = ver && String(v.build || "") === String(ver.build || "");
      if (same && !force) { ver = v; return false; }
      ver = v;
      verP = Promise.resolve(v);
      cache = {};
      window.dispatchEvent(new Event("dataupdate"));
      return true;
    });
  }

  window.NQData = {
    version: verP,
    refresh: refresh,
    refreshMs: REFRESH_MS,
    lastCheck: function () { return lastCheck; },
    maoqingSummary: function () { return get("m:summary", "data/maoqing/province.json"); },
    maoqingProv: function (prov) { return get("m:" + prov, "data/maoqing/" + prov + ".json"); },
    // 分作物像元级长势（主展示口径）：全国 meta / 省级索引 / 各省市县统计
    // 默认读取 data/pixel-growth/；启动时会读期次清单并切换到 latest_base（GitHub raw 或 R2）
    setPixelSource: function (base, verKey, force) {
      base = base || "data/pixel-growth/";
      if (base.slice(-1) !== "/") base += "/";
      var changed = pixelBase !== base || (verKey && pixelVer !== String(verKey));
      pixelBase = base;
      pixelVer = verKey ? String(verKey) : "";
      if (changed || force) {
        Object.keys(cache).forEach(function (k) { if (k.indexOf("pg:") === 0) delete cache[k]; });
      }
      markPixelSourceReady();
      return changed;
    },
    pixelSource: function () { return pixelBase; },
    pixelHistory: function () {
      return fetch("data/pixel-growth-history.json?_=" + Date.now(), { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    },
    pixelMeta: function () { return pixelGet("meta", "meta.json"); },
    pixelAdminIndex: function () { return pixelGet("admin-index", "admin_index.json"); },
    pixelAdminProv: function (prov) { return pixelGet("admin:" + prov, "admin/" + prov + ".json"); },
    climateProv: function (prov) { return get("c:" + prov, "data/climate/" + prov + ".json"); },
    nationalClimate: function () { return get("c:national", "data/climate/national.json"); },
    // 县级农事历/物候表：与行政区索引共用版本参数，构建更新后自动失效
    phenologyCounty: function () { return get("p:county", "data/phenology-county.json"); },
    // 行政区名称/中心点索引：搜索框首次使用时懒加载
    centroids: function () { return get("centroids", "data/centroids.json"); }
  };

  setInterval(function () { refresh(true); }, REFRESH_MS);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && Date.now() - lastCheck >= REFRESH_MS) refresh(true);
  });

  // 平台 CDN 对所有资源强制 no-store，用 Service Worker 接管同源缓存
  if ("serviceWorker" in navigator &&
      (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" }).then(function (reg) {
        if (reg && reg.update) reg.update().catch(function () {});
      }).catch(function (e) {
        console.warn("Service Worker 注册失败：", e);
      });
    });
  }
})();

/* 辅助模块延迟到首屏地图/核心数据出图后再加载，避免与 echarts、省界和像元基础数据抢带宽。
   这些模块各自带固定版本参数，由 bump_versions.py 随外壳指纹统一更新；若已存在不会被重复注入。 */
(function () {
  var started = false;
  function loadAux() {
    if (started) return;
    started = true;
    var links = [
<<<<<<< HEAD
      ["phenology-kpi.css?v=202612183b214d05", "phenology-kpi"],
      ["ndvi-curve.css?v=202612183b214d05", "ndvi-curve"],
      ["disaster-monitor.css?v=202612183b214d05", "disaster-monitor"],
      ["monitoring-views.css?v=202612183b214d05", "monitoring-views"]
=======
      ["phenology-kpi.css?v=202612189f6e5c9c", "phenology-kpi"],
      ["ndvi-curve.css?v=202612189f6e5c9c", "ndvi-curve"],
      ["disaster-monitor.css?v=202612189f6e5c9c", "disaster-monitor"],
      ["monitoring-views.css?v=202612189f6e5c9c", "monitoring-views"]
>>>>>>> 241589d0 (chore(climate): 每日刷新农业气象/气候快照)
    ];
    links.forEach(function (x) {
      var l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = x[0];
      document.head.appendChild(l);
    });
    var scripts = [
<<<<<<< HEAD
      "phenology-kpi.js?v=202612183b214d05",
      "ndvi-curve.js?v=202612183b214d05",
      "disaster-monitor.js?v=202612183b214d05",
      "monitoring-views.js?v=202612183b214d05",
      "pixel-pilot.js?v=202612183b214d05"
=======
      "phenology-kpi.js?v=202612189f6e5c9c",
      "ndvi-curve.js?v=202612189f6e5c9c",
      "disaster-monitor.js?v=202612189f6e5c9c",
      "monitoring-views.js?v=202612189f6e5c9c",
      "pixel-pilot.js?v=202612189f6e5c9c"
>>>>>>> 241589d0 (chore(climate): 每日刷新农业气象/气候快照)
    ];
    scripts.forEach(function (src) {
      var s = document.createElement("script");
      s.src = src;
      s.defer = true;
      document.head.appendChild(s);
    });
  }
  var kicked = false;
  function kick() {
    if (kicked) return;
    kicked = true;
    var run = function () { setTimeout(loadAux, 120); };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1500 });
    else setTimeout(run, 220);
  }
  // 首屏地图出图（mapready）后再加载辅助模块；若地图异常，最多等到页面 load 后 1.2 秒
  window.addEventListener("mapready", kick, { once: true });
  if (document.readyState === "complete") setTimeout(kick, 1200);
  else window.addEventListener("load", function () { setTimeout(kick, 1200); }, { once: true });
})();

/* 统一“口径与方法说明”弹窗：公开端仅提示“请联系开发者”，详细内容见数据维护后台内部 */
(function () {
  var modal = document.getElementById("nqMethodModal");
  if (!modal) return;
  function open() {
    modal.hidden = false;
    document.body.classList.add("nq-method-open");
    var c = modal.querySelector(".nq-method-close");
    if (c && c.focus) c.focus();
  }
  function close() {
    modal.hidden = true;
    document.body.classList.remove("nq-method-open");
  }
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("[data-method-open]")) {
      e.preventDefault();
      open();
      return;
    }
    if (t.closest("[data-method-close]")) {
      e.preventDefault();
      close();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !modal.hidden) close();
  });
  window.NQOpenMethod = open;
})();
