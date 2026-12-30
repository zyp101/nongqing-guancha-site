  // 数据缓存键使用脚本构建版本，避免 Date.now() 生成无限多缓存条目
  var NQ_DISASTER_VER = (function () {
    try {
      var src = (document.currentScript && document.currentScript.src) || "";
      var m = src.match(/[?&]v=([^&#]+)/);
      return m ? decodeURIComponent(m[1]) : "1";
    } catch (e) { return "1"; }
  })();
  function nqVer() { return encodeURIComponent(NQ_DISASTER_VER); }
/* 灾害监测：干旱风险 / 高温风险 / 渍涝风险 / 冻害风险（v2：0.1° 格点口径）。
   独立模式页签，与长势监测互斥显示；数据读 data/disaster/alerts.json（由私有仓 build_disaster.py 生成）。
   本项目为自定义风险口径，不等同国家标准（GB/T）灾害等级，也不参与长势三级分级。
   地图样式对齐长势监测模块：主体铺满、右下角南海诸岛缩略附图、行政区名称避让标注（放不下时外置并画指引线）；
   全国（只显示省界）→ 省（只显示市界）→ 市（只显示县界）→ 县（县内 0.1° 格点等级分布 + 灾害位置）逐级下钻。
   0.1° 格点等级图叠层（#dmGridCanvas）与 alerts.json 同源：PNG 灰度 0/1/2/3（255=无数据），
   按 ECharts 地图投影线性映射到屏幕；全国/省/市视图只画 ≥关注 的格点，县级视图画县界内全部格点（含 0 级）。 */
(function () {
  "use strict";
  if (typeof echarts === "undefined") return;
  if (document.getElementById("disasterView")) return;

  var LEVEL_COLOR = { 3: "#b42318", 2: "#f08c00", 1: "#f5c518", 0: "#eef2ec" };
  var LEVEL_NAME = { 3: "严重", 2: "预警", 1: "关注" };
  var TYPE_CHAR = { drought: "旱", heat: "热", flood: "涝", freeze: "冻" };
  var TYPES = [["drought", "干旱风险", "干旱风险"], ["heat", "高温风险", "高温风险"], ["flood", "渍涝风险", "渍涝风险"], ["freeze", "冻害风险", "冻害风险"]];
  var ALERTS_URL = "data/disaster/alerts.json";
  var GEO_FILES = {
    province: "geo/china_province.geojson",
    city: "geo/city/",
    county: "geo/county/",
    southSea: "geo/china_south_sea.geojson"
  };
  // 无独立市级层级的省级单位：省份下钻直接显示县级边界（区/县），再点进入县级详情
  var DIRECT_COUNTY_PROV = { "11": 1, "12": 1, "31": 1, "50": 1, "71": 1, "81": 1, "82": 1 };
  var MAP_NAME = "nq_disaster_active";
  var INSET_BBOX = { lonMin: 104, lonMax: 123.5, latMin: 2, latMax: 23 };

  var state = {
    mode: "growth",
    data: null,
    latestData: null,       // 每日最新灾害结果（未选择历史旬时使用）
    history: null,          // 灾害县级主灾情指标旬度历史清单
    historyPeriod: "",      // 空=每日最新；否则为 YYYY-MM-1/2/3 历史期
    loadErr: "",
    type: "drought",
    filter: 0,
    level: "country",          // country / province / city / county
    provCode: "", provName: "",
    cityGb: "", cityName: "",
    countyGb: "", countyName: "",
    selectedGb: "",
    chart: null,
    provGeo: null,
    cityGeo: {},
    countyGeo: {},
    geoLoading: {},
    centroids: null,
    centroidsP: null,
    insetGeo: null,
    insetP: null,
    lastData: [],
    lastFeatures: [],
    labelRaf: 0,
    gridCache: {},       // typeKey -> { w, h, levels: Uint8Array(0/1/2/3/255) }
    gridLoading: {},     // typeKey -> Promise
    gridRaf: 0,
    countyGrid: {},      // typeKey -> { gb: [tot,n1,n2,n3] }（按灾种拆分的县级格点计数，按需加载）
    countyGridLoading: {}, // typeKey -> Promise
    soil: null,          // 干旱风险土壤墒情（按需加载）
    soilLoading: null,
    soilErr: "",
    water: null,         // 渍涝风险地表水域面积（按需加载）
    waterLoading: null,
    waterErr: "",
    layer: "grid",       // grid = 0.1° 气象格点（县级统计口径）；pixel = 二期遥感像元代理（MODIS 250 m / 1 km）
    phenology: null,     // 县级物候历（按需加载：当前作物期影响研判）
    phenologyPromise: null,
    phenologyErr: "",
    pixCache: {},        // url -> { w, h, levels }
    pixLoading: {},      // url -> Promise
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
        '<div class="dm-head"><h2>灾害监测</h2><span class="dm-sub">0.1° 气象格点 + 遥感像元</span></div>' +
        '<div class="dm-types" id="dmTypes"></div>' +
        '<div class="dm-kpis" id="dmKpis"></div>' +
        '<div class="dm-cut" id="dmCut"></div>' +
        '<div class="dm-filter" id="dmFilter"></div>' +
        '<div class="dm-list-head" id="dmListHead"></div>' +
        '<div class="dm-list" id="dmList"></div>' +
      '</div>' +
      '<div class="dm-card dm-center">' +
        '<div class="dm-map-head">' +
          '<div class="dm-mh-left"><h3 id="dmMapTitle">全国</h3><p id="dmMapSub"></p><div class="dm-layerbar" id="dmLayerBar" hidden></div></div>' +
          '<div class="dm-mh-right">' +
            '<div class="dm-period-pick" id="dmPeriodWrap"></div>' +
            '<div class="crumbs" id="dmCrumbs"></div>' +
            '<button type="button" id="dmBack" class="dm-btn" hidden>↑ 返回上级</button>' +
          '</div>' +
        '</div>' +
        '<div class="dm-map-stage" id="dmMapStage">' +
          '<div id="dmMap" class="dm-map"></div>' +
          '<canvas id="dmGridCanvas" class="dm-grid-canvas" aria-hidden="true"></canvas>' +
          '<div id="dmMapInset" class="map-inset" title="南海诸岛"><div class="inset-title">南海诸岛</div></div>' +
          '<div id="dmMapLabels" class="map-labels" aria-hidden="true">' +
            '<svg id="dmMapLines" class="map-lines"></svg>' +
            '<div id="dmMapLabelText" class="map-label-text"></div>' +
          '</div>' +
          '<div id="dmMapMarkers" class="dm-markers"></div>' +
          '<div class="dm-legend" id="dmLegend"></div>' +
        '</div>' +
      '</div>' +
      '<div class="dm-card dm-right"><div class="dm-detail" id="dmDetail"></div></div>';
    main.parentNode.insertBefore(sec, main.nextSibling);
    return sec;
  }

  function disasterProviderShort(d) {
    d = d || {};
    var pc = String(d.provider_class || "").toLowerCase();
    var imerg = d.imerg_cutoff ? " + GPM IMERG（截至 " + d.imerg_cutoff + "）" : "";
    if (pc.indexOf("openmeteo") >= 0) {
      return "Open-Meteo ERA5-Land 县域点采样" + (imerg || " + 24h/72h 回退");
    }
    var p = String(d.provider || "").trim();
    return p || "气象格点 + 土壤墒情";
  }

  function disasterBadgeText() {
    return "灾害：" + disasterProviderShort(state.data) + " · 0.1° 格点";
  }

  function updateBadge(mode) {
    var badge = document.querySelector(".src-badge");
    if (!badge) return;
    if (!state.badgeOld) state.badgeOld = badge.textContent;
    badge.textContent = mode === "disaster" ? disasterBadgeText() : state.badgeOld;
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
    updateBadge(mode);
    if (mode === "disaster") {
      main.style.display = "none";
      sec.hidden = false;
      if (state.data) renderAll();
      else loadData();
      setTimeout(relayoutMap, 60);
    } else {
      main.style.display = "";
      sec.hidden = true;
      window.dispatchEvent(new Event("resize"));
    }
  }

  // ---------- 数据 ----------
  function loadData() {
    fetch(ALERTS_URL + "?v=" + nqVer(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) {
        state.latestData = d;
        state.data = d;
        state.historyPeriod = "";
        if (!(d.types && d.types[state.type])) state.type = "drought";
        if (state.mode === "disaster") updateBadge("disaster");
        state.loadErr = "";
        return fetch("data/disaster/history.json?v=" + nqVer(), { cache: "no-store" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; });
      })
      .then(function (h) {
        state.history = (h && h.periods && Object.keys(h.periods).length) ? h : null;
        // 先确保全国省界与行政中心已就绪，否则首帧地图要素为空
        withLoading([ensureProvGeo(), ensureCentroids()], renderAll);
      })
      .catch(function (e) {
        state.loadErr = String(e && e.message || e);
        var el = document.getElementById("dmList");
        if (el) el.innerHTML = '<div class="dm-empty">灾害监测数据尚未生成（' + esc(state.loadErr) + '）</div>';
      });
  }

  function resetPeriodCaches() {
    state.gridCache = {};
    state.gridLoading = {};
    state.gridRaf = 0;
    state.countyGrid = {};
    state.countyGridLoading = {};
    state.soil = null;
    state.soilLoading = null;
    state.soilErr = "";
    state.water = null;
    state.waterLoading = null;
    state.waterErr = "";
    state.pixCache = {};
    state.pixLoading = {};
    state.layer = "grid";
  }

  function selectHistoryPeriod(period) {
    if (!period) {
      if (!state.latestData) return;
      state.historyPeriod = "";
      state.data = state.latestData;
      resetPeriodCaches();
      renderAll();
      return;
    }
    if (state.historyPeriod === period) return;
    var ent = state.history && state.history.periods && state.history.periods[period];
    if (!ent) return;
    var base = String(ent.base || ("data/disaster/history/" + period + "/"));
    if (base.slice(-1) !== "/") base += "/";
    fetch(base + "alerts.json?v=" + nqVer(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) {
        if (!d || !d.types) throw new Error("历史数据缺少 types");
        if (!d.history_label) d.history_label = ent.label || period;
        state.data = d;
        state.historyPeriod = period;
        resetPeriodCaches();
        if (!(d.types && d.types[state.type])) state.type = "drought";
        renderAll();
      })
      .catch(function (e) {
        var cut = document.getElementById("dmCut");
        if (cut) {
          var msg = document.createElement("div");
          msg.style.color = "#b42318";
          msg.style.marginTop = "4px";
          msg.textContent = "历史期 " + period + " 加载失败：" + String(e && e.message || e);
          cut.appendChild(msg);
        }
      });
  }

  function loadJsonCached(rel, cacheKey, loadingKey, errKey, cb) {
    if (state[cacheKey]) { if (cb) cb(); return state[cacheKey]; }
    if (state[errKey]) return null;
    if (state[loadingKey]) {
      state[loadingKey].then(function () { if (cb) cb(); });
      return state[loadingKey];
    }
    state[errKey] = "";
    state[loadingKey] = fetch(rel + "?v=" + nqVer(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { state[cacheKey] = d; state[loadingKey] = null; if (cb) cb(); return d; })
      .catch(function (e) { state[errKey] = String(e && e.message || e); state[loadingKey] = null; if (cb) cb(); });
    return state[loadingKey];
  }
  function ensureSoilData(cb) {
    var d = state.data || {};
    if (d.history_mode && !d.soil_moisture_file) { state.soilErr = "历史期无土壤墒情文件"; return Promise.resolve(null); }
    var rel = d.soil_moisture_file || "data/disaster/soil_moisture.json";
    return loadJsonCached(rel, "soil", "soilLoading", "soilErr", cb);
  }
  function ensureWaterData(cb) {
    var d = state.data || {};
    if (d.history_mode && !d.water_area_file) { state.waterErr = "历史期无水域面积文件"; return Promise.resolve(null); }
    var rel = d.water_area_file || "data/disaster/water_area.json";
    return loadJsonCached(rel, "water", "waterLoading", "waterErr", cb);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function shortProv(name) {
    return String(name || "")
      .replace(/(壮族|维吾尔|回族|藏族)?自治区$/, "")
      .replace(/特别行政区$/, "")
      .replace(/[省市]$/, "");
  }
  function fmt(v, digits) {
    if (v == null || !isFinite(v)) return "—";
    return Number(v).toFixed(digits == null ? 1 : digits);
  }
  function isDirect(code) { return !!DIRECT_COUNTY_PROV[code]; }
  // 县级详情展示 6 位县代码（内部 gb 为 156+6 位国标码，不直接展示 9 位）
  function countyCode(gb) {
    var s = String(gb || "").replace(/^156/, "");
    return s.length === 6 ? s : String(gb || "");
  }
  function gbOf(f) { return (f && f.properties && f.properties.gb) || ""; }
  function isPoly(f) {
    var t = (f.geometry || {}).type;
    return t === "Polygon" || t === "MultiPolygon";
  }

  function typeData() { return state.data && state.data.types && state.data.types[state.type]; }
  function countyMap(list) {
    var m = {};
    (list || []).forEach(function (c) { m[c.gb] = c; });
    return m;
  }
  function provFeature(code) {
    var feats = (state.provGeo && state.provGeo.features) || [];
    for (var i = 0; i < feats.length; i++) {
      if (gbOf(feats[i]).slice(3, 5) === code) return feats[i];
    }
    return null;
  }
  function provNameOf(code) {
    var f = provFeature(code);
    return (f && f.properties && f.properties.name) || code;
  }
  // 县级 gb 归到所属市级要素 gb：普通地级市取前 7 位+00；省直辖县级市/县直接取自身 9 位码
  function cityGbFor(prov, cgb) {
    var feats = (state.cityGeo[prov] && state.cityGeo[prov].features) || [];
    var i, g;
    for (i = 0; i < feats.length; i++) {
      g = gbOf(feats[i]);
      if (g === cgb) return g;
    }
    var pref4 = cgb.slice(0, 4);
    for (i = 0; i < feats.length; i++) {
      g = gbOf(feats[i]);
      if (g.slice(3, 7) === pref4 && g.slice(7) === "00") return g;
    }
    return cgb.slice(0, 7) + "00";
  }
  function cityNameOf(prov, cityGb) {
    var feats = (state.cityGeo[prov] && state.cityGeo[prov].features) || [];
    for (var i = 0; i < feats.length; i++) {
      if (gbOf(feats[i]) === cityGb) return (feats[i].properties && feats[i].properties.name) || "";
    }
    return "";
  }

  // ---------- 左侧 ----------
  function renderLeft() {
    var d = state.data;
    if (!d) return;
    var typesEl = document.getElementById("dmTypes");
    typesEl.innerHTML = TYPES.map(function (t) {
      var td = d.types[t[0]];
      if (!td) return "";
      var cnt = td.counts["3"] + td.counts["2"] + td.counts["1"];
      return '<button type="button" class="dm-type' + (t[0] === state.type ? " on" : "") + '" data-type="' + t[0] + '">' +
        esc(t[1]) + '<small>' + (cnt ? cnt + " 县告警" : "无告警") + "</small></button>";
    }).join("");
    typesEl.onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-type]") : null;
      if (!b) return;
      state.type = b.getAttribute("data-type");
      state.filter = 0;
      state.layer = "grid";
      renderAll();
    };

    var t = typeData();
    if (!t) return;
    var c = t.counts || { "3": 0, "2": 0, "1": 0 };
    document.getElementById("dmKpis").innerHTML =
      '<div class="dm-kpi lv3"><span>严重</span><b>' + c["3"] + "</b></div>" +
      '<div class="dm-kpi lv2"><span>预警</span><b>' + c["2"] + "</b></div>" +
      '<div class="dm-kpi lv1"><span>关注</span><b>' + c["1"] + "</b></div>" +
      '<div class="dm-kpi all"><span>合计</span><b>' + t.n_counties + "</b></div>";
    var ng = state.data.no_grid_counties ? state.data.no_grid_counties.length : 0;
    var isHist = !!state.historyPeriod;
    var timing = state.data.data_timing || {};
    var eraCut = timing.era5_land_cutoff || state.data.era_cutoff || "";
    var imergCut = timing.imerg_cutoff || state.data.imerg_cutoff || "";
    function lagText(cut) {
      if (!cut || !window.NQTime || !window.NQTime.ageHours) return "";
      var h = window.NQTime.ageHours(cut);
      if (h == null) return "";
      var days = Math.max(0, Math.floor(h / 24));
      return days > 0 ? "（较今日滞后 " + days + " 天）" : "（当日）";
    }
    var timingLine = eraCut ? "<br>ERA5-Land 截至 " + esc(eraCut) + lagText(eraCut) + " · " +
      (imergCut ? "IMERG 截至 " + esc(imergCut) + lagText(imergCut) : "IMERG 未使用（24h/72h 降水回退）") : "";
    var cutEl = document.getElementById("dmCut");
    cutEl.innerHTML =
      "<b>" + (isHist ? "历史期次" : "数据截至") + "</b> " + esc(t.cutoff || state.data.era_cutoff || "—") +
      (isHist && state.data.history_label ? " · " + esc(state.data.history_label) : "") +
      "<br>" + (isHist ? "旬度历史回算 · 县级主灾情指标（不含遥感像元层）" : disasterProviderShort(state.data) + " · 0.1° 格点") +
      (isHist ? "" : timingLine) +
      (ng ? "<br>" + ng + " 个小县区无 0.1° 格点覆盖" : "") +
      '<br><button type="button" class="nq-method-link" data-method-open="disaster">口径与方法说明</button>';

    // 灾情期次选择放在中间地图上方，与右上角“全国”导航同一行
    var wrap = document.getElementById("dmPeriodWrap");
    if (wrap) {
      var keys = (state.history && state.history.periods) ? Object.keys(state.history.periods).sort().reverse() : [];
      var opts = '<option value="">' + esc(eraCut ? ("最新可用（数据截至 " + eraCut + "）") : "最新可用") + '</option>';
      for (var hi = 0; hi < keys.length; hi++) {
        var hk = keys[hi], he = state.history.periods[hk] || {};
        var hlabel = (he.label || hk) + (he.end_date ? " · 截止 " + he.end_date : "");
        opts += '<option value="' + esc(hk) + '"' + (state.historyPeriod === hk ? " selected" : "") + ">" + esc(hlabel) + "</option>";
      }
      wrap.innerHTML = '<label for="dmPeriodSel">灾情时间</label><select id="dmPeriodSel" data-period="1" aria-label="选择灾情期次" title="' +
        (keys.length ? "切换最新数据或历史回算期次" : "历史回算尚未生成，当前仅最新数据") + '">' + opts + "</select>";
      wrap.onchange = function (e) {
        var sel = e.target && e.target.closest ? e.target.closest("select[data-period]") : null;
        if (sel) selectHistoryPeriod(sel.value);
      };
    }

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
      return "近30天降水 " + fmt(m.p30, 1) + " mm · z " + fmt(m.z30, 2);
    }
    if (type === "heat") {
      return "≥35℃ " + fmt(m.tdays, 1) + " 天 · 最高 " + fmt(m.tmax, 1) + " ℃";
    }
    if (type === "freeze") {
      return "≤0℃ " + fmt(m.fdays, 1) + " 天 · 最低 " + fmt(m.tmin, 1) + " ℃";
    }
    if (type === "flood") {
      return "近72h " + fmt(m.p72, 1) + " mm · 近24h " + fmt(m.p24, 1) + " mm";
    }
    return "";
  }

  function renderList() {
    var t = typeData();
    var listEl = document.getElementById("dmList");
    var headEl = document.getElementById("dmListHead");
    if (!t) return;
    var rows = (t.counties || []).filter(function (c) { return !state.filter || c.lv === state.filter; });
    var scopeLabel = "";
    if (state.provCode) {
      rows = rows.filter(function (c) { return c.prov === state.provCode; });
      scopeLabel = shortProv(state.provName);
      if (state.cityGb && state.level !== "province" && !isDirect(state.provCode)) {
        rows = rows.filter(function (c) { return cityGbFor(state.provCode, c.gb) === state.cityGb; });
        scopeLabel = shortProv(state.cityName) || scopeLabel;
      }
    }
    headEl.innerHTML = "<span>" + (scopeLabel ? esc(scopeLabel) + " · " : "") +
      esc(t.label) + "告警县</span><span>" + rows.length + " 个</span>";
    if (!rows.length) {
      listEl.innerHTML = '<div class="dm-empty">' + (t.n_counties ? "当前范围内无告警县" : "当前无" + esc(t.title) + "告警") + "</div>";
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
      selectCounty(b.getAttribute("data-gb"));
    };
  }

  // ---------- 地图基础设施 ----------
  function ensureChart() {
    if (state.chart) return state.chart;
    var el = document.getElementById("dmMap");
    if (!el) return null;
    state.chart = echarts.init(el, null, { renderer: "canvas" });
    state.chart.on("click", function (p) {
      var gb = p && p.data && p.data.gb;
      if (!gb) return;
      if (state.level === "country") {
        enterProvince(gb.slice(3, 5), p.name);
      } else if (state.level === "province") {
        if (isDirect(state.provCode)) enterCounty(gb, p.name, state.provCode);
        else enterCity(gb, p.name);
      } else if (state.level === "city") {
        enterCounty(gb, p.name, state.provCode);
      }
    });
    state.chart.on("georoam", function () { scheduleLabels(); renderMarkers(); scheduleGrid(); });
    if (window.NQDem) window.NQDem.onReady(function () { scheduleGrid(); });
    return state.chart;
  }
  function resizeChart() {
    if (state.chart) { try { state.chart.resize(); } catch (e) {} }
  }
  var relayoutTimer = 0;
  function relayoutMap() {
    if (state.mode !== "disaster" || !state.data) return;
    resizeChart();
    scheduleLabels();
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(function () {
      if (state.mode === "disaster" && state.data) renderMap();
    }, 140);
  }
  window.addEventListener("resize", function () {
    if (state.mode === "disaster") relayoutMap();
  });
  if (window.ResizeObserver) {
    var stageWatch = setInterval(function () {
      var el = document.getElementById("dmMapStage");
      if (!el) return;
      clearInterval(stageWatch);
      try { new ResizeObserver(function () { if (state.mode === "disaster") relayoutMap(); }).observe(el); } catch (e) {}
    }, 300);
  }

  function loadGeo(url, attempt) {
    attempt = attempt || 0;
    return fetch(url, attempt ? { cache: "reload" } : undefined).then(function (r) {
      if (!r.ok) throw new Error(url + " HTTP " + r.status);
      return r.json();
    }).then(function (gj) {
      gj.features = (gj.features || []).filter(isPoly);
      return gj;
    }).catch(function (e) {
      if (attempt < 2) {
        return new Promise(function (res) { setTimeout(res, 500 * (attempt + 1)); })
          .then(function () { return loadGeo(url, attempt + 1); });
      }
      throw e;
    });
  }
  function cachedGeo(key, url) {
    if (state.geoLoading[key]) return state.geoLoading[key];
    state.geoLoading[key] = loadGeo(url).catch(function (e) { state.geoLoading[key] = null; throw e; });
    return state.geoLoading[key];
  }
  function ensureProvGeo() {
    if (state.provGeo) return Promise.resolve(state.provGeo);
    return cachedGeo("province", GEO_FILES.province).then(function (g) { state.provGeo = g; return g; });
  }
  function ensureCityGeo(prov) {
    if (state.cityGeo[prov]) return Promise.resolve(state.cityGeo[prov]);
    return cachedGeo("city:" + prov, GEO_FILES.city + prov + ".geojson").then(function (g) { state.cityGeo[prov] = g; return g; });
  }
  function ensureCountyGeo(prov) {
    if (state.countyGeo[prov]) return Promise.resolve(state.countyGeo[prov]);
    return cachedGeo("county:" + prov, GEO_FILES.county + prov + ".geojson").then(function (g) { state.countyGeo[prov] = g; return g; });
  }
  function ensureInsetGeo() {
    // 附图包含“十段线”（MultiLineString），不能走只保留面要素的 loadGeo 过滤
    if (state.insetGeo) return Promise.resolve(state.insetGeo);
    if (!state.insetP) {
      state.insetP = fetch(GEO_FILES.southSea).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (g) { state.insetGeo = g; return g; }).catch(function () { state.insetP = null; return null; });
    }
    return state.insetP;
  }
  function ensureCentroids() {
    if (state.centroids) return Promise.resolve(state.centroids);
    if (!state.centroidsP) {
      state.centroidsP = fetch("data/centroids.json").then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
        state.centroids = j || {};
        return state.centroids;
      }).catch(function () { state.centroids = {}; return {}; });
    }
    return state.centroidsP;
  }
  function withLoading(tasks, fn) {
    var chart = ensureChart();
    if (chart) chart.showLoading({
      text: "加载行政边界与灾害数据…", color: "#1f7a4d", textColor: "#5c6b61", maskColor: "rgba(255,255,255,0.72)"
    });
    clearLabels();
    Promise.all(tasks).then(function () {
      if (chart) chart.hideLoading();
      fn();
    }).catch(function (e) {
      if (chart) chart.hideLoading();
      console.error(e);
    });
  }

  // ---------- 视图范围与聚合 ----------
  function viewFeatures() {
    if (state.level === "country") return (state.provGeo && state.provGeo.features) || [];
    var prov = state.provCode;
    if (state.level === "province") {
      var gj = isDirect(prov) ? state.countyGeo[prov] : state.cityGeo[prov];
      return (gj && gj.features) || [];
    }
    if (state.level === "city") {
      var gj2 = state.countyGeo[prov];
      if (!gj2) return [];
      return gj2.features.filter(function (f) {
        var g = gbOf(f);
        if (state.cityGb.slice(7) === "00") return g.slice(0, 7) === state.cityGb.slice(0, 7) || g === state.cityGb;
        return g === state.cityGb;
      });
    }
    var gj3 = state.countyGeo[prov];
    if (!gj3) return [];
    return gj3.features.filter(function (f) { return gbOf(f) === state.countyGb; });
  }

  function lonLatBounds(feats) {
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, n = 0;
    function walk(a) {
      if (!a || !a.length) return;
      if (typeof a[0] === "number") {
        if (a[0] < x0) x0 = a[0];
        if (a[0] > x1) x1 = a[0];
        if (a[1] < y0) y0 = a[1];
        if (a[1] > y1) y1 = a[1];
        n++;
        return;
      }
      for (var i = 0; i < a.length; i++) walk(a[i]);
    }
    for (var i = 0; i < feats.length; i++) {
      var g = feats[i].geometry;
      if (g && g.coordinates) walk(g.coordinates);
    }
    return n ? { lonMin: x0, lonMax: x1, latMin: y0, latMax: y1 } : null;
  }

  // 把当前层级的要素转成 ECharts 数据项：带 lv、gb、rec、fill 等
  function buildData(t, feats) {
    var list = t.counties || [];
    var byGb = countyMap(list);
    if (state.level === "country") {
      var aggP = {};
      list.forEach(function (c) {
        var a = aggP[c.prov] || (aggP[c.prov] = { lv: 0, n3: 0, n2: 0, n1: 0, n: 0 });
        if (c.lv > a.lv) a.lv = c.lv;
        a["n" + c.lv]++; a.n++;
      });
      return feats.map(function (f) {
        var p = f.properties || {};
        var code = String(p.gb || "").slice(3, 5);
        var a = aggP[code] || { lv: 0, n3: 0, n2: 0, n1: 0, n: 0 };
        return {
          name: p.name, gb: p.gb, code: code, lv: a.lv, value: a.lv,
          agg: a, rec: null, kind: "province",
          itemStyle: styleFor(a.lv, false, "country")
        };
      });
    }
    if (state.level === "province" && !isDirect(state.provCode)) {
      var aggC = {};
      var featsCity = (state.cityGeo[state.provCode] && state.cityGeo[state.provCode].features) || [];
      list.forEach(function (c) {
        if (c.prov !== state.provCode) return;
        var cg = cityGbFor(state.provCode, c.gb);
        var matched = false;
        for (var i = 0; i < featsCity.length; i++) {
          if (gbOf(featsCity[i]) === cg) { matched = true; break; }
        }
        if (!matched) return;
        var a = aggC[cg] || (aggC[cg] = { lv: 0, n3: 0, n2: 0, n1: 0, n: 0 });
        if (c.lv > a.lv) a.lv = c.lv;
        a["n" + c.lv]++; a.n++;
      });
      return feats.map(function (f) {
        var p = f.properties || {};
        var a = aggC[p.gb] || { lv: 0, n3: 0, n2: 0, n1: 0, n: 0 };
        return {
          name: p.name, gb: p.gb, lv: a.lv, value: a.lv,
          agg: a, rec: null, kind: "city",
          itemStyle: styleFor(a.lv, false, "province")
        };
      });
    }
    // 市图 / 直辖市的省图：县界
    return feats.map(function (f) {
      var p = f.properties || {};
      var rec = byGb[p.gb] || null;
      var lv = rec ? rec.lv : 0;
      return {
        name: p.name, gb: p.gb, lv: lv, value: lv, rec: rec,
        kind: "county",
        itemStyle: styleFor(lv, p.gb === state.selectedGb || p.gb === state.countyGb, state.level === "county" ? "county" : "city")
      };
    });
  }

  function styleFor(lv, sel, level) {
    // 遥感像元层模式下，底图行政区统一中性底色，由像元栅格层表达等级（避免与 0.1° 县级告警底色混淆）
    var neutral = state.layer === "pixel" && !!pixelMeta();
    return {
      areaColor: neutral ? LEVEL_COLOR[0] : (LEVEL_COLOR[lv] || LEVEL_COLOR[0]),
      borderColor: sel ? "#020617" : "#0f172a",
      borderWidth: sel ? 1.6 : (level === "country" ? 0.7 : (level === "province" ? 1.0 : 0.6))
    };
  }

  // ---------- 0.1° 格点等级图叠层 ----------
  function gridMeta() { return state.data && state.data.grid; }
  // 县级格点计数按灾种独立文件懒加载（data/disaster/county_grid/<type>.json），alerts.json 不再内嵌
  function ensureCountyGrid(typeKey) {
    if (!typeKey) return Promise.resolve(null);
    if (state.countyGrid[typeKey]) return Promise.resolve(state.countyGrid[typeKey]);
    if (state.countyGridLoading[typeKey]) return state.countyGridLoading[typeKey];
    var files = state.data && state.data.county_grid_files;
    var rel = files && files[typeKey];
    if (!rel) return Promise.resolve(null);
    var url = rel + "?v=" + encodeURIComponent(state.data.built_at || state.data.generated_at || "");
    state.countyGridLoading[typeKey] = fetch(url)
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        var map = (j && j.county_grid) || j || {};
        state.countyGrid[typeKey] = map;
        delete state.countyGridLoading[typeKey];
        if (state.mode === "disaster" && state.type === typeKey) {
          try { renderDetail(); renderMarkers(); } catch (e) {}
          if (state.level === "county") scheduleGrid();
        }
        return map;
      })
      .catch(function () { delete state.countyGridLoading[typeKey]; return null; });
    return state.countyGridLoading[typeKey];
  }
  function countyGridArr(gb) {
    var m = state.countyGrid[state.type];
    if (m && m[gb]) return m[gb];
    // 兜底：已加载的格点计数文件里没有时，用告警县记录自带的格点计数（无告警县需等独立文件加载）
    var t = typeData();
    if (t && t.counties) {
      for (var i = 0; i < t.counties.length; i++) {
        var c = t.counties[i];
        if (c.gb === gb && c.g) return [c.g.tot, c.g.n1, c.g.n2, c.g.n3];
      }
    }
    return null;
  }
  function pixelMeta() {
    return (state.data && state.data.pixel && state.data.pixel.types && state.data.pixel.types[state.type]) || null;
  }
  function scaleLabel(m) { return (m && m >= 1000) ? (Math.round(m / 100) / 10) + " km" : "250 m"; }
  function pixUrlOf(asset) { return asset && asset.file ? asset.file + "?v=" + encodeURIComponent((state.data.pixel && state.data.pixel.generated_at) || state.data.built_at || "") : ""; }
  // 等级 → RGB（与 LEVEL_COLOR 一致），用于一次性上色成小画布
  var PIX_RGB = { 1: [245, 197, 24], 2: [240, 140, 0], 3: [180, 35, 24] };
  // 降采样上限：整省 250 m 原图可达 1.3 万×7000（约 9200 万像素），直接解码成 RGBA 会占 360 MB 并逐格重绘导致卡死；
  // 这里先按最近邻缩到 ≤4096 px 再上色成一张小画布，之后每帧只做一次 drawImage（O(1)）。
  var PIX_MAX_EDGE = 4096;
  var PIX_CACHE_MAX = 3;
  function ensurePixel(asset) {
    var url = pixUrlOf(asset);
    if (!url) return Promise.resolve(null);
    if (state.pixCache[url]) return Promise.resolve(state.pixCache[url]);
    if (state.pixLoading[url]) return state.pixLoading[url];
    state.pixLoading[url] = new Promise(function (resolve) {
      var img = new Image();
      img.decoding = "async";
      img.onload = function () {
        var entry = null;
        try {
          var sw = img.naturalWidth || asset.width, sh = img.naturalHeight || asset.height;
          var k = Math.min(1, PIX_MAX_EDGE / Math.max(sw, sh));
          var w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
          var cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          var c2 = cv.getContext("2d", { willReadFrequently: true });
          c2.imageSmoothingEnabled = false;   // 最近邻：保留 0/1/2/3/255 原始等级值，不产生插值灰度
          c2.drawImage(img, 0, 0, w, h);
          var d = c2.getImageData(0, 0, w, h).data;
          var d2 = c2.createImageData(w, h);
          var o = d2.data;
          for (var i = 0, j = 0; i < w * h; i++, j += 4) {
            var lv = d[j];
            var col = PIX_RGB[lv];
            if (col) { o[j] = col[0]; o[j + 1] = col[1]; o[j + 2] = col[2]; o[j + 3] = 235; }
          }
          c2.putImageData(d2, 0, 0); // 占位，实际输出用独立常规画布（GPU 加速）
          var outCv = document.createElement("canvas");
          outCv.width = w; outCv.height = h;
          outCv.getContext("2d").putImageData(d2, 0, 0);
          cv.width = 1; cv.height = 1; // 释放离屏解码画布内存
          entry = { w: w, h: h, canvas: outCv };
          state.pixCache[url] = entry;
          // 简单 LRU：只保留最近用到的几张彩色画布，避免大省累积占用内存
          state.pixLru = (state.pixLru || []).filter(function (u) { return u !== url; });
          state.pixLru.push(url);
          while (state.pixLru.length > PIX_CACHE_MAX) {
            var drop = state.pixLru.shift();
            if (drop && drop !== url) delete state.pixCache[drop];
          }
          resolve(entry);
        } catch (e) { delete state.pixLoading[url]; resolve(null); }
        scheduleGrid();
      };
      img.onerror = function () { delete state.pixLoading[url]; resolve(null); };
      img.src = url;
    });
    return state.pixLoading[url];
  }
  function currentPixelAsset() {
    var pm = pixelMeta();
    if (!pm) return null;
    if (state.level === "country") return pm.national || null;
    var prov = state.provCode;
    var a = pm.provinces && pm.provinces[prov];
    return a || pm.national || null;
  }
  function traceFeaturesPath(ctx, feats) {
    if (!feats || !feats.length) return false;
    ctx.beginPath();
    var any = false;
    for (var k = 0; k < feats.length; k++) {
      var g = feats[k] && feats[k].geometry;
      if (!g || !g.coordinates) continue;
      var polys = g.type === "Polygon" ? [g.coordinates] : (g.type === "MultiPolygon" ? g.coordinates : []);
      for (var i = 0; i < polys.length; i++) {
        var rings = polys[i] || [];
        for (var r = 0; r < rings.length; r++) {
          var ring = rings[r] || [];
          var started = false;
          for (var p = 0; p < ring.length; p++) {
            var pt = geoToPixel(ring[p][0], ring[p][1]);
            if (!pt) continue;
            if (!started) { ctx.moveTo(pt[0], pt[1]); started = true; } else ctx.lineTo(pt[0], pt[1]);
          }
          if (started) { ctx.closePath(); any = true; }
        }
      }
    }
    return any;
  }
  function renderPixelLayer(ctx, W, H) {
    var pm = pixelMeta();
    var asset = currentPixelAsset();
    if (!pm || !asset) return;
    var url = pixUrlOf(asset);
    var g = state.pixCache[url];
    if (!g || !g.canvas) { ensurePixel(asset); return; }
    var bb = asset.bbox || [];
    if (bb.length !== 4) return;
    var pnw = geoToPixel(bb[0], bb[3]);   // 西、北
    var pse = geoToPixel(bb[2], bb[1]);   // 东、南
    if (!pnw || !pse) return;
    var dw = pse[0] - pnw[0], dh = pse[1] - pnw[1];
    if (!(dw > 0) || !(dh > 0)) return;
    ctx.save();
    if (!traceFeaturesPath(ctx, state.lastFeatures)) { ctx.restore(); return; }
    ctx.clip();
    ctx.imageSmoothingEnabled = (state.level === "country");
    ctx.drawImage(g.canvas, pnw[0], pnw[1], dw, dh);
    ctx.restore();
  }
  function renderLayerBar() {
    var el = document.getElementById("dmLayerBar");
    if (!el) return;
    var pm = pixelMeta();
    if (!pm || !state.data.pixel) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    var n = [
      ["grid", "灾害等级 · 气象格点 0.1°", "县级告警等级判定口径：0.1° 气象格点（约 11 km），县级取县内格点最高等级"],
      ["pixel", "灾害位置 · 遥感像元 " + scaleLabel(pm.scale_m), "遥感像元风险代理（MODIS，仅展示灾害空间分布，不改变县级告警等级）"]
    ];
    el.innerHTML = '<span class="dm-layer-label">图层</span>' + n.map(function (x) {
      return '<button type="button" data-layer="' + x[0] + '" title="' + x[2] + '"' + (state.layer === x[0] ? ' class="on"' : "") + ">" + x[1] + "</button>";
    }).join("");
    el.onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-layer]") : null;
      if (!b) return;
      var v = b.getAttribute("data-layer");
      if (v === state.layer) return;
      state.layer = v;
      renderMap();
      renderLegend();
      renderDetail();
    };
  }
  function pct(v) { return (Math.round((v || 0) * 1000) / 10) + "%"; }
  function gridStatOf(gb) {
    var arr = countyGridArr(gb);
    if (!arr) return null;
    return { tot: arr[0], n1: arr[1], n2: arr[2], n3: arr[3] };
  }
  function gridText(gs) {
    if (!gs || !gs.tot) return "";
    return "县内格点 " + gs.tot + " 个：严重 " + gs.n3 + " · 预警 " + gs.n2 + " · 关注 " + gs.n1 +
      "（占比 " + pct(gs.n3 / gs.tot) + " / " + pct(gs.n2 / gs.tot) + " / " + pct(gs.n1 / gs.tot) + "）";
  }
  function ensureGrid(typeKey) {
    var gm = gridMeta();
    if (!gm || !gm.png || !gm.png[typeKey]) return Promise.resolve(null);
    if (state.gridCache[typeKey]) return Promise.resolve(state.gridCache[typeKey]);
    if (state.gridLoading[typeKey]) return state.gridLoading[typeKey];
    var url = gm.png[typeKey] + "?v=" + encodeURIComponent(state.data.built_at || state.data.generated_at || "");
    state.gridLoading[typeKey] = new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var cv = document.createElement("canvas");
          cv.width = gm.width; cv.height = gm.height;
          var c2 = cv.getContext("2d", { willReadFrequently: true });
          c2.drawImage(img, 0, 0, gm.width, gm.height);
          var d = c2.getImageData(0, 0, gm.width, gm.height).data;
          var lv = new Uint8Array(gm.width * gm.height);
          for (var i = 0, j = 0; i < lv.length; i++, j += 4) lv[i] = d[j];
          state.gridCache[typeKey] = { w: gm.width, h: gm.height, levels: lv };
          resolve(state.gridCache[typeKey]);
        } catch (e) { delete state.gridLoading[typeKey]; resolve(null); }
        if (state.level === "county") renderMarkers();
        scheduleGrid();
      };
      img.onerror = function () { delete state.gridLoading[typeKey]; resolve(null); };
      img.src = url;
    });
    return state.gridLoading[typeKey];
  }
  function scheduleGrid() {
    if (state.gridRaf) return;
    // 单帧 rAF + 140ms 超时兜底：后台标签页/省电模式 rAF 被暂停时也能及时重绘，且减少一帧延迟
    var done = false;
    var run = function () {
      if (done) return;
      done = true;
      state.gridRaf = 0;
      renderGrid();
    };
    state.gridRaf = requestAnimationFrame(run) || 1;
    clearTimeout(state.gridTimer);
    state.gridTimer = setTimeout(run, 140);
  }
  function traceCountyPath(ctx, f) {
    var g = f && f.geometry;
    if (!g || !g.coordinates) return false;
    var polys = g.type === "Polygon" ? [g.coordinates] : (g.type === "MultiPolygon" ? g.coordinates : []);
    if (!polys.length) return false;
    ctx.beginPath();
    polys.forEach(function (poly) {
      (poly || []).forEach(function (ring) {
        for (var i = 0; i < ring.length; i++) {
          var p = geoToPixel(ring[i][0], ring[i][1]);
          if (!p) continue;
          if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        }
        ctx.closePath();
      });
    });
    return true;
  }
  function drawBoundaryOverlay(ctx) {
    // 叠加层（格点填色 / 遥感像元）位于底图之上，会把 ECharts 原生行政边界盖住；
    // 因此填色结束后在画布上按同一投影重描当前层级的全部行政边界（含内部市县界）。
    if (!state.lastFeatures || !state.lastFeatures.length) return;
    ctx.save();
    if (!traceFeaturesPath(ctx, state.lastFeatures)) { ctx.restore(); return; }
    var lw = state.level === "country" ? 0.9 : (state.level === "province" ? 1.15 : (state.level === "city" ? 1.15 : 1.7));
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (state.level !== "country") {
      // 浅色描边打底，避免强填色（红/橙）把深色边界淹没
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = lw + 1.3;
      ctx.stroke();
    }
    ctx.strokeStyle = state.level === "county" ? "#020617" : "#0f172a";
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.restore();
  }
  function paintDem(ctx, W, H) {
    if (!window.NQDem || !state.chart || !state.lastFeatures || !state.lastFeatures.length) return false;
    return window.NQDem.paint(ctx, {
      W: W, H: H, features: state.lastFeatures, geoToPixel: geoToPixel,
      blend: "multiply", opacity: 0.24
    });
  }
  function renderGrid() {
    var cvs = document.getElementById("dmGridCanvas");
    var stage = document.getElementById("dmMapStage");
    if (!cvs || !stage) return;
    var W = stage.clientWidth || 0, H = stage.clientHeight || 0;
    if (!W || !H) return;
    if (cvs.width !== W || cvs.height !== H) { cvs.width = W; cvs.height = H; }
    var ctx = cvs.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    if (state.mode === "disaster" && state.layer === "pixel" && pixelMeta()) {
      if (state.chart && state.lastFeatures.length) {
        renderPixelLayer(ctx, W, H);
        paintDem(ctx, W, H);
      }
      drawBoundaryOverlay(ctx);
      return;
    }
    var gm = gridMeta(), g = state.gridCache[state.type];
    if (state.mode !== "disaster" || !state.chart || !state.lastFeatures.length) return;
    if (!gm || !g) { paintDem(ctx, W, H); drawBoundaryOverlay(ctx); return; }
    var p0 = geoToPixel(gm.lon_min, gm.lat_max), p1 = geoToPixel(gm.lon_max, gm.lat_min);
    if (!p0 || !p1) return;
    var cw = (p1[0] - p0[0]) * Number(gm.scale_deg) / (gm.lon_max - gm.lon_min);
    var ch = (p1[1] - p0[1]) * Number(gm.scale_deg) / (gm.lat_max - gm.lat_min);
    if (!(cw > 0) || !(ch > 0)) return;
    var w = g.w, h = g.h, levels = g.levels;
    var c0 = Math.max(0, Math.floor((0 - p0[0]) / cw) - 1);
    var c1 = Math.min(w - 1, Math.ceil((W - p0[0]) / cw) + 1);
    var r0 = Math.max(0, Math.floor((0 - p0[1]) / ch) - 1);
    var r1 = Math.min(h - 1, Math.ceil((H - p0[1]) / ch) + 1);
    var countyView = state.level === "county";
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    // 各级视图都裁剪到当前层级边界：全国=省界并集，省=市界并集，市=县界并集，县=县界；
    // 避免下钻后仍把当前行政区外的格点等级画进图里。
    if (!traceFeaturesPath(ctx, state.lastFeatures)) { ctx.restore(); return; }
    ctx.clip();
    for (var r = r0; r <= r1; r++) {
      var y = p0[1] + r * ch;
      var runStart = -1, runLv = -1;
      for (var c = c0; c <= c1 + 1; c++) {
        var lv = 255;
        if (c <= c1) {
          lv = levels[r * w + c];
          if (lv > 3) lv = 255;
          else if (lv === 0 && !countyView) lv = 255; // 全国/省/市视图只画告警格点（≥关注），避免底色发灰
        }
        if (lv !== runLv) {
          if (runLv >= 0 && runLv <= 3) {
            ctx.fillStyle = LEVEL_COLOR[runLv];
            ctx.fillRect(p0[0] + runStart * cw - 0.3, y - 0.3, (c - runStart) * cw + 0.6, ch + 0.6);
          }
          runLv = lv; runStart = c;
        }
      }
    }
    if (countyView && cw >= 5 && ch >= 4) {
      // 格线：让县内 0.1° 格点边界清晰可辨
      ctx.strokeStyle = "rgba(15,23,42,0.24)";
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (var rr = r0; rr <= r1; rr++) {
        for (var cc = c0; cc <= c1; cc++) {
          if (levels[rr * w + cc] > 3) continue;
          ctx.rect(p0[0] + cc * cw, p0[1] + rr * ch, cw, ch);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
    paintDem(ctx, W, H);
    drawBoundaryOverlay(ctx);
  }
  // 县内最高等级格点的中心坐标（县级视图“灾害位置”标记定位用）；无告警返回 null
  function peakCellPoint(gb) {
    var gm = gridMeta(), g = state.gridCache[state.type];
    if (!gm || !g || !gb) return null;
    var arr = countyGridArr(gb);
    if (!arr || arr[0] <= 0) return null;
    var lvTop = arr[3] > 0 ? 3 : (arr[2] > 0 ? 2 : (arr[1] > 0 ? 1 : 0));
    if (!lvTop) return null;
    // 从格点图里取该县所属的候选格点：找出等级=lvTop 且落在县界内的格点中心，取平均（灾害落区中心）
    var w = g.w, h = g.h, levels = g.levels;
    var dx = Number(gm.scale_deg), lon0 = gm.lon_min, lat1 = gm.lat_max;
    var feats = viewFeatures();
    var f = feats.length ? feats[0] : null;
    if (!f) return null;
    // 县界 bbox → 候选行列范围
    var bb = null;
    (function () {
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      (function walk(a) {
        if (!a || !a.length) return;
        if (typeof a[0] === "number") {
          if (a[0] < x0) x0 = a[0]; if (a[0] > x1) x1 = a[0];
          if (a[1] < y0) y0 = a[1]; if (a[1] > y1) y1 = a[1];
          return;
        }
        for (var i = 0; i < a.length; i++) walk(a[i]);
      })(f.geometry && f.geometry.coordinates);
      if (isFinite(x0)) bb = { x0: x0, x1: x1, y0: y0, y1: y1 };
    })();
    if (!bb) return null;
    var c0 = Math.max(0, Math.floor((bb.x0 - lon0) / dx) - 1), c1 = Math.min(w - 1, Math.ceil((bb.x1 - lon0) / dx) + 1);
    var r0 = Math.max(0, Math.floor((lat1 - bb.y1) / dx) - 1), r1 = Math.min(h - 1, Math.ceil((lat1 - bb.y0) / dx) + 1);
    function inRing(ring, lon, lat) {
      var inside = false;
      for (var a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        var xi = ring[a][0], yi = ring[a][1], xj = ring[b][0], yj = ring[b][1];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }
    function inCounty(lon, lat) {
      var geom = f.geometry || {};
      var polys = geom.type === "Polygon" ? [geom.coordinates] : (geom.type === "MultiPolygon" ? geom.coordinates : []);
      for (var i = 0; i < polys.length; i++) {
        var rings = polys[i] || [];
        if (!rings.length || !inRing(rings[0], lon, lat)) continue;
        var hole = false;
        for (var k = 1; k < rings.length; k++) { if (inRing(rings[k], lon, lat)) { hole = true; break; } }
        if (!hole) return true;
      }
      return false;
    }
    var sx = 0, sy = 0, n = 0;
    for (var r = r0; r <= r1; r++) {
      for (var c = c0; c <= c1; c++) {
        if (levels[r * w + c] !== lvTop) continue;
        var lon = lon0 + (c + 0.5) * dx, lat = lat1 - (r + 0.5) * dx;
        if (!inCounty(lon, lat)) continue;
        sx += lon; sy += lat; n++;
      }
    }
    if (!n) return null;
    return { lon: sx / n, lat: sy / n };
  }

  function renderMap() {
    var t = typeData();
    if (!t) return;
    var chart = ensureChart();
    if (!chart) return;
    var stageEl = document.getElementById("dmMapStage");
    var feats = viewFeatures();
    if (!feats.length) {
      // 极端情况：边界文件缺该区域，退回上一级
      if (state.level === "county") { state.level = isDirect(state.provCode) ? "province" : "city"; state.countyGb = ""; state.selectedGb = ""; feats = viewFeatures(); }
      if (!feats.length && state.level === "city") { state.level = "province"; state.cityGb = ""; feats = viewFeatures(); }
      if (!feats.length && state.level === "province") { state.level = "country"; state.provCode = ""; state.provName = ""; feats = viewFeatures(); }
    if (!feats.length && state.level === "country") return;
    }
    var titleEl = document.getElementById("dmMapTitle");
    var subEl = document.getElementById("dmMapSub");
    var backEl = document.getElementById("dmBack");
    var pmNow = pixelMeta();
    var layerTxt = "";
    if (pmNow && state.layer === "pixel") {
      layerTxt = "遥感像元层：" + pmNow.short + "（" + scaleLabel(pmNow.scale_m) + (state.level === "country" ? "，全国概览约 2 km，下钻省/市/县为 " + scaleLabel(pmNow.scale_m) : "") + "，期次 " + (pmNow.period || "—") + "）· ";
    }
    subEl.textContent = layerTxt + (t.basis === "grid_max" ? "0.1° 格点" : "") + " · 数据截至 " + (t.cutoff || "—");
    backEl.hidden = state.level === "country";
    renderLayerBar();
    var titleText;
    if (state.level === "country") titleText = "全国 · " + t.title;
    else if (state.level === "province") titleText = shortProv(state.provName) + " · " + t.title + (isDirect(state.provCode) ? "（区县）" : "");
    else if (state.level === "city") titleText = shortProv(state.cityName) + " · " + t.title + "（县级）";
    else titleText = (state.countyName || "县") + " · " + t.title + " · 灾害位置";
    titleEl.textContent = titleText;

    var fc = { type: "FeatureCollection", features: feats };
    echarts.registerMap(MAP_NAME, fc);
    var data = buildData(t, feats);
    state.lastData = data;
    state.lastFeatures = feats;

    var W = stageEl.clientWidth || 640;
    var H = stageEl.clientHeight || 420;
    var mapDom = document.getElementById("dmMap") || stageEl;
    var mapW = mapDom.clientWidth || W;
    var mapH = mapDom.clientHeight || H;
    var geoAspect;
    var mapBBox;
    if (state.level === "country") {
      geoAspect = (135.5 - 73) / (54 - 15);
      mapBBox = [[73, 15], [135.5, 54]];
    } else {
      var bb = lonLatBounds(feats);
      geoAspect = (bb && bb.latMax > bb.latMin) ? (bb.lonMax - bb.lonMin) / (bb.latMax - bb.latMin) : 1.5;
      mapBBox = bb ? [[bb.lonMin, bb.latMin], [bb.lonMax, bb.latMax]] : [[73, 15], [135.5, 54]];
    }
    if (!isFinite(geoAspect) || geoAspect <= 0) geoAspect = 1.5;
    var mapAspect = geoAspect * 0.75;
    // 地图主体相较舞台略收 6%（全国视图），避免新疆/黑龙江等东西两端贴边或被裁切
    var mapSize = (mapAspect >= 1 ? Math.min(mapW, mapH * mapAspect) : Math.min(mapH, mapW / mapAspect)) * (state.level === "country" ? 0.94 : 0.96);
    var mapCenter = ["50%", "50%"];
    if (window.NQMapFit) {
      var fit = window.NQMapFit.layout({
        W: mapW, H: mapH, aspect: mapAspect, bbox: mapBBox, features: feats,
        overlays: window.NQMapFit.overlays(mapDom, ["#dmMapInset", "#dmLegend", ".nq-dm-map-nav"], document, 4),
        pad: 4, factor: state.level === "country" ? 0.94 : 0.96
      });
      mapSize = fit.size;
      mapCenter = fit.center;
    }

    var mapSeries = {
      name: "灾害监测",
      type: "map",
      map: MAP_NAME,
      roam: true,
      zoom: 1,
      layoutCenter: mapCenter,
      layoutSize: Math.round(mapSize),
      aspectScale: 0.75,
      scaleLimit: { min: 0.8, max: 20 },
      selectedMode: false,
      nameProperty: "name",
      label: { show: false },
      itemStyle: { areaColor: LEVEL_COLOR[0], borderColor: "#0f172a", borderWidth: state.level === "country" ? 0.7 : (state.level === "province" ? 1.0 : 0.6) },
      emphasis: {
        // 遥感像元层模式下悬浮不高亮面（避免遮住像元层），仅描边提示
        itemStyle: {
          areaColor: (state.layer === "pixel" && !!pixelMeta()) ? "rgba(0,0,0,0)" : "rgba(37,99,235,0.16)",
          borderColor: "#020617", borderWidth: 1.4
        },
        label: { show: false }
      },
      data: data
    };
    // 全国视图只框定大陆 + 海南岛 + 台湾，主体尽量大；南海诸岛放右下角缩略附图
    if (state.level === "country") mapSeries.boundingCoords = [[73, 15], [135.5, 54]];

    chart.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(21,36,28,0.92)",
        borderWidth: 0,
        textStyle: { color: "#fff", fontSize: 12 },
        formatter: function (p) {
          if (!p.data) return p.name || "";
          var d = p.data;
          if (d.kind === "province") {
            var a = d.agg || {};
            var s1 = "<b>" + esc(p.name) + "</b>" + (d.lv ? " · 最高 <span style='color:" + LEVEL_COLOR[d.lv] + "'>" + LEVEL_NAME[d.lv] + "</span>" : " · 无告警");
            if (a.n > 0) s1 += "<br>告警县 " + a.n + " 个：严重 " + (a.n3 || 0) + " · 预警 " + (a.n2 || 0) + " · 关注 " + (a.n1 || 0);
            s1 += '<br><span style="opacity:.75">点击下钻到市（市级边界）</span>';
            return s1;
          }
          if (d.kind === "city") {
            var b = d.agg || {};
            var s2 = "<b>" + esc(p.name) + "</b>" + (d.lv ? " · 最高 " + LEVEL_NAME[d.lv] : " · 无告警");
            if (b.n > 0) s2 += "<br>告警县 " + b.n + " 个：严重 " + (b.n3 || 0) + " · 预警 " + (b.n2 || 0) + " · 关注 " + (b.n1 || 0);
            s2 += '<br><span style="opacity:.75">点击下钻到县级（县级边界）</span>';
            return s2;
          }
          if (!d.rec) {
            var gs0 = state.level === "county" ? gridStatOf(p.gb) : null;
            return "<b>" + esc(p.name) + "</b> · 无告警" +
              (gs0 ? "<br>县内格点 " + gs0.tot + " 个，全部为 0 级（无告警）" : "") +
              (state.level === "county" ? "" : '<br><span style="opacity:.75">' + (state.level === "province" && isDirect(state.provCode) ? "点击查看该县灾害位置" : "点击下钻查看灾害位置") + "</span>");
          }
          var rec = d.rec;
          var head = "<b>" + esc(p.name) + "</b>（" + LEVEL_NAME[rec.lv] + "）<br>" + esc(metricSummary(state.type, rec.m));
          if (rec.g) head += '<br><span style="opacity:.92">' + esc(gridText(rec.g)) + "</span>";
          if (state.level === "city" || (state.level === "province" && isDirect(state.provCode))) {
            head += '<br><span style="opacity:.75">点击进入县级视图查看县内格点分布与灾害位置</span>';
          }
          return head;
        }
      },
      series: [mapSeries]
    }, true);

    renderCrumbs();
    scheduleLabels();
    renderMarkers();
    renderInset();
    ensureGrid(state.type);
    scheduleGrid();
  }

  // ---------- 南海诸岛缩略附图（右下角，纯 SVG） ----------
  function renderInset() {
    var el = document.getElementById("dmMapInset");
    if (!el) return;
    if (state.level !== "country") { el.style.display = "none"; return; }
    if (!state.insetGeo) {
      ensureInsetGeo().then(function () { if (state.level === "country") renderInset(); });
      el.style.display = "none";
      return;
    }
    el.style.display = "";
    var old = el.querySelector("svg");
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
    (state.insetGeo.features || []).forEach(function (f) {
      var g = f.geometry || {};
      if (g.type === "Polygon" || g.type === "MultiPolygon") {
        var rings = [];
        if (g.type === "Polygon") rings = g.coordinates;
        else g.coordinates.forEach(function (poly) { rings = rings.concat(poly); });
        rings.forEach(function (ring) {
          var p = document.createElementNS(svgNS, "path");
          p.setAttribute("d", "M" + toPath(ring));
          p.setAttribute("fill", "#c9d6cc");
          p.setAttribute("stroke", "#ffffff");
          p.setAttribute("stroke-width", "0.3");
          svg.appendChild(p);
        });
      }
      if (g.type === "MultiLineString" || g.type === "LineString") {
        var lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
        lines.forEach(function (seg) {
          var p = document.createElementNS(svgNS, "path");
          p.setAttribute("d", "M" + seg.map(function (pt) {
            return px(pt[0]).toFixed(2) + "," + py(pt[1]).toFixed(2);
          }).join(" L"));
          p.setAttribute("fill", "none");
          p.setAttribute("stroke", "#3f6b50");
          p.setAttribute("stroke-width", "0.75");
          p.setAttribute("stroke-dasharray", "1.8 1.2");
          p.setAttribute("stroke-linecap", "round");
          svg.appendChild(p);
        });
      }
    });
    el.appendChild(svg);
  }

  // ---------- 行政区名称浮层：全部名称参与避让，外置时画指引线（对齐长势模块） ----------
  var measureCtx = null;
  function measureLabel(text, fontSize) {
    if (!measureCtx) {
      var cv = document.createElement("canvas");
      measureCtx = cv.getContext("2d");
    }
    measureCtx.font = fontSize + "px -apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif";
    return measureCtx.measureText(text).width;
  }
  function geoToPixel(lon, lat) {
    if (lon == null || lat == null) return null;
    var chart = state.chart;
    var p = null;
    try { p = chart.convertToPixel({ seriesIndex: 0 }, [lon, lat]); } catch (e) { p = null; }
    if (p && isFinite(p[0]) && isFinite(p[1])) return p;
    try {
      var model = chart.getModel().getSeriesByIndex(0);
      var cs = model && model.coordinateSystem;
      if (cs && cs.dataToPoint) {
        var q = cs.dataToPoint([lon, lat]);
        if (q && isFinite(q[0]) && isFinite(q[1])) return q;
      }
    } catch (e2) {}
    return null;
  }
  function featurePixelBox(f) {
    var coords = f && f.geometry && f.geometry.coordinates;
    if (!coords) return null;
    var pts = [];
    (function walk(a) {
      if (!a || !a.length) return;
      if (typeof a[0] === "number") { pts.push(a); return; }
      for (var i = 0; i < a.length; i++) walk(a[i]);
    })(coords);
    if (!pts.length) return null;
    var step = Math.max(1, Math.ceil(pts.length / 90));
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (var i = 0; i < pts.length; i += step) {
      var p = geoToPixel(pts[i][0], pts[i][1]);
      if (!p) continue;
      if (p[0] < x0) x0 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[0] > x1) x1 = p[0];
      if (p[1] > y1) y1 = p[1];
      n++;
    }
    if (!n) return null;
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  function rectOf(cx, cy, w, h) { return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 }; }
  function overlaps(a, b) { return !(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function clearLabels() {
    var wrap = document.getElementById("dmMapLabels");
    var text = document.getElementById("dmMapLabelText");
    var lines = document.getElementById("dmMapLines");
    if (wrap) wrap.style.display = "none";
    if (text) text.innerHTML = "";
    if (lines) lines.innerHTML = "";
    var marks = document.getElementById("dmMapMarkers");
    if (marks) marks.innerHTML = "";
  }
  function scheduleLabels() {
    if (state.mode !== "disaster" || !state.lastData.length) { clearLabels(); return; }
    // 拖动/缩放期间防抖，停下 70ms 后只排一次标注（避免每帧做避让计算拖慢漫游）；用 setTimeout 不依赖 rAF
    clearTimeout(state.labelTimer);
    var token = {};
    state.labelToken = token;
    state.labelTimer = setTimeout(function () {
      if (state.labelToken !== token) return;
      state.labelToken = null;
      state.labelRaf = 0;
      renderLabels();
      renderMarkers();
    }, 70);
  }
  function labelTextFor(name) {
    if (state.level === "country") return shortProv(name);
    if (state.level === "county") return name;
    return name;
  }
  function centroidAnchor(gb, box) {
    var c = state.centroids && state.centroids[gb];
    if (c && c.lon != null && c.lat != null) {
      var p = geoToPixel(c.lon, c.lat);
      if (p) return { p: p, cen: c };
    }
    if (box) return { p: [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2], cen: null };
    return { p: null, cen: null };
  }
  function overlayObstacles(W, H) {
    var stageEl = document.getElementById("dmMapStage");
    var out = [];
    if (!stageEl) return out;
    var stage = stageEl.getBoundingClientRect();
    [".dm-legend"].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      var r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      out.push({
        x0: Math.max(0, r.left - stage.left - 2),
        y0: Math.max(0, r.top - stage.top - 2),
        x1: Math.min(W, r.right - stage.left + 2),
        y1: Math.min(H, r.bottom - stage.top + 2)
      });
    });
    // 右下角南海诸岛缩略附图也让名称避让
    var inset = document.getElementById("dmMapInset");
    if (inset && inset.style.display !== "none") {
      var ri = inset.getBoundingClientRect();
      if (ri.width > 1 && ri.height > 1) {
        out.push({
          x0: Math.max(0, ri.left - stage.left - 4),
          y0: Math.max(0, ri.top - stage.top - 4),
          x1: Math.min(W, ri.right - stage.left + 4),
          y1: Math.min(H, ri.bottom - stage.top + 16)
        });
      }
    }
    return out;
  }

  function renderLabels() {
    var wrap = document.getElementById("dmMapLabels");
    var svg = document.getElementById("dmMapLines");
    var textBox = document.getElementById("dmMapLabelText");
    var stageEl = document.getElementById("dmMapStage");
    if (!wrap || !svg || !textBox || !stageEl) return;
    if (state.mode !== "disaster" || !state.lastData.length) { clearLabels(); return; }

    var W = stageEl.clientWidth, H = stageEl.clientHeight;
    if (!W || !H) { clearLabels(); return; }
    // 县级视图：名称由灾害位置标记的标签承载（县名 · 灾种 · 等级），不再叠加面状名称
    if (state.level === "county") {
      wrap.style.display = "none";
      textBox.innerHTML = "";
      svg.innerHTML = "";
      return;
    }
    var fs = state.level === "country" ? 10 : (state.level === "province" || state.level === "city" ? 10 : 11);

    var entries = [];
    for (var i = 0; i < state.lastData.length; i++) {
      var d = state.lastData[i], f = state.lastFeatures[i];
      if (!d || !f) continue;
      var box = featurePixelBox(f);
      if (!box) continue;
      var an = centroidAnchor(d.gb, box);
      if (!an.p) continue;
      var txt = labelTextFor(d.name);
      if (!txt) continue;
      var isAlert = d.lv > 0;
      if (state.level === "county") {
        txt = d.name + (d.rec ? " · " + LEVEL_NAME[d.rec.lv] : " · 无告警");
      }
      var w = Math.max(12, measureLabel(txt, fs) + 8);
      var h = fs + 5;
      entries.push({
        text: txt, gb: d.gb, anchor: an.p, box: box, w: w, h: h,
        area: Math.max(1, (box.x1 - box.x0) * (box.y1 - box.y0)),
        lv: d.lv || 0, alert: isAlert
      });
    }
    if (!entries.length) { clearLabels(); return; }
    entries.sort(function (a, b) { return b.area - a.area; });

    var placed = overlayObstacles(W, H);
    var labels = [], lines = [];
    entries.forEach(function (en) {
      var b = en.box, w = en.w, h = en.h;
      var best = null, outside = false;
      if (b.x1 - b.x0 >= w + 4 && b.y1 - b.y0 >= h + 4) {
        var cx = clamp(en.anchor[0], b.x0 + w / 2 + 1, b.x1 - w / 2 - 1);
        var cy = clamp(en.anchor[1], b.y0 + h / 2 + 1, b.y1 - h / 2 - 1);
        var cands = [[cx, cy], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]];
        for (var ci = 0; ci < cands.length; ci++) {
          var rc = rectOf(cands[ci][0], cands[ci][1], w, h);
          if (rc.x0 < b.x0 + 1 || rc.x1 > b.x1 - 1 || rc.y0 < b.y0 + 1 || rc.y1 > b.y1 - 1) continue;
          var hit = false;
          for (var pi = 0; pi < placed.length; pi++) { if (overlaps(rc, placed[pi])) { hit = true; break; } }
          if (!hit) { best = { x: cands[ci][0], y: cands[ci][1], rect: rc }; break; }
        }
      }
      if (!best) {
        outside = true;
        var mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        var rings = [3, 9, 16, 25, 36, 50, 66, 86, 110, 140];
        var angles = [0, -20, 20, -42, 42, -66, 66, -92, 92, -120, 120, -150, 150, 180];
        for (var ri = 0; ri < rings.length && !best; ri++) {
          for (var ai = 0; ai < angles.length; ai++) {
            var rad = angles[ai] * Math.PI / 180;
            var lx = mx + Math.cos(rad) * (rings[ri] + w / 2);
            var ly = my + Math.sin(rad) * (rings[ri] + h / 2);
            if (lx - w / 2 < 2 || lx + w / 2 > W - 2 || ly - h / 2 < 2 || ly + h / 2 > H - 2) continue;
            var lr = rectOf(lx, ly, w, h);
            if (overlaps(lr, b)) continue;
            var bad = false;
            for (var pj = 0; pj < placed.length; pj++) { if (overlaps(lr, placed[pj])) { bad = true; break; } }
            if (!bad) { best = { x: lx, y: ly, rect: lr }; break; }
          }
        }
        if (!best) {
          for (var r2 = 0; r2 < rings.length && !best; r2++) {
            var lx2 = clamp(b.x1 + rings[r2] + w / 2, w / 2 + 2, W - w / 2 - 2);
            var ly2 = clamp(my, h / 2 + 2, H - h / 2 - 2);
            var lr2 = rectOf(lx2, ly2, w, h);
            var bad2 = false;
            for (var pk = 0; pk < placed.length; pk++) { if (overlaps(lr2, placed[pk])) { bad2 = true; break; } }
            if (!bad2) best = { x: lx2, y: ly2, rect: lr2 };
          }
        }
        if (!best) {
          var fx = clamp(b.x1 + 8 + w / 2, w / 2 + 2, W - w / 2 - 2);
          var fy = clamp(my, h / 2 + 2, H - h / 2 - 2);
          best = { x: fx, y: fy, rect: rectOf(fx, fy, w, h) };
        }
      }
      placed.push(best.rect);
      labels.push({
        text: en.text, x: best.x, y: best.y, outside: outside,
        selected: !!en.gb && (en.gb === state.selectedGb || en.gb === state.countyGb),
        lv: en.lv, alert: en.alert
      });
      if (outside) {
        var a = en.anchor, r = best.rect;
        var ex = clamp(a[0], r.x0, r.x1);
        var ey = clamp(a[1], r.y0, r.y1);
        if (ex !== a[0] || ey !== a[1]) lines.push({ x1: a[0], y1: a[1], x2: ex, y2: ey });
      }
    });

    wrap.style.display = "";
    textBox.innerHTML = labels.map(function (l) {
      return '<span class="map-label dm-label' + (l.outside ? " outside" : "") +
        (l.selected ? " selected" : "") + (l.alert ? " lv" + l.lv : "") +
        '" style="left:' + l.x.toFixed(1) + "px;top:" + l.y.toFixed(1) + "px;font-size:" + fs + 'px">' +
        escapeHtml(l.text) + "</span>";
    }).join("");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.innerHTML = lines.map(function (l) {
      return '<path d="M' + l.x1.toFixed(1) + " " + l.y1.toFixed(1) + "L" + l.x2.toFixed(1) + " " + l.y2.toFixed(1) + '"></path>';
    }).join("");
  }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------- 县级视图：灾害位置标记 ----------
  function renderMarkers() {
    var box = document.getElementById("dmMapMarkers");
    if (!box) return;
    box.innerHTML = "";
    if (state.level !== "county" || !state.countyGb) return;
    var t = typeData();
    if (!t) return;
    var rec = countyMap(t.counties)[state.countyGb] || null;
    var p = null;
    // 有格点图且该县告警时，标记放在“县内最高等级格点”的落区中心（灾害位置）
    if (rec) {
      var peak = peakCellPoint(state.countyGb);
      if (peak) p = geoToPixel(peak.lon, peak.lat);
    }
    if (!p) {
      var c = state.centroids && state.centroids[state.countyGb];
      if (c && c.lon != null && c.lat != null) p = geoToPixel(c.lon, c.lat);
    }
    if (!p) {
      // 没有形心记录时用县界包围盒中心兜底
      var feats = viewFeatures();
      var b = feats.length ? featurePixelBox(feats[0]) : null;
      if (b) p = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    }
    if (!p || !isFinite(p[0]) || !isFinite(p[1])) return;
    var lv = rec ? rec.lv : 0;
    var typeLabel = (TYPES.filter(function (x) { return x[0] === state.type; })[0] || ["", "灾害"])[1];
    var nm = state.countyName || "";
    var tag = rec
      ? ((nm ? nm + " · " : "") + typeLabel + " · " + LEVEL_NAME[rec.lv] + "（最高等级格点落区）")
      : ((nm ? nm + " · " : "") + "当前无" + typeLabel + "告警（县界形心）");
    var div = document.createElement("div");
    div.className = "dm-marker" + (rec ? " lv" + lv : " none") + (p[0] > (box.clientWidth || 600) * 0.56 ? " flip" : "");
    div.style.left = p[0].toFixed(1) + "px";
    div.style.top = p[1].toFixed(1) + "px";
    div.innerHTML =
      '<span class="dm-marker-ring"></span>' +
      '<span class="dm-marker-dot">' + esc(TYPE_CHAR[state.type] || "灾") + "</span>" +
      '<span class="dm-marker-tag">' + esc(tag) + "</span>";
    box.appendChild(div);
  }

  // ---------- 面包屑 / 上钻下钻 ----------
  function renderCrumbs() {
    var box = document.getElementById("dmCrumbs");
    if (!box) return;
    var parts = [];
    parts.push({ label: "全国", cur: state.level === "country", fn: backToCountry });
    if (state.provCode) {
      parts.push({
        label: shortProv(state.provName) || state.provCode,
        cur: state.level === "province",
        fn: function () { enterProvince(state.provCode, state.provName); }
      });
    }
    if (state.cityGb && !isDirect(state.provCode) && state.level !== "province") {
      parts.push({
        label: shortProv(state.cityName) || state.cityGb,
        cur: state.level === "city",
        fn: function () { enterCity(state.cityGb, state.cityName); }
      });
    }
    if (state.level === "county" && state.countyGb) {
      parts.push({ label: state.countyName || state.countyGb, cur: true, fn: null });
    }
    box.innerHTML = parts.map(function (p, i) {
      var sep = i ? '<span class="sep">/</span>' : "";
      if (p.cur || !p.fn) return sep + '<span class="current">' + esc(p.label) + "</span>";
      return sep + '<button type="button" class="crumb" data-i="' + i + '">' + esc(p.label) + "</button>";
    }).join("");
    box.onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button.crumb") : null;
      if (!b) return;
      var idx = Number(b.getAttribute("data-i"));
      var it = parts[idx];
      if (it && it.fn) it.fn();
    };
  }

  function enterProvince(code, name) {
    state.level = "province";
    state.provCode = code;
    state.provName = name || provNameOf(code);
    state.cityGb = ""; state.cityName = "";
    state.countyGb = ""; state.countyName = ""; state.selectedGb = "";
    var tasks = [ensureProvGeo(), ensureCentroids()];
    tasks.push(isDirect(code) ? ensureCountyGeo(code) : ensureCityGeo(code));
    withLoading(tasks, function () { renderLeft(); renderDetail(); renderMap(); });
  }

  function enterCity(cityGb, name) {
    state.level = "city";
    state.cityGb = cityGb;
    state.cityName = name || cityNameOf(state.provCode, cityGb);
    state.countyGb = ""; state.countyName = ""; state.selectedGb = "";
    withLoading([ensureProvGeo(), ensureCityGeo(state.provCode), ensureCountyGeo(state.provCode), ensureCentroids()], function () {
      renderLeft(); renderDetail(); renderMap();
    });
  }

  function enterCounty(gb, name, prov) {
    var code = prov || gb.slice(3, 5);
    state.provCode = code;
    state.provName = state.provName && state.provCode === code ? state.provName : "";
    state.level = "county";
    state.countyGb = gb;
    state.countyName = name || "";
    state.selectedGb = gb;
    var tasks = [ensureProvGeo(), ensureCountyGeo(code), ensureCentroids()];
    if (!isDirect(code)) tasks.push(ensureCityGeo(code));
    withLoading(tasks, function () {
      if (!state.provName) state.provName = provNameOf(code);
      if (!isDirect(code)) {
        var cg = cityGbFor(code, gb);
        state.cityGb = cg;
        state.cityName = cityNameOf(code, cg);
      } else {
        state.cityGb = ""; state.cityName = "";
      }
      renderLeft(); renderDetail(); renderMap();
    });
  }

  function backToCountry() {
    state.level = "country";
    state.provCode = ""; state.provName = "";
    state.cityGb = ""; state.cityName = "";
    state.countyGb = ""; state.countyName = "";
    state.selectedGb = "";
    withLoading([ensureProvGeo(), ensureCentroids()], function () { renderLeft(); renderDetail(); renderMap(); });
  }

  function goUp() {
    if (state.level === "county") {
      state.countyGb = ""; state.countyName = ""; state.selectedGb = "";
      if (isDirect(state.provCode)) {
        state.level = "province";
        renderLeft(); renderDetail(); renderMap();
      } else {
        state.level = "city";
        renderLeft(); renderDetail(); renderMap();
      }
    } else if (state.level === "city") {
      state.level = "province";
      state.cityGb = ""; state.cityName = "";
      state.selectedGb = "";
      renderLeft(); renderDetail(); renderMap();
    } else if (state.level === "province") {
      backToCountry();
    }
  }

  // 侧栏列表点击某县 -> 直达县级视图；若当前处于同一市的县级视图，仅切换选中
  function selectCounty(gb) {
    var t = typeData();
    if (!t) return;
    var rec = countyMap(t.counties)[gb];
    if (!rec) return;
    if (state.level === "county" && state.countyGb === gb) {
      state.selectedGb = gb;
      renderDetail(); renderList(); renderMarkers();
      return;
    }
    // 若已在同省同市（或直辖市/当前省）则保留当前边界直接切换，避免重复拉取
    if (state.provCode === rec.prov && (state.level === "city" || state.level === "county" || (state.level === "province" && isDirect(state.provCode)))) {
      var directCur = isDirect(state.provCode);
      if (directCur || (state.level !== "province" && cityGbFor(rec.prov, rec.gb) === state.cityGb)) {
        state.level = "county";
        state.countyGb = gb; state.countyName = rec.name; state.selectedGb = gb;
        renderDetail(); renderList(); renderMap();
        return;
      }
    }
    enterCounty(rec.gb, rec.name, rec.prov);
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
    ],
    freeze: [
      ["fdays", "近 10 天日最低气温 ≤ 0 ℃ 天数", 1],
      ["tmin", "近 10 天最低气温（℃）", 1]
    ]
  };

  function scopeCounties(t) {
    var list = t.counties || [];
    if (state.level === "country") return list;
    if (state.level === "province") return list.filter(function (c) { return c.prov === state.provCode; });
    if (state.level === "city") {
      return list.filter(function (c) {
        return c.prov === state.provCode && cityGbFor(state.provCode, c.gb) === state.cityGb;
      });
    }
    return list.filter(function (c) { return c.gb === state.countyGb; });
  }

  function scopeGbMatch(gb) {
    gb = String(gb || "");
    if (state.level === "country") return true;
    if (state.level === "province") return gb.slice(3, 5) === state.provCode;
    if (state.level === "city") return gb.slice(3, 5) === state.provCode && gb.slice(3, 7) === String(state.cityGb || "").slice(3, 7);
    if (state.level === "county") return gb === (state.countyGb || state.selectedGb);
    return false;
  }
  function currentCountyGb(rec) {
    if (rec && rec.gb) return rec.gb;
    if (state.level === "county") return state.countyGb || state.selectedGb || "";
    return "";
  }
  function areaFmt(v) {
    if (v == null || !isFinite(v)) return "—";
    var x = Number(v);
    return x >= 100 ? x.toFixed(1) : (x >= 10 ? x.toFixed(2) : x.toFixed(3));
  }

  // 干旱风险：土壤墒情（0–7 cm 表层，ERA5-Land 0.1°）；按需加载 soil_moisture.json
  function soilSection(rec) {
    if (state.type !== "drought") return "";
    var d = state.soil;
    var title = '<div class="dm-sec-title">土壤墒情（0–7 cm 表层，ERA5-Land）</div>';
    if (!d) {
      ensureSoilData(function () { if (state.type === "drought") renderDetail(); });
      return title + '<p class="dm-note">' + (state.soilErr ? "土壤墒情数据加载失败：" + esc(state.soilErr) : "土壤墒情数据加载中…") + "</p>";
    }
    var cmap = d.counties || {};
    var gb = currentCountyGb(rec);
    if (gb) {
      var a = cmap[gb];
      if (!a) return title + '<p class="dm-note">该县无 ERA5-Land 土壤墒情数据。</p>';
      var sm = +a[0], mean = +a[1], z = +a[2], diff = sm - mean;
      var judge = z <= -1 ? "较前 10 年同期明显偏干" : (z < -0.5 ? "较前 10 年同期偏干" : (z >= 1 ? "较前 10 年同期明显偏湿" : (z > 0.5 ? "较前 10 年同期偏湿" : "接近前 10 年同期")));
      return title +
        '<table class="dm-kv">' +
          "<tr><td>当前 0–7 cm 土壤湿度</td><td>" + fmt(sm, 3) + " m³/m³</td></tr>" +
          "<tr><td>前 10 年同期均值</td><td>" + fmt(mean, 3) + " m³/m³</td></tr>" +
          "<tr><td>距平（当前 − 10 年均值）</td><td>" + (diff >= 0 ? "+" : "") + fmt(diff, 3) + " m³/m³</td></tr>" +
          "<tr><td>土壤湿度 z 分数（zSM）</td><td>" + (z >= 0 ? "+" : "") + fmt(z, 2) + "（" + judge + "）</td></tr>" +
        "</table>" +
        '<p class="dm-note">数据截至 ' + esc(d.cutoff || "—") + "。</p>";
    }
    var sum = 0, sumM = 0, sumZ = 0, n = 0, dry1 = 0, dry2 = 0;
    Object.keys(cmap).forEach(function (g) {
      if (!scopeGbMatch(g)) return;
      var v = cmap[g];
      if (!v || v[0] == null || v[1] == null) return;
      sum += +v[0]; sumM += +v[1]; sumZ += +v[2]; n++;
      if (+v[2] <= -1) dry1++;
      if (+v[2] <= -2) dry2++;
    });
    if (!n) return title + '<p class="dm-note">当前范围内无土壤墒情数据。</p>';
    var avg = sum / n, avgM = sumM / n, avgZ = sumZ / n;
    return title +
      '<table class="dm-kv">' +
        "<tr><td>县域平均 0–7 cm 土壤湿度</td><td>" + fmt(avg, 3) + " m³/m³</td></tr>" +
        "<tr><td>前 10 年同期均值</td><td>" + fmt(avgM, 3) + " m³/m³</td></tr>" +
        "<tr><td>区域平均 zSM</td><td>" + (avgZ >= 0 ? "+" : "") + fmt(avgZ, 2) + "</td></tr>" +
        "<tr><td>偏干县（zSM ≤ -1 / ≤ -2）</td><td>" + dry1 + " 个（" + pct(n ? dry1 / n : 0) + "） / " + dry2 + " 个</td></tr>" +
      "</table>" +
      '<p class="dm-note">当前范围 ' + n + " 个有资料县平均 · 数据截至 " + esc(d.cutoff || "—") + "。</p>";
  }

  // 渍涝风险：耕地疑似水体/积水面积（MOD09GQ 250 m 耕地内疑似水体）；按需加载 water_area.json
  function waterSection(rec) {
    if (state.type !== "flood") return "";
    var d = state.water;
    var title = '<div class="dm-sec-title">耕地疑似水体面积（渍涝风险 · MODIS 250 m）</div>';
    if (!d) {
      ensureWaterData(function () { if (state.type === "flood") renderDetail(); });
      return title + '<p class="dm-note">' + (state.waterErr ? "耕地疑似水体数据加载失败：" + esc(state.waterErr) : "耕地疑似水体数据加载中…") + "</p>";
    }
    var gen = d.generated_at || "";
    var genMs = gen ? new Date(gen).getTime() : NaN;
    var genTxt = !isNaN(genMs) ? new Date(genMs).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : (gen || "—");
    // 数据时效按观测窗口末日判断；本次重算时间不能掩盖 MODIS 源数据滞后。
    var obs = d.window_end || "";
    if (!obs && d.period) { var parts = String(d.period).split(/[~至]/); obs = String(parts[parts.length - 1] || "").trim(); }
    var obsMs = obs ? new Date(obs + "T23:59:59+08:00").getTime() : NaN;
    var ageDays = isNaN(obsMs) ? null : Math.max(0, Math.floor((Date.now() - obsMs) / 86400000));
    var stale = ageDays != null && ageDays > 7;
    var warn = stale ? '<p class="dm-note" style="color:#a51d16;"><b>历史参考：</b>观测窗口截至 ' + esc(obs) + "（距今 " + ageDays + " 天），已超过 7 天常规时效；系统会每日自动尝试刷新，当前仅作历史参考，不代表当日实况。</p>" : "";
    var gb = currentCountyGb(rec);
    var a = null, scopeText = "";
    if (gb) {
      a = (d.counties || {})[gb] || null;
      scopeText = "县级";
      if (!a) return title + warn + '<p class="dm-note">该县暂无耕地疑似水体面积统计。</p>';
    } else if (state.level === "country" && d.national) {
      a = [d.national.a1, d.national.a2, d.national.a3]; scopeText = "全国";
    } else if (state.level === "province" && d.provinces && d.provinces[state.provCode]) {
      var pv = d.provinces[state.provCode]; a = [pv.a1, pv.a2, pv.a3]; scopeText = shortProv(state.provName);
    } else {
      var s1 = 0, s2 = 0, s3 = 0, cnt = 0;
      Object.keys(d.counties || {}).forEach(function (g) {
        if (!scopeGbMatch(g)) return;
        var v = d.counties[g]; if (!v) return;
        s1 += +v[0]; s2 += +v[1]; s3 += +v[2]; cnt++;
      });
      if (cnt) { a = [s1, s2, s3]; scopeText = state.level === "city" ? shortProv(state.cityName) : shortProv(state.provName); }
    }
    if (!a) return title + warn + '<p class="dm-note">当前范围暂无耕地疑似水体面积统计。</p>';
    var a1 = +a[0], a2 = +a[1], a3 = +a[2];
    return title + warn +
      '<table class="dm-kv">' +
        "<tr><td>疑似水体/积水面积 a1（WI ≥ 0.05，关注级）</td><td>" + areaFmt(a1) + " km²</td></tr>" +
        "<tr><td>其中预警级 a2（WI ≥ 0.20）</td><td>" + areaFmt(a2) + " km²</td></tr>" +
        "<tr><td>其中严重级 a3（WI ≥ 0.40）</td><td>" + areaFmt(a3) + " km²</td></tr>" +
      "</table>" +
      '<p class="dm-note">' + esc(scopeText) + " · 统计时段 " + esc(d.period || "—") + " · 观测截至 " + esc(obs || "—") + " · 数据生成 " + esc(genTxt) + " · 三级累计口径（a1 ≥ a2 ≥ a3）。</p>" +
      '<p class="dm-note">口径：耕地内剔除 JRC 永久水体后的疑似水体/积水面积，不等同全口径地表水域面积或国标洪涝成灾面积；250 m MODIS 对细小坑塘/窄沟渠会漏计。</p>';
  }

  function gridSection(gb) {
    var gs = gridStatOf(gb);
    if (!gs || !gs.tot) return "";
    var tot = gs.tot, n0 = Math.max(0, tot - gs.n1 - gs.n2 - gs.n3);
    var rows = [
      ["严重（3 级）", gs.n3, 3], ["预警（2 级）", gs.n2, 2], ["关注（1 级）", gs.n1, 1], ["无告警（0 级）", n0, 0]
    ].map(function (r) {
      var p = tot ? r[1] / tot : 0;
      return '<tr><td><span class="dm-dot lv' + r[2] + '"></span>' + r[0] + "</td><td>" + r[1] + " 个</td><td>" + pct(p) + "</td></tr>";
    }).join("");
    function seg(n, lv) { return n ? '<i class="lv' + lv + '" style="width:' + (n / tot * 100).toFixed(2) + '%"></i>' : ""; }
    var bar = '<div class="dm-gridbar">' + seg(gs.n3, 3) + seg(gs.n2, 2) + seg(gs.n1, 1) + seg(n0, 0) + "</div>";
    var topLv = gs.n3 > 0 ? 3 : (gs.n2 > 0 ? 2 : (gs.n1 > 0 ? 1 : 0));
    var nAlert = gs.n1 + gs.n2 + gs.n3;
    var scopeTxt = nAlert ? (nAlert / tot >= 0.5 ? "县域面状告警" : "局地格点告警") : "无告警";
    return '<div class="dm-sec-title">县内格点等级分布（0.1° · 共 ' + tot + " 个）</div>" + bar +
      '<table class="dm-kv dm-grid-kv">' + rows + "</table>" +
      '<p class="dm-note">告警格点 ' + nAlert + " / " + tot + "（" + pct(tot ? nAlert / tot : 0) + "）· " + scopeTxt + "</p>";
  }

  function isNoGridCounty(gb) {
    var arr = (state.data && state.data.no_grid_counties) || [];
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].gb === gb) return true;
    }
    return false;
  }

  // ---------- 当前作物期影响研判（基于县级物候历 + 当前灾种告警等级） ----------
  var PH_XUN = ["上旬", "中旬", "下旬"];
  var IMPACT_LEVEL = {
    3: { cls: "imp3", label: "高影响" },
    2: { cls: "imp2", label: "中高影响" },
    1: { cls: "imp1", label: "中等影响" },
    0: { cls: "imp0", label: "偏低影响" }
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
  var IMPACT_TEXT = {
    freeze: {
      high: "当前处于{stage}，抗寒能力较弱；{metrics}，存在受冻风险，可能造成叶片/幼苗受冻、分蘖减少或返青受阻。",
      mid: "当前处于{stage}，仍有一定抗寒能力；{metrics}，持续低温可能造成轻度冻害或长势受抑，需关注越冬安全。",
      low: "当前处于{stage}，非冻害敏感期，直接冻害影响有限。",
      inactive: "当前旬无在田生长期作物记录，冻害对当季作物直接影响有限；如存在越冬作物或设施农业仍需关注低温。"
    },
    drought: {
      high: "当前处于{stage}，正值需水关键期；{metrics}，可能抑制生长、影响结实或灌浆，导致穗粒数/千粒重下降。",
      mid: "当前处于{stage}，有一定需水需求；{metrics}，持续缺墒可能使长势偏弱、生育进程推迟。",
      low: "当前处于{stage}，非主要需水敏感期，直接减产影响相对有限，但仍需关注旱情延续。",
      inactive: "当前旬无在田生长期作物记录，干旱对当季作物直接影响有限。"
    },
    heat: {
      high: "当前处于{stage}，正值温度敏感期；{metrics}，可能造成花粉败育、结实率下降或灌浆期缩短。",
      mid: "当前处于{stage}，高温敏感度一般；{metrics}，持续高温可能使长势受抑、发育进程加快。",
      low: "当前处于{stage}，非高温敏感期，直接热害影响有限。",
      inactive: "当前旬无在田生长期作物记录，高温热害对当季作物直接影响有限。"
    },
    flood: {
      high: "当前处于{stage}，耐涝能力较弱；{metrics}，可能造成土壤过湿、根系缺氧、烂根或倒伏。",
      mid: "当前处于{stage}，耐涝能力一般；{metrics}，局地积水可能造成短时渍害和长势偏弱。",
      low: "当前处于{stage}，非渍涝敏感期，直接渍涝影响有限。",
      inactive: "当前旬无在田生长期作物记录，渍涝对当季作物直接影响有限。"
    }
  };
  var MAIN_CROP_RANK = {
    "冬小麦": 1, "春小麦": 2, "中稻和一季晚稻": 3, "晚稻": 4, "双季晚稻": 4,
    "玉米": 5, "春玉米": 5, "夏玉米": 5, "大豆": 6, "油菜": 7, "甘蔗": 8, "棉花": 9
  };

  function currentXunInfo() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    var x = day <= 10 ? 0 : (day <= 20 ? 1 : 2);
    return { month: m, xun: x, idx: (m - 1) * 3 + x, label: m + "月" + PH_XUN[x] };
  }

  function stageSensitivity(type, stage) {
    var rule = STAGE_SENS[type] || STAGE_SENS.drought;
    var s = String(stage || "");
    if (!s || rule.low.indexOf(s) >= 0) return { score: 0, word: "非敏感期" };
    if (rule.high.indexOf(s) >= 0) return { score: 2, word: "高敏感" };
    return { score: 1, word: "中等敏感" };
  }

  function impactRating(lv, sens) {
    var s = sens && sens.score ? Number(lv || 0) + sens.score : 0;
    var level = s >= 5 ? 3 : (s === 4 ? 2 : (s === 3 ? 1 : 0));
    return IMPACT_LEVEL[level];
  }

  function ensurePhenology(cb) {
    if (state.phenology) { if (cb) cb(); return; }
    if (state.phenologyPromise) {
      state.phenologyPromise.then(function () { if (cb) cb(); });
      return;
    }
    state.phenologyErr = "";
    state.phenologyPromise = fetch("data/phenology-county.json").then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      if (!d || !d.county || !d.meta || !d.meta.stages) throw new Error("物候文件格式异常");
      state.phenology = d;
      state.phenologyPromise = null;
      if (cb) cb();
    }).catch(function (e) {
      state.phenologyPromise = null;
      state.phenologyErr = String((e && e.message) || e);
      if (cb) cb();
    });
  }

  function activeCropRows(ph, code, idx, type, lv) {
    var rec = ph && ph.county && ph.county[String(code || "").replace(/^156/, "")];
    if (!rec || !rec.c) return [];
    var stages = (ph.meta && ph.meta.stages) || [];
    var out = [];
    Object.keys(rec.c).forEach(function (name) {
      var obj = rec.c[name];
      var v = obj && obj.v;
      if (!v || idx >= v.length) return;
      var sid = v[idx];
      var st = (sid != null && stages[sid]) ? String(stages[sid]) : "";
      if (!st || st === "非生长期" || st === "休眠期") return;
      var sens = stageSensitivity(type, st);
      var rating = impactRating(lv, sens);
      out.push({
        name: name, stage: st, sens: sens, rating: rating,
        rank: MAIN_CROP_RANK[name] || 99,
        score: sens.score ? Number(lv || 0) + sens.score : 0,
        lv: lv
      });
    });
    out.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return String(a.name).localeCompare(String(b.name), "zh-CN");
    });
    return out;
  }

  function metricBrief(type, rec) {
    var m = (rec && rec.m) || {};
    var parts = [];
    if (type === "drought") {
      if (m.p30 != null) parts.push("近30天降水 " + fmt(m.p30, 1) + " mm（前10年同期 " + fmt(m.p30_mean, 1) + " mm）");
      if (m.sm != null) parts.push("0–7cm土壤湿度 " + fmt(m.sm, 3) + " m³/m³（z=" + fmt(m.zsm, 2) + "）");
    } else if (type === "heat") {
      if (m.tdays != null) parts.push("近10天≥35℃ " + fmt(m.tdays, 1) + " 天");
      if (m.tmax != null) parts.push("最高气温 " + fmt(m.tmax, 1) + "℃");
    } else if (type === "flood") {
      if (m.p24 != null) parts.push("近24h降水 " + fmt(m.p24, 1) + " mm");
      if (m.p72 != null) parts.push("近72h降水 " + fmt(m.p72, 1) + " mm（z=" + fmt(m.z72, 2) + "）");
    } else if (type === "freeze") {
      if (m.fdays != null) parts.push("近10天≤0℃ " + fmt(m.fdays, 1) + " 天");
      if (m.tmin != null) parts.push("最低气温 " + fmt(m.tmin, 1) + "℃");
    }
    return parts.join("；");
  }

  function impactHeading(type) {
    var t = typeData();
    return (t && t.title) || (type + "风险");
  }

  function impactCountySection(rec) {
    if (!rec) return "";
    var title = '<div class="dm-sec-title">当前作物期影响研判</div>';
    if (state.phenologyErr) return title + '<p class="dm-note">县级物候历加载失败，暂无法生成影响研判：' + esc(state.phenologyErr) + "</p>";
    if (!state.phenology) {
      ensurePhenology(function () { if (state.mode === "disaster") renderDetail(); });
      return title + '<p class="dm-note">县级物候历加载中，稍后显示当前作物期影响研判…</p>';
    }
    var x = currentXunInfo();
    var code = countyCode(rec.gb);
    var rows = activeCropRows(state.phenology, code, x.idx, state.type, rec.lv);
    var head = '<p class="dm-note">评估时点：<b>' + esc(x.label) + '</b>（县级物候历）；当前灾种：<b>' + esc(impactHeading(state.type)) +
      '</b>（' + (LEVEL_NAME[rec.lv] || "—") + (rec.scope_label ? "，" + esc(rec.scope_label) : "") + '）。</p>';
    if (!rows.length) {
      return title + head + '<p class="dm-note">该县当前无在田生长期作物记录，' + esc(impactHeading(state.type)) + "对当季作物的直接影响有限。</p>";
    }
    var cards = rows.slice(0, 6).map(function (r) {
      var textKey = r.rating.cls === "imp3" ? "high" : (r.rating.cls === "imp2" ? "mid" : (r.rating.cls === "imp1" ? "mid" : "low"));
      var txt = (IMPACT_TEXT[state.type] || IMPACT_TEXT.drought)[textKey]
        .replace("{stage}", r.stage).replace("{metrics}", metricBrief(state.type, rec));
      return '<div class="dm-imp-item"><div class="dm-imp-head"><b>' + esc(r.name) + '</b><span class="dm-imp-badge ' + r.rating.cls + '">' + r.rating.label + '</span></div>' +
        '<div class="dm-imp-sub">当前物候期：' + esc(r.stage) + ' · 敏感度：' + esc(r.sens.word) + '</div>' +
        '<div class="dm-imp-txt">' + esc(txt) + '</div></div>';
    }).join("");
    var more = rows.length > 6 ? '<p class="dm-note">另有 ' + (rows.length - 6) + " 个在田作物未展开，按影响程度与主栽作物优先展示前 6 项。</p>" : "";
    return title + head + cards + more;
  }

  function impactOverviewSection(scoped) {
    if (!scoped || !scoped.length) return "";
    var title = '<div class="dm-sec-title">风险县当前作物期影响研判</div>';
    if (state.phenologyErr) return title + '<p class="dm-note">县级物候历加载失败，暂无法生成影响研判：' + esc(state.phenologyErr) + "</p>";
    if (!state.phenology) {
      ensurePhenology(function () { if (state.mode === "disaster") renderDetail(); });
      return title + '<p class="dm-note">县级物候历加载中，稍后显示风险县对当前作物期作物的影响研判…</p>';
    }
    var x = currentXunInfo();
    var byCrop = {};
    var riskWithCrop = 0;
    scoped.forEach(function (c) {
      var rows = activeCropRows(state.phenology, countyCode(c.gb), x.idx, state.type, c.lv);
      if (rows.length) riskWithCrop++;
      rows.forEach(function (r) {
        var o = byCrop[r.name] || (byCrop[r.name] = { name: r.name, stages: {}, counties: 0, high: 0, midhigh: 0, lv3: 0, lv2: 0, lv1: 0 });
        o.stages[r.stage] = 1;
        o.counties++;
        if (r.rating.cls === "imp3") o.high++;
        if (r.rating.cls === "imp3" || r.rating.cls === "imp2") o.midhigh++;
        if (c.lv === 3) o.lv3++; else if (c.lv === 2) o.lv2++; else if (c.lv === 1) o.lv1++;
      });
    });
    var list = Object.keys(byCrop).map(function (k) { return byCrop[k]; }).sort(function (a, b) {
      if (b.high !== a.high) return b.high - a.high;
      if (b.midhigh !== a.midhigh) return b.midhigh - a.midhigh;
      if (b.counties !== a.counties) return b.counties - a.counties;
      return String(a.name).localeCompare(String(b.name), "zh-CN");
    });
    var head = '<p class="dm-note">评估时点：<b>' + esc(x.label) + '</b>；当前范围 ' + scoped.length +
      " 个风险县中，" + riskWithCrop + " 个县有在田生长期作物。</p>";
    if (!list.length) {
      return title + head + '<p class="dm-note">当前范围风险县在物候历中均无在田生长期作物记录，' + esc(impactHeading(state.type)) + "对当季作物的直接影响有限。</p>";
    }
    var rowsHtml = list.slice(0, 8).map(function (o) {
      var st = Object.keys(o.stages).join("、");
      return "<tr><td>" + esc(o.name) + "</td><td>" + esc(st) + "</td><td>" + o.counties + "</td><td>" + o.high + " / " + o.midhigh + "</td></tr>";
    }).join("");
    var more = list.length > 8 ? '<p class="dm-note">其余 ' + (list.length - 8) + " 个作物未展开，按高影响县数优先展示前 8 项。</p>" : "";
    return title + head +
      '<table class="dm-kv dm-impact-kv"><tr><td><b>作物</b></td><td><b>当前物候期</b></td><td><b>风险县</b></td><td><b>高/中高影响</b></td></tr>' + rowsHtml + "</table>" + more;
  }

  function methodHint() {
    return '<p class="dm-method-hint"><button type="button" class="nq-method-link" data-method-open="disaster">查看口径与方法说明</button></p>';
  }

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
        '<div class="dm-dt-sub">' + esc(t.title) + (rec.scope_label ? " · " + esc(rec.scope_label) : "") + " · 县级代码 " + esc(countyCode(rec.gb)) + "</div>" +
        waterSection(rec) +
        '<div class="dm-sec-title">县级面状均值指标（0.1° 格点聚合）</div>' +
        '<table class="dm-kv">' + rows + "</table>" +
        soilSection(rec) +
        gridSection(rec.gb) +
        impactCountySection(rec) +
        pixelNote() +
        methodHint();
      return;
    }

    // 未选中具体告警县：显示当前视图范围的告警概况
    var scoped = scopeCounties(t);
    var c3 = 0, c2 = 0, c1 = 0;
    scoped.forEach(function (c) { if (c.lv === 3) c3++; else if (c.lv === 2) c2++; else if (c.lv === 1) c1++; });
    var scopeName = state.level === "country" ? "全国"
      : (state.level === "province" ? shortProv(state.provName)
        : (state.level === "city" ? shortProv(state.cityName) : (state.countyName || "")));
    var sub = state.level === "country" ? "全国县级告警" : scopeName + " · 告警县按县级汇总";
    var top = scoped.slice().sort(function (a, b) { return b.lv - a.lv; }).slice(0, 3).map(function (c) {
      return esc(c.name) + "（" + LEVEL_NAME[c.lv] + "）";
    }).join("、");
    var overview;
    if (state.level === "county") {
      if (isNoGridCounty(state.countyGb)) {
        overview = "面积过小，无 0.1° 格点覆盖，无法评估。该县不纳入" + esc(t.title) + "告警判定，也不能写成“无告警”。";
      } else {
        overview = "该县有 0.1° 格点覆盖，但当前未达到" + esc(t.title) + "告警阈值（关注 / 预警 / 严重均未命中），地图标记点为县界形心。";
      }
    } else if (!scoped.length) {
      overview = "本范围（" + esc(scopeName) + "）当前无" + esc(t.label) + "告警县。";
    } else {
      overview = "本范围告警县 " + scoped.length + " 个：严重 " + c3 + " 县 · 预警 " + c2 + " 县 · 关注 " + c1 + " 县。" +
        (top ? "<br>最严重：" + top : "");
    }
    el.innerHTML =
      '<div class="dm-dt-name">' + esc(scopeName) + " · " + esc(t.title) + "</div>" +
      '<div class="dm-dt-sub">' + esc(sub) + " · 数据截至 " + esc(t.cutoff || "—") + "</div>" +
      '<div class="dm-sec-title">告警概况</div>' +
      '<p class="dm-note">' + overview + "</p>" +
      waterSection(null) +
      impactOverviewSection(scoped) +
      soilSection(null) +
      (state.level === "county" ? gridSection(state.countyGb) : "") +
      pixelNote() +
      methodHint();
  }

  function pixelNote() {
    var pm = pixelMeta();
    if (!pm || state.layer !== "pixel") return "";
    return '<p class="dm-note">当前为 MODIS 250 m 遥感像元代理层，仅展示空间分布，不改变县级告警等级。</p>';
  }

  function renderLegend() {
    var el = document.getElementById("dmLegend");
    var pm = pixelMeta();
    if (pm && state.layer === "pixel") {
      el.innerHTML =
        "<span><i style=\"background:" + LEVEL_COLOR[3] + "\"></i>严重</span>" +
        "<span><i style=\"background:" + LEVEL_COLOR[2] + "\"></i>预警</span>" +
        "<span><i style=\"background:" + LEVEL_COLOR[1] + "\"></i>关注</span>" +
        "<span class=\"dm-legend-note\">" + esc(pm.short) + " · " + esc(scaleLabel(pm.scale_m)) + "（遥感代理）</span>";
      return;
    }
    el.innerHTML =
      "<span><i style=\"background:" + LEVEL_COLOR[3] + "\"></i>严重</span>" +
      "<span><i style=\"background:" + LEVEL_COLOR[2] + "\"></i>预警</span>" +
      "<span><i style=\"background:" + LEVEL_COLOR[1] + "\"></i>关注</span>" +
      "<span><i style=\"background:" + LEVEL_COLOR[0] + "\"></i>无告警</span>" +
      (state.data && state.data.basis === "grid_max" ? '<span class="dm-legend-note">格点 0.1° · 约 11 km</span>' : "") +
      (pm ? '<span class="dm-legend-note">可切换遥感像元层</span>' : "");
  }

  function renderAll() {
    if (!state.data) return;
    ensureCountyGrid(state.type);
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
    if (back) back.addEventListener("click", goUp);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

