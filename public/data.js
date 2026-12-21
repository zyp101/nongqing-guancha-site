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

  // 像元长势当前数据源（最新期与历史期均从 GitHub raw 的 pixel_growth_history/<period>/ 加载）；切换期次时清掉 pg: 缓存
  var pixelBase = "data/pixel-growth/";
  var pixelVer = "";
  function pixelGet(key, rel) {
    var base = pixelBase;
    var ck = "pg:" + base + "|" + key;
    if (!cache[ck]) {
      var extra = pixelVer;
      cache[ck] = verP.then(function (v) {
        var path = base + rel;
        var q = [];
        if (base.indexOf("http") !== 0 && v && v.build) q.push("v=" + encodeURIComponent(String(v.build)));
        if (extra) q.push("v=" + encodeURIComponent(String(extra)));
        if (q.length) path += (path.indexOf("?") >= 0 ? "&" : "?") + q.join("&");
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

/* 详细：地图作物下拉框后的详细计算结果（读取平台像元长势数据） */
(function(){var s=document.createElement('script');s.src='pixel-pilot.js?v=20261218baf68298';s.defer=true;document.head.appendChild(s);})();

/* 物候期 KPI：按需加载，不改变现有地图与数据链路 */
(function(){var l=document.createElement('link');l.rel='stylesheet';l.href='phenology-kpi.css?v=20261218baf68298';document.head.appendChild(l);var s=document.createElement('script');s.src='phenology-kpi.js?v=20261218baf68298';s.defer=true;document.head.appendChild(s);})();

/* 县级 NDVI 历年同期曲线：按需加载，县级选中后才拉取对应县 JSON */
(function(){var l=document.createElement('link');l.rel='stylesheet';l.href='ndvi-curve.css?v=20261218baf68298';document.head.appendChild(l);var s=document.createElement('script');s.src='ndvi-curve.js?v=20261218baf68298';s.defer=true;document.head.appendChild(s);})();











/* 灾害监测：顶部模式页签（长势监测 / 灾害监测），按需加载 */
(function(){var l=document.createElement('link');l.rel='stylesheet';l.href='disaster-monitor.css?v=20261218baf68298';document.head.appendChild(l);var s=document.createElement('script');s.src='disaster-monitor.js?v=20261218baf68298';s.defer=true;document.head.appendChild(s);})();
