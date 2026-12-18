/* 灾害监测（第一版）：干旱 / 高温热害 / 内涝 县级告警。
   独立模式页签，与长势监测互斥显示；数据读 data/disaster/alerts.json（由私有仓 build_disaster.py 生成）。
   地图：ECharts + geo/china_province.geojson（全国）/ geo/county/<省>.geojson（省内下钻）。 */
(function () {
  "use strict";
  if (typeof echarts === "undefined") return;
  if (document.getElementById("disasterView")) return;

  var LEVEL_COLOR = { 3: "#b42318", 2: "#f08c00", 1: "#f5c518", 0: "#e6ece7" };
  var LEVEL_NAME = { 3: "严重", 2: "预警", 1: "关注" };
  var TYPES = [["drought", "干旱", "农业干旱"], ["heat", "高温", "高温热害"], ["flood", "内涝", "内涝"]];
  var ALERTS_URL = "data/disaster/alerts.json";

  var state = {
    mode: "growth",
    data: null,
    loadErr: "",
    type: "drought",
    filter: 0,
    provCode: "",
    provName: "",
    selectedGb: "",
    chart: null,
    provGeo: null,
    countyGeoCache: {},
    badgeOld: ""
  };

  // ---------- 顶部页签 ----------
  function buildTabs() {
    var top = document.querySelector(".topbar-inner");
    if (!top) return null;
    var tabs = document.createElement("div");
    tabs.id = "dmModeTabs";
    tabs.className = "dm-tabs";
    tabs.innerHTML =
      '<button type="button" data-mode="growth" class="on">长势监测</button>' +
      '<button type="button" data-mode="disaster">灾害监测</button>';
    top.insertBefore(tabs, top.firstChild);
    tabs.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("button[data-mode]") : null;
      if (!b) return;
      switchMode(b.getAttribute("data-mode"));
    });
    return tabs;
  }

  // ---------- 页面骨架 ----------
  function buildView() {
    var main = document.querySelector("main.dashboard");
    if (!main) return null;
    var sec = document.createElement("section");
    sec.id = "disasterView";
    sec.hidden = true;
    sec.innerHTML =
      '<div class="dm-card dm-left">' +
        '<div class="dm-head"><h2>农业灾害监测</h2><span class="dm-sub">第一版 · 县级告警</span></div>' +
        '<div class="dm-types" id="dmTypes"></div>' +
        '<div class="dm-kpis" id="dmKpis"></div>' +
        '<div class="dm-cut" id="dmCut"></div>' +
        '<div class="dm-filter" id="dmFilter"></div>' +
        '<div class="dm-list-head" id="dmListHead"></div>' +
        '<div class="dm-list" id="dmList"></div>' +
      '</div>' +
      '<div class="dm-card dm-center">' +
        '<div class="dm-map-head">' +
          '<div><h3 id="dmMapTitle">全国</h3><p id="dmMapSub"></p></div>' +
          '<button type="button" id="dmBack" class="dm-btn" hidden>↑ 返回全国</button>' +
        '</div>' +
        '<div id="dmMap" class="dm-map"></div>' +
        '<div class="dm-legend" id="dmLegend"></div>' +
      '</div>' +
      '<div class="dm-card dm-right"><div class="dm-detail" id="dmDetail"></div></div>';
    main.parentNode.insertBefore(sec, main.nextSibling);
    return sec;
  }

  function switchMode(mode) {
    var main = document.querySelector("main.dashboard");
    var sec = document.getElementById("disasterView");
    var tabs = document.getElementById("dmModeTabs");
    if (!main || !sec) return;
    state.mode = mode;
    if (tabs) {
      Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (b) {
        b.classList.toggle("on", b.getAttribute("data-mode") === mode);
      });
    }
    var badge = document.querySelector(".src-badge");
    if (badge) {
      if (!state.badgeOld) state.badgeOld = badge.textContent;
      badge.textContent = mode === "disaster"
        ? "灾害：GPM IMERG（降水）· ERA5-Land（气温/土壤湿度）· 只取县级统计"
        : state.badgeOld;
    }
    if (mode === "disaster") {
      main.style.display = "none";
      sec.hidden = false;
      if (state.data) renderAll();
      else loadData();
      setTimeout(resizeChart, 40);
    } else {
      main.style.display = "";
      sec.hidden = true;
      window.dispatchEvent(new Event("resize"));
    }
  }

  // ---------- 数据 ----------
  function loadData() {
    fetch(ALERTS_URL + "?v=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { state.data = d; state.loadErr = ""; renderAll(); })
      .catch(function (e) {
        state.loadErr = String(e && e.message || e);
        var el = document.getElementById("dmList");
        if (el) el.innerHTML = '<div class="dm-empty">灾害监测数据尚未生成（' + esc(state.loadErr) + '）</div>';
      });
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function shortProv(name) {
    return String(name || "").replace(/(省|市|自治区|特别行政区|壮族|回族|维吾尔)/g, "");
  }
  function fmt(v, digits) {
    if (v == null || !isFinite(v)) return "—";
    return Number(v).toFixed(digits == null ? 1 : digits);
  }

  function typeData() { return state.data && state.data.types && state.data.types[state.type]; }
  function countyMap(list) {
    var m = {};
    (list || []).forEach(function (c) { m[c.gb] = c; });
    return m;
  }

  // ---------- 左侧 ----------
  function renderLeft() {
    var d = state.data;
    if (!d) return;
    var typesEl = document.getElementById("dmTypes");
    typesEl.innerHTML = TYPES.map(function (t) {
      var td = d.types[t[0]];
      var cnt = td ? (td.counts["3"] + td.counts["2"] + td.counts["1"]) : 0;
      return '<button type="button" class="dm-type' + (t[0] === state.type ? " on" : "") + '" data-type="' + t[0] + '">' +
        esc(t[1]) + '<small>' + (cnt ? cnt + " 县告警" : "无告警") + "</small></button>";
    }).join("");
    typesEl.onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-type]") : null;
      if (!b) return;
      state.type = b.getAttribute("data-type");
      state.filter = 0;
      state.selectedGb = "";
      if (state.provCode) drillProvince(state.provCode, state.provName);
      else renderAll();
    };

    var t = typeData();
    if (!t) return;
    var c = t.counts || { "3": 0, "2": 0, "1": 0 };
    document.getElementById("dmKpis").innerHTML =
      '<div class="dm-kpi lv3"><span>严重</span><b>' + c["3"] + "</b></div>" +
      '<div class="dm-kpi lv2"><span>预警</span><b>' + c["2"] + "</b></div>" +
      '<div class="dm-kpi lv1"><span>关注</span><b>' + c["1"] + "</b></div>" +
      '<div class="dm-kpi all"><span>合计</span><b>' + t.n_counties + "</b></div>";
    document.getElementById("dmCut").innerHTML =
      "<b>数据截至</b> " + esc(t.cutoff || "—") + "<br>" + esc(t.source) + "<br>" + esc(t.window);

    var fb = [[0, "全部 " + t.n_counties], [3, "严重 " + c["3"]], [2, "预警 " + c["2"]], [1, "关注 " + c["1"]]];
    document.getElementById("dmFilter").innerHTML = fb.map(function (x) {
      return '<button type="button" class="dm-fbtn' + (state.filter === x[0] ? " on" : "") + '" data-lv="' + x[0] + '">' + x[1] + "</button>";
    }).join("");
    document.getElementById("dmFilter").onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-lv]") : null;
      if (!b) return;
      state.filter = Number(b.getAttribute("data-lv")) || 0;
      renderLeft();
      renderList();
    };
    renderList();
  }

  function metricSummary(type, m) {
    m = m || {};
    if (type === "drought") {
      return "近30天降水 " + fmt(m.p30, 1) + " mm（z " + fmt(m.z30, 2) + "）· 土壤湿度 " + fmt(m.sm, 3) + "（z " + fmt(m.zsm, 2) + "）";
    }
    if (type === "heat") {
      return "近10天 ≥35℃ " + fmt(m.tdays, 1) + " 天 · 最高气温 " + fmt(m.tmax, 1) + " ℃";
    }
    if (type === "flood") {
      return "近72h " + fmt(m.p72, 1) + " mm · 近24h " + fmt(m.p24, 1) + " mm（z72 " + fmt(m.z72, 2) + "）";
    }
    return "";
  }

  function renderList() {
    var t = typeData();
    var listEl = document.getElementById("dmList");
    var headEl = document.getElementById("dmListHead");
    if (!t) return;
    var rows = (t.counties || []).filter(function (c) { return !state.filter || c.lv === state.filter; });
    if (state.provCode) {
      rows = rows.filter(function (c) { return c.prov === state.provCode; });
    }
    headEl.innerHTML = "<span>" + (state.provCode ? esc(shortProv(state.provName)) + " · " : "") +
      esc(t.label) + "告警县</span><span>" + rows.length + " 个</span>";
    if (!rows.length) {
      listEl.innerHTML = '<div class="dm-empty">' + (t.n_counties ? "当前筛选条件下无告警县" : "当前无" + esc(t.title) + "告警") + "</div>";
      return;
    }
    listEl.innerHTML = rows.slice(0, 300).map(function (c) {
      return '<button type="button" class="dm-item' + (c.gb === state.selectedGb ? " on" : "") + '" data-gb="' + c.gb + '">' +
        '<span class="dm-item-name">' + esc(c.name) + '</span>' +
        '<span class="dm-badge lv' + c.lv + '">' + LEVEL_NAME[c.lv] + '</span>' +
        '<span class="dm-item-m">' + esc(metricSummary(state.type, c.m)) + '</span></button>';
    }).join("");
    listEl.onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-gb]") : null;
      if (!b) return;
      var gb = b.getAttribute("data-gb");
      var rec = countyMap(t.counties)[gb];
      if (!rec) return;
      if (!state.provCode) drillProvince(rec.prov, "", function () { selectCounty(gb); });
      else selectCounty(gb);
    };
  }

  // ---------- 地图 ----------
  function ensureChart() {
    if (state.chart) return state.chart;
    var el = document.getElementById("dmMap");
    if (!el) return null;
    state.chart = echarts.init(el, null, { renderer: "canvas" });
    state.chart.on("click", function (p) {
      if (!p || !p.data) return;
      if (!state.provCode) {
        var code = p.data.code;
        if (code) drillProvince(code, p.data.fullName || p.name);
      } else if (p.data.gb) {
        selectCounty(p.data.gb);
      }
    });
    return state.chart;
  }
  function resizeChart() {
    if (state.chart) { try { state.chart.resize(); } catch (e) {} }
  }

  function loadProvGeo() {
    if (state.provGeo) return Promise.resolve(state.provGeo);
    return fetch("geo/china_province.geojson").then(function (r) { return r.json(); }).then(function (g) {
      state.provGeo = g;
      return g;
    });
  }

  function renderMap() {
    var t = typeData();
    if (!t) return;
    var chart = ensureChart();
    if (!chart) return;
    var titleEl = document.getElementById("dmMapTitle");
    var subEl = document.getElementById("dmMapSub");
    var backEl = document.getElementById("dmBack");
    subEl.textContent = t.window + " · 数据截至 " + (t.cutoff || "—");
    backEl.hidden = !state.provCode;

    if (!state.provCode) {
      titleEl.textContent = "全国 · " + t.title + "（省级取县内最高等级）";
      loadProvGeo().then(function (geo) {
        if (state.provCode) return;
        var agg = {};
        (t.counties || []).forEach(function (c) {
          var a = agg[c.prov] || (agg[c.prov] = { lv: 0, n3: 0, n2: 0, n1: 0 });
          if (c.lv > a.lv) a.lv = c.lv;
          a["n" + c.lv]++;
        });
        echarts.registerMap("nq_disaster_country", geo);
        var data = geo.features.map(function (f) {
          var p = f.properties || {};
          var code = String(p.gb || "").substr(3, 2);
          var a = agg[code] || { lv: 0, n3: 0, n2: 0, n1: 0 };
          return {
            name: p.name, code: code, fullName: p.name, lv: a.lv, value: a.lv,
            n3: a.n3, n2: a.n2, n1: a.n1,
            itemStyle: { areaColor: LEVEL_COLOR[a.lv] || LEVEL_COLOR[0], borderColor: "#8fa096", borderWidth: 0.7 }
          };
        });
        chart.setOption({
          tooltip: {
            trigger: "item",
            formatter: function (p) {
              if (!p.data) return p.name;
              var d = p.data;
              var lines = [p.name + (d.lv ? " · 最高 <b>" + LEVEL_NAME[d.lv] + "</b>" : " · 无告警")];
              if (d.n3 + d.n2 + d.n1 > 0) lines.push("严重 " + d.n3 + " · 预警 " + d.n2 + " · 关注 " + d.n1 + " 县");
              lines.push('<span style="color:#7a857e">点击下钻到县级</span>');
              return lines.join("<br>");
            }
          },
          series: [{
            type: "map", map: "nq_disaster_country", roam: false, selectedMode: false,
            nameProperty: "name", data: data,
            label: {
              show: true, fontSize: 9, color: "#3a4a41",
              formatter: function (p) { return p.data && p.data.lv ? shortProv(p.name) : ""; }
            },
            emphasis: { label: { show: true, fontSize: 10 }, itemStyle: { borderColor: "#15241c", borderWidth: 1.2 } },
            itemStyle: { borderColor: "#8fa096", borderWidth: 0.7, areaColor: LEVEL_COLOR[0] }
          }]
        }, true);
      });
    } else {
      titleEl.textContent = shortProv(state.provName) + " · " + t.title + "（县级）";
      renderProvinceMap(chart);
    }
  }

  function renderProvinceMap(chart) {
    var t = typeData();
    var code = state.provCode;
    var geo = state.countyGeoCache[code];
    if (!geo) return;
    var byGb = countyMap(t.counties);
    echarts.registerMap("nq_disaster_prov", geo);
    var data = geo.features.map(function (f) {
      var p = f.properties || {};
      var rec = byGb[p.gb];
      var lv = rec ? rec.lv : 0;
      return {
        name: p.name, gb: p.gb, lv: lv, value: lv, rec: rec || null,
        itemStyle: { areaColor: LEVEL_COLOR[lv] || LEVEL_COLOR[0], borderColor: "#7f9287", borderWidth: 0.6 }
      };
    });
    chart.setOption({
      tooltip: {
        trigger: "item",
        formatter: function (p) {
          if (!p.data) return p.name;
          var d = p.data;
          if (!d.rec) return esc(p.name) + " · 无告警";
          return "<b>" + esc(p.name) + "</b>（" + LEVEL_NAME[d.rec.lv] + "）<br>" + esc(metricSummary(state.type, d.rec.m));
        }
      },
      series: [{
        type: "map", map: "nq_disaster_prov", roam: false, selectedMode: false,
        nameProperty: "name", data: data,
        label: { show: false },
        emphasis: { label: { show: true, fontSize: 9 }, itemStyle: { borderColor: "#15241c", borderWidth: 1.2 } },
        itemStyle: { borderColor: "#7f9287", borderWidth: 0.6, areaColor: LEVEL_COLOR[0] }
      }]
    }, true);
  }

  function drillProvince(code, name, cb) {
    var chart = ensureChart();
    if (!chart || !state.data) return;
    var cache = state.countyGeoCache[code];
    if (cache) {
      state.provCode = code; state.provName = name || state.provName || "";
      renderLeft(); renderDetail(); renderMap();
      if (cb) cb();
      return;
    }
    fetch("geo/county/" + code + ".geojson").then(function (r) { return r.json(); }).then(function (g) {
      state.countyGeoCache[code] = g;
      var featName = "";
      if (!name && state.provGeo) {
        for (var i = 0; i < state.provGeo.features.length; i++) {
          var p = state.provGeo.features[i].properties || {};
          if (String(p.gb || "").substr(3, 2) === code) { featName = p.name; break; }
        }
      }
      state.provCode = code;
      state.provName = name || featName || code;
      renderLeft(); renderDetail(); renderMap();
      if (cb) cb();
    }).catch(function () {});
  }

  function backToCountry() {
    state.provCode = ""; state.provName = ""; state.selectedGb = "";
    renderAll();
  }

  function selectCounty(gb) {
    state.selectedGb = gb;
    renderDetail();
    renderList();
    var chart = state.chart;
    if (chart && state.provCode) {
      // 高亮选中县：用 ECharts highlight 逐条查
      try {
        var idx = -1;
        var opt = chart.getOption();
        var data = (opt.series && opt.series[0] && opt.series[0].data) || [];
        for (var i = 0; i < data.length; i++) {
          if (data[i] && data[i].gb === gb) { idx = i; break; }
        }
        if (idx >= 0) chart.dispatchAction({ type: "highlight", seriesIndex: 0, dataIndex: idx });
      } catch (e) {}
    }
  }

  // ---------- 右侧详情 ----------
  var METRIC_ROWS = {
    drought: [
      ["p30", "近 30 天累计降水（mm）", 1],
      ["p30_mean", "前 10 年同期均值（mm）", 1],
      ["z30", "降水 z 分数", 2],
      ["sm", "0–7 cm 土壤湿度（m³/m³）", 3],
      ["sm_mean", "前 10 年同期土壤湿度", 3],
      ["zsm", "土壤湿度 z 分数", 2]
    ],
    heat: [
      ["tdays", "近 10 天日最高气温 ≥ 35 ℃ 天数", 1],
      ["tmax", "近 10 天最高气温（℃）", 1]
    ],
    flood: [
      ["p24", "近 24 h 累计降水（mm）", 1],
      ["p72", "近 72 h 累计降水（mm）", 1],
      ["p72_mean", "前 10 年同期 72h 均值（mm）", 1],
      ["z72", "72h 降水 z 分数", 2]
    ]
  };

  function renderDetail() {
    var el = document.getElementById("dmDetail");
    var t = typeData();
    if (!t) { el.innerHTML = ""; return; }
    var rec = state.selectedGb ? countyMap(t.counties)[state.selectedGb] : null;

    if (rec) {
      var rows = (METRIC_ROWS[state.type] || []).map(function (r) {
        var v = rec.m ? rec.m[r[0]] : null;
        return "<tr><td>" + esc(r[1]) + "</td><td>" + fmt(v, r[2]) + "</td></tr>";
      }).join("");
      el.innerHTML =
        '<div class="dm-dt-name">' + esc(rec.name) + ' <span class="dm-badge lv' + rec.lv + '">' + LEVEL_NAME[rec.lv] + "</span></div>" +
        '<div class="dm-dt-sub">' + esc(t.title) + " · 行政区代码 " + esc(rec.gb) + "</div>" +
        '<table class="dm-kv">' + rows + "</table>" +
        '<div class="dm-sec-title">判定口径</div><p class="dm-note">' + esc(t.threshold) + "</p>" +
        '<div class="dm-sec-title">数据来源</div><p class="dm-note">' + esc(t.source) + "<br>" + esc(t.window) + "；数据截至 " + esc(t.cutoff || "—") + "。</p>" +
        '<div class="dm-warn">' + esc(state.data.note || "") + "</div>";
      return;
    }

    var top = (t.counties || []).slice(0, 3).map(function (c) {
      return esc(c.name) + "（" + LEVEL_NAME[c.lv] + "）";
    }).join("、");
    el.innerHTML =
      '<div class="dm-dt-name">' + esc(t.title) + "</div>" +
      '<div class="dm-dt-sub">全国县级告警 · 数据截至 ' + esc(t.cutoff || "—") + "</div>" +
      '<div class="dm-sec-title">告警概况</div>' +
      '<p class="dm-note">严重 ' + t.counts["3"] + " 县 · 预警 " + t.counts["2"] + " 县 · 关注 " + t.counts["1"] + " 县。" +
      (top ? "<br>最严重：" + top : "") + "</p>" +
      '<div class="dm-sec-title">判定口径</div><p class="dm-note">' + esc(t.threshold) + "</p>" +
      '<div class="dm-sec-title">数据来源</div><p class="dm-note">' + esc(t.source) + "<br>" + esc(t.window) + "。</p>" +
      '<div class="dm-warn">' + esc(state.data.note || "") + "</div>" +
      '<p class="dm-note">点击地图省份下钻到县，或在左侧列表点选告警县查看指标明细。</p>';
  }

  function renderLegend() {
    var el = document.getElementById("dmLegend");
    el.innerHTML =
      "<span><i style=\"background:" + LEVEL_COLOR[3] + "\"></i>严重</span>" +
      "<span><i style=\"background:" + LEVEL_COLOR[2] + "\"></i>预警</span>" +
      "<span><i style=\"background:" + LEVEL_COLOR[1] + "\"></i>关注</span>" +
      "<span><i style=\"background:" + LEVEL_COLOR[0] + "\"></i>无告警</span>" +
      '<span style="color:#7a857e">（与长势三级分级「好/持平/差」口径独立）</span>';
  }

  function renderAll() {
    if (!state.data) return;
    renderLeft();
    renderDetail();
    renderLegend();
    renderMap();
  }

  // ---------- 启动 ----------
  function init() {
    buildTabs();
    buildView();
    var back = document.getElementById("dmBack");
    if (back) back.addEventListener("click", backToCountry);
    window.addEventListener("resize", function () {
      if (state.mode === "disaster") resizeChart();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();