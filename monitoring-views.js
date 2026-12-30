/* 农情观察 · 子视图与农业气象模块
   在现有“长势监测 / 灾害监测”下增加子视图，并新增一级模块“农业气象”：
   - 长势监测：物候进度、苗情分级（弱苗识别）
   - 灾害监测：核查优先序、灾损与恢复、淹没分析
   - 农业气象：墒情与灌溉、积温与无霜期、越冬条件
   全部基于站点现有数据与 data/agromet/provinces.json，不改变原有主地图口径。 */
(function () {
  "use strict";
  if (window.__nqMonitoringViews) return;
  window.__nqMonitoringViews = true;

  var PROV_NAME = {
    "11": "北京市", "12": "天津市", "13": "河北省", "14": "山西省", "15": "内蒙古自治区",
    "21": "辽宁省", "22": "吉林省", "23": "黑龙江省", "31": "上海市", "32": "江苏省",
    "33": "浙江省", "34": "安徽省", "35": "福建省", "36": "江西省", "37": "山东省",
    "41": "河南省", "42": "湖北省", "43": "湖南省", "44": "广东省", "45": "广西壮族自治区",
    "46": "海南省", "50": "重庆市", "51": "四川省", "52": "贵州省", "53": "云南省",
    "54": "西藏自治区", "61": "陕西省", "62": "甘肃省", "63": "青海省", "64": "宁夏回族自治区",
    "65": "新疆维吾尔自治区", "71": "台湾省", "81": "香港特别行政区", "82": "澳门特别行政区"
  };
  var SUBS = {
    growth: [["overview", "长势总览"], ["phenology", "物候进度"], ["seedling", "苗情分级"], ["trend", "长期趋势"]],
    disaster: [["overview", "灾害总览"]],
    agromet: [["soil", "墒情与灌溉"], ["thermal", "积温与无霜期"]]
  };
  var TYPE_SHORT = { drought: "干旱", heat: "高温", flood: "渍涝", freeze: "冻害" };
  var LEVEL_NAME = { 3: "严重", 2: "预警", 1: "关注" };
  var LEVEL_CLS = { 3: "bad", 2: "warn", 1: "mid", 0: "gray" };
  var PH_XUN = ["上旬", "中旬", "下旬"];
  // 物候与灾情影响评估仅采用主要农作物和大宗经济作物。
  var MAJOR_PH = {
    "冬小麦": 1, "春小麦": 1, "玉米": 1, "春玉米": 1, "夏玉米": 1, "秋玉米": 1, "大豆": 1, "春大豆": 1, "夏大豆": 1,
    "油菜": 1, "中稻和一季晚稻": 1, "中稻": 1, "水稻": 1, "早稻": 1, "双季晚稻": 1,
    "马铃薯": 1, "甘薯": 1, "花生": 1, "棉花": 1, "甘蔗": 1
  };
  var STAGE_SENS = {
    freeze: {
      high: ["播种期", "出苗期", "三叶期", "苗期", "幼苗期", "分蘖期", "返青期", "起身期", "拔节期", "孕穗期", "抽穗期", "开花期", "扬花期", "灌浆期", "乳熟期", "现蕾期", "蕾薹期", "抽薹期", "移栽期", "插秧期", "缓苗期", "发根缓苗期", "还苗期", "抽雄期", "抽丝期", "结荚期", "鼓粒期", "花铃期", "坐果期", "结果期", "果实膨大期", "开花下针期", "萌芽期", "春茶期"],
      low: ["成熟期", "完熟期", "蜡熟期", "收获期", "采收期", "非生长期", "休眠期", ""]
    },
    drought: {
      high: ["播种期", "出苗期", "三叶期", "苗期", "幼苗期", "分蘖期", "返青期", "起身期", "拔节期", "孕穗期", "抽穗期", "开花期", "扬花期", "灌浆期", "乳熟期", "抽雄期", "抽丝期", "结荚期", "鼓粒期", "现蕾期", "开花下针期", "结铃期", "花铃期", "坐果期", "结果期", "果实膨大期", "块根膨大期", "块茎形成期", "块茎膨大期", "薯块膨大期", "茎叶旺长期", "伸长期", "蕾薹期", "抽薹期", "分枝期", "发棵期", "莲座期", "结球期"],
      low: ["越冬期", "休眠期", "成熟期", "完熟期", "蜡熟期", "收获期", "采收期", "非生长期", ""]
    },
    heat: {
      high: ["孕穗期", "抽穗期", "开花期", "扬花期", "灌浆期", "乳熟期", "抽雄期", "抽丝期", "结荚期", "鼓粒期", "现蕾期", "花铃期", "开花下针期", "结铃期", "坐果期", "结果期", "果实膨大期", "花芽分化期", "块茎膨大期", "薯块膨大期", "淀粉积累期", "吐絮期"],
      low: ["越冬期", "休眠期", "成熟期", "完熟期", "蜡熟期", "收获期", "采收期", "非生长期", ""]
    },
    flood: {
      high: ["播种期", "出苗期", "三叶期", "苗期", "幼苗期", "分蘖期", "返青期", "拔节期", "孕穗期", "抽穗期", "开花期", "扬花期", "灌浆期", "乳熟期", "抽雄期", "抽丝期", "结荚期", "鼓粒期", "现蕾期", "花铃期", "开花下针期", "坐果期", "结果期", "果实膨大期", "块根膨大期", "块茎形成期", "块茎膨大期", "薯块膨大期", "移栽期", "插秧期", "缓苗期", "发根缓苗期", "还苗期"],
      low: ["越冬期", "休眠期", "成熟期", "完熟期", "蜡熟期", "收获期", "采收期", "非生长期", ""]
    }
  };

  var cache = {};
  var S = {
    top: "growth",
    sub: { growth: "overview", disaster: "overview", agromet: "soil" },
    origBadge: "",
    phenoProv: "",
    phenoCrop: "",
    phenoIndex: null,
    seedCrop: "",
    seedProv: "",
    seedGrade: "all",
    trendCrop: "",
    trendDrill: null,
    priType: "all",
    priMin: 0,
    dmgType: "drought",
    dmgPrev: "",
    soilProv: "",
    waterProv: ""
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }
  function fmt(n, d) {
    if (n == null || isNaN(Number(n))) return "—";
    var x = Number(n);
    return x.toFixed(d == null ? 1 : d);
  }
  function signed(n, d) {
    if (n == null || isNaN(Number(n))) return "—";
    var x = Number(n);
    return (x > 0 ? "+" : "") + x.toFixed(d == null ? 1 : d);
  }
  function pct(n) { return n == null ? "—" : (Number(n) * 100).toFixed(0) + "%"; }
  // 使用脚本自带的构建版本参数作为数据缓存键，避免每次请求生成 Date.now() 新 URL 撑爆 Service Worker 缓存。
  var ASSET_VER = (function () {
    try {
      var src = (document.currentScript && document.currentScript.src) || "";
      var m = src.match(/[?&]v=([^&#]+)/);
      return m ? decodeURIComponent(m[1]) : "";
    } catch (e) { return ""; }
  })();
  function bust(url) {
    if (!ASSET_VER) return url;
    return url + (url.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(ASSET_VER);
  }
  function fetchJSON(url) {
    return fetch(bust(url), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(url + " HTTP " + r.status);
      return r.json();
    });
  }
  function cached(key, fn) {
    if (!cache[key]) {
      cache[key] = fn().catch(function (e) { delete cache[key]; throw e; });
    }
    return cache[key];
  }
  function setLoading(el, text) {
    el.innerHTML = '<div class="nq-inner"><div class="nq-loading">' + esc(text || "加载中…") + "</div></div>";
  }
  function setError(el, e) {
    el.innerHTML = '<div class="nq-inner"><div class="nq-error">数据加载失败：' + esc((e && e.message) || e || "未知错误") + "</div></div>";
  }
  function pageHead(title, sub) {
    return '<div class="nq-page-head"><div><h2>' + esc(title) + '</h2><p class="nq-page-sub">' + sub + "</p></div></div>";
  }
  function kpi(label, val, sub, cls) {
    return '<div class="nq-kpi ' + (cls || "") + '"><span>' + esc(label) + "</span><b>" + esc(val) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>";
  }
  function badge(text, cls) { return '<span class="nq-badge ' + (cls || "gray") + '">' + esc(text) + "</span>"; }
  function bars(items, opts) {
    opts = opts || {};
    if (!items || !items.length) return '<div class="nq-empty">暂无数据</div>';
    var max = opts.max || 0;
    items.forEach(function (it) { var v = Math.abs(Number(it.value) || 0); if (v > max) max = v; });
    if (!max) max = 1;
    return '<div class="nq-bars">' + items.map(function (it) {
      var v = Number(it.value) || 0;
      var w = Math.max(v !== 0 ? 2 : 0, Math.abs(v) / max * 100);
      return '<div class="nq-bar-row"><span class="nq-bar-label" title="' + esc(it.label) + '">' + esc(it.label) + '</span>' +
        '<span class="nq-bar-track"><i class="nq-bar-fill ' + (it.cls || opts.cls || "") + '" style="width:' + w.toFixed(1) + '%"></i></span>' +
        '<span class="nq-bar-val">' + esc(it.text != null ? it.text : fmt(v, opts.digits == null ? 0 : opts.digits)) + "</span></div>";
    }).join("") + "</div>";
  }
  function table(headers, rows, opts) {
    opts = opts || {};
    if (!rows || !rows.length) return '<div class="nq-empty">' + esc(opts.empty || "暂无数据") + "</div>";
    return '<div class="nq-table-wrap' + (opts.fill ? ' nq-table-fill' : '') + '" style="' + (opts.maxHeight ? "max-height:" + opts.maxHeight + "px" : "") + '"><table class="nq-table"><thead><tr>' +
      headers.map(function (h) { return "<th" + (h.num ? ' class="num"' : "") + ">" + esc(h.label || h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) {
        return "<tr>" + r.map(function (c, i) {
          var isNum = headers[i] && headers[i].num;
          return '<td class="' + (isNum ? "num" : "") + '">' + (c == null ? "—" : c) + "</td>";
        }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
  }
  function stackBar(parts) {
    var total = parts.reduce(function (a, p) { return a + (Number(p.value) || 0); }, 0);
    if (!total) return '<div class="nq-empty">暂无数据</div>';
    return '<div class="nq-stack">' + parts.map(function (p) {
      var w = (Number(p.value) || 0) / total * 100;
      return '<i style="width:' + w.toFixed(1) + '%;background:' + p.color + '" title="' + esc(p.label + " " + p.value) + '"></i>';
    }).join("") + '</div><div class="nq-stack-legend">' + parts.map(function (p) {
      return '<span><i style="background:' + p.color + '"></i>' + esc(p.label) + " <b>" + (p.value || 0) + "</b></span>";
    }).join("") + "</div>";
  }

  // ---------- 基础数据缓存 ----------
  function ensureCentroids() {
    return cached("centroids", function () { return fetchJSON("data/centroids.json"); });
  }
  function ensurePhenology() {
    return cached("phenology", function () { return fetchJSON("data/phenology-county.json"); });
  }
  function ensureAlerts() {
    return cached("alerts", function () { return fetchJSON("data/disaster/alerts.json"); });
  }
  function alertsCutoffText(alerts) {
    var t = (alerts && alerts.data_timing) || {};
    var era = t.era5_land_cutoff || (alerts && alerts.era_cutoff) || "";
    var imerg = t.imerg_cutoff || (alerts && alerts.imerg_cutoff) || "";
    var parts = [];
    if (era) parts.push("ERA5-Land 截至 " + era);
    if (imerg) parts.push("IMERG 截至 " + imerg);
    return parts.length ? parts.join("；") + "（每日刷新）" : "—";
  }
  function ensureSoil() {
    return cached("soil", function () { return fetchJSON("data/disaster/soil_moisture.json"); });
  }
  function ensureWater() {
    return cached("water", function () { return fetchJSON("data/disaster/water_area.json"); });
  }
  function ensureAgromet() {
    return cached("agromet", function () { return fetchJSON("data/agromet/provinces.json"); });
  }
  function ensureTrend() {
    return cached("trend", function () { return fetchJSON("data/long-term-trend/index.json"); });
  }
  function ensureTrendCrop(cropKey) {
    return cached("trendCrop:" + cropKey, function () {
      return fetchJSON("data/long-term-trend/index-" + cropKey + ".json").catch(function () {
        return ensureTrend().then(function (data) {
          var c = data && data.crops && data.crops[cropKey];
          return c && c.counties ? c : { crop: cropKey, name: (c && c.name) || cropKey, counties: [] };
        });
      });
    });
  }
  function ensureTrendCounty(gb) {
    var id = String(gb || "");
    if (id.length === 6) id = "156" + id;
    return cached("trendCounty:" + id, function () { return fetchJSON("data/long-term-trend/counties/" + id + ".json"); });
  }
  function ensureGrowthAdmin() {
    return cached("growthAdmin", function () {
      return Promise.all([
        fetchJSON("data/pixel-growth/meta.json"),
        fetchJSON("data/pixel-growth/admin_index.json")
      ]).then(function (rs) {
        var meta = rs[0], idx = rs[1];
        var provSet = {};
        Object.keys(idx.crops || {}).forEach(function (k) {
          var p = (idx.crops[k] && idx.crops[k].provinces) || {};
          Object.keys(p).forEach(function (gb) { provSet[String(gb).slice(3, 5)] = 1; });
        });
        var provs = Object.keys(provSet).sort();
        return Promise.all(provs.map(function (p) {
          return fetchJSON("data/pixel-growth/admin/" + p + ".json").catch(function () { return null; });
        })).then(function (files) {
          var crops = {};
          Object.keys(idx.crops || {}).forEach(function (k) {
            crops[k] = { key: k, name: idx.crops[k].name || k, counties: [] };
          });
          files.forEach(function (f) {
            if (!f || !f.crops) return;
            Object.keys(f.crops).forEach(function (k) {
              var obj = f.crops[k];
              var cs = obj.counties || {};
              if (!crops[k]) crops[k] = { key: k, name: k, counties: [] };
              Object.keys(cs).forEach(function (gb) {
                var r = cs[gb];
                crops[k].counties.push({
                  gb: gb, name: r.name || gb, prov: r.prov || String(gb).slice(3, 5),
                  value: r.value, grade: r.grade, cls: r.cls, valid_px: r.valid_px,
                  prior_px: r.prior_px, area_wanmu: r.area_wanmu, class_px: r.class_px,
                  no_data: !!r.no_data, reason: r.reason || ""
                });
              });
            });
          });
          var byCounty = {};
          files.forEach(function (f) {
            if (!f || !f.crops) return;
            Object.keys(f.crops).forEach(function (k) {
              var cs = f.crops[k].counties || {};
              Object.keys(cs).forEach(function (gb) {
                var r = cs[gb];
                if (!byCounty[gb]) byCounty[gb] = { gb: gb, name: r.name || gb, prov: r.prov || String(gb).slice(3, 5), crops: {} };
                byCounty[gb].crops[k] = { value: r.value, cls: r.cls, grade: r.grade, valid_px: r.valid_px, area_wanmu: r.area_wanmu, no_data: !!r.no_data, reason: r.reason || "" };
              });
            });
          });
          return { meta: meta, index: idx, crops: crops, byCounty: byCounty, provs: provs };
        });
      });
    });
  }

  // ---------- 通用计算 ----------
  function getXunInfo() {
    var d = new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    var x = day <= 10 ? 0 : (day <= 20 ? 1 : 2);
    return { month: m, day: day, xun: x, idx: (m - 1) * 3 + x, label: m + "月" + PH_XUN[x] };
  }
  function periodScore(p) {
    var a = String(p || "").split("-");
    var y = parseInt(a[0] || "0", 10), m = parseInt(a[1] || "0", 10), x = a[2] || "";
    return y * 10000 + m * 100 + (x === "2" ? 2 : x === "3" ? 3 : x === "H2" ? 3 : x === "H1" ? 2 : 1);
  }
  function nameOf(gb, centroids, fallback) {
    if (!gb) return fallback || "—";
    var c = centroids && (centroids[gb] || centroids[String(gb).replace(/^156/, "")]);
    return (c && c.name) || fallback || gb;
  }
  function provOfGb(gb) { return String(gb || "").replace(/^156/, "").slice(0, 2); }
  function classifyStageSens(type, stage) {
    var rule = STAGE_SENS[type] || STAGE_SENS.drought;
    var s = String(stage || "");
    if (!s || rule.low.indexOf(s) >= 0) return 0;
    if (rule.high.indexOf(s) >= 0) return 2;
    return 1;
  }
  function countyCropImpact(ph, gb, typeKeys, slotIdx) {
    if (!ph || !ph.county) return { active: 0, high: 0, highNames: [] };
    var rec = ph.county[String(gb || "").replace(/^156/, "")];
    if (!rec || !rec.c) return { active: 0, high: 0, highNames: [] };
    var stages = (ph.meta && ph.meta.stages) || [];
    var activeSet = {}, highSet = {};
    Object.keys(rec.c).forEach(function (name) {
      if (name === "晚稻") {
        if (rec.c["双季晚稻"]) return; // 同县已有双季晚稻记录时，晚稻不重复计数
        name = "双季晚稻";
      }
      if (!MAJOR_PH[name]) return;
      var v = rec.c[name] && rec.c[name].v;
      if (!v || slotIdx >= v.length) return;
      var sid = v[slotIdx];
      var st = (sid != null && stages[sid]) ? String(stages[sid]) : "";
      if (!st || st === "非生长期" || st === "休眠期") return;
      activeSet[name] = 1;
      for (var i = 0; i < typeKeys.length; i++) {
        if (classifyStageSens(typeKeys[i], st) === 2) { highSet[name] = 1; break; }
      }
    });
    var highNames = Object.keys(highSet);
    return { active: Object.keys(activeSet).length, high: highNames.length, highNames: highNames.slice(0, 6) };
  }

  // ---------- 导航骨架 ----------
  function buildNav() {
    if ($("nqSubnav")) return;
    var topbar = document.querySelector(".topbar");
    if (!topbar || !topbar.parentNode) return;
    var nav = document.createElement("div");
    nav.id = "nqSubnav";
    nav.className = "nq-subnav";
    nav.innerHTML = '<div class="nq-subnav-inner" id="nqSubnavInner"></div>';
    topbar.parentNode.insertBefore(nav, topbar.nextSibling);
  }
  function buildViews() {
    var footer = document.querySelector(".data-source-note");
    function add(id, cls) {
      var sec = document.createElement("section");
      sec.id = id;
      sec.className = "nq-view " + (cls || "");
      sec.hidden = true;
      document.body.insertBefore(sec, footer || null);
    }
    if (!$("nqGrowthSubView")) add("nqGrowthSubView", "nq-growth-sub");
    if (!$("nqDisasterSubView")) add("nqDisasterSubView", "nq-disaster-sub");
    if (!$("nqAgrometView")) add("nqAgrometView", "nq-agromet-view");
  }
  function addAgrometTab() {
    var tabs = $("dmModeTabs");
    if (!tabs) return;
    if (tabs.querySelector('button[data-mode="agromet"]')) return;
    var b = document.createElement("button");
    b.type = "button";
    b.setAttribute("data-mode", "agromet");
    b.textContent = "农业气象";
    tabs.appendChild(b);
  }
  function growthTabsHtml(active) {
    return [["overview", "长势总览"], ["phenology", "物候进度"], ["seedling", "苗情分级"], ["trend", "长期趋势"]].map(function (it) {
      return '<button type="button" class="nq-g-tab' + (active === it[0] ? " on" : "") + '" data-gsub="' + it[0] + '">' + it[1] + "</button>";
    }).join("");
  }
  function ensureGrowthTabsMain() {
    var panel = document.querySelector(".map-panel");
    if (!panel) return;
    var bar = $("nqGrowTabsMain");
    panel.classList.add("nq-growth-overview");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "nqGrowTabsMain";
      bar.className = "nq-growth-tabs nq-growth-tabs-inline";
      var head = panel.querySelector(".panel-head");
      if (head && head.parentNode === panel) head.insertBefore(bar, head.firstChild);
      else panel.insertBefore(bar, panel.firstChild);
    }
    bar.innerHTML = growthTabsHtml("overview");
    bar.onclick = function (ev) {
      var b = ev.target.closest ? ev.target.closest("button[data-gsub]") : null;
      if (b) switchSub("growth", b.getAttribute("data-gsub"));
    };
  }
  function subTabsHtml(top) {
    return (SUBS[top] || []).map(function (it) {
      return '<button type="button" class="nq-g-tab' + (S.sub[top] === it[0] ? " on" : "") + '" data-subtab="' + it[0] + '">' + esc(it[1]) + "</button>";
    }).join("");
  }
  function bindTopSubTabs(id, top) {
    var tb = $(id);
    if (!tb) return;
    tb.onclick = function (ev) {
      var b = ev.target.closest ? ev.target.closest("button[data-subtab]") : null;
      if (b) switchSub(top, b.getAttribute("data-subtab"));
    };
  }
  function ensureDisasterOverviewTabs() {
    var dv = $("disasterView");
    if (!dv) return;
    var grid = dv.querySelector(".nq-dm3-grid");
    if (!grid) {
      var center0 = dv.querySelector(".dm-center");
      var left0 = dv.querySelector(".dm-left");
      var right0 = dv.querySelector(".dm-right");
      if (!center0 || !left0 || !right0) return;
      grid = document.createElement("div");
      grid.className = "nq-dm3-grid";
      dv.appendChild(grid);
      grid.appendChild(left0);
      grid.appendChild(center0);
      grid.appendChild(right0);
      setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 60);
    }
    var center = dv.querySelector(".dm-center");
    if (!center) return;
    var nav = center.querySelector(".nq-dm-map-nav");
    if (!nav) {
      nav = document.createElement("div");
      nav.className = "nq-dm-map-nav";
      center.appendChild(nav);
    }
    ["dmPeriodWrap", "dmCrumbs", "dmBack"].forEach(function (id) {
      var el = $(id);
      if (el && el.parentNode !== nav) nav.appendChild(el);
    });
    var oldTop = dv.querySelector(".nq-dm-top");
    if (oldTop) oldTop.remove();
    // 灾害监测只保留总览内容：不再渲染“灾害总览 / 核查优先序 / 灾损与恢复 / 淹没分析”二级页签行
    var oldTabs = $("nqDisasterTabsMain");
    if (oldTabs) oldTabs.remove();
  }
  function renderSubnav() {
    var inner = $("nqSubnavInner");
    var nav = $("nqSubnav");
    if (S.top === "growth" || S.top === "disaster" || S.top === "agromet") {
      if (nav) nav.hidden = true;
      if (S.top === "growth") ensureGrowthTabsMain();
      return;
    }
    if (nav) nav.hidden = false;
    if (!inner) return;
    var items = SUBS[S.top] || [];
    var notes = {
      disaster: "灾害模块子视图：总览 / 核查优先序 / 灾损与恢复 / 淹没分析",
      agromet: "常规农业气象背景：墒情 / 积温与无霜期 / 越冬条件"
    };
    inner.innerHTML = items.map(function (it) {
      var on = S.sub[S.top] === it[0];
      return '<button type="button" class="nq-subbtn' + (on ? " on" : "") + '" data-sub="' + it[0] + '">' + esc(it[1]) + "</button>";
    }).join("") + '<span class="nq-subnav-note">' + esc(notes[S.top] || "") + "</span>";
    Array.prototype.forEach.call(inner.querySelectorAll("button[data-sub]"), function (b) {
      b.addEventListener("click", function () { switchSub(S.top, b.getAttribute("data-sub")); });
    });
  }
  function hideCustomSections() {
    ["nqGrowthSubView", "nqDisasterSubView", "nqAgrometView"].forEach(function (id) {
      var el = $(id); if (el) el.hidden = true;
    });
  }
  function onModuleClick(mode) {
    hideCustomSections();
    S.top = mode;
    renderSubnav();
    switchSub(mode, "overview");
  }
  function activateAgromet() {
    S.top = "agromet";
    var tabs = $("dmModeTabs");
    if (tabs) {
      Array.prototype.forEach.call(tabs.querySelectorAll("button[data-mode]"), function (b) {
        b.classList.toggle("on", b.getAttribute("data-mode") === "agromet");
      });
    }
    var main = document.querySelector("main.dashboard"); if (main) main.style.display = "none";
    var dv = $("disasterView"); if (dv) dv.hidden = true;
    disposeGrowthChart();
    hideCustomSections();
    var av = $("nqAgrometView"); if (av) av.hidden = false;
    var badge = document.querySelector(".src-badge");
    if (badge) {
      if (!S.origBadge) S.origBadge = badge.textContent;
      badge.textContent = "农业气象：Open-Meteo ERA5";
    }
    renderSubnav();
    switchSub("agromet", S.sub.agromet || "soil");
  }
  function switchSub(top, key, skipRender) {
    if (top === "agromet" && key === "winter") key = "soil";
    if (top === "disaster") key = "overview";
    S.sub[top] = key;
    disposeGrowthChart();
    renderSubnav();
    var main = document.querySelector("main.dashboard");
    var dv = $("disasterView");
    var gs = $("nqGrowthSubView");
    var ds = $("nqDisasterSubView");
    var av = $("nqAgrometView");
    hideCustomSections();
    if (top === "growth") {
      if (key === "overview") {
        if (main) main.style.display = "";
        if (dv) dv.hidden = true;
        setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 40);
      } else {
        if (main) main.style.display = "none";
        if (dv) dv.hidden = true;
        if (gs) { gs.hidden = false; if (!skipRender) renderGrowthSub(key, gs); }
      }
    } else if (top === "disaster") {
      if (main) main.style.display = "none";
      if (ds) ds.hidden = true;
      if (dv) { dv.hidden = false; ensureDisasterOverviewTabs(); }
      setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 40);
    } else if (top === "agromet") {
      if (main) main.style.display = "none";
      if (dv) dv.hidden = true;
      if (av) { av.hidden = false; if (!skipRender) renderAgrometSub(key, av); }
    }
  }
  function bindTabs() {
    var tabs = $("dmModeTabs");
    if (!tabs || tabs.__nqBound) return;
    tabs.__nqBound = true;
    tabs.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("button[data-mode]") : null;
      if (!b) return;
      var mode = b.getAttribute("data-mode");
      if (mode === "agromet") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        activateAgromet();
        return;
      }
      if (S.top === "agromet" && S.origBadge) {
        var badge = document.querySelector(".src-badge");
        if (badge) badge.textContent = S.origBadge;
      }
      setTimeout(function () { onModuleClick(mode); }, 0);
    }, true);
  }

  // ---------- 长势：左右联动视图通用 ----------
  var growthChart = null;
  var growthDemState = null;
  var geoPromise = null;
  var southSeaPromise = null;
  var INSET_BBOX = { lonMin: 104, lonMax: 123.5, latMin: 2, latMax: 23 };
  var STAGE_PALETTE = ["#df7a35", "#4f7fb8", "#2f8a4c", "#c79a2e", "#7d5ba6", "#369a97", "#c2534d", "#7f8c8d", "#6b8e23", "#c5679a", "#5d7f95", "#a9762f"];

  function disposeGrowthChart() {
    if (growthChart) {
      try { growthChart.dispose(); } catch (e) {}
      growthChart = null;
    }
    growthDemState = null;
  }
  function fadeHex(hex, alpha) {
    if (!hex || hex.charAt(0) !== "#") return "rgba(243,246,242," + alpha + ")";
    var h = hex.slice(1);
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (h.length !== 6) return "rgba(243,246,242," + alpha + ")";
    return "rgba(" + parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) + "," + parseInt(h.slice(4, 6), 16) + "," + alpha + ")";
  }
  function syncGrowthDem(dom, chart, features) {
    if (!dom || !chart || !features || !features.length) return;
    growthDemState = { dom: dom, chart: chart, features: features };
    if (!window.NQDem) return;
    var W = dom.clientWidth || 0, H = dom.clientHeight || 0;
    if (!W || !H) return;
    var cv = dom.querySelector("canvas.nq-dem-canvas");
    if (!cv) {
      cv = document.createElement("canvas");
      cv.className = "nq-dem-canvas";
      cv.setAttribute("aria-hidden", "true");
      cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;border-radius:11px";
      dom.insertBefore(cv, dom.firstChild);
    }
    var scale = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    var bw = Math.round(W * scale), bh = Math.round(H * scale);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    cv.style.width = W + "px";
    cv.style.height = H + "px";
    var ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, W, H);
    window.NQDem.paint(ctx, {
      W: W, H: H, features: features,
      geoToPixel: function (lon, lat) {
        try { return chart.convertToPixel({ seriesIndex: 0 }, [lon, lat]); } catch (e) { return null; }
      },
      blend: "source-over", opacity: 0.62
    });
  }
  function redrawGrowthDem() {
    if (!growthDemState || !growthChart || growthDemState.chart !== growthChart) return;
    if (!growthDemState.dom || !document.body.contains(growthDemState.dom)) return;
    syncGrowthDem(growthDemState.dom, growthDemState.chart, growthDemState.features);
  }
  if (window.NQDem) window.NQDem.onReady(redrawGrowthDem);
  function provCodeByName(name) {
    for (var k in PROV_NAME) if (PROV_NAME[k] === name) return k;
    return "";
  }
  function ensureProvinceGeo() {
    if (!geoPromise) {
      geoPromise = fetchJSON("geo/china_province.geojson").catch(function (e) { geoPromise = null; throw e; });
    }
    return geoPromise;
  }
  function ensureSouthSeaGeo() {
    if (!southSeaPromise) {
      southSeaPromise = fetchJSON("geo/china_south_sea.geojson").catch(function (e) { southSeaPromise = null; throw e; });
    }
    return southSeaPromise;
  }
  function renderGrowthInset(insetId) {
    var el = $(insetId || "nqSouthInset");
    if (!el) return;
    ensureSouthSeaGeo().then(function (geo) {
      var box = $(insetId || "nqSouthInset");
      if (!box) return;
      var old = box.querySelector("svg");
      if (old) old.remove();
      var svgNS = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      function px(lon) { return (lon - INSET_BBOX.lonMin) / (INSET_BBOX.lonMax - INSET_BBOX.lonMin) * 100; }
      function py(lat) { return (1 - (lat - INSET_BBOX.latMin) / (INSET_BBOX.latMax - INSET_BBOX.latMin)) * 100; }
      function toPath(ring) {
        return ring.map(function (p) { return px(p[0]).toFixed(2) + "," + py(p[1]).toFixed(2); }).join(" L") + " Z";
      }
      (geo.features || []).forEach(function (f) {
        var g = f.geometry || {};
        var rings = [];
        if (g.type === "Polygon") rings = g.coordinates;
        else if (g.type === "MultiPolygon") g.coordinates.forEach(function (poly) { rings = rings.concat(poly); });
        rings.forEach(function (ring) {
          var p = document.createElementNS(svgNS, "path");
          p.setAttribute("d", "M" + toPath(ring));
          p.setAttribute("class", "inset-island");
          svg.appendChild(p);
        });
        if (g.type === "MultiLineString") {
          g.coordinates.forEach(function (seg) {
            var p = document.createElementNS(svgNS, "path");
            p.setAttribute("d", "M" + seg.map(function (pt) {
              return px(pt[0]).toFixed(2) + "," + py(pt[1]).toFixed(2);
            }).join(" L"));
            p.setAttribute("class", "inset-dash");
            svg.appendChild(p);
          });
        }
      });
      box.appendChild(svg);
    }).catch(function () {});
  }
  function normProvCodeFromGb(gb) { return String(gb || "").slice(3, 5); }
  function normCityCodeFromGb(gb) { return String(gb || "").slice(3, 7); }
  function normCountyCodeFromGb(gb) { return String(gb || "").slice(3); }
  function isMuniProv(p) { return p === "11" || p === "12" || p === "31" || p === "50"; }
  function initDrill() { return { level: "country", prov: "", city: "", cityName: "", county: "", countyName: "" }; }
  function drillTargetProvince(p) {
    if (isMuniProv(p)) return { level: "city", prov: p, city: "*", cityName: PROV_NAME[p] || p, county: "", countyName: "" };
    return { level: "province", prov: p, city: "", cityName: "", county: "", countyName: "" };
  }
  function drillMatch(r, drill) {
    if (!drill || drill.level === "country") return true;
    if (r.prov !== drill.prov) return false;
    if (drill.level === "province") return true;
    if (drill.city && drill.city !== "*" && r.city !== drill.city) return false;
    if (drill.level === "county") return r.code === drill.county;
    return true;
  }
  function drillScopeTitle(drill) {
    if (!drill || drill.level === "country") return "全国";
    if (drill.level === "province") return PROV_NAME[drill.prov] || drill.prov;
    if (drill.level === "city") {
      if (drill.city === "*") return drill.cityName || PROV_NAME[drill.prov] || drill.prov;
      return (PROV_NAME[drill.prov] || drill.prov) + " · " + (drill.cityName || drill.city);
    }
    var base = (drill.city === "*") ? (drill.cityName || PROV_NAME[drill.prov] || drill.prov) : ((PROV_NAME[drill.prov] || drill.prov) + " · " + (drill.cityName || drill.city));
    return base + (drill.countyName ? " · " + drill.countyName : "");
  }
  function drillCrumbsHtml(drill, backId) {
    var items = [{ t: "全国", act: "country", active: !drill || drill.level === "country" }];
    if (drill && drill.prov) {
      if (drill.level === "province") {
        items.push({ t: PROV_NAME[drill.prov] || drill.prov, act: "province", active: true });
      } else if (drill.city === "*") {
        items.push({ t: drill.cityName || PROV_NAME[drill.prov] || drill.prov, act: "city", active: drill.level === "city" });
      } else {
        items.push({ t: PROV_NAME[drill.prov] || drill.prov, act: "province", active: false });
        items.push({ t: drill.cityName || drill.city, act: "city", active: drill.level === "city" });
      }
      if (drill.level === "county") items.push({ t: drill.countyName || drill.county, act: "county", active: true });
    }
    var html = '<nav class="nq-g-crumbs" aria-label="地图层级">' + items.map(function (it, i) {
      var tail = i < items.length - 1 ? '<span class="nq-crumb-sep">›</span>' : "";
      return '<button type="button" class="nq-crumb' + (it.active ? " active" : "") + '" data-crumb="' + it.act + '">' + esc(it.t) + "</button>" + tail;
    }).join("") + "</nav>";
    if (drill && drill.level !== "country" && backId) {
      html += '<button type="button" class="btn-up nq-g-up" id="' + backId + '" title="返回上一级">↑ 返回上级</button>';
    }
    return html;
  }
  function drillUpState(drill) {
    if (drill.level === "county") { drill.level = "city"; drill.county = ""; drill.countyName = ""; }
    else if (drill.level === "city") {
      if (drill.city === "*") { drill.level = "country"; drill.prov = ""; drill.city = ""; drill.cityName = ""; }
      else { drill.level = "province"; drill.city = ""; drill.cityName = ""; drill.county = ""; drill.countyName = ""; }
    } else if (drill.level === "province") {
      drill.level = "country"; drill.prov = ""; drill.city = ""; drill.cityName = "";
    }
  }
  function bindGrowthNav(el, drill, rerender, backId) {
    el.querySelectorAll("[data-crumb]").forEach(function (b) {
      b.addEventListener("click", function () {
        var a = b.getAttribute("data-crumb");
        if (a === "country") { drill.level = "country"; drill.prov = ""; drill.city = ""; drill.cityName = ""; drill.county = ""; drill.countyName = ""; }
        else if (a === "province") { drill.level = "province"; drill.city = ""; drill.cityName = ""; drill.county = ""; drill.countyName = ""; }
        else if (a === "city") { drill.level = "city"; drill.county = ""; drill.countyName = ""; }
        else if (a === "county") { drill.level = "county"; }
        rerender();
      });
    });
    var back = $(backId);
    if (back) back.addEventListener("click", function () { drillUpState(drill); rerender(); });
  }
  function geoBBox(geo) {
    var minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    function walk(c) {
      if (!c || !c.length) return;
      if (typeof c[0] === "number") {
        if (c[0] < minLon) minLon = c[0];
        if (c[0] > maxLon) maxLon = c[0];
        if (c[1] < minLat) minLat = c[1];
        if (c[1] > maxLat) maxLat = c[1];
      } else {
        for (var i = 0; i < c.length; i++) walk(c[i]);
      }
    }
    ((geo && geo.features) || []).forEach(function (f) { if (f.geometry) walk(f.geometry.coordinates); });
    if (minLon > maxLon) return [[73, 15], [135.5, 54]];
    return [[minLon - 0.25, minLat - 0.25], [maxLon + 0.25, maxLat + 0.25]];
  }
  function shortMapName(name) {
    if (!name) return "";
    var s = String(name);
    var special = { "内蒙古自治区": "内蒙古", "广西壮族自治区": "广西", "西藏自治区": "西藏", "宁夏回族自治区": "宁夏", "新疆维吾尔自治区": "新疆", "香港特别行政区": "香港", "澳门特别行政区": "澳门", "台湾省": "台湾" };
    if (special[s]) return special[s];
    s = s.replace(/特别行政区$/, "").replace(/自治区$/, "").replace(/自治州$/, "").replace(/自治县$/, "").replace(/自治旗$/, "")
      .replace(/地区$/, "").replace(/省$/, "").replace(/市$/, "").replace(/县$/, "").replace(/区$/, "").replace(/旗$/, "").replace(/盟$/, "");
    for (var i = 0; i < 2; i++) s = s.replace(/[\u4e00-\u9fa5]{2,4}族$/, "");
    return s || String(name);
  }
  var geoFileCache = {};
  function fetchGeoFile(url) {
    if (!geoFileCache[url]) {
      geoFileCache[url] = fetchJSON(url).catch(function (e) { delete geoFileCache[url]; throw e; });
    }
    return geoFileCache[url];
  }
  function loadDrillGeo(drill) {
    if (drill.level === "country") {
      return ensureProvinceGeo().then(function (g) {
        return { geo: g, level: "country", codeOf: function (f) { return normProvCodeFromGb(f.properties && f.properties.gb); } };
      });
    }
    if (drill.level === "province") {
      return fetchGeoFile("geo/city/" + drill.prov + ".geojson").then(function (g) {
        return { geo: g, level: "province", codeOf: function (f) { return normCityCodeFromGb(f.properties && f.properties.gb); } };
      });
    }
    return fetchGeoFile("geo/county/" + drill.prov + ".geojson").then(function (g) {
      var fc = g;
      if (drill.city && drill.city !== "*") {
        var feats = (g.features || []).filter(function (f) { return normCountyCodeFromGb(f.properties && f.properties.gb).slice(0, 4) === drill.city; });
        fc = { type: "FeatureCollection", features: feats };
      }
      return { geo: fc, level: drill.level, codeOf: function (f) { return normCountyCodeFromGb(f.properties && f.properties.gb); } };
    });
  }
  function drawGrowthMap(cfg) {
    cfg = cfg || {};
    disposeGrowthChart();
    renderGrowthInset(cfg.insetId || "nqSouthInset");
    var dom = $(cfg.mapId || "nqMap");
    if (!dom) return;
    var gi = cfg.geoInfo;
    if (!gi || !gi.geo || !(gi.geo.features || []).length) {
      dom.innerHTML = '<div class="nq-empty">当前层级边界加载失败</div>';
      return;
    }
    if (!window.echarts) { dom.innerHTML = '<div class="nq-empty">地图组件未加载</div>'; return; }
    var geo = gi.geo, codeOf = gi.codeOf;
    var mapName = "nq_linked_" + (cfg.cacheKey || S.sub.growth || "map") + "_" + gi.level + "_" + (drillScopeTitle(cfg.drill || {}).length) + "_" + Date.now();
    echarts.registerMap(mapName, geo);
    var gbByName = {};
    (geo.features || []).forEach(function (f) {
      var p = f.properties || {};
      if (p.name) gbByName[p.name] = codeOf(f);
    });
    var data = (geo.features || []).map(function (f) {
      var p = f.properties || {};
      var code = codeOf(f);
      var r = cfg.dataMap && cfg.dataMap[code];
      var sel = cfg.selectedCode && code === cfg.selectedCode;
      var borderColor = sel ? "#123c28" : "#0f172a";
      var borderWidth = sel ? 1.8 : 0.7;
      return {
        name: p.name,
        value: r ? Number(r.value || 0) : 0,
        itemStyle: {
          areaColor: r ? fadeHex(r.color, 0.72) : "rgba(243,246,242,0.80)",
          borderColor: borderColor,
          borderWidth: borderWidth
        }
      };
    });
    var isCountry = gi.level === "country";
    var isProvince = gi.level === "province";
    var bbox = isCountry ? [[73, 15], [135.5, 54]] : geoBBox(geo);
    // 与长势总览 map.js 完全一致的地图尺寸算法：按容器宽高与经纬比推算 layoutSize，居中 50%/50%
    var stageW = dom.clientWidth || 600;
    var stageH = dom.clientHeight || 400;
    var geoAspect = (bbox[1][0] - bbox[0][0]) / Math.max(1e-6, bbox[1][1] - bbox[0][1]);
    if (!isFinite(geoAspect) || geoAspect <= 0) geoAspect = 1.5;
    var mapAspect = geoAspect * 0.75;
    var mapSize = mapAspect >= 1
      ? Math.min(stageW, stageH * mapAspect)
      : Math.min(stageH, stageW / mapAspect);
    var mapCenter = ["50%", "50%"];
    if (window.NQMapFit) {
      var card = dom.closest ? dom.closest(".nq-g-map-card") : dom.parentNode;
      var fit = window.NQMapFit.layout({
        W: stageW, H: stageH, aspect: mapAspect, bbox: bbox, features: geo.features,
        overlays: window.NQMapFit.overlays(dom, [".nq-g-legend", ".nq-g-inset"], card || document, 4),
        pad: 4
      });
      mapSize = fit.size;
      mapCenter = fit.center;
    }
    growthChart = echarts.init(dom);
    growthChart.setOption({
      tooltip: {
        trigger: "item", confine: true, backgroundColor: "rgba(21,36,28,.92)", borderWidth: 0,
        textStyle: { color: "#fff", fontSize: 12 },
        formatter: function (p) {
          var code = gbByName[p.name];
          var r = code && cfg.dataMap && cfg.dataMap[code];
          if (!r) return "<b>" + esc(p.name) + "</b><br/>当前范围无记录";
          return '<div style="max-width:300px;white-space:normal;line-height:1.65">' + r.tip + "</div>";
        }
      },
      series: [{
        type: "map", map: mapName, roam: false, selectedMode: false,
        layoutCenter: mapCenter,
        layoutSize: Math.round(mapSize),
        aspectScale: 0.75,
        boundingCoords: bbox,
        label: {
          show: true,
          fontSize: isCountry ? 8.2 : (isProvince ? 9 : 8.5),
          color: "#0f172a",
          formatter: function (p) {
            if (isCountry) {
              var nm = p.name || "";
              if (nm === "北京市" || nm === "天津市" || nm === "上海市" || nm === "宁夏回族自治区" || nm === "香港特别行政区" || nm === "澳门特别行政区") return "";
            }
            return shortMapName(p.name);
          },
          textBorderColor: "#ffffff",
          textBorderWidth: 1.4
        },
        emphasis: { label: { show: true, color: "#020617", fontWeight: "bold" }, itemStyle: { borderColor: "#020617", borderWidth: 1.4 } },
        labelLayout: { hideOverlap: true },
        itemStyle: { areaColor: "rgba(243,246,242,0.84)", borderColor: "#0f172a", borderWidth: 0.7 },
        data: data
      }]
    });
    syncGrowthDem(dom, growthChart, geo.features || []);
    growthChart.on("click", function (params) {
      if (!params || !params.name) return;
      var code = gbByName[params.name];
      if (code && cfg.onPick) cfg.onPick(code, params.name);
    });
    setTimeout(function () { if (growthChart) { growthChart.resize(); redrawGrowthDem(); } }, 80);
  }
  window.addEventListener("resize", function () {
    if (growthChart) {
      growthChart.resize();
      setTimeout(redrawGrowthDem, 60);
    }
  });

  function linkedSplitHtml(o) {
    var mapId = o.mapId || "nqMap";
    var insetId = o.insetId || "nqSouthInset";
    return '<div class="nq-growth-split">' +
      '<section class="nq-g-panel nq-g-left">' +
        '<div class="nq-g-left-head">' +
          '<div class="nq-growth-tabs" id="' + (o.tabsId || "nqGrowTabsSub") + '">' + o.tabsHtml + "</div>" +
          '<div class="nq-g-crumb-wrap">' + (o.crumbs || "") + "</div>" +
        "</div>" +
        '<div class="nq-g-summary">' + (o.summary || "") + "</div>" +
        '<div class="nq-g-controls">' + o.controls + "</div>" +
        '<div class="nq-g-map-card"><div id="' + mapId + '" class="nq-g-map"></div>' +
          '<div class="nq-g-inset" id="' + insetId + '" title="南海诸岛"><div class="nq-g-inset-title">南海诸岛</div></div>' +
          '<div class="nq-g-legend">' + o.legend + "</div></div>" +
      "</section>" +
      '<aside class="nq-g-panel nq-g-right">' +
        '<div class="nq-g-right-head"><div><h2>' + o.rightTitle + "</h2><p>" + o.rightSub + "</p></div>" +
          '<div class="nq-g-right-meta">' + o.rightMeta + "</div></div>" +
        '<div class="nq-g-right-scroll">' + o.rightBody + "</div>" +
      "</aside></div>";
  }
  function growthSplitHtml(o) {
    o.tabsId = "nqGrowTabsSub";
    o.tabsHtml = growthTabsHtml(S.sub.growth);
    o.mapId = "nqMap";
    o.insetId = "nqSouthInset";
    return linkedSplitHtml(o);
  }
  // 灾害监测专用三栏布局：左信息 / 中地图 / 右明细
  function disasterSplitHtml(o) {
    return '<div class="nq-dm3-wrap">' +
      '<div class="nq-dm3-head">' +
        '<div class="nq-growth-tabs" id="' + (o.tabsId || "nqDisasterTabsSub") + '">' + o.tabsHtml + "</div>" +
        '<div class="nq-g-crumb-wrap">' + (o.crumbs || "") + "</div>" +
      "</div>" +
      '<div class="nq-dm3-grid">' +
        '<aside class="nq-dm3-col nq-dm3-left">' +
          '<div class="nq-dm3-side-head"><h3>' + (o.leftTitle || "分析摘要") + "</h3><span>" + (o.leftSub || "") + "</span></div>" +
          '<div class="nq-dm3-left-scroll">' + o.leftBody + "</div>" +
        "</aside>" +
        '<section class="nq-dm3-col nq-dm3-center">' +
          '<div class="nq-dm3-map-card">' +
            '<div id="' + (o.mapId || "nqMapD") + '" class="nq-g-map"></div>' +
            '<div class="nq-g-inset" id="' + (o.insetId || "nqSouthInsetD") + '" title="南海诸岛"><div class="nq-g-inset-title">南海诸岛</div></div>' +
            '<div class="nq-g-legend">' + (o.legend || "") + "</div>" +
          "</div>" +
        "</section>" +
        '<aside class="nq-dm3-col nq-dm3-right">' +
          '<div class="nq-g-right-head"><div><h2>' + o.rightTitle + "</h2><p>" + o.rightSub + "</p></div>" +
            '<div class="nq-g-right-meta">' + (o.rightMeta || "") + "</div></div>" +
          '<div class="nq-g-right-scroll">' + o.rightBody + "</div>" +
        "</aside>" +
      "</div>" +
    "</div>";
  }
  function bindGrowthSubTabs() {
    var tb = $("nqGrowTabsSub");
    if (!tb) return;
    tb.onclick = function (ev) {
      var b = ev.target.closest ? ev.target.closest("button[data-gsub]") : null;
      if (b) switchSub("growth", b.getAttribute("data-gsub"));
    };
  }

  // ---------- 长势：物候进度 ----------
  var PH_REMOTE_CROP = {
    "冬小麦": "winter_wheat", "春小麦": "spring_wheat",
    "玉米": "maize", "夏玉米": "maize", "春玉米": "maize",
    "大豆": "soybean",
    "中稻和一季晚稻": "middle_rice", "中稻": "middle_rice", "一季晚稻": "middle_rice", "早稻": "middle_rice",
    "双季晚稻": "late_rice", "晚稻": "late_rice",
    "油菜": "rapeseed", "甘蔗": "sugarcane", "棉花": "cotton"
  };
  function remoteJoinPheno(growth, crop, code) {
    var key = PH_REMOTE_CROP[crop] || "";
    if (!key) return { status: "unmapped", key: "" };
    var rec = growth && growth.byCounty && growth.byCounty["156" + code];
    var rr = rec && rec.crops && rec.crops[key];
    if (!rr) return { status: "no_record", key: key };
    if (rr.no_data) return { status: rr.reason === "off_season" ? "off_season" : "no_s2", key: key, reason: rr.reason || "no_valid_s2_pixel" };
    return { status: "valid", key: key, value: rr.value, cls: rr.cls, grade: rr.grade, valid_px: rr.valid_px, area: rr.area_wanmu };
  }
  function enrichPhenoRows(rows, growth) {
    var NON_GROW = { "非生长期": 1, "休眠期": 1, "休闲期": 1 };
    return rows.map(function (r) {
      var rem = remoteJoinPheno(growth, r.crop, r.code);
      var st = r.stage, status = "", label = "", cls = "gray", note = "", corrected = false, ok = false, validObs = false;
      if (rem.status === "unmapped") {
        status = "unmapped"; label = "未纳入遥感统计"; cls = "gray"; note = "该作物不在当前 9 类遥感长势作物范围";
      } else if (rem.status === "valid") {
        validObs = true;
        if (NON_GROW[r.stage]) {
          st = "生长期"; corrected = true; status = "corrected"; label = "遥感判为生长期"; cls = "warn";
          note = "候选阶段为" + r.stage + "，遥感有有效像元，已按遥感修正为生长期";
        } else {
          ok = true; status = "normal";
          label = rem.cls === 0 ? "物候期内 · 长势偏弱" : "正常物候期内";
          cls = rem.cls === 0 ? "warn" : "ok";
          if (rem.cls === 0) note = "P<−0.10，长势偏弱但仍在物候期内";
        }
      } else if (rem.status === "off_season") {
        if (!NON_GROW[r.stage]) {
          st = "非生长期"; corrected = true; status = "corrected"; label = "遥感判为非生长期"; cls = "bad";
          note = "候选阶段为" + r.stage + "，遥感生长季门控为 off_season，已按遥感修正";
        } else {
          status = "off"; label = "非生长期"; cls = "gray";
        }
      } else if (rem.status === "no_s2") {
        status = "missing"; label = "遥感缺测"; cls = "warn"; note = "严格时段无有效 S2/HLS 晴空像元，物候待复核";
      } else {
        status = "no_record"; label = "无遥感种植记录"; cls = "gray"; note = "县级长势统计中无该作物记录";
      }
      var o = { stage: st, stageRaw: r.stage, remote: rem, rstatus: status, rlabel: label, rcls: cls, rnote: note, corrected: corrected, ok: ok, validObs: validObs };
      for (var k in r) if (!(k in o)) o[k] = r[k];
      return o;
    });
  }
  function buildPhenoIndex(ph, slot) {
    if (S.phenoIndex && S.phenoIndex.ph === ph && S.phenoIndex.slot === slot) return S.phenoIndex;
    var stages = (ph.meta && ph.meta.stages) || [];
    var entries = [], cropCounts = {}, provSet = {};
    Object.keys(ph.county || {}).forEach(function (code) {
      var rec = ph.county[code];
      if (!rec || !rec.c) return;
      var prov = String(code).slice(0, 2);
      Object.keys(rec.c).forEach(function (crop) {
        if (crop === "晚稻") {
          if (rec.c["双季晚稻"]) return; // 同县已有双季晚稻记录时，晚稻不重复计数
          crop = "双季晚稻";
        }
        if (!MAJOR_PH[crop]) return;
        var obj = rec.c[crop], v = obj && obj.v;
        if (!v || slot >= v.length) return;
        var sid = v[slot];
        var st = (sid != null && stages[sid]) ? String(stages[sid]) : "";
        if (!st) return;
        entries.push({ code: String(code), county: rec.n || code, prov: prov, crop: crop, stage: st, x: Number(obj.x || 0) });
        cropCounts[crop] = (cropCounts[crop] || 0) + 1;
        provSet[prov] = 1;
      });
    });
    var crops = Object.keys(cropCounts).sort(function (a, b) {
      return cropCounts[b] - cropCounts[a] || a.localeCompare(b, "zh-CN");
    });
    S.phenoIndex = { ph: ph, slot: slot, entries: entries, crops: crops, cropCounts: cropCounts, provs: Object.keys(provSet).sort() };
    return S.phenoIndex;
  }
  function renderGrowthSub(key, el) {
    if (key === "phenology") renderPhenology(el);
    else if (key === "seedling") renderSeedling(el);
    else if (key === "trend") renderTrend(el);
  }
  function renderPhenology(el) {
    disposeGrowthChart();
    var x = getXunInfo();
    if (!cache["phenology"]) setLoading(el, "加载县级物候记录并匹配遥感影像…");
    Promise.all([
      ensurePhenology(),
      ensureGrowthAdmin().catch(function () { return { byCounty: {}, crops: {}, meta: {}, index: {} }; })
    ]).then(function (rs) {
      if (S.top !== "growth" || S.sub.growth !== "phenology" || el.hidden) return;
      var ph = rs[0], growth = rs[1];
      var idx = buildPhenoIndex(ph, x.idx);
      var crop = S.phenoCrop;
      if (!crop || !idx.cropCounts[crop]) {
        crop = idx.cropCounts["冬小麦"] ? "冬小麦" : (idx.crops[0] || "");
        S.phenoCrop = crop;
      }
      var allRows = enrichPhenoRows(idx.entries.filter(function (r) { return r.crop === crop; }), growth);
      allRows.forEach(function (r) { r.city = r.code.slice(0, 4); });
      var drill = S.phDrill || (S.phDrill = initDrill());
      if (drill.prov && !allRows.some(function (r) { return r.prov === drill.prov; })) { S.phDrill = initDrill(); drill = S.phDrill; }

      var stageTotals = {}, stageNames = [], stageColor = {};
      allRows.forEach(function (r) { stageTotals[r.stage] = (stageTotals[r.stage] || 0) + 1; });
      stageNames = Object.keys(stageTotals).sort(function (a, b) {
        return stageTotals[b] - stageTotals[a] || a.localeCompare(b, "zh-CN");
      });
      stageNames.forEach(function (s, i) { stageColor[s] = STAGE_PALETTE[i % STAGE_PALETTE.length]; });

      var rows = allRows.filter(function (r) { return drillMatch(r, drill); });
      var scopeStageTotals = {};
      rows.forEach(function (r) { scopeStageTotals[r.stage] = (scopeStageTotals[r.stage] || 0) + 1; });
      var distMap = {};
      rows.forEach(function (r) { distMap[r.stage] = (distMap[r.stage] || 0) + 1; });
      var dist = Object.keys(distMap).map(function (k) { return { label: k, value: distMap[k] }; }).sort(function (a, b) { return b.value - a.value; });
      var total = rows.length;
      var main = dist[0] || { label: "—", value: 0 };
      var validObsCount = rows.filter(function (r) { return r.validObs; }).length;
      var normalCount = rows.filter(function (r) { return r.rstatus === "normal"; }).length;
      var missingCount = rows.filter(function (r) { return r.rstatus === "missing" || r.rstatus === "no_record"; }).length;
      var correctedCount = rows.filter(function (r) { return r.corrected; }).length;

      var cropOptions = [];
      function addCrop(c, label) {
        if (!idx.cropCounts[c]) return;
        for (var i = 0; i < cropOptions.length; i++) if (cropOptions[i][0] === c) return;
        cropOptions.push([c, label || c]);
      }
      ["冬小麦", "油菜", "春玉米", "夏玉米", "中稻和一季晚稻", "中稻", "一季晚稻", "早稻", "晚稻", "大豆", "马铃薯", "甘薯", "花生", "甘蔗", "辣椒", "棉花", "春小麦", "高粱", "谷子", "茶叶"].forEach(function (c) { addCrop(c); });
      idx.crops.slice(0, 60).forEach(function (c) { addCrop(c); });
      if (crop && cropOptions.every(function (o) { return o[0] !== crop; })) cropOptions.unshift([crop, crop]);
      var provSet = {};
      allRows.forEach(function (r) { provSet[r.prov] = 1; });
      var provList = Object.keys(provSet).sort();
      var provOptions = '<option value="">全国</option>' + provList.map(function (p) {
        return '<option value="' + p + '"' + (drill.level !== "country" && p === drill.prov ? " selected" : "") + ">" + esc(PROV_NAME[p] || p) + "</option>";
      }).join("");
      var cropSelect = cropOptions.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (o[0] === crop ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("");

      var statusRank = function (r) {
        if (r.rstatus === "normal") return 0;
        if (r.rstatus === "corrected") return 1;
        if (r.rstatus === "missing") return 2;
        if (r.rstatus === "off") return 3;
        if (r.rstatus === "no_record") return 4;
        return 5;
      };
      var sortedRows = rows.slice().sort(function (a, b) {
        return statusRank(a) - statusRank(b) || a.prov.localeCompare(b.prov) || a.county.localeCompare(b.county, "zh-CN");
      });
      var tableRows = sortedRows.slice(0, 200).map(function (r) {
        var pTxt = (r.remote && r.remote.status === "valid") ? signed(r.remote.value, 3) : "—";
        var note;
        if (r.rstatus === "normal") {
          note = r.remote && r.remote.cls === 2 ? "长势偏好，物候正常" : (r.remote && r.remote.cls === 0 ? "长势偏弱，仍在物候期内" : "长势持平，物候正常");
        } else if (r.rstatus === "missing") {
          note = "无晴空像元，待复核";
        } else if (r.rstatus === "no_record") {
          note = "长势统计无该作物记录";
        } else if (r.rstatus === "off") {
          note = "遥感生长季外";
        } else {
          note = r.rnote || "—";
        }
        return [esc(PROV_NAME[r.prov] || r.prov), esc(r.county), esc(r.stage), badge(r.rlabel, r.rcls), '<span class="num">' + pTxt + "</span>", esc(note)];
      });

      var legendTitle = drill.level === "country" ? "省主导阶段" : (drill.level === "province" ? "市主导阶段" : "县物候阶段");
      var legend = '<span class="nq-g-legend-title">' + legendTitle + "</span>" + stageNames.filter(function (s) { return scopeStageTotals[s]; }).map(function (s) {
        return '<span class="nq-g-leg"><i style="background:' + stageColor[s] + '"></i>' + esc(s) + " <b>" + scopeStageTotals[s] + "</b></span>";
      }).join("") + '<span class="nq-g-leg"><i class="none"></i>无记录</span>';

      var periodLabel = (growth.meta && growth.meta.period_label) || (growth.meta && growth.meta.period) || "—";
      var windowTxt = (growth.index && growth.index.window) || (growth.meta && growth.meta.window) || "";
      var remoteDesc = esc(periodLabel) + (windowTxt ? " · " + esc(windowTxt) : "");
      var scopeTxt = drillScopeTitle(drill);
      var rightTitle = scopeTxt + " · 物候进度";
      var rightSub = esc(crop) + " · " + remoteDesc;
      var rightMeta = '<span class="nq-g-pill">' + (drill.level === "country" ? "全国范围" : drill.level === "province" ? "省级范围" : drill.level === "city" ? "市级范围" : "县级明细") + "</span>";
      var secondStage = dist[1] ? "，其次" + esc(dist[1].label) + "（" + pct(dist[1].value / total) + "）" : "";
      var phInsight = '<div class="nq-insight">' + esc(scopeTxt) + " " + esc(crop) + "主导阶段：" + esc(main.label) + "（" + (total ? pct(main.value / total) : "—") + "）" + secondStage +
        "；遥感有效观测覆盖率 " + (total ? pct(validObsCount / total) : "—") + "。</div>";

      var rightBody = phInsight +
        '<div class="nq-card"><div class="nq-card-head"><h3>各物候阶段县级数量</h3><span>' + esc(crop) + " · " + total + " 个县级记录</span></div>" +
          bars(dist.slice(0, 12), { digits: 0 }) + "</div>" +
        '<div class="nq-card nq-g-fill-card"><div class="nq-card-head"><h3>县级物候明细</h3><span>' + esc(crop) + " · 共 " + total + " 条（显示前 " + tableRows.length + "）</span></div>" +
          table([{ label: "省份" }, { label: "县名" }, { label: "当前物候阶段" }, { label: "遥感校验结果" }, { label: "遥感 P", num: true }, { label: "说明" }], tableRows, { fill: true, empty: "当前范围无记录" }) +
        "</div>";

      var leftSummary =
        '<div class="stat-bar">' +
          '<div class="stat-kpi"><span>当前范围县级单元</span><b class="cool">' + total + "</b><span>" + esc(scopeTxt) + "</span></div>" +
          '<div class="stat-kpi"><span>遥感有效观测</span><b class="good">' + validObsCount + '</b><span>覆盖率 ' + (total ? pct(validObsCount / total) : "—") + "</span></div>" +
          '<div class="stat-kpi"><span>物候期内</span><b class="good">' + normalCount + '</b><span>占有效观测 ' + (validObsCount ? pct(normalCount / validObsCount) : "—") + "</span></div>" +
          '<div class="stat-kpi"><span>缺测 / 无记录</span><b class="warn">' + missingCount + '</b><span>已按遥感修正 ' + correctedCount + " 县</span></div>" +
          '<div class="stat-kpi"><span>主导物候阶段</span><b class="cool">' + esc(main.label) + '</b><span>占比 ' + (total ? pct(main.value / total) : "—") + "</span></div>" +
        "</div>";
      el.innerHTML = growthSplitHtml({
        controls: '<label class="nq-field">作物 <select id="nqPhCrop">' + cropSelect + '</select></label>' +
          '<label class="nq-field">省份 <select id="nqPhProv">' + provOptions + "</select></label>" +
          '<span class="nq-toolbar-note">遥感期次：' + remoteDesc + "</span>",
        crumbs: drillCrumbsHtml(drill, "nqPhBack"),
        summary: leftSummary,
        legend: legend,
        rightTitle: rightTitle,
        rightSub: rightSub,
        rightMeta: rightMeta,
        rightBody: rightBody
      });
      bindGrowthSubTabs();
      bindGrowthNav(el, drill, function () { renderPhenology(el); }, "nqPhBack");

      loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "growth" || S.sub.growth !== "phenology" || el.hidden) return;
        if (!$("nqMap")) return;
        var nameByCode = {};
        if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
        var dataMap = {};
        if (drill.level === "country" || drill.level === "province") {
          var isCountry = drill.level === "country";
          var groups = {};
          rows.forEach(function (r) {
            var key = isCountry ? r.prov : r.city;
            if (!groups[key]) groups[key] = { total: 0, stages: {}, validObs: 0, missing: 0, corrected: 0 };
            var a = groups[key];
            a.total++; a.stages[r.stage] = (a.stages[r.stage] || 0) + 1;
            if (r.validObs) a.validObs++;
            if (r.rstatus === "missing" || r.rstatus === "no_record") a.missing++;
            if (r.corrected) a.corrected++;
          });
          Object.keys(groups).forEach(function (key) {
            var a = groups[key];
            var dom = Object.keys(a.stages).sort(function (u, v) { return a.stages[v] - a.stages[u] || u.localeCompare(v, "zh-CN"); })[0];
            var nm = nameByCode[key] || (isCountry ? (PROV_NAME[key] || key) : key);
            dataMap[key] = {
              value: a.total, color: stageColor[dom],
              tip: "<b>" + esc(nm) + "</b><br/>主导物候阶段（遥感校验）：" + esc(dom) + "（" + a.stages[dom] + " / " + a.total + " 县）<br/>遥感有效观测：" + a.validObs + " 县 · 缺测/无记录：" + a.missing + " 县 · 已修正：" + a.corrected + " 县<br/>" + (isCountry ? "点击下钻该省市级地图" : "点击下钻该市县级地图")
            };
          });
        } else {
          var byCode = {};
          rows.forEach(function (r) { if (!byCode[r.code]) byCode[r.code] = r; });
          Object.keys(byCode).forEach(function (key) {
            var r = byCode[key];
            var nm = nameByCode[key] || r.county;
            var pTxt = (r.remote && r.remote.status === "valid") ? signed(r.remote.value, 3) : "—";
            dataMap[key] = {
              value: 1, color: stageColor[r.stage],
              tip: "<b>" + esc((PROV_NAME[r.prov] || r.prov) + " · " + nm) + "</b><br/>物候阶段（遥感校验）：" + esc(r.stage) + (r.stageRaw !== r.stage ? "（原：" + esc(r.stageRaw) + "）" : "") + "<br/>遥感判识：" + esc(r.rlabel) + "<br/>遥感 P：" + pTxt + (r.remote && r.remote.status === "valid" ? " · 有效像元 " + r.remote.valid_px : "") + "<br/>点击查看该县明细"
            };
          });
        }
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: drill,
          selectedCode: drill.level === "county" ? drill.county : "",
          onPick: function (code, name) {
            if (drill.level === "country") {
              if (!allRows.some(function (r) { return r.prov === code; })) return;
              S.phDrill = drillTargetProvince(code);
              renderPhenology(el);
            } else if (drill.level === "province") {
              S.phDrill = { level: "city", prov: drill.prov, city: code, cityName: name, county: "", countyName: "" };
              renderPhenology(el);
            } else {
              S.phDrill = { level: "county", prov: drill.prov, city: drill.city, cityName: drill.cityName, county: code, countyName: name };
              renderPhenology(el);
            }
          }
        });
      });

      var sp = $("nqPhProv"), sc = $("nqPhCrop");
      if (sp) sp.addEventListener("change", function () {
        S.phDrill = sp.value ? drillTargetProvince(sp.value) : initDrill();
        renderPhenology(el);
      });
      if (sc) sc.addEventListener("change", function () {
        S.phenoCrop = sc.value; S.phDrill = initDrill();
        renderPhenology(el);
      });
    }).catch(function (e) {
      if (S.top === "growth" && S.sub.growth === "phenology") setError(el, e);
    });
  }

  // ---------- 长势：苗情分级 / 弱苗识别 ----------
  function renderSeedling(el) {
    disposeGrowthChart();
    if (!cache["growthAdmin"]) setLoading(el, "加载 250 m 分作物像元长势县级统计…");
    ensureGrowthAdmin().then(function (data) {
      if (S.top !== "growth" || S.sub.growth !== "seedling" || el.hidden) return;
      var cropKeys = Object.keys(data.crops);
      if (!S.seedCrop || !data.crops[S.seedCrop]) S.seedCrop = data.crops.winter_wheat ? "winter_wheat" : cropKeys[0];
      var cropKey = S.seedCrop;
      var crop = data.crops[cropKey] || { name: cropKey, counties: [] };
      var all = (crop.counties || []).map(function (c) {
        var o = {};
        for (var k in c) o[k] = c[k];
        o.code = String(c.gb || "").slice(3);
        o.city = o.code.slice(0, 4);
        if (!o.prov) o.prov = o.code.slice(0, 2);
        return o;
      });
      var provSet = {};
      all.forEach(function (c) { provSet[c.prov] = 1; });
      var provList = Object.keys(provSet).sort();
      var drill = S.seedDrill || (S.seedDrill = initDrill());
      if (drill.prov && !provSet[drill.prov]) { S.seedDrill = initDrill(); drill = S.seedDrill; }

      var rows = all.filter(function (c) { return drillMatch(c, drill); });
      var valid = rows.filter(function (c) { return !c.no_data && c.value != null; });
      var nodata = rows.filter(function (c) { return c.no_data || c.value == null; });
      var bad = valid.filter(function (c) { return c.cls === 0; });
      var flat = valid.filter(function (c) { return c.cls === 1; });
      var good = valid.filter(function (c) { return c.cls === 2; });
      var sumArea = function (arr) { return arr.reduce(function (a, c) { return a + Number(c.area_wanmu || 0); }, 0); };
      var grade = S.seedGrade || "all";
      var tableSrc = rows.slice();
      if (grade === "bad") tableSrc = bad;
      else if (grade === "flat") tableSrc = flat;
      else if (grade === "good") tableSrc = good;
      else if (grade === "nodata") tableSrc = nodata;
      else tableSrc = valid.concat(nodata);
      tableSrc.sort(function (a, b) {
        if (a.value == null && b.value == null) return String(a.name).localeCompare(String(b.name), "zh-CN");
        if (a.value == null) return 1;
        if (b.value == null) return -1;
        return a.value - b.value;
      });
      var tableRows = tableSrc.slice(0, 200).map(function (c) {
        var val = c.value == null ? "无有效像元" : signed(c.value, 3);
        var g = c.grade || (c.no_data ? "无数据" : "—");
        var cls = c.cls === 2 ? "ok" : c.cls === 0 ? "bad" : c.cls === 1 ? "mid" : "gray";
        var note = c.no_data ? (c.reason === "no_valid_s2_pixel" ? "严格时段内无有效 S2/HLS 晴空像元" : "无有效观测") : "";
        return [esc(PROV_NAME[c.prov] || c.prov), esc(c.name), '<span class="num">' + val + "</span>", badge(g, cls), c.valid_px != null ? String(c.valid_px) : "—", fmt(c.area_wanmu, 2), esc(note)];
      });

      function aggSeed(arr) {
        var a = { valid: 0, good: 0, flat: 0, bad: 0, nodata: 0, weakArea: 0, total: arr.length };
        arr.forEach(function (c) {
          if (c.no_data || c.value == null) { a.nodata++; return; }
          a.valid++;
          if (c.cls === 0 || c.value < -0.1) { a.bad++; a.weakArea += Number(c.area_wanmu || 0); }
          else if (c.cls === 2) a.good++;
          else a.flat++;
        });
        a.dom = "nodata";
        if (a.valid) {
          var arr2 = [["good", a.good], ["flat", a.flat], ["bad", a.bad]].sort(function (u, v) { return v[1] - u[1]; });
          a.dom = arr2[0][0];
        }
        return a;
      }

      var gradeLabel = { good: "好（P>0.1）", flat: "持平", bad: "差 / 弱苗（P<−0.1）", nodata: "无有效像元" };
      var gradeColor = { good: "#2f8a4c", flat: "#e6b84a", bad: "#c0392b", nodata: "#cbd5d0" };
      var provinceBad = {};
      all.forEach(function (c) {
        if (c.cls === 0 && c.value != null && !c.no_data) provinceBad[c.prov] = (provinceBad[c.prov] || 0) + 1;
      });
      var provBars = Object.keys(provinceBad).map(function (p) {
        return { label: PROV_NAME[p] || p, value: provinceBad[p], cls: "bad" };
      }).sort(function (a, b) { return b.value - a.value; }).slice(0, 12);
      var localBadBars = bad.slice().sort(function (a, b) { return Number(b.area_wanmu || 0) - Number(a.area_wanmu || 0); }).slice(0, 12).map(function (c) {
        return { label: c.name, value: Number(c.area_wanmu || 0), text: fmt(c.area_wanmu, 1) + " 万亩", cls: "bad" };
      });
      var barItems = drill.level === "country" ? provBars : localBadBars;
      var barTitle = drill.level === "country" ? "分省弱苗县数量 TOP 12" : drillScopeTitle(drill) + " 弱苗县监测面积 TOP 12";

      var cropOptions = cropKeys.map(function (k) {
        return '<option value="' + esc(k) + '"' + (k === cropKey ? " selected" : "") + ">" + esc(data.crops[k].name || k) + "</option>";
      }).join("");
      var provOptions = '<option value="">全国</option>' + provList.map(function (p) {
        return '<option value="' + p + '"' + (drill.level !== "country" && p === drill.prov ? " selected" : "") + ">" + esc(PROV_NAME[p] || p) + "</option>";
      }).join("");
      var gradeBtns = [["all", "全部"], ["bad", "差 / 弱苗"], ["flat", "持平"], ["good", "好"], ["nodata", "无有效像元"]].map(function (g) {
        return '<button type="button" data-grade="' + g[0] + '" class="' + (grade === g[0] ? "on" : "") + '">' + g[1] + "</button>";
      }).join("");

      var legendTitle = drill.level === "country" ? "省主导苗情等级" : (drill.level === "province" ? "市主导苗情等级" : "县苗情等级");
      var legend = '<span class="nq-g-legend-title">' + legendTitle + "</span>" +
        '<span class="nq-g-leg"><i style="background:#2f8a4c"></i>好（P&gt;0.1）</span>' +
        '<span class="nq-g-leg"><i style="background:#e6b84a"></i>持平</span>' +
        '<span class="nq-g-leg"><i style="background:#c0392b"></i>差 / 弱苗（P&lt;−0.1）</span>' +
        '<span class="nq-g-leg"><i style="background:#cbd5d0"></i>无有效像元</span>' +
        '<span class="nq-g-leg"><i class="none"></i>无该作物记录</span>';

      var periodTxt = esc((data.meta && data.meta.period_label) || (data.meta && data.meta.period) || "—");
      var windowTxt = esc((data.index && data.index.window) || "");
      var scopeTxt = drillScopeTitle(drill);
      var rightTitle = scopeTxt + " · 苗情分级";
      var rightSub = esc(crop.name) + " · " + periodTxt + (windowTxt ? " · " + windowTxt : "");
      var rightMeta = '<span class="nq-g-pill">' + (drill.level === "country" ? "全国范围" : drill.level === "province" ? "省级范围" : drill.level === "city" ? "市级范围" : "县级明细") + "</span>";
      var topWeakProv = provBars.slice(0, 2).map(function (x) { return x.label + "（" + x.value + "）"; }).join("、");
      var sdInsight = '<div class="nq-insight">' + esc(scopeTxt) + " " + esc(crop.name) + "有效县 " + valid.length + " 个，差/弱苗 " + bad.length + " 个（占 " + (valid.length ? pct(bad.length / valid.length) : "—") + "），弱苗监测面积 " + fmt(sumArea(bad), 1) + " 万亩" +
        (drill.level === "country" && topWeakProv ? "；弱苗县最多的省份：" + esc(topWeakProv) : "") + "。</div>";

      var rightBody = sdInsight +
        '<div class="nq-card"><div class="nq-card-head"><h3>苗情等级构成</h3><span>' + esc(crop.name) + " · " + esc(scopeTxt) + "</span></div>" +
          stackBar([
            { label: "好（P>0.1）", value: good.length, color: "#2b8a5c" },
            { label: "持平", value: flat.length, color: "#8da99a" },
            { label: "差 / 弱苗（P<−0.1）", value: bad.length, color: "#c44a3a" },
            { label: "无有效像元", value: nodata.length, color: "#cbd5d0" }
          ]) + "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>' + barTitle + "</h3><span>" + esc(crop.name) + " · " + esc(scopeTxt) + "</span></div>" +
          (barItems.length ? bars(barItems, { digits: drill.level === "country" ? 0 : 1, cls: "bad" }) : '<div class="nq-empty">当前范围无差 / 弱苗县</div>') + "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>县级苗情明细</h3><span>' + esc(crop.name) + " · 共 " + tableSrc.length + " 条（显示前 " + tableRows.length + "）</span></div>" +
          '<div class="nq-g-table-tools"><div class="nq-seg" id="nqSeedGrade">' + gradeBtns + "</div></div>" +
          table([{ label: "省份" }, { label: "县名" }, { label: "长势 P", num: true }, { label: "等级" }, { label: "有效像元", num: true }, { label: "监测面积（万亩）", num: true }, { label: "备注" }], tableRows, { maxHeight: 300, empty: "当前筛选无记录" }) +
        "</div>";

      var seedSummary =
        '<div class="stat-bar">' +
          '<div class="stat-kpi"><span>有效县数</span><b class="good">' + valid.length + '</b><span>有 S2/HLS 有效像元</span></div>' +
          '<div class="stat-kpi"><span>差 / 弱苗县</span><b class="bad">' + bad.length + '</b><span>占比 ' + (valid.length ? pct(bad.length / valid.length) : "—") + "</span></div>" +
          '<div class="stat-kpi"><span>弱苗监测面积</span><b class="warn">' + fmt(sumArea(bad), 1) + '</b><span>万亩 · 监测覆盖估算</span></div>' +
          '<div class="stat-kpi"><span>好 / 持平县</span><b>' + good.length + " / " + flat.length + '</b><span>P&gt;0.1 / −0.1~0.1</span></div>' +
          '<div class="stat-kpi"><span>无有效像元县</span><b class="gray">' + nodata.length + '</b><span>云雪或缺景</span></div>' +
        "</div>";
      el.innerHTML = growthSplitHtml({
        controls: '<label class="nq-field">作物 <select id="nqSeedCrop">' + cropOptions + "</select></label>" +
          '<label class="nq-field">省份 <select id="nqSeedProv">' + provOptions + "</select></label>" +
          '<span class="nq-toolbar-note">期次：' + periodTxt + (windowTxt ? " · " + windowTxt : "") + "</span>",
        crumbs: drillCrumbsHtml(drill, "nqSeedBack"),
        summary: seedSummary,
        legend: legend,
        rightTitle: rightTitle,
        rightSub: rightSub,
        rightMeta: rightMeta,
        rightBody: rightBody
      });
      bindGrowthSubTabs();
      bindGrowthNav(el, drill, function () { renderSeedling(el); }, "nqSeedBack");

      loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "growth" || S.sub.growth !== "seedling" || el.hidden) return;
        if (!$("nqMap")) return;
        var nameByCode = {};
        if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
        var dataMap = {};
        if (drill.level === "country" || drill.level === "province") {
          var isCountry = drill.level === "country";
          var groups = {};
          rows.forEach(function (c) {
            var key = isCountry ? c.prov : c.city;
            if (!groups[key]) groups[key] = [];
            groups[key].push(c);
          });
          Object.keys(groups).forEach(function (key) {
            var a = aggSeed(groups[key]);
            var nm = nameByCode[key] || (isCountry ? (PROV_NAME[key] || key) : key);
            var weakTxt = a.valid ? (a.bad + " / " + a.valid + " 县（" + (a.bad / a.valid * 100).toFixed(0) + "%）") : "—";
            dataMap[key] = {
              value: a.valid, color: gradeColor[a.dom],
              tip: "<b>" + esc(nm) + "</b><br/>主导苗情：" + gradeLabel[a.dom] + "<br/>有效县：" + a.valid + "，差 / 弱苗：" + weakTxt + "<br/>弱苗监测面积：" + fmt(a.weakArea, 1) + " 万亩<br/>" + (isCountry ? "点击下钻该省市级地图" : "点击下钻该市县级地图")
            };
          });
        } else {
          rows.forEach(function (c) {
            var a = aggSeed([c]);
            var nm = nameByCode[c.code] || c.name;
            var valTxt = c.value == null ? "无有效像元" : signed(c.value, 3);
            dataMap[c.code] = {
              value: c.value == null ? 0 : 1, color: c.value == null ? gradeColor.nodata : gradeColor[a.dom],
              tip: "<b>" + esc((PROV_NAME[c.prov] || c.prov) + " · " + nm) + "</b><br/>苗情等级：" + esc(c.grade || gradeLabel[a.dom]) + "<br/>长势 P：" + valTxt + "<br/>有效像元：" + (c.valid_px != null ? c.valid_px : "—") + " · 监测面积：" + fmt(c.area_wanmu, 2) + " 万亩<br/>点击查看该县明细"
            };
          });
        }
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: drill,
          selectedCode: drill.level === "county" ? drill.county : "",
          onPick: function (code, name) {
            if (drill.level === "country") {
              if (!provSet[code]) return;
              S.seedDrill = drillTargetProvince(code);
              renderSeedling(el);
            } else if (drill.level === "province") {
              S.seedDrill = { level: "city", prov: drill.prov, city: code, cityName: name, county: "", countyName: "" };
              renderSeedling(el);
            } else {
              S.seedDrill = { level: "county", prov: drill.prov, city: drill.city, cityName: drill.cityName, county: code, countyName: name };
              renderSeedling(el);
            }
          }
        });
      });

      var sp = $("nqSeedProv"), sc = $("nqSeedCrop"), sg = $("nqSeedGrade");
      if (sp) sp.addEventListener("change", function () {
        S.seedDrill = sp.value ? drillTargetProvince(sp.value) : initDrill();
        renderSeedling(el);
      });
      if (sc) sc.addEventListener("change", function () {
        S.seedCrop = sc.value; S.seedDrill = initDrill();
        renderSeedling(el);
      });
      if (sg) sg.addEventListener("click", function (ev) {
        var b = ev.target.closest ? ev.target.closest("button[data-grade]") : null;
        if (!b) return;
        S.seedGrade = b.getAttribute("data-grade");
        renderSeedling(el);
      });
    }).catch(function (e) {
      if (S.top === "growth" && S.sub.growth === "seedling") setError(el, e);
    });
  }

  // ---------- 长势：长期趋势（县级 × 作物年度 NDVI） ----------
  var TREND_COLOR = {
    up_strong: "#1b7f4b", up_weak: "#8fc98a", stable: "#d8d5c2",
    down_weak: "#e8a06a", down_strong: "#b2182b", insufficient: "#cbd5d0"
  };
  var TREND_LABEL = {
    up_strong: "显著上升 · 去趋势强持续",
    up_weak: "显著上升 · 弱持续/不确定",
    stable: "变化不显著",
    down_weak: "显著下降 · 弱持续/不确定",
    down_strong: "显著下降 · 去趋势强持续",
    insufficient: "有效年份不足"
  };
  var TREND_RANK = { up_strong: 0, up_weak: 1, stable: 2, down_weak: 3, down_strong: 4, insufficient: 9 };
  function trendAgg(arr) {
    var a = { total: arr.length, valid: 0, insuff: 0, upStrong: 0, upWeak: 0, stable: 0, downWeak: 0, downStrong: 0, senVals: [] };
    arr.forEach(function (c) {
      if (!c.valid) { a.insuff++; return; }
      a.valid++;
      if (c.sen != null && isFinite(c.sen)) a.senVals.push(Number(c.sen));
      if (c.class === "up_strong") a.upStrong++;
      else if (c.class === "up_weak") a.upWeak++;
      else if (c.class === "down_weak") a.downWeak++;
      else if (c.class === "down_strong") a.downStrong++;
      else a.stable++;
    });
    a.dom = "insufficient";
    if (a.valid) {
      var list = [["up_strong", a.upStrong], ["up_weak", a.upWeak], ["stable", a.stable], ["down_weak", a.downWeak], ["down_strong", a.downStrong], ["insufficient", a.insuff]];
      list.sort(function (u, v) { return v[1] - u[1]; });
      a.dom = list[0][0];
    }
    return a;
  }
  function medianNum(arr) {
    if (!arr || !arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function trendChartHtml(rec, countyName, cropName) {
    var years = rec.years || [], vals = rec.ndvi || [];
    var pts = [], i;
    for (i = 0; i < years.length; i++) {
      if (vals[i] != null && isFinite(vals[i])) pts.push({ x: Number(years[i]), y: Number(vals[i]) });
    }
    if (!pts.length) return '<div class="nq-empty">该县该作物暂无有效年度 NDVI 记录</div>';
    var fit = [];
    if (rec.sen != null && isFinite(rec.sen) && pts.length >= 2) {
      var mx = pts.reduce(function (s, p) { return s + p.x; }, 0) / pts.length;
      var my = pts.reduce(function (s, p) { return s + p.y; }, 0) / pts.length;
      var sl = Number(rec.sen) / 10;
      fit = [
        { x: pts[0].x, y: my + sl * (pts[0].x - mx) },
        { x: pts[pts.length - 1].x, y: my + sl * (pts[pts.length - 1].x - mx) }
      ];
    }
    var minX = years.length ? Math.min.apply(null, years) : pts[0].x;
    var maxX = years.length ? Math.max.apply(null, years) : pts[pts.length - 1].x;
    if (maxX === minX) maxX = minX + 1;
    var ys = pts.map(function (p) { return p.y; }).concat(fit.map(function (p) { return p.y; }));
    var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var pad = Math.max(0.008, (maxY - minY) * 0.1);
    minY -= pad; maxY += pad;
    var W = 640, H = 228, L = 48, R = 12, T = 16, B = 32;
    function sx(x) { return L + (x - minX) / (maxX - minX) * (W - L - R); }
    function sy(y) { return T + (maxY - y) / (maxY - minY) * (H - T - B); }
    var out = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(countyName + " " + cropName + " 年度 NDVI 序列") + '">';
    // 网格与坐标
    var yN = 4, k;
    for (k = 0; k <= yN; k++) {
      var yv = minY + (maxY - minY) * k / yN;
      var yy = sy(yv).toFixed(1);
      out += '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="#e7eee9" stroke-width="1"/>';
      out += '<text x="' + (L - 6) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end" font-size="10" fill="#7a857e">' + yv.toFixed(3) + '</text>';
    }
    var nTick = Math.min(6, Math.max(2, maxX - minX + 1));
    for (k = 0; k < nTick; k++) {
      var xv = Math.round(minX + (maxX - minX) * k / (nTick - 1));
      var xx = sx(xv).toFixed(1);
      out += '<line x1="' + xx + '" y1="' + (H - B) + '" x2="' + xx + '" y2="' + (H - B + 4) + '" stroke="#9aa8a0" stroke-width="1"/>';
      out += '<text x="' + xx + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10" fill="#7a857e">' + xv + '</text>';
    }
    // 年序列（缺测断线）
    var segs = [], cur = [];
    for (i = 0; i < years.length; i++) {
      var v = vals[i];
      if (v == null || !isFinite(v)) { if (cur.length) { segs.push(cur); cur = []; } continue; }
      cur.push({ x: Number(years[i]), y: Number(v) });
    }
    if (cur.length) segs.push(cur);
    var d = segs.map(function (seg) {
      return "M" + seg.map(function (p) { return sx(p.x).toFixed(1) + " " + sy(p.y).toFixed(1); }).join(" L");
    }).join(" ");
    out += '<path d="' + d + '" fill="none" stroke="#2f6f8f" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    if (fit.length === 2) {
      out += '<line x1="' + sx(fit[0].x).toFixed(1) + '" y1="' + sy(fit[0].y).toFixed(1) + '" x2="' + sx(fit[1].x).toFixed(1) + '" y2="' + sy(fit[1].y).toFixed(1) + '" stroke="#c0392b" stroke-width="1.6" stroke-dasharray="5 4"/>';
    }
    pts.forEach(function (p) {
      out += '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="3.2" fill="#2f6f8f" stroke="#fff" stroke-width="1.2"><title>' + p.x + " 年 " + p.y.toFixed(3) + '</title></circle>';
    });
    out += '</svg>';
    var stat = function (label, val) { return '<span><em>' + esc(label) + '</em><b>' + esc(val) + '</b></span>'; };
    var head = '<div class="nq-trend-chart-head"><div><b>' + esc(countyName) + ' · ' + esc(cropName) + '</b>' +
      '<span class="nq-badge ' + (rec.valid ? "ok" : "gray") + '">' + esc(rec.class_label || TREND_LABEL[rec.class] || "—") + '</span></div>' +
      '<div class="nq-trend-chart-stats">' +
        stat("有效年份", rec.valid_years + " / " + rec.possible_years) +
        stat("Sen (NDVI/10a)", rec.sen == null ? "—" : signed(rec.sen, 3)) +
        stat("MK p", rec.mk_p == null ? "—" : (rec.mk_p < 0.001 ? "<0.001" : rec.mk_p.toFixed(3))) +
        stat("去趋势 H", rec.hurst == null ? "—" : (rec.hurst.toFixed(3) + (rec.hurst_in_range === false ? "（样本受限）" : ""))) +
      '</div></div>';
    return head + '<div class="nq-trend-chart">' + out + '</div>' +
      '<div class="nq-trend-chart-note">蓝线为县级面积加权 NDVI 年值（缺测年份断开），红色虚线为 Sen 趋势拟合；作物年度口径见下方“口径说明”。</div>';
  }
  function paintTrendChart(el, cropKey, gb, countyName) {
    var host = $("nqTrendChart");
    if (!host) return;
    host.innerHTML = '<div class="nq-empty">加载县级年度 NDVI 序列…</div>';
    ensureTrendCounty(gb).then(function (doc) {
      if (S.top !== "growth" || S.sub.growth !== "trend" || el.hidden) return;
      var h = $("nqTrendChart");
      if (!h) return;
      var rec = doc.crops && doc.crops[cropKey];
      if (!rec) {
        h.innerHTML = '<div class="nq-empty">该县无“' + esc((doc.name || "") + " · " + cropKey) + '”的长期趋势记录</div>';
        return;
      }
      h.innerHTML = trendChartHtml(rec, countyName || doc.name || gb, rec.crop || cropKey);
    }).catch(function (e) {
      var h = $("nqTrendChart");
      if (h) h.innerHTML = '<div class="nq-error">县级序列加载失败：' + esc((e && e.message) || e) + "</div>";
    });
  }
  function renderTrend(el) {
    disposeGrowthChart();
    if (!cache["trend"]) setLoading(el, "加载县级作物长期趋势数据…");
    ensureTrend().then(function (data) {
      if (S.top !== "growth" || S.sub.growth !== "trend" || el.hidden) return;
      var cropKeys = Object.keys(data.crops || {});
      if (!S.trendCrop || !data.crops[S.trendCrop]) S.trendCrop = data.crops.winter_wheat ? "winter_wheat" : cropKeys[0];
      var cropKey = S.trendCrop;
      return ensureTrendCrop(cropKey).then(function (cropDoc) {
      if (S.top !== "growth" || S.sub.growth !== "trend" || el.hidden) return;
      var crop = (cropDoc && cropDoc.counties) ? cropDoc
        : ((data.crops && data.crops[cropKey]) || { name: cropKey, counties: [] });
      var all = (crop.counties || []).map(function (c) {
        var o = {};
        for (var k in c) o[k] = c[k];
        o.code = String(c.gb || "").slice(3);
        o.city = o.code.slice(0, 4);
        if (!o.prov) o.prov = o.code.slice(0, 2);
        return o;
      });
      var byCode = {};
      all.forEach(function (c) { byCode[c.code] = c; });
      var provSet = {};
      all.forEach(function (c) { provSet[c.prov] = 1; });
      var provList = Object.keys(provSet).sort();
      var drill = S.trendDrill || (S.trendDrill = initDrill());
      if (drill.prov && !provSet[drill.prov]) { S.trendDrill = initDrill(); drill = S.trendDrill; }

      var rows = all.filter(function (c) { return drillMatch(c, drill); });
      var validRows = rows.filter(function (c) { return c.valid; });
      var insuffRows = rows.filter(function (c) { return !c.valid; });
      var counts = trendAgg(rows);
      var sigUp = validRows.filter(function (c) { return c.class === "up_strong" || c.class === "up_weak"; });
      var sigDown = validRows.filter(function (c) { return c.class === "down_strong" || c.class === "down_weak"; });
      var stableRows = validRows.filter(function (c) { return c.class === "stable"; });
      var medSen = medianNum(validRows.map(function (c) { return c.sen; }).filter(function (v) { return v != null && isFinite(v); }));

      var tableSrc = rows.slice().sort(function (a, b) {
        var ra = TREND_RANK[a.class] == null ? 9 : TREND_RANK[a.class];
        var rb = TREND_RANK[b.class] == null ? 9 : TREND_RANK[b.class];
        if (ra !== rb) return ra - rb;
        return Math.abs(Number(b.sen) || 0) - Math.abs(Number(a.sen) || 0);
      });
      var tableRows = tableSrc.slice(0, 200).map(function (c) {
        var sens = c.sen == null ? "—" : signed(c.sen, 3);
        var pTxt = c.mk_p == null ? "—" : (c.mk_p < 0.001 ? "<0.001" : c.mk_p.toFixed(3));
        var hTxt = c.hurst == null ? "—" : (c.hurst.toFixed(3) + (c.hurst_in_range === false ? "*" : ""));
        var cls = c.valid ? (c.class.indexOf("up") === 0 ? "ok" : c.class.indexOf("down") === 0 ? "bad" : "mid") : "gray";
        return [
          esc(PROV_NAME[c.prov] || c.prov), esc(c.name),
          c.crop_year ? "跨年" : "日历年",
          (c.valid_years || 0) + " / " + (c.possible_years || 0),
          '<span class="num">' + sens + "</span>",
          '<span class="num">' + pTxt + "</span>",
          '<span class="num">' + hTxt + "</span>",
          badge(TREND_LABEL[c.class] || c.class_label || "—", cls),
          '<button type="button" class="nq-trend-link" data-trend-gb="' + esc(c.code) + '">看序列</button>'
        ];
      });

      var cropOptions = cropKeys.map(function (k) {
        return '<option value="' + esc(k) + '"' + (k === cropKey ? " selected" : "") + ">" + esc(data.crops[k].name || k) + "</option>";
      }).join("");
      var provOptions = '<option value="">全国</option>' + provList.map(function (p) {
        return '<option value="' + p + '"' + (drill.level !== "country" && p === drill.prov ? " selected" : "") + ">" + esc(PROV_NAME[p] || p) + "</option>";
      }).join("");

      var legend = '<span class="nq-g-legend-title">县趋势类型</span>' +
        '<span class="nq-g-leg"><i style="background:' + TREND_COLOR.up_strong + '"></i>' + TREND_LABEL.up_strong + "</span>" +
        '<span class="nq-g-leg"><i style="background:' + TREND_COLOR.up_weak + '"></i>' + TREND_LABEL.up_weak + "</span>" +
        '<span class="nq-g-leg"><i style="background:' + TREND_COLOR.stable + '"></i>' + TREND_LABEL.stable + "</span>" +
        '<span class="nq-g-leg"><i style="background:' + TREND_COLOR.down_weak + '"></i>' + TREND_LABEL.down_weak + "</span>" +
        '<span class="nq-g-leg"><i style="background:' + TREND_COLOR.down_strong + '"></i>' + TREND_LABEL.down_strong + "</span>" +
        '<span class="nq-g-leg"><i style="background:' + TREND_COLOR.insufficient + '"></i>' + TREND_LABEL.insufficient + "</span>" +
        '<span class="nq-g-leg"><i class="none"></i>无该作物记录</span>';

      var scopeTxt = drillScopeTitle(drill);
      var rightTitle = scopeTxt + " · 长期趋势";
      var rightSub = esc(crop.name) + " · 县级作物年度 NDVI 趋势";
      var rightMeta = '<span class="nq-g-pill">每年更新</span><span class="nq-g-pill">不占监测配额</span>';
      var trendInsight = '<div class="nq-insight">' + esc(scopeTxt) + " " + esc(crop.name) + "有效县 " + validRows.length + " 个，显著上升 " + sigUp.length + " 个、显著下降 " + sigDown.length + " 个、变化不显著 " + stableRows.length + " 个，有效年份不足 " + insuffRows.length + " 个" +
        (medSen == null ? "。" : "；有效县 Sen 斜率中位数 " + signed(medSen, 3) + " NDVI/10a。") + "</div>";

      var rightBody = trendInsight +
        '<div class="nq-card"><div class="nq-card-head"><h3>趋势类型构成</h3><span>' + esc(crop.name) + " · " + esc(scopeTxt) + "</span></div>" +
          stackBar([
            { label: TREND_LABEL.up_strong, value: counts.upStrong, color: TREND_COLOR.up_strong },
            { label: TREND_LABEL.up_weak, value: counts.upWeak, color: TREND_COLOR.up_weak },
            { label: TREND_LABEL.stable, value: counts.stable, color: TREND_COLOR.stable },
            { label: TREND_LABEL.down_weak, value: counts.downWeak, color: TREND_COLOR.down_weak },
            { label: TREND_LABEL.down_strong, value: counts.downStrong, color: TREND_COLOR.down_strong },
            { label: TREND_LABEL.insufficient, value: counts.insuff, color: TREND_COLOR.insufficient }
          ]) + "</div>" +
        '<div class="nq-card" id="nqTrendChartCard"><div class="nq-card-head"><h3>县级年度 NDVI 序列</h3><span>' + (drill.level === "county" ? "点击表格其他县可切换" : "点击地图县级单元或表格“看序列”") + "</span></div>" +
          '<div id="nqTrendChart">' + (drill.level === "county" && drill.county ? '<div class="nq-empty">加载县级年度 NDVI 序列…</div>' : '<div class="nq-empty">点击地图县级单元或表格“看序列”查看该县年度 NDVI 序列与 Sen 趋势线</div>') + "</div></div>" +
        '<details class="nq-card nq-trend-method"><summary>口径说明</summary><div class="nq-trend-method-body">' +
          '<p><b>数据源：</b>MODIS MOD13Q1 16 天合成（Terra，250 m 产品），复用县级作物稳定区掩膜按 2 km 概览网格面积加权；缺期在 GEE 可用时用同源 MOD13Q1 补齐。</p>' +
          '<p><b>年值：</b>作物年度内所有活跃物候期县级 NDVI 的等权平均；单年至少 4 个有效期且有效率≥50% 才记为有效年。跨年冬作物按上年 7 月—当年 6 月归为同一作物年度。</p>' +
          '<p><b>有效年份掩膜：</b>有效年≥20 年且≥80% 可能年份；不足者显示为“有效年份不足”，不参与趋势判读。</p>' +
          '<p><b>趋势与持续性：</b>Sen 斜率（NDVI/10a）与 Mann–Kendall 双侧检验（p&lt;0.05 显著）；先对年 NDVI 序列做 Theil–Sen 去趋势，再对残差计算多窗口 R/S（n=6..N//2）并经 Anis–Lloyd 校正 Hurst 指数；去趋势 H≥0.55 为强持续、0.45—0.55 为弱持续/不确定、&lt;0.45 为反持续，H 超出 [0,1] 记为样本受限。</p>' +
          '<p><b>提示：</b>年值序列长度约 25—26 年，去趋势 H 仅作持续性方向参考，不等同于长记忆显著检验；按 2 km 概览网格聚合，不是 250 m 像素级统计；每年随监测数据追加更新趋势指标，不占用日常监测配额。</p>' +
        "</div></details>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>县级长期趋势明细</h3><span>' + esc(crop.name) + " · 共 " + tableSrc.length + " 条（显示前 " + tableRows.length + "）</span></div>" +
          table([{ label: "省份" }, { label: "县名" }, { label: "年度口径" }, { label: "有效年", num: true }, { label: "Sen (NDVI/10a)", num: true }, { label: "MK p", num: true }, { label: "去趋势H", num: true }, { label: "趋势类型" }, { label: "序列" }], tableRows, { maxHeight: 330, empty: "当前范围无记录" }) +
        "</div>";

      var trendSummary =
        '<div class="stat-bar">' +
          '<div class="stat-kpi"><span>有效县数</span><b class="good">' + validRows.length + '</b><span>有效年份达标</span></div>' +
          '<div class="stat-kpi"><span>显著上升县</span><b class="good">' + sigUp.length + '</b><span>MK p&lt;0.05</span></div>' +
          '<div class="stat-kpi"><span>显著下降县</span><b class="bad">' + sigDown.length + '</b><span>MK p&lt;0.05</span></div>' +
          '<div class="stat-kpi"><span>变化不显著</span><b class="gray">' + stableRows.length + '</b><span>p≥0.05</span></div>' +
          '<div class="stat-kpi"><span>有效年份不足</span><b class="warn">' + insuffRows.length + '</b><span>≥20 年且≥80%</span></div>' +
        "</div>";
      el.innerHTML = growthSplitHtml({
        controls: '<label class="nq-field">作物 <select id="nqTrendCrop">' + cropOptions + "</select></label>" +
          '<label class="nq-field">省份 <select id="nqTrendProv">' + provOptions + "</select></label>" +
          '<span class="nq-toolbar-note">年值 · 每年更新 · 不占用日常监测配额</span>',
        crumbs: drillCrumbsHtml(drill, "nqTrendBack"),
        summary: trendSummary,
        legend: legend,
        rightTitle: rightTitle,
        rightSub: rightSub,
        rightMeta: rightMeta,
        rightBody: rightBody
      });
      bindGrowthSubTabs();
      bindGrowthNav(el, drill, function () { renderTrend(el); }, "nqTrendBack");

      if (drill.level === "county" && drill.county) paintTrendChart(el, cropKey, drill.county, drill.countyName);

      loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "growth" || S.sub.growth !== "trend" || el.hidden) return;
        if (!$("nqMap")) return;
        var nameByCode = {};
        if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
        var dataMap = {};
        if (drill.level === "country" || drill.level === "province") {
          var isCountry = drill.level === "country";
          var groups = {};
          rows.forEach(function (c) {
            var key = isCountry ? c.prov : c.city;
            if (!groups[key]) groups[key] = [];
            groups[key].push(c);
          });
          Object.keys(groups).forEach(function (key) {
            var a = trendAgg(groups[key]);
            var nm = nameByCode[key] || (isCountry ? (PROV_NAME[key] || key) : key);
            var med = medianNum(a.senVals);
            dataMap[key] = {
              value: a.valid, color: TREND_COLOR[a.dom],
              tip: "<b>" + esc(nm) + "</b><br/>主导趋势：" + esc(TREND_LABEL[a.dom] || a.dom) +
                "<br/>有效县：" + a.valid + " / " + a.total + "；显著上升：" + (a.upStrong + a.upWeak) + "，显著下降：" + (a.downWeak + a.downStrong) + "，不显著：" + a.stable + "，有效年份不足：" + a.insuff +
                (med == null ? "" : "<br/>有效县 Sen 中位数：" + signed(med, 3) + " NDVI/10a") +
                "<br/>" + (isCountry ? "点击下钻该省市级地图" : "点击下钻该市县级地图")
            };
          });
        } else {
          rows.forEach(function (c) {
            var sens = c.sen == null ? "—" : signed(c.sen, 3);
            dataMap[c.code] = {
              value: c.valid ? 1 : 0, color: TREND_COLOR[c.class],
              tip: "<b>" + esc((PROV_NAME[c.prov] || c.prov) + " · " + (nameByCode[c.code] || c.name)) + "</b><br/>趋势类型：" + esc(TREND_LABEL[c.class] || c.class_label) +
                "<br/>有效年份：" + c.valid_years + " / " + c.possible_years + " · Sen：" + sens + " NDVI/10a" +
                "<br/>MK p：" + (c.mk_p == null ? "—" : (c.mk_p < 0.001 ? "<0.001" : c.mk_p.toFixed(3))) + " · 去趋势H：" + (c.hurst == null ? "—" : (c.hurst.toFixed(3) + (c.hurst_in_range === false ? "（样本受限）" : ""))) +
                "<br/>点击查看该县年度 NDVI 序列"
            };
          });
        }
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: drill,
          selectedCode: drill.level === "county" ? drill.county : "",
          onPick: function (code, name) {
            if (drill.level === "country") {
              if (!provSet[code]) return;
              S.trendDrill = drillTargetProvince(code);
              renderTrend(el);
            } else if (drill.level === "province") {
              S.trendDrill = { level: "city", prov: drill.prov, city: code, cityName: name, county: "", countyName: "" };
              renderTrend(el);
            } else {
              S.trendDrill = { level: "county", prov: drill.prov, city: drill.city, cityName: drill.cityName, county: code, countyName: name };
              renderTrend(el);
            }
          }
        });
      });

      var tc = $("nqTrendCrop"), tp = $("nqTrendProv");
      if (tc) tc.addEventListener("change", function () {
        S.trendCrop = tc.value; S.trendDrill = initDrill();
        renderTrend(el);
      });
      if (tp) tp.addEventListener("change", function () {
        S.trendDrill = tp.value ? drillTargetProvince(tp.value) : initDrill();
        renderTrend(el);
      });
      el.querySelectorAll("[data-trend-gb]").forEach(function (b) {
        b.addEventListener("click", function () {
          var code = b.getAttribute("data-trend-gb");
          var c = byCode[code];
          if (!c) return;
          S.trendDrill = { level: "county", prov: c.prov, city: c.city, cityName: "", county: c.code, countyName: c.name };
          renderTrend(el);
        });
      });
      });
    }).catch(function (e) {
      if (S.top === "growth" && S.sub.growth === "trend") setError(el, e);
    });
  }

  // ---------- 灾害：核查优先序 ----------
  function renderDisasterSub(key, el) {
    if (key === "priority") renderPriorityLinked(el);
    else if (key === "damage") renderDamageLinked(el);
    else if (key === "water") renderWaterLinked(el);
  }
  function renderPriority(el) {
    setLoading(el, "汇总当前灾害告警县并叠加当前物候期…");
    Promise.all([ensureAlerts(), ensurePhenology()]).then(function (rs) {
      if (S.top !== "disaster" || S.sub.disaster !== "priority" || el.hidden) return;
      var alerts = rs[0], ph = rs[1];
      var types = alerts.types || {};
      var x = getXunInfo();
      var typeKeys = ["drought", "heat", "flood", "freeze"].filter(function (k) { return types[k]; });
      if (S.priType !== "all" && typeKeys.indexOf(S.priType) < 0) S.priType = "all";
      var union = {};
      typeKeys.forEach(function (tk) {
        (types[tk].counties || []).forEach(function (c) {
          var gb = c.gb || "";
          if (!union[gb]) union[gb] = { gb: gb, name: c.name || gb, prov: c.prov || provOfGb(gb), types: {} };
          union[gb].types[tk] = { lv: Number(c.lv || 0), rec: c };
        });
      });
      var selectedTypes = S.priType === "all" ? typeKeys : [S.priType];
      var rows = Object.keys(union).map(function (gb) {
        var u = union[gb];
        var present = Object.keys(u.types).filter(function (t) { return selectedTypes.indexOf(t) >= 0; });
        if (!present.length) return null;
        var maxLv = 0, totalLv = 0;
        present.forEach(function (t) { maxLv = Math.max(maxLv, u.types[t].lv); totalLv += u.types[t].lv; });
        if (maxLv < S.priMin) return null;
        var imp = countyCropImpact(ph, gb, present, x.idx);
        var score = maxLv * 100 + (present.length - 1) * 20 + Math.min(30, imp.high * 4 + imp.active);
        var advice = (maxLv === 3 && imp.high > 0) ? "立即核查" : (maxLv === 3 || (maxLv === 2 && imp.high > 0)) ? "优先核查" : (maxLv === 2 || imp.high > 0) ? "关注排查" : "常规监测";
        return {
          gb: gb, name: u.name, prov: u.prov, types: present, maxLv: maxLv, totalLv: totalLv,
          nTypes: present.length, active: imp.active, high: imp.high, highNames: imp.highNames, score: score, advice: advice
        };
      }).filter(Boolean).sort(function (a, b) {
        return b.score - a.score || b.maxLv - a.maxLv || b.high - a.high || String(a.name).localeCompare(String(b.name), "zh-CN");
      });
      var multi = rows.filter(function (r) { return r.nTypes >= 2; }).length;
      var lv3 = rows.filter(function (r) { return r.maxLv === 3; }).length;
      var high = rows.filter(function (r) { return r.high > 0; }).length;
      var top = rows.slice(0, 10).map(function (r) {
        return { label: r.name, value: r.score, text: String(r.score) + " 分" };
      });
      var tableRows = rows.slice(0, 140).map(function (r, i) {
        var badges = r.types.map(function (t) {
          var lv = union[r.gb].types[t].lv;
          return badge((TYPE_SHORT[t] || t) + "·" + (LEVEL_NAME[lv] || lv), LEVEL_CLS[lv] || "gray");
        }).join(" ");
        var cropTxt = r.active ? (r.active + " 种" + (r.high ? " / 高敏感 " + r.high + " 种" : "")) : "无在田记录";
        var tip = r.highNames.length ? r.highNames.join("、") : "";
        return [String(i + 1), esc(r.name), esc(PROV_NAME[r.prov] || r.prov), badges, esc(cropTxt) + (tip ? '<div class="nq-note">' + esc(tip) + "</div>" : ""), '<b>' + r.score + "</b>", esc(r.advice)];
      });
      var typeBtns = '<button type="button" data-ptype="all" class="' + (S.priType === "all" ? "on" : "") + '">全部灾种</button>' + typeKeys.map(function (t) {
        return '<button type="button" data-ptype="' + t + '" class="' + (S.priType === t ? "on" : "") + '">' + esc(TYPE_SHORT[t] || t) + "</button>";
      }).join("");
      var minBtns = [[0, "全部等级"], [1, "关注及以上"], [2, "预警及以上"], [3, "严重"]].map(function (m) {
        return '<button type="button" data-pmin="' + m[0] + '" class="' + (Number(S.priMin) === m[0] ? "on" : "") + '">' + m[1] + "</button>";
      }).join("");
      el.innerHTML = '<div class="nq-inner">' +
        pageHead("核查优先序", "把当前灾害告警县按“灾种等级 + 多灾种叠加 + 当前物候期高敏感在田作物”排序，辅助现场核查与保险初筛；为<b>定性优先序</b>，不是灾损定量或产量损失。") +
        '<div class="nq-toolbar"><div class="nq-seg" id="nqPriType">' + typeBtns + '</div><div class="nq-seg" id="nqPriMin">' + minBtns + "</div>" +
          '<span class="nq-toolbar-note">评估时点：' + esc(x.label) + " · 告警数据：" + esc(alertsCutoffText(alerts)) + "</span></div>" +
        '<div class="nq-kpis">' +
          kpi("筛选范围告警县", rows.length, S.priType === "all" ? "四类灾种并集" : TYPE_SHORT[S.priType] + "风险", "bad") +
          kpi("严重县", lv3, "max 等级 = 严重", "bad") +
          kpi("多灾种叠加县", multi, "同时命中 ≥2 类灾种", "warn") +
          kpi("有高敏感作物县", high, "当前旬物候期敏感", "cool") +
        "</div>" +
        '<div class="nq-grid">' +
          '<div class="nq-card"><div class="nq-card-head"><h3>高优先核查县 TOP 10</h3><span>优先分越高越靠前</span></div>' + bars(top, { max: 140 }) +
            '<p class="nq-note">优先分 = 最高灾种等级×100 + 多灾种叠加×20 + min(30, 高敏感在田作物数×4 + 在田作物种数)。仅为排序用的透明规则。</p></div>' +
          '<div class="nq-card"><div class="nq-card-head"><h3>使用建议</h3><span>核查调度</span></div>' +
            '<p class="nq-note"><b>立即核查：</b>严重等级且当前旬有高敏感在田作物，建议优先安排现场核查或电话调度。</p>' +
            '<p class="nq-note"><b>优先核查：</b>严重等级或预警等级叠加高敏感作物，建议列入近 1–2 日核查清单。</p>' +
            '<p class="nq-note"><b>关注排查：</b>预警等级或一般敏感作物，可结合县域长势 P、土壤墒情和水域面积复核。</p>' +
            '<p class="nq-note">当前旬无在田作物记录的县仍保留告警等级，但“当前作物期影响”标为无记录，不强行解释为当季作物受灾。</p></div>' +
        "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>告警县核查优先序清单</h3><span>显示 ' + tableRows.length + " / " + rows.length + " 条</span></div>" +
          table([{ label: "#" }, { label: "县名" }, { label: "省份" }, { label: "灾种与等级" }, { label: "在田作物 / 高敏感" }, { label: "优先分", num: true }, { label: "建议" }], tableRows, { empty: "当前筛选无告警县" }) +
        "</div></div>";
      var pt = $("nqPriType"), pm = $("nqPriMin");
      if (pt) pt.addEventListener("click", function (ev) { var b = ev.target.closest ? ev.target.closest("button[data-ptype]") : null; if (b) { S.priType = b.getAttribute("data-ptype"); renderPriority(el); } });
      if (pm) pm.addEventListener("click", function (ev) { var b = ev.target.closest ? ev.target.closest("button[data-pmin]") : null; if (b) { S.priMin = Number(b.getAttribute("data-pmin")); renderPriority(el); } });
    }).catch(function (e) {
      if (S.top === "disaster" && S.sub.disaster === "priority") setError(el, e);
    });
  }

  // ---------- 灾害：灾损评估与恢复跟踪 ----------
  function ensureHistoryAdmin(provs, base) {
    var key = "histAdmin:" + base + ":" + provs.slice().sort().join(",");
    return cached(key, function () {
      return Promise.all(provs.map(function (p) {
        return fetchJSON(base + "admin/" + p + ".json").catch(function () { return null; });
      })).then(function (files) {
        var map = {};
        files.forEach(function (f) {
          if (!f || !f.crops) return;
          Object.keys(f.crops).forEach(function (k) {
            var cs = (f.crops[k] && f.crops[k].counties) || {};
            Object.keys(cs).forEach(function (gb) {
              var r = cs[gb];
              if (!map[gb]) map[gb] = { gb: gb, name: r.name || gb, prov: r.prov || provOfGb(gb), crops: {} };
              map[gb].crops[k] = { value: r.value, cls: r.cls, grade: r.grade, area_wanmu: r.area_wanmu, no_data: !!r.no_data };
            });
          });
        });
        return map;
      });
    });
  }
  function pickPrevPeriod(manifest, cur) {
    var ps = Object.keys((manifest && manifest.periods) || {});
    var curScore = periodScore(cur);
    var before = ps.filter(function (p) { return p !== cur && periodScore(p) < curScore; }).sort(function (a, b) { return periodScore(b) - periodScore(a); });
    if (before.length) return before[0];
    var other = ps.filter(function (p) { return p !== cur; }).sort(function (a, b) { return periodScore(b) - periodScore(a); });
    return other[0] || "";
  }
  function adminStats(rec) {
    if (!rec || !rec.crops) return null;
    var keys = Object.keys(rec.crops).filter(function (k) { var x = rec.crops[k]; return x && x.value != null && !x.no_data; });
    if (!keys.length) return null;
    var sum = 0, area = 0, weakArea = 0, weakCount = 0;
    keys.forEach(function (k) {
      var x = rec.crops[k];
      sum += Number(x.value || 0);
      area += Number(x.area_wanmu || 0);
      if (x.cls === 0 || x.value < -0.1) { weakCount++; weakArea += Number(x.area_wanmu || 0); }
    });
    return { n: keys.length, avg: sum / keys.length, area: area, weakArea: weakArea, weakCount: weakCount };
  }
  function renderDamage(el) {
    setLoading(el, "汇总风险县灾损暴露并对比可用历史期长势…");
    Promise.all([ensureAlerts(), ensurePhenology(), ensureGrowthAdmin(), fetchJSON("data/pixel-growth-history.json")]).then(function (rs) {
      if (S.top !== "disaster" || S.sub.disaster !== "damage" || el.hidden) return;
      var alerts = rs[0], ph = rs[1], growth = rs[2], manifest = rs[3];
      var types = alerts.types || {};
      var typeKeys = ["drought", "heat", "flood", "freeze"].filter(function (k) { return types[k]; });
      if (typeKeys.indexOf(S.dmgType) < 0) S.dmgType = "drought";
      var curPeriod = (growth.meta && growth.meta.period) || manifest.latest || "";
      var prevPeriod = S.dmgPrev || pickPrevPeriod(manifest, curPeriod);
      var prevBase = prevPeriod && manifest.periods && manifest.periods[prevPeriod] && manifest.periods[prevPeriod].base;
      if (prevBase && prevBase.slice(-1) !== "/") prevBase += "/";
      var list = (types[S.dmgType] && types[S.dmgType].counties) || [];
      var provSet = {};
      list.forEach(function (c) { provSet[c.prov || provOfGb(c.gb)] = 1; });
      var provs = Object.keys(provSet);
      var histP = prevBase ? ensureHistoryAdmin(provs, prevBase).catch(function () { return {}; }) : Promise.resolve({});
      histP.then(function (histMap) {
        if (S.top !== "disaster" || S.sub.disaster !== "damage" || el.hidden) return;
        var x = getXunInfo();
        var rows = list.map(function (c) {
          var gb = c.gb || "";
          var curRec = growth.byCounty[gb];
          var prevRec = histMap[gb];
          var cs = adminStats(curRec), ps = adminStats(prevRec);
          var delta = (cs && ps) ? cs.avg - ps.avg : null;
          var status = "历史不足", scls = "gray";
          if (cs && ps) {
            var curWeak = cs.avg < -0.1, prevWeak = ps.avg < -0.1;
            if (prevWeak && !curWeak) { status = "改善"; scls = "ok"; }
            else if (!prevWeak && curWeak) { status = "转差"; scls = "bad"; }
            else if (curWeak && prevWeak) { status = "持续偏弱"; scls = "warn"; }
            else { status = "稳定"; scls = "mid"; }
          }
          var imp = countyCropImpact(ph, gb, [S.dmgType], x.idx);
          var lv = Number(c.lv || 0);
          return {
            gb: gb, name: c.name || (curRec && curRec.name) || gb, prov: c.prov || provOfGb(gb), lv: lv,
            cs: cs, ps: ps, delta: delta, status: status, scls: scls, active: imp.active, high: imp.high,
            score: lv * 100 + (cs ? Math.min(20, cs.area / 10) : 0) + (imp.high ? 10 : 0)
          };
        }).sort(function (a, b) { return b.score - a.score || b.lv - a.lv; });
        var totArea = 0, weakArea = 0, improved = 0, worsened = 0;
        rows.forEach(function (r) {
          if (r.cs) { totArea += r.cs.area; weakArea += r.cs.weakArea; }
          if (r.status === "改善") improved++;
          if (r.status === "转差" || r.status === "持续偏弱") worsened++;
        });
        var statusCount = {};
        rows.forEach(function (r) { statusCount[r.status] = (statusCount[r.status] || 0) + 1; });
        var statusBars = ["改善", "稳定", "持续偏弱", "转差", "历史不足"].map(function (k) {
          var cls = k === "改善" ? "" : k === "转差" ? "bad" : k === "持续偏弱" ? "warn" : k === "历史不足" ? "cool" : "";
          return { label: k, value: statusCount[k] || 0, cls: cls };
        });
        var tableRows = rows.slice(0, 140).map(function (r, i) {
          var curTxt = r.cs ? signed(r.cs.avg, 3) : "—";
          var dTxt = r.delta == null ? "—" : signed(r.delta, 3);
          var prevTxt = r.ps ? signed(r.ps.avg, 3) : "—";
          var weakTxt = r.cs ? fmt(r.cs.weakArea, 2) : "—";
          var areaTxt = r.cs ? fmt(r.cs.area, 2) : "—";
          return [String(i + 1), esc(r.name), esc(PROV_NAME[r.prov] || r.prov), badge(LEVEL_NAME[r.lv] || ("L" + r.lv), LEVEL_CLS[r.lv] || "gray"),
            r.active ? (r.active + (r.high ? " / 高敏 " + r.high : "")) : "无记录", areaTxt, curTxt, weakTxt, prevTxt, dTxt, badge(r.status, r.scls)];
        });
        var typeBtns = typeKeys.map(function (t) {
          return '<button type="button" data-dtype="' + t + '" class="' + (S.dmgType === t ? "on" : "") + '">' + esc(TYPE_SHORT[t] || t) + "</button>";
        }).join("");
        el.innerHTML = '<div class="nq-inner">' +
          pageHead("灾损评估与恢复跟踪", "把当前灾害告警县与分作物 250 m 长势 P 叠加，估计<b>风险暴露的监测覆盖面积、弱苗面积</b>，并与可用历史期对比识别改善/转差；为风险暴露与遥感长势口径，不等同实地灾损调查或产量损失。") +
          '<div class="nq-toolbar"><div class="nq-seg" id="nqDmgType">' + typeBtns + "</div>" +
            '<span class="nq-toolbar-note">当前期：' + esc((growth.meta && growth.meta.period_label) || curPeriod) + (prevPeriod ? " · 对比历史期：" + esc((manifest.periods[prevPeriod] && manifest.periods[prevPeriod].label) || prevPeriod) : " · 暂无可用历史期") + "</span></div>" +
          '<div class="nq-kpis">' +
            kpi("风险县数", rows.length, TYPE_SHORT[S.dmgType] + "风险", "bad") +
            kpi("风险县监测面积", fmt(totArea, 1), "万亩 · 分作物监测面积合计", "warn") +
            kpi("其中弱苗面积", fmt(weakArea, 1), "P < −0.1 作物监测面积", "bad") +
            kpi("较前期改善县", improved, prevPeriod ? "由弱转非弱" : "历史期不足", "good") +
            kpi("较前期转差/持续弱", worsened, prevPeriod ? "含持续偏弱" : "历史期不足", "warn") +
          "</div>" +
          '<div class="nq-grid">' +
            '<div class="nq-card"><div class="nq-card-head"><h3>灾损/恢复状态县数</h3><span>' + (prevPeriod ? esc(prevPeriod) + " → " + esc(curPeriod) : "无历史期") + "</span></div>" +
              bars(statusBars, { digits: 0 }) +
              '<p class="nq-note">恢复状态按县内多作物平均长势 P 与上期对比：上期 P&lt;−0.1、本期≥−0.1 记为改善；上期≥−0.1、本期&lt;−0.1 记为转差；两期均&lt;−0.1 记为持续偏弱。</p></div>' +
            '<div class="nq-card"><div class="nq-card-head"><h3>口径与限制</h3><span>风险暴露评估</span></div>' +
              '<p class="nq-note"><b>监测面积</b>为各县分作物 250 m 像元监测覆盖面积之和，同一地块可属于多种作物，合计值可能重叠，不能当作统计播种面积或实际成灾面积。</p>' +
              '<p class="nq-note"><b>弱苗面积</b>按县级长势 P &lt; −0.1 的作物监测面积汇总；县级 P 为缩尾后像元均值，弱苗面积不是像元级受灾面积。</p>' +
              '<p class="nq-note"><b>恢复跟踪</b>依赖可用的历史期目录（当前可用 ' + (manifest && manifest.periods ? Object.keys(manifest.periods).length : 0) + ' 期，最多保留 18 期）；历史期不足时标为“历史不足”，不做无依据推断。</p></div>' +
          "</div>" +
          '<div class="nq-card"><div class="nq-card-head"><h3>风险县灾损暴露与恢复跟踪清单</h3><span>显示 ' + tableRows.length + " / " + rows.length + " 条 · “在田/高敏”为当前旬物候期作物种数</span></div>" +
            table([{ label: "#" }, { label: "县名" }, { label: "省份" }, { label: "灾种等级" }, { label: "在田 / 高敏" }, { label: "监测面积（万亩）", num: true }, { label: "当前P", num: true }, { label: "弱苗面积", num: true }, { label: "前期P", num: true }, { label: "ΔP", num: true }, { label: "状态" }], tableRows, { empty: "当前灾种暂无风险县" }) +
          "</div></div>";
        var dt = $("nqDmgType");
        if (dt) dt.addEventListener("click", function (ev) {
          var b = ev.target.closest ? ev.target.closest("button[data-dtype]") : null;
          if (b) { S.dmgType = b.getAttribute("data-dtype"); renderDamage(el); }
        });
      });
    }).catch(function (e) {
      if (S.top === "disaster" && S.sub.disaster === "damage") setError(el, e);
    });
  }

  // ---------- 灾害：淹没分析 ----------
  function renderWater(el) {
    setLoading(el, "加载耕地疑似地表水体/积水面积…");
    Promise.all([ensureWater(), ensureCentroids(), ensureAlerts()]).then(function (rs) {
      if (S.top !== "disaster" || S.sub.disaster !== "water" || el.hidden) return;
      var water = rs[0], centroids = rs[1], alerts = rs[2];
      var floodMap = {};
      ((alerts.types && alerts.types.flood && alerts.types.flood.counties) || []).forEach(function (c) { floodMap[c.gb] = Number(c.lv || 0); });
      var counties = Object.keys(water.counties || {}).map(function (gb) {
        var a = water.counties[gb] || [0, 0, 0];
        return { gb: gb, prov: provOfGb(gb), name: nameOf(gb, centroids, gb), a1: Number(a[0] || 0), a2: Number(a[1] || 0), a3: Number(a[2] || 0), lv: floodMap[gb] || 0 };
      }).filter(function (c) { return c.a1 > 0; }).sort(function (a, b) { return b.a1 - a.a1; });
      var provRows = Object.keys(water.provinces || {}).map(function (p) {
        var a = water.provinces[p] || {};
        var a1 = Array.isArray(a) ? Number(a[0] || 0) : Number(a.a1 || 0);
        var a2 = Array.isArray(a) ? Number(a[1] || 0) : Number(a.a2 || 0);
        var a3 = Array.isArray(a) ? Number(a[2] || 0) : Number(a.a3 || 0);
        return { p: p, label: PROV_NAME[p] || p, a1: a1, a2: a2, a3: a3 };
      }).sort(function (a, b) { return b.a1 - a.a1; });
      var topProv = provRows.slice(0, 12).map(function (r) { return { label: r.label, value: r.a1, text: fmt(r.a1, 1) + " km²" }; });
      var tableRows = counties.slice(0, 140).map(function (c, i) {
        var lvTxt = c.lv ? badge(LEVEL_NAME[c.lv] || String(c.lv), LEVEL_CLS[c.lv] || "gray") : '<span class="nq-badge gray">—</span>';
        return [String(i + 1), esc(PROV_NAME[c.prov] || c.prov), esc(c.name), fmt(c.a1, 2), fmt(c.a2, 2), fmt(c.a3, 2), lvTxt];
      });
      var nat = water.national || { a1: 0, a2: 0, a3: 0 };
      el.innerHTML = '<div class="nq-inner">' +
        pageHead("洪涝 / 淹没分析", "基于 MODIS 250 m 近 8 天耕地内疑似地表水体/积水面积（JRC 永久水体剔除 + ESA WorldCover 耕地掩膜），按三级水体指数阈值累计统计；<b>不是全口径地表水域面积，也不等同于国标洪涝成灾面积</b>。") +
        '<div class="nq-toolbar"><span class="nq-toolbar-note" style="margin-left:0">期次：' + esc(water.period || "—") + " · 数据生成 " + esc((window.NQTime && NQTime.fmtDateTime(water.generated_at)) || water.generated_at || "—") + " · 单位 km²</span></div>" +
        '<div class="nq-kpis">' +
          kpi("疑似地表水体（关注）", fmt(nat.a1, 1), "a1 ≥ 0.05 · km²", "cool") +
          kpi("预警级水体", fmt(nat.a2, 1), "a2 ≥ 0.20 · km²", "warn") +
          kpi("严重级水体", fmt(nat.a3, 1), "a3 ≥ 0.40 · km²", "bad") +
          kpi("涉及县数（a1>0）", counties.length, "有疑似水体的县", "good") +
          kpi("渍涝告警县", Object.keys(floodMap).length, "来自灾害告警", "warn") +
        "</div>" +
        '<div class="nq-grid">' +
          '<div class="nq-card"><div class="nq-card-head"><h3>分省疑似水体面积 TOP 12</h3><span>a1 累计口径 · km²</span></div>' + bars(topProv, { digits: 1, cls: "cool" }) +
            '<p class="nq-note">累计规则：a1 ≥ a2 ≥ a3，a1 为全部疑似地表水体面积；三级均为累计面积口径。</p></div>' +
          '<div class="nq-card"><div class="nq-card-head"><h3>判定阈值</h3><span>MODIS MOD09GQ</span></div>' +
            table([{ label: "等级" }, { label: "水体指数阈值" }], [
              [badge("关注", "mid"), esc((water.thresholds && water.thresholds.a1) || "水体指数 ≥ 0.05")],
              [badge("预警", "warn"), esc((water.thresholds && water.thresholds.a2) || "水体指数 ≥ 0.20")],
              [badge("严重", "bad"), esc((water.thresholds && water.thresholds.a3) || "水体指数 ≥ 0.40")]
            ]) +
            '<p class="nq-note">' + esc(water.note || "") + "</p></div>" +
        "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>县级疑似地表水体清单</h3><span>按 a1 降序 · 显示 ' + tableRows.length + " / " + counties.length + " 条</span></div>" +
          table([{ label: "#" }, { label: "省份" }, { label: "县名" }, { label: "a1 关注（km²）", num: true }, { label: "a2 预警（km²）", num: true }, { label: "a3 严重（km²）", num: true }, { label: "渍涝告警" }], tableRows, { empty: "当前无耕地疑似地表水体记录" }) +
        "</div></div>";
    }).catch(function (e) {
      if (S.top === "disaster" && S.sub.disaster === "water") setError(el, e);
    });
  }

  // ---------- 农业气象：墒情与灌溉 ----------
  function soilClass(z) {
    if (z == null || isNaN(Number(z))) return { label: "—", cls: "gray", tip: "无数据" };
    z = Number(z);
    if (z <= -1.5) return { label: "缺墒", cls: "bad", tip: "建议灌溉 / 造墒" };
    if (z <= -0.5) return { label: "偏干", cls: "warn", tip: "关注墒情，适时补墒" };
    if (z < 0.5) return { label: "正常", cls: "ok", tip: "墒情适宜" };
    if (z < 1.5) return { label: "偏湿", cls: "mid", tip: "注意排渍降湿" };
    return { label: "过湿", cls: "bad", tip: "及时排渍" };
  }
  function renderAgrometSub(key, el) {
    if (key === "soil") renderSoilLinked(el);
    else if (key === "thermal") renderThermalLinked(el);
    else renderSoilLinked(el);
  }
  function renderSoil(el) {
    setLoading(el, "加载 ERA5-Land 0–7 cm 土壤湿度…");
    Promise.all([ensureSoil(), ensureCentroids()]).then(function (rs) {
      if (S.top !== "agromet" || S.sub.agromet !== "soil" || el.hidden) return;
      var soil = rs[0], centroids = rs[1];
      var all = Object.keys(soil.counties || {}).map(function (gb) {
        var a = soil.counties[gb] || [];
        return { gb: gb, prov: provOfGb(gb), name: nameOf(gb, centroids, gb), sm: a[0], mean: a[1], z: a[2] };
      }).filter(function (c) { return c.z != null && !isNaN(Number(c.z)); });
      var provs = {};
      all.forEach(function (c) { provs[c.prov] = 1; });
      var prov = S.soilProv || "";
      if (prov && !provs[prov]) { prov = ""; S.soilProv = ""; }
      var rows = all.filter(function (c) { return !prov || c.prov === prov; });
      var dry = rows.filter(function (c) { return Number(c.z) <= -1.5; });
      var low = rows.filter(function (c) { return Number(c.z) > -1.5 && Number(c.z) <= -0.5; });
      var wet = rows.filter(function (c) { return Number(c.z) >= 1.5; });
      var meanZ = rows.length ? rows.reduce(function (a, c) { return a + Number(c.z); }, 0) / rows.length : null;
      var provAgg = {};
      rows.forEach(function (c) {
        if (!provAgg[c.prov]) provAgg[c.prov] = { sum: 0, n: 0, dry: 0 };
        provAgg[c.prov].sum += Number(c.z); provAgg[c.prov].n++;
        if (Number(c.z) <= -1.5) provAgg[c.prov].dry++;
      });
      var provBars = Object.keys(provAgg).map(function (p) {
        return { label: PROV_NAME[p] || p, value: provAgg[p].sum / provAgg[p].n, text: signed(provAgg[p].sum / provAgg[p].n, 2), cls: "bad" };
      }).sort(function (a, b) { return a.value - b.value; }).slice(0, 12);
      var tableRows = rows.slice().sort(function (a, b) { return Number(a.z) - Number(b.z); }).slice(0, 160).map(function (c) {
        var k = soilClass(c.z);
        return [esc(PROV_NAME[c.prov] || c.prov), esc(c.name), fmt(c.sm, 3), fmt(c.mean, 3), signed(c.z, 2), badge(k.label, k.cls), esc(k.tip)];
      });
      var provOptions = '<option value="">全国</option>' + Object.keys(provs).sort().map(function (p) {
        return '<option value="' + p + '"' + (p === prov ? " selected" : "") + ">" + esc(PROV_NAME[p] || p) + "</option>";
      }).join("");
      el.innerHTML = '<div class="nq-inner">' +
        pageHead("墒情与灌溉辅助", "基于 ECMWF ERA5-Land 0–7 cm 表层土壤湿度近 5 天均值，对比前 10 年同期计算 zSM；<b>再分析产品，不是田间实测墒情</b>；灌溉建议仅按土壤湿度距平给出提示，需结合降水与田间持水量判断。") +
        '<div class="nq-toolbar"><label class="nq-field">省份 <select id="nqSoilProv">' + provOptions + "</select></label>" +
          '<span class="nq-toolbar-note">数据截至：' + esc(soil.cutoff || "—") + " · 近5天均值 · " + esc(soil.window || "") + "</span></div>" +
        '<div class="nq-kpis">' +
          kpi("覆盖县数", rows.length, "0.1° 格点聚合到县", "cool") +
          kpi("缺墒县（z≤−1.5）", dry.length, "建议灌溉/造墒", "bad") +
          kpi("偏干县（−1.5<z≤−0.5）", low.length, "关注墒情", "warn") +
          kpi("过湿县（z≥1.5）", wet.length, "注意排渍", "cool") +
          kpi("平均 zSM", signed(meanZ, 2), "相对前10年同期", "good") +
        "</div>" +
        '<div class="nq-grid">' +
          '<div class="nq-card"><div class="nq-card-head"><h3>分省平均 zSM（偏干 TOP 12）</h3><span>越靠左越偏干</span></div>' + bars(provBars, { digits: 2, cls: "bad" }) +
            '<p class="nq-note">zSM =（近5天土壤湿度 − 前10年同期均值）/ 前10年同期标准差；负值表示较常年偏干。</p></div>' +
          '<div class="nq-card"><div class="nq-card-head"><h3>墒情分级与灌溉提示</h3><span>ERA5-Land 0–7 cm</span></div>' +
            table([{ label: "分级" }, { label: "zSM" }, { label: "灌溉/排渍提示" }], [
              [badge("缺墒", "bad"), "z ≤ −1.5", "建议灌溉 / 造墒"],
              [badge("偏干", "warn"), "−1.5 < z ≤ −0.5", "关注墒情，适时补墒"],
              [badge("正常", "ok"), "−0.5 < z < 0.5", "墒情适宜"],
              [badge("偏湿", "mid"), "0.5 ≤ z < 1.5", "注意排渍降湿"],
              [badge("过湿", "bad"), "z ≥ 1.5", "及时排渍"]
            ]) + '<p class="nq-note">本页只做表层土壤湿度距平判断，不替代田间实测；灌溉决策还应结合近期降水、作物需水关键期与水源条件。</p></div>' +
        "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>县级墒情明细</h3><span>按 zSM 升序（最偏干在前） · 显示 ' + tableRows.length + " / " + rows.length + " 条</span></div>" +
          table([{ label: "省份" }, { label: "县名" }, { label: "土壤湿度 m³/m³", num: true }, { label: "近10年同期", num: true }, { label: "zSM", num: true }, { label: "墒情" }, { label: "灌溉/排渍提示" }], tableRows) +
        "</div></div>";
      var sp = $("nqSoilProv");
      if (sp) sp.addEventListener("change", function () { S.soilProv = sp.value; renderSoil(el); });
    }).catch(function (e) {
      if (S.top === "agromet" && S.sub.agromet === "soil") setError(el, e);
    });
  }

  // ---------- 农业气象：积温与无霜期 ----------
  function renderThermal(el) {
    setLoading(el, "加载省级积温与无霜期摘要…");
    ensureAgromet().then(function (doc) {
      if (S.top !== "agromet" || S.sub.agromet !== "thermal" || el.hidden) return;
      var ps = Object.keys(doc.provinces || {}).map(function (k) { return doc.provinces[k]; });
      var validGdd = ps.filter(function (p) { return p.gdd10 != null; });
      var avgGdd = validGdd.length ? validGdd.reduce(function (a, p) { return a + Number(p.gdd10); }, 0) / validGdd.length : null;
      var frost = ps.filter(function (p) { return p.frost_free_days != null; });
      var avgFrost = frost.length ? frost.reduce(function (a, p) { return a + Number(p.frost_free_days); }, 0) / frost.length : null;
      var warmer = ps.filter(function (p) { return p.gdd_anomaly_pct != null && p.gdd_anomaly_pct > 1; }).length;
      var cooler = ps.filter(function (p) { return p.gdd_anomaly_pct != null && p.gdd_anomaly_pct < -1; }).length;
      var top = ps.slice().sort(function (a, b) { return Number(b.gdd10 || 0) - Number(a.gdd10 || 0); }).slice(0, 12).map(function (p) {
        return { label: p.name, value: p.gdd10, text: fmt(p.gdd10, 0) + " ℃·d", cls: "warm" };
      });
      var rows = ps.slice().sort(function (a, b) { return Number(b.gdd10 || 0) - Number(a.gdd10 || 0); }).map(function (p) {
        var frostTxt = p.frost_free_days != null ? String(p.frost_free_days) : (p.last_frost || p.first_frost ? "—" : "未见≤0℃");
        var anomalyCls = p.gdd_anomaly_pct > 1 ? "ok" : p.gdd_anomaly_pct < -1 ? "warn" : "gray";
        return [esc(p.name), fmt(p.gdd10, 0), '<span class="nq-badge ' + anomalyCls + '">' + signed(p.gdd_anomaly_pct, 1) + "%</span>", frostTxt, esc(p.last_frost || "—"), esc(p.first_frost || "—"), fmt(p.precip_total, 0)];
      });
      el.innerHTML = '<div class="nq-inner">' +
        pageHead("积温与无霜期", "基于 Open-Meteo ERA5 日值（省会/首府代表点，<b>非全省面积加权</b>）统计 2026 年 ≥10℃ 积温、无霜期与年降水；用于农时与热量条件背景判断。") +
        '<div class="nq-toolbar"><span class="nq-toolbar-note" style="margin-left:0">时段：' + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date) + " · 对比 " + esc(doc.period.prev_year) + " 年 · " + esc(doc.source || "") + "</span></div>" +
        '<div class="nq-kpis">' +
          kpi("覆盖省级单元", ps.length, "31 个省级代表点", "cool") +
          kpi("平均 ≥10℃ 积温", fmt(avgGdd, 0), "℃·d · 省内代表点", "good") +
          kpi("平均无霜期", fmt(avgFrost, 0), "天 · 有霜冻站点的均值", "good") +
          kpi("较上年偏暖省", warmer, "GDD 变幅 > +1%", "warn") +
          kpi("较上年偏冷省", cooler, "GDD 变幅 < −1%", "cool") +
        "</div>" +
        '<div class="nq-grid">' +
          '<div class="nq-card"><div class="nq-card-head"><h3>≥10℃ 积温 TOP 12</h3><span>℃·d</span></div>' + bars(top, { digits: 0 }) +
            '<p class="nq-note">GDD10 = 日平均气温高于 10℃ 部分逐日累加；2026 年为截至最新可用日期的年内累计值，年末解读时注意与上年同期的可比性。</p></div>' +
          '<div class="nq-card"><div class="nq-card-head"><h3>无霜期口径</h3><span>春季终霜日至秋季初霜日</span></div>' +
            '<p class="nq-note">无霜期 = 春季最后一次日最低气温 &lt;0℃ 的日期（终霜日）至秋季第一次日最低气温 &lt;0℃ 的日期（初霜日）之间的天数。</p>' +
            '<p class="nq-note">热带地区代表点全年未出现 ≤0℃ 时显示“未见≤0℃”；无霜期仅反映温度条件，不含地形、品种抗寒性与实际农事安排。</p>' +
            '<p class="nq-note">' + esc(doc.note || "") + "</p></div>" +
        "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>省级积温与无霜期明细</h3><span>按 ≥10℃ 积温降序</span></div>' +
          table([{ label: "省份" }, { label: "≥10℃ 积温（℃·d）", num: true }, { label: "较上年", num: true }, { label: "无霜期（天）", num: true }, { label: "终霜日" }, { label: "初霜日" }, { label: "年降水（mm）", num: true }], rows) +
        "</div></div>";
    }).catch(function (e) {
      if (S.top === "agromet" && S.sub.agromet === "thermal") setError(el, e);
    });
  }

  // ---------- 农业气象：越冬条件 ----------
  function renderWinter(el) {
    setLoading(el, "加载省级越冬低温条件摘要…");
    ensureAgromet().then(function (doc) {
      if (S.top !== "agromet" || S.sub.agromet !== "winter" || el.hidden) return;
      var ps = Object.keys(doc.provinces || {}).map(function (k) { return doc.provinces[k]; });
      var sorted = ps.slice().sort(function (a, b) { return Number(b.negdd_oct || 0) - Number(a.negdd_oct || 0); });
      var coldest = sorted[0] || {};
      var milder = ps.filter(function (p) { return p.negdd_oct_prev != null && Number(p.negdd_oct) > Number(p.negdd_oct_prev); }).length;
      var minRec = ps.slice().sort(function (a, b) { return Number(a.tmin_min || 99) - Number(b.tmin_min || 99); })[0] || {};
      var coldRec = ps.slice().sort(function (a, b) { return Number(b.cold_days_10 || 0) - Number(a.cold_days_10 || 0); })[0] || {};
      var avgNeg = ps.length ? ps.reduce(function (a, p) { return a + Number(p.negdd_oct || 0); }, 0) / ps.length : null;
      var top = sorted.slice(0, 12).map(function (p) {
        return { label: p.name, value: p.negdd_oct, text: fmt(p.negdd_oct, 0) + " ℃·d", cls: "cool" };
      });
      var rows = sorted.map(function (p) {
        var prev = p.negdd_oct_prev;
        var change = (prev != null && Number(prev) > 0) ? (Number(p.negdd_oct) - Number(prev)) / Number(prev) * 100 : null;
        var tip, cls;
        if (Number(p.negdd_oct || 0) >= 150 || Number(p.cold_days_10 || 0) >= 10) { tip = "偏冷，关注越冬防冻"; cls = "bad"; }
        else if (change != null && change > 20) { tip = "较上年同期偏冷"; cls = "warn"; }
        else if (change != null && change < -20) { tip = "较上年同期偏暖"; cls = "ok"; }
        else { tip = "接近上年同期"; cls = "gray"; }
        return [esc(p.name), fmt(p.negdd_oct, 0), change == null ? "—" : '<span class="nq-badge ' + (change > 0 ? "warn" : "ok") + '">' + signed(change, 1) + "%</span>", fmt(p.tmin_min, 1), p.cold_days_10 != null ? String(p.cold_days_10) : "—", badge(tip, cls)];
      });
      el.innerHTML = '<div class="nq-inner">' +
        pageHead("越冬条件监测", "基于省级代表点日最低气温与负积温，跟踪秋冬降温进程与越冬低温暴露；<b>仅温度角度提示</b>，不含积雪覆盖、品种抗寒性、土壤墒情与设施保温条件。") +
        '<div class="nq-toolbar"><span class="nq-toolbar-note" style="margin-left:0">时段：' + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date) + " · 负积温统计自 10 月 1 日起 · 对比 " + esc(doc.period.prev_year) + " 年</span></div>" +
        '<div class="nq-kpis">' +
          kpi("10月以来负积温最高", fmt(coldest.negdd_oct, 0) + " ℃·d", coldest.name || "—", "cool") +
          kpi("较上年同期偏冷省", milder, "负积温高于上年同期", "warn") +
          kpi("年最低气温极值", fmt(minRec.tmin_min, 1) + "℃", minRec.name || "—", "cool") +
          kpi("≤−10℃ 日数最多", (coldRec.cold_days_10 != null ? coldRec.cold_days_10 + " 天" : "—"), coldRec.name || "—", "bad") +
          kpi("平均 10 月以来负积温", fmt(avgNeg, 0), "℃·d · 31 个代表点", "good") +
        "</div>" +
        '<div class="nq-grid">' +
          '<div class="nq-card"><div class="nq-card-head"><h3>10 月以来负积温 TOP 12</h3><span>℃·d · 数值越大越冬热量越不利</span></div>' + bars(top, { digits: 0, cls: "cool" }) +
            '<p class="nq-note">负积温 = 日平均气温低于 0℃ 的绝对值逐日累加。负积温越高，越冬期热量条件越偏冷，冬小麦、油菜等越冬作物受冻风险背景越高。</p></div>' +
          '<div class="nq-card"><div class="nq-card-head"><h3>越冬提示规则</h3><span>透明规则</span></div>' +
            '<p class="nq-note"><b>偏冷：</b>10 月以来负积温 ≥150℃·d 或年内 ≤−10℃ 日数 ≥10 天，提示关注越冬防冻。</p>' +
            '<p class="nq-note"><b>较上年偏冷：</b>10 月以来负积温较上年同期偏高 20% 以上（未达到“偏冷”阈值）。</p>' +
            '<p class="nq-note">本页为省级代表点背景监测，具体到县请结合灾害监测中的<b>冻害风险</b>与当前作物期影响研判。</p></div>' +
        "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>省级越冬条件明细</h3><span>按 10 月以来负积温降序</span></div>' +
          table([{ label: "省份" }, { label: "10月以来负积温（℃·d）", num: true }, { label: "较上年同期", num: true }, { label: "年最低气温（℃）", num: true }, { label: "≤−10℃ 日数", num: true }, { label: "越冬提示" }], rows) +
        "</div></div>";
    }).catch(function (e) {
      if (S.top === "agromet" && S.sub.agromet === "winter") setError(el, e);
    });
  }

  // ---------- 灾害 / 农业气象：统一左右联动视图（参考长势总览） ----------
  function gbCountyOf(gb) { return String(gb || "").replace(/^156/, ""); }
  function gbCityOf(gb) { return gbCountyOf(gb).slice(0, 4); }
  function rowInDrill(prov, gb, drill) {
    if (!drill || drill.level === "country") return true;
    var p = String(prov || provOfGb(gb));
    if (p !== drill.prov) return false;
    if (drill.level === "province") return true;
    var g = gbCountyOf(gb);
    if (drill.city && drill.city !== "*" && g.slice(0, 4) !== drill.city) return false;
    if (drill.level === "county") return g === drill.county;
    return true;
  }
  function rowsForMap(rows, drill) {
    return rows.filter(function (r) {
      if (drill.level === "country") return true;
      if (r.prov !== drill.prov) return false;
      if (drill.level === "province" || drill.city === "*") return true;
      return gbCityOf(r.gb) === drill.city;
    });
  }
  function drillTargetForProv(code) { return drillTargetProvince(code); }
  function pickLinkedDrill(drill, code, name, rows, setter, rerender) {
    if (drill.level === "country") {
      if (!rows.some(function (r) { return r.prov === code; })) return;
      setter(drillTargetForProv(code));
    } else if (drill.level === "province") {
      if (!rows.some(function (r) { return r.prov === drill.prov && gbCityOf(r.gb) === code; })) return;
      setter({ level: "city", prov: drill.prov, city: code, cityName: name, county: "", countyName: "" });
    } else {
      var scoped = rows.filter(function (r) { return rowInDrill(r.prov, r.gb, drill); });
      if (!scoped.some(function (r) { return gbCountyOf(r.gb) === code; })) return;
      setter({ level: "county", prov: drill.prov, city: drill.city, cityName: drill.cityName, county: code, countyName: name });
    }
    rerender();
  }
  function legendItems(items) {
    return '<span class="nq-g-legend-title">图例</span>' + items.map(function (it) {
      return '<span class="nq-g-leg"><i style="background:' + it.color + '"></i>' + esc(it.label) + (it.text != null ? ' <b>' + esc(it.text) + "</b>" : "") + "</span>";
    }).join("");
  }
  function linkedTabsHtml(top) { return subTabsHtml(top); }
  function statKpi(label, val, sub, cls) {
    return '<div class="stat-kpi"><span>' + esc(label) + "</span><b" + (cls ? ' class="' + cls + '"' : "") + ">" + esc(val) + "</b><span>" + esc(sub || "") + "</span></div>";
  }
  function topBarsFromRows(rows, keyFn, labelFn, valFn, topN) {
    var m = {};
    rows.forEach(function (r) {
      var k = keyFn(r);
      if (!m[k]) m[k] = { key: k, sum: 0, n: 0, max: 0 };
      m[k].sum += Number(valFn(r) || 0);
      m[k].n++;
      m[k].max = Math.max(m[k].max, Number(valFn(r) || 0));
    });
    return Object.keys(m).map(function (k) {
      return { label: labelFn(k, m[k]), value: m[k].sum, n: m[k].n };
    }).sort(function (a, b) { return b.value - a.value; }).slice(0, topN || 12);
  }

  // ---------- 灾害：核查优先序（左右联动） ----------
  function renderPriorityLinked(el) {
    Promise.all([ensureAlerts(), ensurePhenology()]).then(function (rs) {
      if (S.top !== "disaster" || S.sub.disaster !== "priority" || el.hidden) return;
      var alerts = rs[0], ph = rs[1];
      var types = alerts.types || {};
      var x = getXunInfo();
      var typeKeys = ["drought", "heat", "flood", "freeze"].filter(function (k) { return types[k]; });
      if (S.priType !== "all" && typeKeys.indexOf(S.priType) < 0) S.priType = "all";
      if (!S.priDrill) S.priDrill = initDrill();
      var drill = S.priDrill;
      var union = {};
      typeKeys.forEach(function (tk) {
        (types[tk].counties || []).forEach(function (c) {
          var gb = c.gb || "";
          if (!union[gb]) union[gb] = { gb: gb, name: c.name || gb, prov: c.prov || provOfGb(gb), types: {} };
          union[gb].types[tk] = { lv: Number(c.lv || 0), rec: c };
        });
      });
      var selectedTypes = S.priType === "all" ? typeKeys : [S.priType];
      var records = Object.keys(union).map(function (gb) {
        var u = union[gb];
        var present = Object.keys(u.types).filter(function (t) { return selectedTypes.indexOf(t) >= 0; });
        if (!present.length) return null;
        var maxLv = 0;
        present.forEach(function (t) { maxLv = Math.max(maxLv, u.types[t].lv); });
        if (maxLv < S.priMin) return null;
        return { gb: gb, name: u.name, prov: u.prov, types: present, lvs: u.types, maxLv: maxLv };
      }).filter(Boolean);
      var allRows = records.map(function (r) {
        var maxLv = r.maxLv, imp = countyCropImpact(ph, r.gb, r.types, x.idx);
        var score = maxLv * 100 + (r.types.length - 1) * 20 + Math.min(30, imp.high * 4 + imp.active);
        var advice = (maxLv === 3 && imp.high > 0) ? "立即核查" : (maxLv === 3 || (maxLv === 2 && imp.high > 0)) ? "优先核查" : (maxLv === 2 || imp.high > 0) ? "关注排查" : "常规监测";
        return { gb: r.gb, name: r.name, prov: r.prov, types: r.types, lvs: r.lvs, maxLv: maxLv, nTypes: r.types.length, active: imp.active, high: imp.high, highNames: imp.highNames, score: score, advice: advice };
      }).sort(function (a, b) { return b.score - a.score || b.maxLv - a.maxLv || b.high - a.high || String(a.name).localeCompare(String(b.name), "zh-CN"); });
      var rows = allRows.filter(function (r) { return rowInDrill(r.prov, r.gb, drill); });
      var lv3 = rows.filter(function (r) { return r.maxLv === 3; }).length;
      var multi = rows.filter(function (r) { return r.nTypes >= 2; }).length;
      var high = rows.filter(function (r) { return r.high > 0; }).length;
      var top = rows.slice(0, 10).map(function (r) { return { label: r.name, value: r.score, text: r.score + " 分", cls: r.maxLv === 3 ? "bad" : r.maxLv === 2 ? "warn" : "" }; });
      var tableRows = rows.slice(0, 140).map(function (r, i) {
        var bd = r.types.map(function (t) { return badge((TYPE_SHORT[t] || t) + "·" + (LEVEL_NAME[r.lvs[t].lv] || r.lvs[t].lv), LEVEL_CLS[r.lvs[t].lv] || "gray"); }).join(" ");
        var cropTxt = r.active ? (r.active + " 种" + (r.high ? " / 高敏 " + r.high : "")) : "无在田";
        var tip = r.highNames && r.highNames.length ? '<div class="nq-note">' + esc(r.highNames.join("、")) + "</div>" : "";
        return [String(i + 1), "<b>" + esc(r.name) + "</b>" + tip, esc(PROV_NAME[r.prov] || r.prov), bd, esc(cropTxt), "<b>" + r.score + "</b>", esc(r.advice)];
      });
      var col = { 3: "#b42318", 2: "#e07b00", 1: "#e0b400" };
      var dataMap = {};
      var mapRows = rowsForMap(allRows, drill);
      if (drill.level === "country" || drill.level === "province") {
        var isCountry = drill.level === "country";
        var grp = {};
        mapRows.forEach(function (r) {
          var k = isCountry ? r.prov : gbCityOf(r.gb);
          if (!grp[k]) grp[k] = { lv: 0, n: 0, l3: 0, high: 0, name: r.name };
          grp[k].lv = Math.max(grp[k].lv, r.maxLv); grp[k].n++; if (r.maxLv === 3) grp[k].l3++; grp[k].high += r.high;
        });
        Object.keys(grp).forEach(function (k) {
          var g = grp[k], share = g.l3 / g.n, nm = isCountry ? (PROV_NAME[k] || k) : "";
          var sc = share >= 0.6 ? "#b42318" : share >= 0.3 ? "#e07b00" : share > 0 ? "#e0b400" : "#5b8db8";
          dataMap[k] = { value: share, color: sc, tip: "<b>" + esc(nm || "当前单元") + "</b><br/>告警县：" + g.n + " · 严重县：" + g.l3 + "（" + pct(share) + "）<br/>最高等级：" + (LEVEL_NAME[g.lv] || "无") + " · 高敏感作物县：" + g.high + "<br/>" + (isCountry ? "点击下钻该省" : "点击下钻该市") };
        });
      } else {
        mapRows.forEach(function (r) {
          var code = gbCountyOf(r.gb);
          dataMap[code] = { value: r.maxLv, color: col[r.maxLv] || "#e8f0eb", tip: "<b>" + esc(r.name) + "</b><br/>灾种：" + r.types.map(function (t) { return TYPE_SHORT[t] || t; }).join("、") + "<br/>最高等级：" + (LEVEL_NAME[r.maxLv] || "—") + "<br/>优先分：" + r.score + " · " + r.advice + "<br/>点击查看该县明细" };
        });
      }
      var summary = '<div class="stat-bar">' +
        statKpi("筛选范围告警县", rows.length, drill.level === "country" ? "四类灾种并集" : drillScopeTitle(drill), "bad") +
        statKpi("严重县", lv3, "最高等级 = 严重", "bad") +
        statKpi("多灾种叠加县", multi, "同时命中 ≥2 类", "warn") +
        statKpi("有高敏感作物县", high, "当前旬物候期敏感", "cool") +
        statKpi("首要核查县", rows[0] ? rows[0].name : "—", rows[0] ? rows[0].score + " 分 · " + rows[0].advice : "当前筛选无告警", "warn") +
        '</div>';
      var typeSel = '<option value="all"' + (S.priType === "all" ? " selected" : "") + '>全部灾种</option>' + typeKeys.map(function (t) { return '<option value="' + t + '"' + (S.priType === t ? " selected" : "") + ">" + esc(TYPE_SHORT[t] || t) + "风险</option>"; }).join("");
      var minSel = [[0, "全部等级"], [1, "关注及以上"], [2, "预警及以上"], [3, "严重"]].map(function (m) { return '<option value="' + m[0] + '"' + (Number(S.priMin) === m[0] ? " selected" : "") + ">" + m[1] + "</option>"; }).join("");
      var topName = rows[0] ? rows[0].name + "（" + rows[0].score + " 分，" + rows[0].advice + "）" : "当前筛选无告警县";
      var insight = '<div class="nq-insight"><b>一句话结论：</b>' + esc(drillScopeTitle(drill)) + '当前筛选共 <b>' + rows.length + '</b> 个告警县，严重县 <b>' + lv3 + '</b> 个、多灾种叠加 <b>' + multi + '</b> 个；最高优先：<b>' + esc(topName) + '</b>。<span>点击中间地图可下钻省→市→县，左右两侧信息同步更新。</span></div>';
      var priControls = '<label class="nq-field">灾种 <select id="nqPriTypeSel">' + typeSel + '</select></label><label class="nq-field">最低等级 <select id="nqPriMinSel">' + minSel + '</select></label><span class="nq-toolbar-note">评估时点：' + esc(x.label) + " · 告警数据：" + esc(alertsCutoffText(alerts)) + "</span>";
      var leftBody = summary + '<div class="nq-dm3-controls">' + priControls + "</div>" +
        '<div class="nq-card nq-dm3-card"><div class="nq-card-head"><h3>高优先核查县 TOP 10</h3><span>' + esc(drillScopeTitle(drill)) + " · 优先分越高越靠前</span></div>" + bars(top, { max: 400 }) +
          '<p class="nq-note">优先分 = 最高灾种等级×100 + 多灾种叠加×20 + min(30, 高敏感在田作物数×4 + 在田作物种数)。</p></div>';
      var rightBody = insight +
        '<div class="nq-card"><div class="nq-card-head"><h3>告警县核查优先序清单</h3><span>显示 ' + tableRows.length + " / " + rows.length + " 条</span></div>" +
          table([{ label: "#" }, { label: "县名" }, { label: "省份" }, { label: "灾种与等级" }, { label: "在田 / 高敏" }, { label: "优先分", num: true }, { label: "建议" }], tableRows, { maxHeight: 360, empty: "当前筛选无告警县" }) + "</div>" +
        '<details class="nq-details"><summary>口径与使用建议</summary><div class="nq-details-body">' +
          '<p class="nq-note"><b>立即核查：</b>严重等级且当前旬有高敏感在田作物，优先安排现场核查或电话调度。</p>' +
          '<p class="nq-note"><b>优先核查：</b>严重等级或预警等级叠加高敏感作物，列入近 1–2 日核查清单。</p>' +
          '<p class="nq-note"><b>关注排查：</b>预警等级或一般敏感作物，可结合县域长势 P、土壤墒情和水域面积复核；无在田作物记录的县仍保留告警等级，但不强行解释为当季作物受灾。</p>' +
          '<p class="nq-note">评估时点：' + esc(x.label) + " · 告警数据：" + esc(alertsCutoffText(alerts)) + "；定性优先序，不是灾损定量或产量损失。</p></div></details>";
      el.innerHTML = disasterSplitHtml({
        tabsId: "nqDisasterTabsSub", tabsHtml: linkedTabsHtml("disaster"),
        mapId: "nqMapD", insetId: "nqSouthInsetD",
        crumbs: drillCrumbsHtml(drill, "nqDisaBack"),
        leftTitle: "核查优先序摘要", leftSub: "筛选 · KPI · TOP 10",
        leftBody: leftBody,
        legend: (drill.level === "country" || drill.level === "province")
          ? legendItems([{ label: "严重县占比≥60%", color: "#b42318" }, { label: "30–60%", color: "#e07b00" }, { label: "<30%", color: "#e0b400" }, { label: "无严重", color: "#5b8db8" }])
          : legendItems([{ label: "严重", color: col[3] }, { label: "预警", color: col[2] }, { label: "关注", color: col[1] }, { label: "无告警", color: "#e8f0eb" }]),
        rightTitle: esc(drillScopeTitle(drill)) + " · 核查优先序",
        rightSub: "当前灾种：" + (S.priType === "all" ? "全部" : TYPE_SHORT[S.priType]) + " · 最低等级：" + (["全部等级", "关注及以上", "预警及以上", "严重"][Number(S.priMin)]) + " · 评估时点：" + x.label,
        rightMeta: '<span class="nq-g-pill">' + (drill.level === "country" ? "全国范围" : drill.level === "province" ? "省级范围" : drill.level === "city" ? "市级范围" : "县级明细") + "</span>",
        rightBody: rightBody
      });
      bindTopSubTabs("nqDisasterTabsSub", "disaster");
      bindGrowthNav(el, drill, function () { renderPriorityLinked(el); }, "nqDisaBack");
      var ts = $("nqPriTypeSel"), ms = $("nqPriMinSel");
      if (ts) ts.addEventListener("change", function () { S.priType = ts.value; S.priDrill = initDrill(); renderPriorityLinked(el); });
      if (ms) ms.addEventListener("change", function () { S.priMin = Number(ms.value); renderPriorityLinked(el); });
      loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "disaster" || S.sub.disaster !== "priority" || el.hidden) return;
        var nameByCode = {};
        if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
        // 市级地图：把高优先单元名补入 tooltip
        if (drill.level === "province") Object.keys(dataMap).forEach(function (k) { dataMap[k].tip = dataMap[k].tip.replace("当前单元", (nameByCode[k] || k) + (dataMap[k].tip.indexOf("<br/>告警县") < 0 ? "" : "")); });
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: drill, selectedCode: drill.level === "county" ? drill.county : "",
          mapId: "nqMapD", insetId: "nqSouthInsetD", cacheKey: "disaster_priority",
          onPick: function (code, name) { pickLinkedDrill(drill, code, name, allRows, function (d) { S.priDrill = d; }, function () { renderPriorityLinked(el); }); }
        });
      });
    }).catch(function (e) { if (S.top === "disaster" && S.sub.disaster === "priority") setError(el, e); });
  }

  // ---------- 灾害：灾损与恢复（左右联动） ----------
  function renderDamageLinked(el) {
    Promise.all([ensureAlerts(), ensurePhenology(), ensureGrowthAdmin(), fetchJSON("data/pixel-growth-history.json")]).then(function (rs) {
      if (S.top !== "disaster" || S.sub.disaster !== "damage" || el.hidden) return;
      var alerts = rs[0], ph = rs[1], growth = rs[2], manifest = rs[3];
      var types = alerts.types || {};
      var typeKeys = ["drought", "heat", "flood", "freeze"].filter(function (k) { return types[k]; });
      if (typeKeys.indexOf(S.dmgType) < 0) S.dmgType = typeKeys[0] || "drought";
      if (!S.dmgDrill) S.dmgDrill = initDrill();
      var drill = S.dmgDrill;
      var curPeriod = (growth.meta && growth.meta.period) || manifest.latest || "";
      var prevPeriod = S.dmgPrev || pickPrevPeriod(manifest, curPeriod);
      var prevBase = prevPeriod && manifest.periods && manifest.periods[prevPeriod] && manifest.periods[prevPeriod].base;
      if (prevBase && prevBase.slice(-1) !== "/") prevBase += "/";
      var list = (types[S.dmgType] && types[S.dmgType].counties) || [];
      var provSet = {};
      list.forEach(function (c) { provSet[c.prov || provOfGb(c.gb)] = 1; });
      var histP = prevBase ? ensureHistoryAdmin(Object.keys(provSet), prevBase).catch(function () { return {}; }) : Promise.resolve({});
      histP.then(function (histMap) {
        if (S.top !== "disaster" || S.sub.disaster !== "damage" || el.hidden) return;
        var x = getXunInfo();
        var allRows = list.map(function (c) {
          var gb = c.gb || "";
          var curRec = growth.byCounty[gb], prevRec = histMap[gb];
          var cs = adminStats(curRec), ps = adminStats(prevRec);
          var delta = (cs && ps) ? cs.avg - ps.avg : null;
          var status = "历史不足", scls = "gray";
          if (cs && ps) {
            var curWeak = cs.avg < -0.1, prevWeak = ps.avg < -0.1;
            if (prevWeak && !curWeak) { status = "改善"; scls = "ok"; }
            else if (!prevWeak && curWeak) { status = "转差"; scls = "bad"; }
            else if (curWeak && prevWeak) { status = "持续偏弱"; scls = "warn"; }
            else { status = "稳定"; scls = "mid"; }
          }
          var imp = countyCropImpact(ph, gb, [S.dmgType], x.idx), lv = Number(c.lv || 0);
          return { gb: gb, name: c.name || (curRec && curRec.name) || gb, prov: c.prov || provOfGb(gb), lv: lv, cs: cs, ps: ps, delta: delta, status: status, scls: scls, active: imp.active, high: imp.high, score: lv * 100 + (cs ? Math.min(20, cs.area / 10) : 0) + (imp.high ? 10 : 0) };
        }).sort(function (a, b) { return b.score - a.score || b.lv - a.lv; });
        var rows = allRows.filter(function (r) { return rowInDrill(r.prov, r.gb, drill); });
        var totArea = 0, weakArea = 0, improved = 0, worsened = 0, statusCount = {};
        rows.forEach(function (r) {
          if (r.cs) { totArea += r.cs.area; weakArea += r.cs.weakArea; }
          if (r.status === "改善") improved++;
          if (r.status === "转差" || r.status === "持续偏弱") worsened++;
          statusCount[r.status] = (statusCount[r.status] || 0) + 1;
        });
        var statusBars = ["改善", "稳定", "持续偏弱", "转差", "历史不足"].map(function (k) {
          var cls = k === "改善" ? "" : k === "转差" ? "bad" : k === "持续偏弱" ? "warn" : k === "历史不足" ? "cool" : "";
          return { label: k, value: statusCount[k] || 0, cls: cls };
        });
        var tableRows = rows.slice(0, 140).map(function (r, i) {
          return [String(i + 1), "<b>" + esc(r.name) + "</b>", esc(PROV_NAME[r.prov] || r.prov), badge(LEVEL_NAME[r.lv] || ("L" + r.lv), LEVEL_CLS[r.lv] || "gray"),
            r.cs ? signed(r.cs.avg, 3) : "—", r.cs ? fmt(r.cs.weakArea, 2) : "—", r.delta == null ? "—" : signed(r.delta, 3), badge(r.status, r.scls)];
        });
        var col = { "转差": "#b42318", "持续偏弱": "#e07b00", "历史不足": "#8a968f", "稳定": "#2f8a4c", "改善": "#185FA5" };
        var rank = { "转差": 5, "持续偏弱": 4, "历史不足": 3, "稳定": 2, "改善": 1 };
        var dataMap = {}, mapRows = rowsForMap(allRows, drill);
        if (drill.level === "country" || drill.level === "province") {
          var isCountry = drill.level === "country", grp = {};
          mapRows.forEach(function (r) {
            var k = isCountry ? r.prov : gbCityOf(r.gb);
            if (!grp[k]) grp[k] = { n: 0, st: "稳定", rk: 0, weak: 0 };
            grp[k].n++; if (rank[r.status] > grp[k].rk) { grp[k].rk = rank[r.status]; grp[k].st = r.status; }
            grp[k].weak += r.cs ? r.cs.weakArea : 0;
          });
          Object.keys(grp).forEach(function (k) {
            var g = grp[k];
            dataMap[k] = { value: g.rk, color: col[g.st] || "#e8f0eb", tip: "<b>" + esc(isCountry ? (PROV_NAME[k] || k) : "当前单元") + "</b><br/>风险县：" + g.n + "<br/>主导恢复状态：" + g.st + "<br/>弱苗面积：" + fmt(g.weak, 1) + " 万亩<br/>" + (isCountry ? "点击下钻该省" : "点击下钻该市") };
          });
        } else {
          mapRows.forEach(function (r) {
            dataMap[gbCountyOf(r.gb)] = { value: rank[r.status], color: col[r.status], tip: "<b>" + esc(r.name) + "</b><br/>灾种等级：" + (LEVEL_NAME[r.lv] || "—") + "<br/>恢复状态：" + r.status + "<br/>当前 P：" + (r.cs ? signed(r.cs.avg, 3) : "—") + " · ΔP：" + (r.delta == null ? "—" : signed(r.delta, 3)) + "<br/>点击查看该县明细" };
          });
        }
        var summary = '<div class="stat-bar">' +
          statKpi("风险县数", rows.length, TYPE_SHORT[S.dmgType] + "风险", "bad") +
          statKpi("风险县监测面积", fmt(totArea, 1), "万亩 · 分作物监测面积", "warn") +
          statKpi("其中弱苗面积", fmt(weakArea, 1), "P < −0.1 · 万亩", "bad") +
          statKpi("较前期改善县", improved, prevPeriod ? "由弱转非弱" : "历史期不足", "good") +
          statKpi("转差 / 持续弱", worsened, prevPeriod ? "含持续偏弱" : "历史期不足", "warn") + "</div>";
        var typeSel = typeKeys.map(function (t) { return '<option value="' + t + '"' + (S.dmgType === t ? " selected" : "") + ">" + esc(TYPE_SHORT[t] || t) + "风险</option>"; }).join("");
        var worst = rows.slice().sort(function (a, b) { return rank[b.status] - rank[a.status] || b.lv - a.lv || b.score - a.score; })[0];
        var insight = '<div class="nq-insight"><b>一句话结论：</b>' + esc(drillScopeTitle(drill)) + '当前' + esc(TYPE_SHORT[S.dmgType]) + '风险县 <b>' + rows.length + '</b> 个，监测面积 <b>' + fmt(totArea, 1) + '</b> 万亩，其中弱苗面积 <b>' + fmt(weakArea, 1) + '</b> 万亩；改善 <b>' + improved + '</b> 县、转差/持续偏弱 <b>' + worsened + '</b> 县' + (worst && (worst.status === "转差" || worst.status === "持续偏弱") ? "，重点县：<b>" + esc(worst.name) + "</b>（" + worst.status + "）" : "") + '。<span>点击中间地图可下钻省→市→县，左右两侧信息同步更新。</span></div>';
        var dmgControls = '<label class="nq-field">灾种 <select id="nqDmgTypeSel">' + typeSel + '</select></label><span class="nq-toolbar-note">当前期：' + esc((growth.meta && growth.meta.period_label) || curPeriod) + (prevPeriod ? " · 对比：" + esc((manifest.periods[prevPeriod] && manifest.periods[prevPeriod].label) || prevPeriod) : " · 暂无历史期") + "</span>";
        var leftBody = summary + '<div class="nq-dm3-controls">' + dmgControls + "</div>" +
          '<div class="nq-card nq-dm3-card"><div class="nq-card-head"><h3>灾损 / 恢复状态县数</h3><span>' + (prevPeriod ? esc(prevPeriod) + " → " + esc(curPeriod) : "无历史期") + "</span></div>" + bars(statusBars, { digits: 0 }) +
            '<p class="nq-note">上期 P&lt;−0.1、本期≥−0.1 记为改善；上期≥−0.1、本期&lt;−0.1 记为转差；两期均&lt;−0.1 记为持续偏弱。</p></div>';
        var rightBody = insight +
          '<div class="nq-card"><div class="nq-card-head"><h3>风险县灾损暴露与恢复清单</h3><span>显示 ' + tableRows.length + " / " + rows.length + " 条</span></div>" +
            table([{ label: "#" }, { label: "县名" }, { label: "省份" }, { label: "等级" }, { label: "当前P", num: true }, { label: "弱苗面积", num: true }, { label: "ΔP", num: true }, { label: "状态" }], tableRows, { maxHeight: 360, empty: "当前灾种暂无风险县" }) + "</div>" +
          '<details class="nq-details"><summary>口径与限制</summary><div class="nq-details-body">' +
            '<p class="nq-note"><b>监测面积</b>为各县分作物 250 m 像元监测覆盖面积之和，同一地块可属于多种作物，合计值可能重叠，不能当作统计播种面积或实际成灾面积。</p>' +
            '<p class="nq-note"><b>弱苗面积</b>按县级长势 P &lt; −0.1 的作物监测面积汇总；县级 P 为缩尾后像元均值，不是像元级受灾面积。</p>' +
            '<p class="nq-note"><b>恢复跟踪</b>依赖可用历史期目录（当前可用 ' + (manifest && manifest.periods ? Object.keys(manifest.periods).length : 0) + ' 期，最多保留 18 期）；历史期不足时标为“历史不足”，不做无依据推断。当前期：' + esc((growth.meta && growth.meta.period_label) || curPeriod) + (prevPeriod ? "；对比历史期：" + esc((manifest.periods[prevPeriod] && manifest.periods[prevPeriod].label) || prevPeriod) : "") + "。</p></div></details>";
        el.innerHTML = disasterSplitHtml({
          tabsId: "nqDisasterTabsSub", tabsHtml: linkedTabsHtml("disaster"),
          mapId: "nqMapD", insetId: "nqSouthInsetD",
          crumbs: drillCrumbsHtml(drill, "nqDisaBack"),
          leftTitle: "灾损与恢复摘要", leftSub: "灾种 · KPI · 状态分布",
          leftBody: leftBody,
          legend: legendItems([{ label: "转差", color: col["转差"] }, { label: "持续偏弱", color: col["持续偏弱"] }, { label: "历史不足", color: col["历史不足"] }, { label: "稳定", color: col["稳定"] }, { label: "改善", color: col["改善"] }]),
          rightTitle: esc(drillScopeTitle(drill)) + " · 灾损与恢复",
          rightSub: "灾种：" + TYPE_SHORT[S.dmgType] + " · 当前期：" + esc(curPeriod) + (prevPeriod ? " · 对比历史期：" + esc(prevPeriod) : ""),
          rightMeta: '<span class="nq-g-pill">' + (drill.level === "country" ? "全国范围" : drill.level === "province" ? "省级范围" : drill.level === "city" ? "市级范围" : "县级明细") + "</span>",
          rightBody: rightBody
        });
        bindTopSubTabs("nqDisasterTabsSub", "disaster");
        bindGrowthNav(el, drill, function () { renderDamageLinked(el); }, "nqDisaBack");
        var dt = $("nqDmgTypeSel");
        if (dt) dt.addEventListener("change", function () { S.dmgType = dt.value; S.dmgDrill = initDrill(); renderDamageLinked(el); });
        loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
          if (S.top !== "disaster" || S.sub.disaster !== "damage" || el.hidden) return;
          var nameByCode = {};
          if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
          if (drill.level === "province") Object.keys(dataMap).forEach(function (k) { dataMap[k].tip = dataMap[k].tip.replace("当前单元", nameByCode[k] || k); });
          drawGrowthMap({
            geoInfo: gi, dataMap: dataMap, drill: drill, selectedCode: drill.level === "county" ? drill.county : "",
            mapId: "nqMapD", insetId: "nqSouthInsetD", cacheKey: "disaster_damage",
            onPick: function (code, name) { pickLinkedDrill(drill, code, name, allRows, function (d) { S.dmgDrill = d; }, function () { renderDamageLinked(el); }); }
          });
        });
      });
    }).catch(function (e) { if (S.top === "disaster" && S.sub.disaster === "damage") setError(el, e); });
  }

  // ---------- 灾害：淹没分析（左右联动） ----------
  function renderWaterLinked(el) {
    Promise.all([ensureWater(), ensureCentroids(), ensureAlerts()]).then(function (rs) {
      if (S.top !== "disaster" || S.sub.disaster !== "water" || el.hidden) return;
      var water = rs[0], centroids = rs[1], alerts = rs[2];
      if (!S.waterDrill) S.waterDrill = initDrill();
      if (!S.waterMode) S.waterMode = "all";
      var drill = S.waterDrill;
      var floodMap = {};
      ((alerts.types && alerts.types.flood && alerts.types.flood.counties) || []).forEach(function (c) { floodMap[c.gb] = Number(c.lv || 0); });
      var allRows = Object.keys(water.counties || {}).map(function (gb) {
        var a = water.counties[gb] || [0, 0, 0];
        return { gb: gb, prov: provOfGb(gb), name: nameOf(gb, centroids, gb), a1: Number(a[0] || 0), a2: Number(a[1] || 0), a3: Number(a[2] || 0), lv: floodMap[gb] || 0 };
      }).filter(function (c) { return c.a1 > 0; }).sort(function (a, b) { return b.a1 - a.a1; });
      var scopeRows = allRows.filter(function (r) { return rowInDrill(r.prov, r.gb, drill); });
      var nat = scopeRows.reduce(function (a, c) { a.a1 += c.a1; a.a2 += c.a2; a.a3 += c.a3; return a; }, { a1: 0, a2: 0, a3: 0 });
      var rows = scopeRows.filter(function (r) {
        if (S.waterMode === "a2") return r.a2 > 0;
        if (S.waterMode === "a3") return r.a3 > 0;
        return true;
      });
      var floodCount = scopeRows.filter(function (r) { return r.lv > 0; }).length;
      var wcol = function (v) { return v >= 100 ? "#b42318" : v >= 30 ? "#e07b00" : v >= 5 ? "#e0b400" : v > 0 ? "#5b8db8" : "#e8f0eb"; };
      var dataMap = {}, mapRows = rowsForMap(allRows, drill);
      if (drill.level === "country" || drill.level === "province") {
        var isCountry = drill.level === "country", grp = {};
        mapRows.forEach(function (r) {
          var k = isCountry ? r.prov : gbCityOf(r.gb);
          if (!grp[k]) grp[k] = { a1: 0, a2: 0, a3: 0, n: 0 };
          grp[k].a1 += r.a1; grp[k].a2 += r.a2; grp[k].a3 += r.a3; grp[k].n++;
        });
        Object.keys(grp).forEach(function (k) {
          var g = grp[k];
          dataMap[k] = { value: g.a1, color: wcol(g.a1), tip: "<b>" + esc(isCountry ? (PROV_NAME[k] || k) : "当前单元") + "</b><br/>a1 关注：" + fmt(g.a1, 1) + " km²<br/>a2 预警：" + fmt(g.a2, 1) + " km²<br/>a3 严重：" + fmt(g.a3, 1) + " km²<br/>涉及县：" + g.n + "<br/>" + (isCountry ? "点击下钻该省" : "点击下钻该市") };
        });
      } else {
        mapRows.forEach(function (r) {
          dataMap[gbCountyOf(r.gb)] = { value: r.a1, color: wcol(r.a1), tip: "<b>" + esc(r.name) + "</b><br/>a1 关注：" + fmt(r.a1, 2) + " km²<br/>a2 预警：" + fmt(r.a2, 2) + " km²<br/>a3 严重：" + fmt(r.a3, 2) + " km²<br/>渍涝告警：" + (r.lv ? LEVEL_NAME[r.lv] : "无") + "<br/>点击查看该县明细" };
        });
      }
      var barsRows = (drill.level === "country"
        ? topBarsFromRows(rows, function (r) { return r.prov; }, function (k) { return PROV_NAME[k] || k; }, function (r) { return r.a1; }, 12)
        : rows.slice(0, 12).map(function (r) { return { label: r.name, value: r.a1, n: 1 }; })
      ).map(function (b) { return { label: b.label, value: b.value, text: fmt(b.value, 1) + " km²", cls: "cool" }; });
      var tableRows = rows.slice(0, 140).map(function (c, i) {
        return [String(i + 1), esc(PROV_NAME[c.prov] || c.prov), "<b>" + esc(c.name) + "</b>", fmt(c.a1, 2), fmt(c.a2, 2), fmt(c.a3, 2), c.lv ? badge(LEVEL_NAME[c.lv] || String(c.lv), LEVEL_CLS[c.lv] || "gray") : badge("—", "gray")];
      });
      var summary = '<div class="stat-bar">' +
        statKpi("疑似地表水体 a1", fmt(nat.a1, 1), "km² · 关注级累计", "cool") +
        statKpi("预警级水体 a2", fmt(nat.a2, 1), "km² · 水体指数 ≥ 0.20", "warn") +
        statKpi("严重级水体 a3", fmt(nat.a3, 1), "km² · 水体指数 ≥ 0.40", "bad") +
        statKpi("涉及县数", new Set(scopeRows.map(function (r) { return r.gb; })).size, "a1 > 0 的县", "good") +
        statKpi("渍涝告警县", floodCount, "来自灾害告警", "warn") + "</div>";
      var modeSel = [[["all", "全部疑似水体"], ["a2", "预警级及以上"], ["a3", "严重级"]]].map(function (arr) { return arr; })[0].map(function (m) { return '<option value="' + m[0] + '"' + (S.waterMode === m[0] ? " selected" : "") + ">" + m[1] + "</option>"; }).join("");
      var topRow = rows[0];
      var insight = '<div class="nq-insight"><b>一句话结论：</b>' + esc(drillScopeTitle(drill)) + '当前耕地疑似地表水体 a1 合计 <b>' + fmt(nat.a1, 1) + '</b> km²，其中预警级 a2 <b>' + fmt(nat.a2, 1) + '</b> km²、严重级 a3 <b>' + fmt(nat.a3, 1) + '</b> km²；涉及 <b>' + new Set(scopeRows.map(function (r) { return r.gb; })).size + '</b> 个县，渍涝告警 <b>' + floodCount + '</b> 个县' + (topRow ? "，水体面积最大：<b>" + esc(topRow.name) + "</b>（" + fmt(topRow.a1, 2) + " km²）" : "") + '。<span>点击中间地图可下钻省→市→县，左右两侧信息同步更新。</span></div>';
      var waterControls = '<label class="nq-field">筛选 <select id="nqWaterModeSel">' + modeSel + '</select></label><span class="nq-toolbar-note">期次：' + esc(water.period || "—") + " · 数据生成 " + esc((window.NQTime && NQTime.fmtDateTime(water.generated_at)) || water.generated_at || "—") + " · 单位 km²</span>";
      var leftBody = summary + '<div class="nq-dm3-controls">' + waterControls + "</div>" +
        '<div class="nq-card nq-dm3-card"><div class="nq-card-head"><h3>' + (drill.level === "country" ? "分省疑似水体面积 TOP 12" : "县级疑似水体面积 TOP 12") + '</h3><span>a1 累计口径 · km²</span></div>' + bars(barsRows, { digits: 1, cls: "cool" }) +
          '<p class="nq-note">累计规则：a1 ≥ a2 ≥ a3，a1 为全部疑似地表水体面积；三级均为累计面积口径。</p></div>';
      var rightBody = insight +
        '<div class="nq-card"><div class="nq-card-head"><h3>县级疑似地表水体清单</h3><span>按 a1 降序 · 显示 ' + tableRows.length + " / " + rows.length + " 条</span></div>" +
          table([{ label: "#" }, { label: "省份" }, { label: "县名" }, { label: "a1 关注", num: true }, { label: "a2 预警", num: true }, { label: "a3 严重", num: true }, { label: "渍涝告警" }], tableRows, { maxHeight: 360, empty: "当前筛选无耕地疑似地表水体记录" }) + "</div>" +
        '<details class="nq-details"><summary>判定阈值与口径</summary><div class="nq-details-body">' +
          '<p class="nq-note">关注：' + esc((water.thresholds && water.thresholds.a1) || "水体指数 ≥ 0.05") + "；预警：" + esc((water.thresholds && water.thresholds.a2) || "水体指数 ≥ 0.20") + "；严重：" + esc((water.thresholds && water.thresholds.a3) || "水体指数 ≥ 0.40") + "。</p>" +
          '<p class="nq-note">' + esc(water.note || "") + " 期次：" + esc(water.period || "—") + " · 数据生成 " + esc((window.NQTime && NQTime.fmtDateTime(water.generated_at)) || water.generated_at || "—") + "；MODIS 250 m 近 8 天耕地内疑似地表水体/积水面积（JRC 永久水体剔除 + ESA WorldCover 耕地掩膜），不等同全口径地表水域面积或国标洪涝成灾面积。</p></div></details>";
      el.innerHTML = disasterSplitHtml({
        tabsId: "nqDisasterTabsSub", tabsHtml: linkedTabsHtml("disaster"),
        mapId: "nqMapD", insetId: "nqSouthInsetD",
        crumbs: drillCrumbsHtml(drill, "nqDisaBack"),
        leftTitle: "淹没分析摘要", leftSub: "筛选 · KPI · TOP 12",
        leftBody: leftBody,
        legend: legendItems([{ label: "≥100 km²", color: wcol(100) }, { label: "30–100", color: wcol(30) }, { label: "5–30", color: wcol(5) }, { label: "0–5", color: wcol(1) }]),
        rightTitle: esc(drillScopeTitle(drill)) + " · 淹没分析",
        rightSub: "耕地内疑似地表水体/积水面积 · 期次 " + esc(water.period || "—") + " · MODIS 250 m 近 8 天",
        rightMeta: '<span class="nq-g-pill">' + (drill.level === "country" ? "全国范围" : drill.level === "province" ? "省级范围" : drill.level === "city" ? "市级范围" : "县级明细") + "</span>",
        rightBody: rightBody
      });
      bindTopSubTabs("nqDisasterTabsSub", "disaster");
      bindGrowthNav(el, drill, function () { renderWaterLinked(el); }, "nqDisaBack");
      var wm = $("nqWaterModeSel");
      if (wm) wm.addEventListener("change", function () { S.waterMode = wm.value; renderWaterLinked(el); });
      loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "disaster" || S.sub.disaster !== "water" || el.hidden) return;
        var nameByCode = {};
        if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
        if (drill.level === "province") Object.keys(dataMap).forEach(function (k) { dataMap[k].tip = dataMap[k].tip.replace("当前单元", nameByCode[k] || k); });
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: drill, selectedCode: drill.level === "county" ? drill.county : "",
          mapId: "nqMapD", insetId: "nqSouthInsetD", cacheKey: "disaster_water",
          onPick: function (code, name) { pickLinkedDrill(drill, code, name, allRows, function (d) { S.waterDrill = d; }, function () { renderWaterLinked(el); }); }
        });
      });
    }).catch(function (e) { if (S.top === "disaster" && S.sub.disaster === "water") setError(el, e); });
  }

  // ---------- 农业气象：墒情与灌溉（左右联动） ----------
  function renderSoilLinked(el) {
    Promise.all([ensureSoil(), ensureCentroids()]).then(function (rs) {
      if (S.top !== "agromet" || S.sub.agromet !== "soil" || el.hidden) return;
      var soil = rs[0], centroids = rs[1];
      if (!S.soilDrill) S.soilDrill = initDrill();
      var drill = S.soilDrill;
      var allRows = Object.keys(soil.counties || {}).map(function (gb) {
        var a = soil.counties[gb] || [];
        return { gb: gb, prov: provOfGb(gb), name: nameOf(gb, centroids, gb), sm: a[0], mean: a[1], z: a[2] };
      }).filter(function (c) { return c.z != null && !isNaN(Number(c.z)); });
      var rows = allRows.filter(function (r) { return rowInDrill(r.prov, r.gb, drill); });
      var dry = rows.filter(function (c) { return Number(c.z) <= -1.5; });
      var low = rows.filter(function (c) { return Number(c.z) > -1.5 && Number(c.z) <= -0.5; });
      var wet = rows.filter(function (c) { return Number(c.z) >= 1.5; });
      var meanZ = rows.length ? rows.reduce(function (a, c) { return a + Number(c.z); }, 0) / rows.length : null;
      var zcol = function (z) { return z == null ? "#e8f0eb" : z <= -1.5 ? "#b42318" : z <= -0.5 ? "#e07b00" : z < 0.5 ? "#2f8a4c" : z < 1.5 ? "#185FA5" : "#0f3d6e"; };
      var mapRows = rowsForMap(allRows, drill), dataMap = {};
      if (drill.level === "country" || drill.level === "province") {
        var isCountry = drill.level === "country", grp = {};
        mapRows.forEach(function (r) {
          var k = isCountry ? r.prov : gbCityOf(r.gb);
          if (!grp[k]) grp[k] = { sum: 0, n: 0, dry: 0, wet: 0 };
          grp[k].sum += Number(r.z); grp[k].n++; if (Number(r.z) <= -1.5) grp[k].dry++; if (Number(r.z) >= 1.5) grp[k].wet++;
        });
        Object.keys(grp).forEach(function (k) {
          var g = grp[k], mz = g.sum / g.n, sc = soilClass(mz);
          dataMap[k] = { value: mz, color: zcol(mz), tip: "<b>" + esc(isCountry ? (PROV_NAME[k] || k) : "当前单元") + "</b><br/>平均 zSM：" + signed(mz, 2) + "（" + sc.label + "）<br/>覆盖县：" + g.n + " · 缺墒县：" + g.dry + " · 过湿县：" + g.wet + "<br/>" + (isCountry ? "点击下钻该省" : "点击下钻该市") };
        });
      } else {
        mapRows.forEach(function (r) {
          var sc = soilClass(r.z);
          dataMap[gbCountyOf(r.gb)] = { value: Number(r.z), color: zcol(Number(r.z)), tip: "<b>" + esc(r.name) + "</b><br/>zSM：" + signed(r.z, 2) + "（" + sc.label + "）<br/>土壤湿度：" + fmt(r.sm, 3) + " m³/m³ · 近10年同期：" + fmt(r.mean, 3) + "<br/>提示：" + sc.tip + "<br/>点击查看该县明细" };
        });
      }
      var summary = '<div class="stat-bar">' +
        statKpi("覆盖县数", rows.length, drill.level === "country" ? "0.1° 格点聚合到县" : drillScopeTitle(drill), "cool") +
        statKpi("缺墒县", dry.length, "z ≤ −1.5 · 建议造墒", "bad") +
        statKpi("偏干县", low.length, "−1.5 < z ≤ −0.5", "warn") +
        statKpi("过湿县", wet.length, "z ≥ 1.5 · 注意排渍", "cool") +
        statKpi("平均 zSM", signed(meanZ, 2), "相对前10年同期", meanZ != null && meanZ < -0.5 ? "bad" : "good") + "</div>";
      var barRows;
      if (drill.level === "country") {
        var pg = {};
        rows.forEach(function (c) { if (!pg[c.prov]) pg[c.prov] = { s: 0, n: 0 }; pg[c.prov].s += Number(c.z); pg[c.prov].n++; });
        var provBars = Object.keys(pg).map(function (p) { var v = pg[p].s / pg[p].n; return { label: PROV_NAME[p] || p, value: v, text: signed(v, 2), cls: v <= -1.5 ? "bad" : "warn" }; }).sort(function (a, b) { return a.value - b.value; }).slice(0, 12);
        barRows = bars(provBars, { digits: 2, cls: "bad" });
      } else {
        var countyBars = rows.slice().sort(function (a, b) { return Number(a.z) - Number(b.z); }).slice(0, 12).map(function (c) { var sc = soilClass(c.z); return { label: c.name, value: Number(c.z) + 4, text: signed(c.z, 2), cls: Number(c.z) <= -1.5 ? "bad" : "warn" }; });
        barRows = bars(countyBars, { digits: 2, cls: "bad" });
      }
      var tableRows = rows.slice().sort(function (a, b) { return Number(a.z) - Number(b.z); }).slice(0, 160).map(function (c) {
        var k = soilClass(c.z);
        return [esc(PROV_NAME[c.prov] || c.prov), "<b>" + esc(c.name) + "</b>", fmt(c.sm, 3), fmt(c.mean, 3), signed(c.z, 2), badge(k.label, k.cls), esc(k.tip)];
      });
      var provOptions = '<option value="">全国</option>' + Object.keys(function () { var s = {}; allRows.forEach(function (r) { s[r.prov] = 1; }); return s; }()).sort().map(function (p) {
        return '<option value="' + p + '"' + (drill.level !== "country" && drill.prov === p ? " selected" : "") + ">" + esc(PROV_NAME[p] || p) + "</option>";
      }).join("");
      var driest = rows.slice().sort(function (a, b) { return Number(a.z) - Number(b.z); })[0];
      var insight = '<div class="nq-insight">' + esc(drillScopeTitle(drill)) + '共覆盖 <b>' + rows.length + '</b> 个县，平均 zSM <b>' + signed(meanZ, 2) + '</b>（' + esc(soilClass(meanZ).label) + '）；缺墒县 <b>' + dry.length + '</b> 个、偏干县 <b>' + low.length + '</b> 个、过湿县 <b>' + wet.length + '</b> 个' + (driest ? "，最偏干：<b>" + esc(driest.name) + "</b>（" + signed(driest.z, 2) + "）" : "") + "。</div>";
      var rightBody = insight +
        '<div class="nq-card"><div class="nq-card-head"><h3>' + (drill.level === "country" ? "分省平均 zSM（偏干 TOP 12）" : "县级 zSM（最偏干 TOP 12）") + '</h3><span>' + (drill.level === "country" ? "越靠左越偏干" : "按 zSM 升序") + "</span></div>" + barRows + "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>县级墒情明细</h3><span>按 zSM 升序 · 显示 ' + tableRows.length + " / " + rows.length + " 条</span></div>" +
          table([{ label: "省份" }, { label: "县名" }, { label: "湿度 m³/m³", num: true }, { label: "近10年同期", num: true }, { label: "zSM", num: true }, { label: "墒情" }, { label: "灌溉/排渍提示" }], tableRows, { maxHeight: 320, empty: "当前范围暂无墒情记录" }) + "</div>";
      el.innerHTML = linkedSplitHtml({
        tabsId: "nqAgrometTabsSub", tabsHtml: linkedTabsHtml("agromet"),
        mapId: "nqMapA", insetId: "nqSouthInsetA",
        crumbs: drillCrumbsHtml(drill, "nqAgroBack"),
        summary: summary,
        controls: '<label class="nq-field">省份 <select id="nqSoilProvSel">' + provOptions + '</select></label><span class="nq-toolbar-note">数据截至：' + esc(soil.cutoff || "—") + " · 近5天均值</span>",
        legend: legendItems([{ label: "缺墒 ≤−1.5", color: zcol(-2) }, { label: "偏干 −1.5~−0.5", color: zcol(-1) }, { label: "正常 −0.5~0.5", color: zcol(0) }, { label: "偏湿 0.5~1.5", color: zcol(1) }, { label: "过湿 ≥1.5", color: zcol(2) }]),
        rightTitle: esc(drillScopeTitle(drill)) + " · 墒情与灌溉",
        rightSub: "0–7 cm 土壤湿度 · 截至 " + esc(soil.cutoff || "—"),
        rightMeta: '<span class="nq-g-pill">' + (drill.level === "country" ? "全国范围" : drill.level === "province" ? "省级范围" : drill.level === "city" ? "市级范围" : "县级明细") + "</span>",
        rightBody: rightBody
      });
      bindTopSubTabs("nqAgrometTabsSub", "agromet");
      bindGrowthNav(el, drill, function () { renderSoilLinked(el); }, "nqAgroBack");
      var sp = $("nqSoilProvSel");
      if (sp) sp.addEventListener("change", function () { S.soilDrill = sp.value ? drillTargetProvince(sp.value) : initDrill(); renderSoilLinked(el); });
      loadDrillGeo(drill).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "agromet" || S.sub.agromet !== "soil" || el.hidden) return;
        var nameByCode = {};
        if (gi && gi.geo) (gi.geo.features || []).forEach(function (f) { nameByCode[gi.codeOf(f)] = (f.properties && f.properties.name) || ""; });
        if (drill.level === "province") Object.keys(dataMap).forEach(function (k) { dataMap[k].tip = dataMap[k].tip.replace("当前单元", nameByCode[k] || k); });
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: drill, selectedCode: drill.level === "county" ? drill.county : "",
          mapId: "nqMapA", insetId: "nqSouthInsetA", cacheKey: "agromet_soil",
          onPick: function (code, name) { pickLinkedDrill(drill, code, name, allRows, function (d) { S.soilDrill = d; }, function () { renderSoilLinked(el); }); }
        });
      });
    }).catch(function (e) { if (S.top === "agromet" && S.sub.agromet === "soil") setError(el, e); });
  }

  // ---------- 农业气象：积温与无霜期（左右联动） ----------
  function renderThermalLinked(el) {
    ensureAgromet().then(function (doc) {
      if (S.top !== "agromet" || S.sub.agromet !== "thermal" || el.hidden) return;
      var ps = Object.keys(doc.provinces || {}).map(function (k) { var p = doc.provinces[k]; p.provCode = String(k).replace(/^156/, "").slice(0, 2); return p; });
      if (!S.thMetric) S.thMetric = "gdd10";
      var prov = S.thermalProv || "";
      var metric = S.thMetric;
      var cfgT = metric === "frost" ? {
        label: "无霜期", unit: "天", get: function (p) { return p.frost_free_days; },
        color: function (v) { v = Number(v); return v >= 300 ? "#0f766e" : v >= 240 ? "#2f8a4c" : v >= 180 ? "#7fb069" : v >= 120 ? "#e0b400" : "#e07b00"; },
        legend: [{ label: "≥300 天", color: "#0f766e" }, { label: "240–300", color: "#2f8a4c" }, { label: "180–240", color: "#7fb069" }, { label: "120–180", color: "#e0b400" }, { label: "<120", color: "#e07b00" }]
      } : metric === "anomaly" ? {
        label: "积温距平", unit: "%", get: function (p) { return p.gdd_anomaly_pct; },
        color: function (v) { v = Number(v); return v >= 5 ? "#b42318" : v >= 1 ? "#e07b00" : v > -1 ? "#8a968f" : v > -5 ? "#5b8db8" : "#185FA5"; },
        legend: [{ label: "≥+5% 偏暖", color: "#b42318" }, { label: "1~5%", color: "#e07b00" }, { label: "−1~1% 持平", color: "#8a968f" }, { label: "−5~−1%", color: "#5b8db8" }, { label: "<−5% 偏冷", color: "#185FA5" }]
      } : {
        label: "≥10℃ 积温", unit: "℃·d", get: function (p) { return p.gdd10; },
        color: function (v) { v = Number(v); return v >= 6000 ? "#b42318" : v >= 4500 ? "#e07b00" : v >= 3000 ? "#e0b400" : v >= 1500 ? "#7fb069" : "#4f8fb8"; },
        legend: [{ label: "≥6000 ℃·d", color: "#b42318" }, { label: "4500–6000", color: "#e07b00" }, { label: "3000–4500", color: "#e0b400" }, { label: "1500–3000", color: "#7fb069" }, { label: "<1500", color: "#4f8fb8" }]
      };
      var validGdd = ps.filter(function (p) { return p.gdd10 != null; });
      var avgGdd = validGdd.length ? validGdd.reduce(function (a, p) { return a + Number(p.gdd10); }, 0) / validGdd.length : null;
      var frost = ps.filter(function (p) { return p.frost_free_days != null; });
      var avgFrost = frost.length ? frost.reduce(function (a, p) { return a + Number(p.frost_free_days); }, 0) / frost.length : null;
      var warmer = ps.filter(function (p) { return p.gdd_anomaly_pct != null && p.gdd_anomaly_pct > 1; }).length;
      var cooler = ps.filter(function (p) { return p.gdd_anomaly_pct != null && p.gdd_anomaly_pct < -1; }).length;
      var selP = prov ? ps.filter(function (p) { return p.provCode === prov; })[0] : null;
      var sorted = ps.slice().sort(function (a, b) { return Number(b.gdd10 || 0) - Number(a.gdd10 || 0); });
      var top = sorted.slice(0, 12).map(function (p) { return { label: p.name, value: p.gdd10, text: fmt(p.gdd10, 0) + " ℃·d", cls: p.gdd10 >= 4500 ? "warn" : "" }; });
      var tableSrc = selP ? [selP] : sorted;
      var tableRows = tableSrc.map(function (p) {
        var frostTxt = p.frost_free_days != null ? String(p.frost_free_days) : (p.last_frost || p.first_frost ? "—" : "未见≤0℃");
        var anomalyCls = p.gdd_anomaly_pct > 1 ? "warn" : p.gdd_anomaly_pct < -1 ? "cool" : "gray";
        return [esc(p.name), fmt(p.gdd10, 0), '<span class="nq-badge ' + anomalyCls + '">' + signed(p.gdd_anomaly_pct, 1) + "%</span>", frostTxt, esc(p.last_frost || "—"), esc(p.first_frost || "—"), fmt(p.precip_total, 0)];
      });
      var dataMap = {};
      ps.forEach(function (p) {
        var v = cfgT.get(p);
        dataMap[p.provCode] = { value: v == null ? 0 : Number(v), color: v == null ? "#e8f0eb" : cfgT.color(v), tip: "<b>" + esc(p.name) + "</b><br/>≥10℃ 积温：" + fmt(p.gdd10, 0) + " ℃·d（较上年 " + signed(p.gdd_anomaly_pct, 1) + "%）<br/>无霜期：" + (p.frost_free_days != null ? p.frost_free_days + " 天" : "未见≤0℃") + "<br/>年降水：" + fmt(p.precip_total, 0) + " mm<br/>点击查看该省明细" };
      });
      var summary = selP ? ('<div class="stat-bar">' +
          statKpi("当前范围", selP.name, "省级代表点", "cool") +
          statKpi("≥10℃ 积温", fmt(selP.gdd10, 0), "℃·d · 较上年 " + signed(selP.gdd_anomaly_pct, 1) + "%", "warn") +
          statKpi("无霜期", selP.frost_free_days != null ? selP.frost_free_days : "—", "天 · 终霜至初霜", "good") +
          statKpi("终霜 / 初霜", ((selP.last_frost || "—").slice(5)) + " / " + ((selP.first_frost || "—").slice(5)), "月-日 · 2026年", "cool") +
          statKpi("年降水", fmt(selP.precip_total, 0), "mm · 代表点", "good") + "</div>") : ('<div class="stat-bar">' +
          statKpi("覆盖省级单元", ps.length, "省级代表点", "cool") +
          statKpi("平均 ≥10℃ 积温", fmt(avgGdd, 0), "℃·d · 代表点均值", "warn") +
          statKpi("平均无霜期", fmt(avgFrost, 0), "天 · 有霜冻站点", "good") +
          statKpi("较上年偏暖省", warmer, "GDD 变幅 > +1%", "warn") +
          statKpi("较上年偏冷省", cooler, "GDD 变幅 < −1%", "cool") + "</div>");
      var visualDrill = selP ? { level: "province", prov: prov, city: "", cityName: "", county: "", countyName: "" } : initDrill();
      var hot = sorted[0] || {}, cold = sorted[sorted.length - 1] || {};
      var insight = '<div class="nq-insight">' + (selP ? esc(selP.name) + ' 2026 年 ≥10℃ 积温 <b>' + fmt(selP.gdd10, 0) + '</b> ℃·d（较上年 ' + signed(selP.gdd_anomaly_pct, 1) + '%），无霜期 <b>' + (selP.frost_free_days != null ? selP.frost_free_days : "—") + '</b> 天，年降水 <b>' + fmt(selP.precip_total, 0) + '</b> mm。' : '全国 31 个省级代表点平均 ≥10℃ 积温 <b>' + fmt(avgGdd, 0) + '</b> ℃·d、平均无霜期 <b>' + fmt(avgFrost, 0) + '</b> 天；积温最高 <b>' + esc(hot.name || "—") + '</b>（' + fmt(hot.gdd10, 0) + ' ℃·d），最低 <b>' + esc(cold.name || "—") + '</b>（' + fmt(cold.gdd10, 0) + ' ℃·d）。') + "</div>";
      var metricSel = [["gdd10", "≥10℃ 积温"], ["frost", "无霜期"], ["anomaly", "积温距平"]].map(function (m) { return '<option value="' + m[0] + '"' + (metric === m[0] ? " selected" : "") + ">" + m[1] + "</option>"; }).join("");
      var rightBody = insight +
        '<div class="nq-card"><div class="nq-card-head"><h3>≥10℃ 积温 TOP 12</h3><span>℃·d · 省级代表点</span></div>' + bars(top, { digits: 0 }) + "</div>" +
        '<div class="nq-card"><div class="nq-card-head"><h3>省级积温与无霜期明细</h3><span>' + (selP ? selP.name : "按 ≥10℃ 积温降序 · 31 省") + "</span></div>" +
          table([{ label: "省份" }, { label: "积温 ℃·d", num: true }, { label: "较上年", num: true }, { label: "无霜期天", num: true }, { label: "终霜日" }, { label: "初霜日" }, { label: "年降水 mm", num: true }], tableRows, { maxHeight: 300 }) + "</div>";
      el.innerHTML = linkedSplitHtml({
        tabsId: "nqAgrometTabsSub", tabsHtml: linkedTabsHtml("agromet"),
        mapId: "nqMapA", insetId: "nqSouthInsetA",
        crumbs: drillCrumbsHtml(visualDrill, "nqAgroBack"),
        summary: summary,
        controls: '<label class="nq-field">地图指标 <select id="nqThMetricSel">' + metricSel + '</select></label><span class="nq-toolbar-note">时段：' + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date) + " · 对比 " + esc(doc.period.prev_year) + " 年</span>",
        legend: legendItems(cfgT.legend),
        rightTitle: esc(selP ? selP.name : "全国") + " · 积温与无霜期",
        rightSub: cfgT.label + " · " + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date),
        rightMeta: '<span class="nq-g-pill">' + (selP ? "省级明细" : "全国范围") + "</span>",
        rightBody: rightBody
      });
      bindTopSubTabs("nqAgrometTabsSub", "agromet");
      bindGrowthNav(el, visualDrill, function () { S.thermalProv = visualDrill.level === "country" ? "" : visualDrill.prov; renderThermalLinked(el); }, "nqAgroBack");
      var tm = $("nqThMetricSel");
      if (tm) tm.addEventListener("change", function () { S.thMetric = tm.value; renderThermalLinked(el); });
      loadDrillGeo(initDrill()).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "agromet" || S.sub.agromet !== "thermal" || el.hidden) return;
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: initDrill(), selectedCode: prov || "",
          mapId: "nqMapA", insetId: "nqSouthInsetA", cacheKey: "agromet_thermal",
          onPick: function (code) { S.thermalProv = S.thermalProv === code ? "" : code; renderThermalLinked(el); }
        });
      });
    }).catch(function (e) { if (S.top === "agromet" && S.sub.agromet === "thermal") setError(el, e); });
  }

  // ---------- 农业气象：越冬条件（左右联动） ----------
  function renderWinterLinked(el) {
    ensureAgromet().then(function (doc) {
      if (S.top !== "agromet" || S.sub.agromet !== "winter" || el.hidden) return;
      var ps = Object.keys(doc.provinces || {}).map(function (k) { var p = doc.provinces[k]; p.provCode = String(k).replace(/^156/, "").slice(0, 2); return p; });
      if (!S.winMetric) S.winMetric = "negdd";
      var prov = S.winterProv || "";
      var metric = S.winMetric;
      var cfgW = metric === "cold10" ? {
        label: "≤−10℃ 日数", unit: "天", get: function (p) { return p.cold_days_10; },
        color: function (v) { v = Number(v); return v >= 20 ? "#0f3d6e" : v >= 10 ? "#185FA5" : v >= 3 ? "#5b8db8" : v > 0 ? "#a9c9e2" : "#e8eef3"; },
        legend: [{ label: "≥20 天", color: "#0f3d6e" }, { label: "10–20", color: "#185FA5" }, { label: "3–10", color: "#5b8db8" }, { label: "1–2", color: "#a9c9e2" }]
      } : metric === "tmin" ? {
        label: "年最低气温", unit: "℃", get: function (p) { return p.tmin_min; },
        color: function (v) { v = Number(v); return v <= -25 ? "#0f3d6e" : v <= -18 ? "#185FA5" : v <= -10 ? "#5b8db8" : v <= 0 ? "#a9c9e2" : "#e8eef3"; },
        legend: [{ label: "≤−25℃", color: "#0f3d6e" }, { label: "−25~−18", color: "#185FA5" }, { label: "−18~−10", color: "#5b8db8" }, { label: "−10~0", color: "#a9c9e2" }, { label: ">0℃", color: "#e8eef3" }]
      } : {
        label: "10月以来负积温", unit: "℃·d", get: function (p) { return p.negdd_oct; },
        color: function (v) { v = Number(v); return v >= 300 ? "#0f3d6e" : v >= 150 ? "#185FA5" : v >= 80 ? "#5b8db8" : v > 0 ? "#a9c9e2" : "#e8eef3"; },
        legend: [{ label: "≥300 ℃·d", color: "#0f3d6e" }, { label: "150–300", color: "#185FA5" }, { label: "80–150", color: "#5b8db8" }, { label: "0–80", color: "#a9c9e2" }]
      };
      var sorted = ps.slice().sort(function (a, b) { return Number(b.negdd_oct || 0) - Number(a.negdd_oct || 0); });
      var coldest = sorted[0] || {};
      var milder = ps.filter(function (p) { return p.negdd_oct_prev != null && Number(p.negdd_oct) > Number(p.negdd_oct_prev); }).length;
      var minRec = ps.slice().sort(function (a, b) { return Number(a.tmin_min || 99) - Number(b.tmin_min || 99); })[0] || {};
      var coldRec = ps.slice().sort(function (a, b) { return Number(b.cold_days_10 || 0) - Number(a.cold_days_10 || 0); })[0] || {};
      var avgNeg = ps.length ? ps.reduce(function (a, p) { return a + Number(p.negdd_oct || 0); }, 0) / ps.length : null;
      var top = sorted.slice(0, 12).map(function (p) { return { label: p.name, value: p.negdd_oct, text: fmt(p.negdd_oct, 0) + " ℃·d", cls: "cool" }; });
      var selP = prov ? ps.filter(function (p) { return p.provCode === prov; })[0] : null;
      var tableSrc = selP ? [selP] : sorted;
      var tableRows = tableSrc.map(function (p) {
        var prev = p.negdd_oct_prev, change = (prev != null && Number(prev) > 0) ? (Number(p.negdd_oct) - Number(prev)) / Number(prev) * 100 : null;
        var tip, cls;
        if (Number(p.negdd_oct || 0) >= 150 || Number(p.cold_days_10 || 0) >= 10) { tip = "偏冷，关注越冬防冻"; cls = "bad"; }
        else if (change != null && change > 20) { tip = "较上年同期偏冷"; cls = "warn"; }
        else if (change != null && change < -20) { tip = "较上年同期偏暖"; cls = "ok"; }
        else { tip = "接近上年同期"; cls = "gray"; }
        return [esc(p.name), fmt(p.negdd_oct, 0), change == null ? "—" : '<span class="nq-badge ' + (change > 0 ? "warn" : "ok") + '">' + signed(change, 1) + "%</span>", fmt(p.tmin_min, 1), p.cold_days_10 != null ? String(p.cold_days_10) : "—", badge(tip, cls)];
      });
      var dataMap = {};
      ps.forEach(function (p) {
        var change = (p.negdd_oct_prev != null && Number(p.negdd_oct_prev) > 0) ? (Number(p.negdd_oct) - Number(p.negdd_oct_prev)) / Number(p.negdd_oct_prev) * 100 : null;
        dataMap[p.provCode] = { value: cfgW.get(p) == null ? 0 : Number(cfgW.get(p)), color: cfgW.color(cfgW.get(p)), tip: "<b>" + esc(p.name) + "</b><br/>10月以来负积温：" + fmt(p.negdd_oct, 0) + " ℃·d" + (change == null ? "" : "（较上年 " + signed(change, 1) + "%）") + "<br/>年最低气温：" + fmt(p.tmin_min, 1) + "℃ · ≤−10℃ 日数：" + (p.cold_days_10 != null ? p.cold_days_10 : "—") + " 天<br/>点击查看该省明细" };
      });
      var summary = selP ? ('<div class="stat-bar">' +
          statKpi("当前范围", selP.name, "省级代表点", "cool") +
          statKpi("10月以来负积温", fmt(selP.negdd_oct, 0), "℃·d", "cool") +
          statKpi("较上年同期", (selP.negdd_oct_prev != null && Number(selP.negdd_oct_prev) > 0) ? signed((Number(selP.negdd_oct) - Number(selP.negdd_oct_prev)) / Number(selP.negdd_oct_prev) * 100, 1) + "%" : "—", "负积温变幅", "warn") +
          statKpi("年最低气温", fmt(selP.tmin_min, 1), "℃ · 代表点", "cool") +
          statKpi("≤−10℃ 日数", selP.cold_days_10 != null ? selP.cold_days_10 + " 天" : "—", "年内累计", "bad") + "</div>") : ('<div class="stat-bar">' +
          statKpi("负积温最高", fmt(coldest.negdd_oct, 0), "℃·d · " + (coldest.name || "—"), "cool") +
          statKpi("较上年同期偏冷省", milder, "负积温高于上年同期", "warn") +
          statKpi("年最低气温极值", fmt(minRec.tmin_min, 1) + "℃", minRec.name || "—", "cool") +
          statKpi("≤−10℃ 日数最多", coldRec.cold_days_10 != null ? coldRec.cold_days_10 + " 天" : "—", coldRec.name || "—", "bad") +
          statKpi("平均负积温", fmt(avgNeg, 0), "℃·d · 31 个代表点", "good") + "</div>");
      var visualDrill = selP ? { level: "province", prov: prov, city: "", cityName: "", county: "", countyName: "" } : initDrill();
      var insight = '<div class="nq-insight"><b>一句话结论：</b>' + (selP ? esc(selP.name) + ' 10 月以来负积温 <b>' + fmt(selP.negdd_oct, 0) + '</b> ℃·d，年最低气温 <b>' + fmt(selP.tmin_min, 1) + '</b>℃，≤−10℃ 日数 <b>' + (selP.cold_days_10 != null ? selP.cold_days_10 : "—") + '</b> 天。' : '全国 10 月以来负积温最高 <b>' + esc(coldest.name || "—") + '</b>（' + fmt(coldest.negdd_oct, 0) + ' ℃·d），年最低气温极值 <b>' + fmt(minRec.tmin_min, 1) + '℃</b>（' + esc(minRec.name || "—") + '）；较上年同期偏冷省 <b>' + milder + '</b> 个。') + '<span>点击左侧地图省份，右侧明细同步更新。</span></div>';
      var metricSel = [["negdd", "10月以来负积温"], ["cold10", "≤−10℃ 日数"], ["tmin", "年最低气温"]].map(function (m) { return '<option value="' + m[0] + '"' + (metric === m[0] ? " selected" : "") + ">" + m[1] + "</option>"; }).join("");
      var rightBody = insight +
        '<div class="nq-card"><div class="nq-card-head"><h3>10 月以来负积温 TOP 12</h3><span>℃·d · 数值越大热量条件越偏冷</span></div>' + bars(top, { digits: 0, cls: "cool" }) +
          '<p class="nq-note">负积温 = 日平均气温低于 0℃ 的绝对值逐日累加；负积温越高，冬小麦、油菜等越冬作物受冻风险背景越高。</p></div>' +
        '<div class="nq-card"><div class="nq-card-head"><h3>省级越冬条件明细</h3><span>' + (selP ? selP.name : "按 10 月以来负积温降序 · 31 省") + "</span></div>" +
          table([{ label: "省份" }, { label: "负积温 ℃·d", num: true }, { label: "较上年同期", num: true }, { label: "年最低气温 ℃", num: true }, { label: "≤−10℃ 日数", num: true }, { label: "越冬提示" }], tableRows, { maxHeight: 300 }) + "</div>" +
        '<details class="nq-details"><summary>越冬提示规则与口径</summary><div class="nq-details-body">' +
          '<p class="nq-note"><b>偏冷：</b>10 月以来负积温 ≥150℃·d 或年内 ≤−10℃ 日数 ≥10 天，提示关注越冬防冻。<b>较上年偏冷：</b>负积温较上年同期偏高 20% 以上（未达到“偏冷”阈值）。</p>' +
          '<p class="nq-note">基于省级代表点日最低气温与负积温，仅温度角度提示，不含积雪覆盖、品种抗寒性、土壤墒情与设施保温条件；具体到县请结合灾害监测中的<b>冻害风险</b>与当前作物期影响研判。时段：' + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date) + "，负积温统计自 10 月 1 日起。</p></div></details>";
      el.innerHTML = linkedSplitHtml({
        tabsId: "nqAgrometTabsSub", tabsHtml: linkedTabsHtml("agromet"),
        mapId: "nqMapA", insetId: "nqSouthInsetA",
        crumbs: drillCrumbsHtml(visualDrill, "nqAgroBack"),
        summary: summary,
        controls: '<label class="nq-field">地图指标 <select id="nqWinMetricSel">' + metricSel + '</select></label><span class="nq-toolbar-note">时段：' + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date) + " · 负积温自 10 月 1 日起</span>",
        legend: legendItems(cfgW.legend),
        rightTitle: esc(selP ? selP.name : "全国") + " · 越冬条件",
        rightSub: "地图指标：" + cfgW.label + " · 省级代表点低温条件 · " + esc(doc.period.year) + " 年截至 " + esc(doc.period.end_date),
        rightMeta: '<span class="nq-g-pill">' + (selP ? "省级明细" : "全国范围") + "</span>",
        rightBody: rightBody
      });
      bindTopSubTabs("nqAgrometTabsSub", "agromet");
      bindGrowthNav(el, visualDrill, function () { S.winterProv = visualDrill.level === "country" ? "" : visualDrill.prov; renderWinterLinked(el); }, "nqAgroBack");
      var wm = $("nqWinMetricSel");
      if (wm) wm.addEventListener("change", function () { S.winMetric = wm.value; renderWinterLinked(el); });
      loadDrillGeo(initDrill()).catch(function () { return null; }).then(function (gi) {
        if (S.top !== "agromet" || S.sub.agromet !== "winter" || el.hidden) return;
        drawGrowthMap({
          geoInfo: gi, dataMap: dataMap, drill: initDrill(), selectedCode: prov || "",
          mapId: "nqMapA", insetId: "nqSouthInsetA", cacheKey: "agromet_winter",
          onPick: function (code) { S.winterProv = S.winterProv === code ? "" : code; renderWinterLinked(el); }
        });
      });
    }).catch(function (e) { if (S.top === "agromet" && S.sub.agromet === "winter") setError(el, e); });
  }

  // ---------- 启动 ----------
  function init() {
    var tabs = $("dmModeTabs");
    if (!tabs) return false;
    addAgrometTab();
    buildNav();
    buildViews();
    bindTabs();
    S.top = "growth";
    renderSubnav();
    return true;
  }
  function start() {
    if (init()) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (init() || tries > 100) clearInterval(timer);
    }, 200);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  window.addEventListener("dataupdate", function () {
    cache = {};
    S.phenoIndex = null;
    if (S.top === "growth" && S.sub.growth !== "overview") {
      var el = $("nqGrowthSubView"); if (el && !el.hidden) renderGrowthSub(S.sub.growth, el);
    } else if (S.top === "agromet") {
      var el3 = $("nqAgrometView"); if (el3 && !el3.hidden) renderAgrometSub(S.sub.agromet, el3);
    }
  });

  window.NQMonitorViews = {
    activate: function (mode) {
      if (mode === "agromet") activateAgromet();
      else if (mode === "growth" || mode === "disaster") onModuleClick(mode);
    }
  };
})();