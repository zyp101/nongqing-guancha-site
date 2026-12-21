/* 分作物像元级长势空间分布（主展示口径）· 全国→省→市→县逐级下钻
   底图：天地图 省/市/县 行政边界（GeoJSON，位于 geo/）
   长势：pixel_growth/crops/<作物>/<省>.png（250 m 像元长势指数 P，作物稳定种植区先验，逐县均值±2σ 缩尾）
         + pixel_growth/admin_index.json（省级索引）
         + pixel_growth/admin/<省>.json（市级、县级统计）
   统计口径：P = 所选严格时段（上/中/下旬或上/下半月，不外扩）NDVI 最大值 / 上年同期 NDVI 最大值 − 1；
             县 = 县界内有值像元 P 算术平均（像元均值）；
             市 / 省 = 下辖有值县级单元算术平均，不按像元数或面积加权。
   等级：三级分级，P > +0.1 好、P < -0.1 差、其余持平；好/差仅表示长势相对变化，不直接等同增产/减产。
   层级关联依据 gb 行政区代码：gb = "156" + 6 位行政区划代码
   点击区域：下钻并在右侧联动该区域的分作物长势与气象分析（派发 regionselect / cropchange 事件） */
(function () {
  "use strict";

  // ---------- 通用地图安全区适配（全国/省/市/县通用） ----------
  // 目标：地图主体自动避开窗口边缘、图例、南海诸岛附图、导航/时间选择器等浮层，
  // 行政边界不被裁切或压盖；无冲突时保持原尺寸与原居中位置不变。
  window.NQMapFit = (function () {
    function ringsOf(features) {
      var rings = [];
      function pushPoly(coords) {
        if (!coords) return;
        for (var i = 0; i < coords.length; i++) if (coords[i] && coords[i].length) rings.push(coords[i]);
      }
      for (var i = 0; i < (features || []).length; i++) {
        var g = features[i] && features[i].geometry;
        if (!g || !g.coordinates) continue;
        if (g.type === "Polygon") pushPoly(g.coordinates);
        else if (g.type === "MultiPolygon") {
          for (var j = 0; j < g.coordinates.length; j++) pushPoly(g.coordinates[j]);
        }
      }
      return rings;
    }

    // 计算浮层相对 baseEl 的矩形（已按 gap 外扩）
    function overlays(baseEl, selectors, scope, gap) {
      var out = [];
      if (!baseEl) return out;
      var br = baseEl.getBoundingClientRect();
      var seen = [];
      (selectors || []).forEach(function (sel) {
        var list = [];
        if (typeof sel === "string") list = Array.prototype.slice.call((scope || document).querySelectorAll(sel));
        else if (sel) list = [sel];
        list.forEach(function (el) {
          if (!el || seen.indexOf(el) >= 0) return;
          seen.push(el);
          var cs = window.getComputedStyle ? getComputedStyle(el) : null;
          if (cs && (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0)) return;
          var r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return;
          var g = gap == null ? 4 : gap;
          out.push({
            x0: r.left - br.left - g, y0: r.top - br.top - g,
            x1: r.right - br.left + g, y1: r.bottom - br.top + g
          });
        });
      });
      return out;
    }

    function fits(aspect, factor, x0, y0, x1, y1) {
      var mw = Math.max(1, x1 - x0), mh = Math.max(1, y1 - y0);
      var s = (aspect >= 1 ? Math.min(mw, mh * aspect) : Math.min(mh, mw / aspect)) * (factor || 1);
      var w = aspect >= 1 ? s : s * aspect;
      var h = aspect >= 1 ? s / aspect : s;
      var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      return { size: s, cx: cx, cy: cy, w: w, h: h, x: cx - w / 2, y: cy - h / 2 };
    }

    function hitsOverlay(rings, bbox, lay, rects) {
      if (!rings.length || !rects.length) return false;
      var lon0 = bbox[0][0], lat0 = bbox[0][1], lon1 = bbox[1][0], lat1 = bbox[1][1];
      var dLon = Math.max(1e-9, lon1 - lon0), dLat = Math.max(1e-9, lat1 - lat0);
      var sx = lay.w / dLon, sy = lay.h / dLat;
      var x0 = lay.x, y1 = lay.y;
      function insideRect(px, py, r) {
        return px > r.x0 && px < r.x1 && py > r.y0 && py < r.y1;
      }
      function insideBBox(lon, lat) {
        return lon >= lon0 - 1e-6 && lon <= lon1 + 1e-6 && lat >= lat0 - 1e-6 && lat <= lat1 + 1e-6;
      }
      for (var ri = 0; ri < rings.length; ri++) {
        var ring = rings[ri];
        if (!ring || !ring.length) continue;
        var ppx = 0, ppy = 0, hasPrev = false, prevIn = false;
        for (var k = 0; k < ring.length; k++) {
          var pt = ring[k];
          if (!pt || pt.length < 2) { hasPrev = false; prevIn = false; continue; }
          // 全国图使用固定 boundingCoords：框外（如南海诸岛）由右下附图展示，不参与主图避让
          if (!insideBBox(pt[0], pt[1])) { hasPrev = false; prevIn = false; continue; }
          var px = x0 + (pt[0] - lon0) * sx;
          var py = y1 + (lat1 - pt[1]) * sy;
          for (var r = 0; r < rects.length; r++) {
            if (insideRect(px, py, rects[r])) return true;
          }
          if (hasPrev && prevIn) {
            var dx = px - ppx, dy = py - ppy;
            var segLen = Math.sqrt(dx * dx + dy * dy);
            if (segLen > 3) {
              var segX0 = Math.min(px, ppx), segX1 = Math.max(px, ppx);
              var segY0 = Math.min(py, ppy), segY1 = Math.max(py, ppy);
              for (var r2 = 0; r2 < rects.length; r2++) {
                var rc = rects[r2];
                if (segX1 < rc.x0 || segX0 > rc.x1 || segY1 < rc.y0 || segY0 > rc.y1) continue;
                var steps = Math.ceil(segLen / 3);
                for (var s = 1; s < steps; s++) {
                  var tt = s / steps;
                  if (insideRect(ppx + dx * tt, ppy + dy * tt, rc)) return true;
                }
              }
            }
          }
          ppx = px; ppy = py; hasPrev = true; prevIn = true;
        }
      }
      return false;
    }

    function layout(opt) {
      opt = opt || {};
      var W = opt.W || 600, H = opt.H || 400;
      var aspect = opt.aspect;
      if (!isFinite(aspect) || aspect <= 0) aspect = 1.5;
      var pad = opt.pad == null ? 4 : opt.pad;
      var factor = opt.factor == null ? 1 : opt.factor;
      var rings = opt.rings || ringsOf(opt.features);
      var bbox = opt.bbox || [[73, 15], [135.5, 54]];
      var rects = opt.overlays || [];
      var inner = { x0: pad, y0: pad, x1: W - pad, y1: H - pad };
      var base = fits(aspect, factor, inner.x0, inner.y0, inner.x1, inner.y1);
      if (!hitsOverlay(rings, bbox, base, rects)) return withCenter(base, W, H);

      // 构建候选安全矩形：上方 / 左侧 / 避开顶部浮层等组合，按面积从大到小尝试
      var bottomY = inner.y1, topY = inner.y0, rightX = inner.x1, leftX = inner.x0;
      rects.forEach(function (r) {
        var cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
        if (cy > H * 0.5 && r.y0 > pad) bottomY = Math.min(bottomY, r.y0);
        if (cy < H * 0.5 && r.y1 < H - pad) topY = Math.max(topY, r.y1);
        if (cx > W * 0.5 && r.x0 > pad) rightX = Math.min(rightX, r.x0);
        if (cx < W * 0.5 && r.x1 < W - pad) leftX = Math.max(leftX, r.x1);
      });
      var xRanges = [[inner.x0, inner.x1], [inner.x0, rightX], [leftX, inner.x1]];
      var yRanges = [[inner.y0, inner.y1], [inner.y0, bottomY], [topY, inner.y1], [topY, bottomY]];
      var cands = [];
      xRanges.forEach(function (xr, xi) {
        yRanges.forEach(function (yr, yi) {
          if (xr[1] - xr[0] < 80 || yr[1] - yr[0] < 80) return;
          var l = fits(aspect, factor, xr[0], yr[0], xr[1], yr[1]);
          l._order = xi * 10 + yi;
          cands.push(l);
        });
      });
      cands.sort(function (a, b) { return (b.size - a.size) || (a._order - b._order); });
      for (var i = 0; i < cands.length; i++) {
        if (!hitsOverlay(rings, bbox, cands[i], rects)) return withCenter(cands[i], W, H);
      }
      // 兜底：完全避开底部、顶部、右侧浮层的安全矩形
      var safe = fits(aspect, factor, Math.max(inner.x0, leftX), Math.min(inner.y1, Math.max(topY, inner.y0)), rightX, bottomY);
      return withCenter(safe, W, H);
    }

    function withCenter(l, W, H) {
      return {
        size: l.size,
        center: [(l.cx / W * 100).toFixed(4) + "%", (l.cy / H * 100).toFixed(4) + "%"],
        cx: l.cx, cy: l.cy, x: l.x, y: l.y, w: l.w, h: l.h
      };
    }

    return { layout: layout, ringsOf: ringsOf, overlays: overlays };
  })();

  var mapEl = document.getElementById("map");
  if (!mapEl) return;
  if (typeof echarts === "undefined") {
    mapEl.innerHTML =
      '<p style="color:#5c6b61;font-size:14px;padding:40px;text-align:center">图表组件加载失败，请刷新重试。</p>';
    return;
  }

  var chart = echarts.init(mapEl, null, { renderer: "canvas" });

  // ---------- 南海诸岛附图（官方规范插图，右下角） ----------
  // 容器与样式由 JS 动态创建，不依赖 HTML 模板，避免缓存不一致导致不显示
  function ensureInsetEl() {
    var el = document.getElementById("mapSouthInset");
    if (el) return el;
    el = document.createElement("div");
    el.id = "mapSouthInset";
    el.className = "map-inset";
    el.title = "南海诸岛";
    var t = document.createElement("div");
    t.className = "inset-title";
    t.textContent = "南海诸岛";
    el.appendChild(t);
    var mapDiv = document.getElementById("map");
    if (mapDiv) mapDiv.appendChild(el);
    if (!document.getElementById("map-inset-style")) {
      var st = document.createElement("style");
      st.id = "map-inset-style";
      st.textContent =
        ".map-inset{position:absolute;right:6px;bottom:14px;width:14%;" +
        "aspect-ratio:1/1.08;border:1px solid #cfd8d0;border-radius:5px;" +
        "background:rgba(255,255,255,0.92);box-shadow:0 1px 4px " +
        "rgba(20,40,28,0.08);z-index:5}" +
        ".map-inset .inset-title{position:absolute;left:0;right:0;bottom:-15px;" +
        "text-align:center;font-size:9px;color:#5c6b61;letter-spacing:1px}" +
        ".map-inset svg{position:absolute;inset:0;width:100%;height:100%}" +
        ".map-inset .inset-island{fill:#eef2ec;stroke:#ffffff;stroke-width:0.3}" +
        ".map-inset .inset-dash{fill:none;stroke:#4a7c59;stroke-width:0.5;" +
        "stroke-dasharray:1.6 1.6;stroke-linecap:round}";
      document.head.appendChild(st);
    }
    return el;
  }
  var insetEl = ensureInsetEl();
  var insetGeo = null;
  // 附图用纯 SVG 渲染（不走 ECharts，避免 registerMap/geo 组件的不确定性）
  var INSET_BBOX = { lonMin: 104, lonMax: 123.5, latMin: 2, latMax: 23 };
  function renderInset() {
    if (state.level !== "country" || !insetGeo) {
      insetEl.style.display = "none";
      return;
    }
    insetEl.style.display = "";
    var old = insetEl.querySelector("svg");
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
    (insetGeo.features || []).forEach(function (f) {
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
    insetEl.appendChild(svg);
  }
  var relayoutTimer = 0;
  function relayoutMap() {
    chart.resize();
    scheduleLabels();
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(function () {
      if (DATA.province) render();
    }, 160);
  }
  window.addEventListener("resize", relayoutMap);
  // 左右等宽或面板尺寸变化时，重新计算地图铺满尺寸，避免拉伸或裁切。
  if (window.ResizeObserver) {
    new ResizeObserver(relayoutMap).observe(mapEl);
  }

  var FILES = {
    province: "geo/china_province.geojson",
    city: "geo/city/",
    county: "geo/county/",
    southSea: "geo/china_south_sea.geojson"
  };

  // 三级分级：P>+0.1 好、P<-0.1 差、其余持平（项目技术方案 V2.2）
  var GRADES = [
    { key: "差", color: "#c0392b" },
    { key: "持平", color: "#f5c518" },
    { key: "好", color: "#2f8a4c" }
  ];
  var GRADE_BY_KEY = {};
  GRADES.forEach(function (g) { GRADE_BY_KEY[g.key] = g; });

  // 三级像元色带（与 build_crop_pixel_growth.py 的 BINS 一致）
  var PIXEL_BINS = [-0.1, 0.1];
  var PIXEL_LABELS = ["P < -0.1（差）", "-0.1 ≤ P ≤ 0.1（持平）", "P > 0.1（好）"];
  var PIXEL_COLORS = ["#c0392b", "#f5c518", "#2f8a4c"];
  var PIXEL_ENC_MIN = -1.0, PIXEL_ENC_MAX = 1.0;
  var PIXEL_VER = "20261218h";
  var CROP_ORDER = [
    ["winter_wheat", "冬小麦"], ["spring_wheat", "春小麦"],
    ["middle_rice", "中稻和一季晚稻"], ["late_rice", "双季晚稻"],
    ["maize", "玉米"], ["soybean", "大豆"], ["rapeseed", "油菜"],
    ["sugarcane", "甘蔗"], ["cotton", "棉花"]
  ];
  var CROP_NAMES = {};
  CROP_ORDER.forEach(function (p) { CROP_NAMES[p[0]] = p[1]; });
  var RANK_TABS = [
    { key: "improve", label: "偏好 Top5" },
    { key: "worsen", label: "偏差 Top5" },
    { key: "missing", label: "非生长期/无值" }
  ];

  function gradeOf(d) {
    if (!d || d.value == null || !d.grade) return null;
    return GRADE_BY_KEY[d.grade] || null;
  }
  function isPoly(f) {
    var t = (f.geometry || {}).type;
    return t === "Polygon" || t === "MultiPolygon";
  }
  function gbOf(f) { return (f.properties || {}).gb || ""; }
  function shortName(n) {
    return String(n || "")
      .replace(/(壮族|维吾尔|回族|藏族)?自治区$/, "")
      .replace(/特别行政区$/, "")
      .replace(/[省市]$/, "");
  }
  function normName(n) {
    return String(n || "")
      .replace(/(壮族|维吾尔|回族|藏族)?自治区$/, "")
      .replace(/特别行政区$/, "")
      .replace(/[省市县区]$/, "");
  }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function relColor(p) {
    if (p == null || isNaN(p)) return "#e6ebe6";
    var v = Math.max(-0.3, Math.min(0.3, p));
    for (var i = 1; i < REL_STOPS.length; i++) {
      if (v <= REL_STOPS[i][0]) {
        var a = REL_STOPS[i - 1], b = REL_STOPS[i];
        var t = (v - a[0]) / (b[0] - a[0]);
        return "rgb(" +
          Math.round(a[1][0] + (b[1][0] - a[1][0]) * t) + "," +
          Math.round(a[1][1] + (b[1][1] - a[1][1]) * t) + "," +
          Math.round(a[1][2] + (b[1][2] - a[1][2]) * t) + ")";
      }
    }
    return "rgb(31,122,53)";
  }
  function confColor(c) { return CONF_COLORS[c] || "#e6ebe6"; }

  function provCode(gb) { return gb.slice(3, 5); }
  // 行政区划代码展示口径：省 2 位、地级市 4 位、县 6 位（内部 gb 仍为 156+6 位国标码，仅展示时归一化）
  function adminCodeInfo(gb, level) {
    var s = String(gb || "").replace(/^156/, "");
    if (s.length !== 6) return { label: "行政区代码", code: s };
    if (level === "province" || s.slice(2) === "0000") return { label: "省级代码", code: s.slice(0, 2) };
    if (level === "county" || /^(4190|4290|4690|6590)\d{2}$/.test(s) || s === "460400") return { label: "县级代码", code: s };
    if (s.slice(4) === "00") return { label: "市级代码", code: s.slice(0, 4) };
    return { label: "县级代码", code: s };
  }
  function adminCodeLine(gb, level) {
    var ci = adminCodeInfo(gb, level);
    return ci.label + "：" + ci.code;
  }
  // 无独立市级层级的省级单位：点击后直接加载县级边界
  var DIRECT_COUNTY_PROV = { "11": 1, "12": 1, "31": 1, "50": 1, "71": 1, "81": 1, "82": 1 };

  var DATA = {};
  var MAOQING = {};           // gb -> {index, grade, ...}（流水线产出）
  var state = { level: "country", prov: null, provName: "", city: null, cityName: "", selected: null, countyName: "" };
  var MAP_NAME = "nq-active";   // 固定名称，避免每次渲染累积地图注册表
  var geoLoading = {};
  var metaReady = false;

  // 分作物像元级长势数据状态
  var PIXEL_META = null;
  var ADMIN_INDEX = null;
  var ADMIN_PROV = {};
  var ADMIN_LOADING = {};
  var curCrop = "winter_wheat";
  var curCropName = "冬小麦";
  // 当前地图展示区域、当前旬处于生长期的作物列表；null 表示数据尚未就绪，不做过滤
  var VIEW_ACTIVE_CROPS = null;
  var overlayCanvas = null;
  var overlayCtx = null;
  var rasterCache = {};
  var rasterLoading = {};
  var overlaySeq = 0;
  var overlayScale = 1;
  var overlayW = 0;
  var overlayH = 0;
  var overlayRaf = 0;

  // 旬期追溯状态：默认展示当前日期上一旬；历史期数据优先同源 pixel-growth-history，GitHub raw 兜底
  var PERIOD_MANIFEST = null;
  var CURRENT_PERIOD = "";
  var PERIOD_BUSY = false;
  var PERIOD_POLL = 0;
  var PERIOD_PENDING = null;

  // 左侧交互状态
  var layer = "grade";
  var labelsOn = true;                       // 默认显示全部行政区名称
  var lastData = [];
  var lastFeatures = [];
  var rankTab = "improve";

  // 新疆生产建设兵团师市（县级市，以点位叠加）
  var BT_RECORDS = {};
  var BT_READY = false;
  var BT_P = null;
  var btSelected = null;
  var btDrill = false;   // 全国视图下先进入“兵团”层，再点师市

  // 行政区搜索索引（首次聚焦搜索框时懒加载）
  var CENTROIDS = null;
  var CENTROIDS_LIST = null;
  var CENTROIDS_P = null;

  function emitSelect(gb, name, level) {
    window.dispatchEvent(new CustomEvent("regionselect", { detail: { gb: gb, name: name, level: level } }));
  }

  function loadGeo(url, keepLines, attempt) {
    attempt = attempt || 0;
    return fetch(url, attempt ? { cache: "reload" } : undefined).then(function (r) {
      if (!r.ok) throw new Error(url + " HTTP " + r.status);
      return r.json();
    }).then(function (gj) {
      if (!keepLines) gj.features = (gj.features || []).filter(isPoly);
      return gj;
    }).catch(function (e) {
      if (attempt < 2) {
        return new Promise(function (res) { setTimeout(res, 500 * (attempt + 1)); })
          .then(function () { return loadGeo(url, keepLines, attempt + 1); });
      }
      throw e;
    });
  }

  // 边界按省拆分：首页只取省界，进入省取该省市界，进入市取该省县界
  function ensureGeo(level, prov) {
    if (level === "province") {
      if (DATA.province) return Promise.resolve();
      if (!geoLoading.province) {
        geoLoading.province = loadGeo(FILES.province).then(function (gj) { DATA.province = gj; })
          .catch(function (e) { geoLoading.province = null; throw e; });
      }
      return geoLoading.province;
    }
    DATA[level] = DATA[level] || {};
    if (DATA[level][prov]) return Promise.resolve();
    var key = level + ":" + prov;
    if (!geoLoading[key]) {
      geoLoading[key] = loadGeo(FILES[level] + prov + ".geojson")
        .then(function (gj) { DATA[level][prov] = gj; })
        .catch(function (e) { geoLoading[key] = null; throw e; });
    }
    return geoLoading[key];
  }

  // 省域统计文件（市级、县级记录）：每省只拉一次；切换作物时从已缓存文件重建 MAOQING
  function rebuildRecords() {
    var out = {};
    if (ADMIN_INDEX && ADMIN_INDEX.crops && ADMIN_INDEX.crops[curCrop]) {
      var provs = ADMIN_INDEX.crops[curCrop].provinces || {};
      for (var gb in provs) {
        if (Object.prototype.hasOwnProperty.call(provs, gb)) out[gb] = provs[gb];
      }
    }
    for (var prov in ADMIN_PROV) {
      if (!Object.prototype.hasOwnProperty.call(ADMIN_PROV, prov)) continue;
      var doc = ADMIN_PROV[prov];
      var c = doc && doc.crops && doc.crops[curCrop];
      if (!c) continue;
      var groups = [c.cities, c.counties];
      for (var gi = 0; gi < groups.length; gi++) {
        var obj = groups[gi] || {};
        for (var k in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
        }
      }
    }
    MAOQING = out;
  }

  function fetchAdminProv(prov, attempt) {
    return NQData.pixelAdminProv(prov).catch(function (e) {
      var msg = String(e && e.message || e);
      // 无统计文件的省级单位（如无作物分布的港澳）按空统计处理，不阻塞地图下钻
      if (/HTTP 404/.test(msg)) return { crops: {} };
      if (attempt > 0) {
        return new Promise(function (res) { setTimeout(res, 600); })
          .then(function () { return fetchAdminProv(prov, attempt - 1); });
      }
      throw e;
    });
  }

  function ensureMaoqing(prov) {
    if (!prov) return Promise.resolve();
    if (ADMIN_PROV[prov]) { rebuildRecords(); return Promise.resolve(); }
    if (ADMIN_LOADING[prov]) return ADMIN_LOADING[prov];
    ADMIN_LOADING[prov] = fetchAdminProv(prov, 1).then(function (doc) {
      ADMIN_PROV[prov] = doc || { crops: {} };
      ADMIN_LOADING[prov] = null;
      rebuildRecords();
    }).catch(function (e) {
      ADMIN_LOADING[prov] = null;
      throw e;
    });
    return ADMIN_LOADING[prov];
  }

  function withData(level, prov, fn, silent) {
    var readyGeo = level === "province" ? !!DATA.province : !!(DATA[level] && DATA[level][prov]);
    if (readyGeo && (level === "province" || ADMIN_PROV[prov])) { fn(); return; }
    clearLabels();
    if (!silent) chart.showLoading({
      text: level === "city" ? "加载市级边界与分作物长势…" : (level === "county" ? "加载县级边界与分作物长势…" : "加载省级边界…"),
      color: "#1f7a4d", textColor: "#5c6b61", maskColor: "rgba(255,255,255,0.7)"
    });
    Promise.all([ensureGeo(level, prov), level === "province" ? Promise.resolve() : ensureMaoqing(prov)])
      .then(function () { if (!silent) chart.hideLoading(); fn(); })
      .catch(function (e) {
        if (!silent) chart.hideLoading();
        document.getElementById("statBar").textContent = "数据加载失败，请检查网络后重试";
        console.error(e);
      });
  }

  function viewFeatures() {
    if (btDrill && state.prov === "65") {
      return DATA.province ? DATA.province.features.filter(function (f) {
        return gbOf(f).slice(3, 5) === "65";
      }) : [];
    }
    if (state.level === "country") return DATA.province ? DATA.province.features : [];
    if (state.level === "province") {
      var cityGj = DATA.city && DATA.city[state.prov];
      if (!cityGj) return [];
      var feats = cityGj.features;
      // 新疆下钻不显示兵团师市（县级市 6590xx），兵团单独入口下钻
      if (state.prov === "65") {
        feats = feats.filter(function (f) { return gbOf(f).indexOf("1566590") !== 0; });
      }
      return feats;
    }
    var gj = DATA.county && DATA.county[state.prov];
    if (!gj) return [];
    return gj.features.filter(function (f) {
      var g = gbOf(f);
      if (state.selected) return g === state.selected;
      if (state.city === null || state.city === undefined) return true;
      var cg = String(state.city);
      // 普通地级市：市级 gb 末两位为 00，按前 7 位匹配下辖县；
      // 省直辖县级市/县（如湖北仙桃、海南琼海）：市级要素 gb 即县级 9 位码，按完整 gb 精确匹配。
      if (cg.slice(7) === "00") return g.slice(0, 7) === cg.slice(0, 7);
      return g === cg;
    });
  }

  // 当前视图经纬度范围，用于按真实形状计算铺满尺寸，避免上下压扁
  function lonLatBounds(feats) {
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, n = 0;
    function walk(a) {
      if (!a || !a.length) return;
      if (typeof a[0] === "number") {
        var lon = a[0], lat = a[1];
        if (lon < x0) x0 = lon;
        if (lon > x1) x1 = lon;
        if (lat < y0) y0 = lat;
        if (lat > y1) y1 = lat;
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

  // ---------- 统计 / 图例 / 空间摘要 / 异常排行 ----------

  function fmtDiff(v) {
    if (v == null || isNaN(v)) return "—";
    return (v >= 0 ? "+" : "") + (Number(v) * 100).toFixed(1) + "%";
  }

  function regionLevelName(lv) {
    return lv === "province" ? "省级" : (lv === "city" ? "市级" : (lv === "county" ? "县级" : ""));
  }

  function fmtWindow(w) {
    if (Object.prototype.toString.call(w) === "[object Array]" && w.length === 2) {
      var a = String(w[0]), b = String(w[1]);
      try {
        var d = new Date(b + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() - 1);
        b = d.toISOString().slice(0, 10);
      } catch (e) {}
      return a.slice(5, 10) + "~" + b.slice(5, 10);
    }
    return w ? String(w) : "";
  }

  function emptyKind(d) {
    if (!d) return "none";
    if (d.reason === "off_season") return "off";
    if (d.reason === "no_valid_s2_pixel" || d.no_data || (d.prior_px != null && d.prior_px > 0)) return "s2";
    return "none";
  }

  function renderStat(data) {
    var bar = document.getElementById("statBar");
    if (!metaReady) {
      bar.innerHTML = '<div class="stat-kpi"><span>分作物长势</span><b>加载中…</b></div>';
      return;
    }
    if (!hasActiveCropInView()) {
      var rankPop = document.getElementById("rankPopover");
      if (rankPop) rankPop.hidden = true;
      bar.innerHTML = '<div class="stat-kpi"><span>长势监测</span><b>当前地图区域本旬暂无处于生长期的作物</b></div>';
      return;
    }
    var valid = 0, missing = 0, noS2 = 0, offSeason = 0;
    data.forEach(function (d) {
      if (d.value != null && d.grade) {
        valid++;
      } else {
        missing++;
        var ek = emptyKind(d);
        if (ek === "off") offSeason++;
        else if (ek === "s2") noS2++;
      }
    });
    var noDist = Math.max(0, missing - offSeason - noS2);
    var best = null, worst = null;
    data.forEach(function (d) {
      if (d.value == null || isNaN(d.value)) return;
      if (!best || d.value > best.value) best = d;
      if (!worst || d.value < worst.value) worst = d;
    });
    var pop = document.getElementById("rankPopover");
    var expanded = pop && !pop.hidden;

    bar.innerHTML =
      '<div class="stat-kpi"><span>行政区</span><b>' + data.length + "</b></div>" +
      '<div class="stat-kpi"><span>' + escapeHtml(curCropName) + '有效 / 非生长期 / 无有效S2/HLS / 无分布</span><b>' + valid +
        " / " + offSeason + " / " + noS2 + " / " + noDist + "</b></div>" +
      '<button type="button" class="stat-kpi rank-kpi" data-rank-toggle aria-expanded="' +
        (expanded ? "true" : "false") + '">' +
        "<span>异常与排行 ▾</span>" +
        '<b class="up">偏好 ' + (best ? escapeHtml(shortName(best.name)) + " " + fmtDiff(best.value) : "—") + "</b>" +
        '<b class="down">偏差 ' + (worst ? escapeHtml(shortName(worst.name)) + " " + fmtDiff(worst.value) : "—") + "</b>" +
      "</button>";
  }

  var __nqRL0 = renderLegend;
renderLegend = function (data) {
  __nqRL0(data);
  try {
    var box = document.getElementById("mapLegend");
    if (!box || !data) return;
    var c2 = 0, cq = 0, cg = 0, w2 = "", wq = "";
    data.forEach(function (d) {
      if (!d) return;
      if (d.rt_s2 != null) { c2++; if (!w2 && d.s2_win) w2 = d.s2_win; }
      if (d.rt_ndvi != null) { cq++; if (!wq && d.rt_win) wq = d.rt_win; }
      if (d.rt_ga != null) cg++;
    });
    if (!c2 && !cq && !cg) return;
    var tip = document.createElement("div");
    tip.className = "lg-note";
    var parts = [];
    if (c2) parts.push("S2 10 m " + c2 + (w2 ? "（" + w2 + "）" : ""));
    if (cq) parts.push("MOD09GQ 250 m " + cq + (wq ? "（" + wq + "）" : ""));
    if (cg) parts.push("MOD09GA 500 m " + cg);
    tip.textContent = "近实时轨道有值县数：" + parts.join("；") + "，共 " + data.length + " 条";
    box.appendChild(tip);
  } catch (e) {}
};
/* nqRealtime3 */
function renderLegend(data) {
    var box = document.getElementById("mapLegend");
    if (!box) return;
    if (!metaReady) { box.innerHTML = '<div class="lg-note">图例加载中…</div>'; return; }
    if (!hasActiveCropInView()) {
      box.innerHTML = '<div class="lg-note">当前区域本旬无生长期作物</div>';
      box.style.display = "";
      var belowEmpty = document.getElementById("mapLegendBelow");
      if (belowEmpty) { belowEmpty.hidden = true; belowEmpty.innerHTML = ""; }
      return;
    }
    var counts = { "好": 0, "持平": 0, "差": 0 };
    var valid = 0, missing = 0, noS2 = 0, offSeason = 0;
    data.forEach(function (d) {
      if (d.value != null && d.grade) { valid++; counts[d.grade]++; }
      else {
        missing++;
        var ek = emptyKind(d);
        if (ek === "off") offSeason++;
        else if (ek === "s2") noS2++;
      }
    });
    var noDist = Math.max(0, missing - offSeason - noS2);
    var total = data.length || 1;
    var html = "";
    html += '<div class="lg-title"><span>长势指数 P 同比 · ' + escapeHtml(curCropName) +
      '</span><span>有效 ' + valid + " · 非生长期 " + offSeason + " · 无有效S2/HLS像元 " + noS2 + " · 无分布 " + noDist + "</span></div>";
    html += '<div class="lg-stack">';
    PIXEL_COLORS.forEach(function (col, i) {
      html += '<span style="width:' + (100 / PIXEL_COLORS.length).toFixed(2) + "%;background:" + col +
        '" title="' + PIXEL_LABELS[i] + '"></span>';
    });
    html += "</div>";
    html += '<div class="lg-scale"><span>P &lt; -0.1</span><span>-0.1 ~ 0.1</span><span>P &gt; +0.1</span></div>';
    html += '<div class="lg-rows">' +
      '<span><i style="background:' + GRADE_BY_KEY["好"].color + '"></i>好 ' + counts["好"] +
        (valid ? " · " + Math.round(counts["好"] / total * 100) + "%" : "") + "</span>" +
      '<span><i style="background:' + GRADE_BY_KEY["持平"].color + '"></i>持平 ' + counts["持平"] +
        (valid ? " · " + Math.round(counts["持平"] / total * 100) + "%" : "") + "</span>" +
      '<span><i style="background:' + GRADE_BY_KEY["差"].color + '"></i>差 ' + counts["差"] +
        (valid ? " · " + Math.round(counts["差"] / total * 100) + "%" : "") + "</span>" +
      '<span><i style="background:rgba(148,163,184,.55);border:1px solid #94a3b8"></i>无有效S2/HLS像元 ' + noS2 + "</span>" +
      "</div>";
    html += '<div class="lg-note">灰：无有效 S2/HLS 像元 · 透明：非生长期 / 无分布</div>';
    box.innerHTML = html;
    box.style.display = "";
    var below = document.getElementById("mapLegendBelow");
    if (below) { below.hidden = true; below.innerHTML = ""; }
  }

  function rankLists(data) {
    var withVal = data.filter(function (d) { return d.value != null && !isNaN(d.value); });
    var improve = withVal.slice().sort(function (a, b) { return b.value - a.value; }).slice(0, 5);
    var worsen = withVal.slice().sort(function (a, b) { return a.value - b.value; }).slice(0, 5);
    var missAll = data.filter(function (d) { return d.value == null; });
    return {
      improve: improve,
      worsen: worsen,
      missing: missAll.slice(0, 5),
      counts: {
        improve: improve.length,
        worsen: worsen.length,
        missing: missAll.length
      }
    };
  }

  function renderRank(data) {
    var tabsEl = document.getElementById("rankTabs");
    var listEl = document.getElementById("rankList");
    if (!tabsEl || !listEl) return;
    if (!metaReady) {
      tabsEl.innerHTML = "";
      listEl.innerHTML = '<span class="rank-empty">数据加载中…</span>';
      return;
    }
    if (rankTab === "low") rankTab = "improve";
    var r = rankLists(data);
    tabsEl.innerHTML = RANK_TABS.map(function (t) {
      return '<button type="button" class="rank-tab' + (rankTab === t.key ? " active" : "") +
        '" data-tab="' + t.key + '">' + t.label +
        '<span class="rank-count">' + r.counts[t.key] + "</span></button>";
    }).join("");

    var items = r[rankTab] || [];
    if (!items.length) {
      var msg = rankTab === "improve" ? "当前视图暂无偏好单元" :
        rankTab === "worsen" ? "当前视图暂无偏差单元" : "当前视图暂无无效/非生长期单元";
      listEl.innerHTML = '<span class="rank-empty">' + msg + "</span>";
      return;
    }
    listEl.innerHTML = items.map(function (d) {
      var val, cls = "";
      if (rankTab === "improve" || rankTab === "worsen") {
        cls = d.value >= 0 ? "up" : "down";
        val = fmtDiff(d.value);
      } else {
        var ek = emptyKind(d);
        val = ek === "off" ? "非生长期" : (ek === "s2" ? "无有效S2/HLS像元（云/雪遮挡或缺景）" : "无该作物分布");
      }
      return '<button type="button" class="rank-item' +
        (d.gb && d.gb === state.selected ? " active" : "") +
        '" data-gb="' + escapeHtml(d.gb) + '" data-name="' + escapeHtml(d.name) + '">' +
        '<span class="ri-name">' + escapeHtml(d.name || "—") + "</span>" +
        '<span class="ri-val ' + cls + '">' + val + "</span></button>";
    }).join("");
  }

  // ---------- 行政区名称浮层：全部名称参与避让，外置时画指引线 ----------

  var labelRaf = 0;
  var measureCtx = null;

  function measureLabel(text, fontSize) {
    if (!measureCtx) {
      var cv = document.createElement("canvas");
      measureCtx = cv.getContext("2d");
    }
    measureCtx.font = fontSize +
      "px -apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif";
    return measureCtx.measureText(text).width;
  }

  function geoToPixel(lon, lat) {
    if (lon == null || lat == null) return null;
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

  function rectOf(cx, cy, w, h) {
    return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
  }
  function overlaps(a, b) {
    return !(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0);
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function overlayObstacles(W, H) {
    var stage = mapEl.getBoundingClientRect();
    var out = [];
    [".map-legend", ".rank-popover"].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el || el.hidden) return;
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
    return out;
  }

  function labelTextFor(name) {
    return (state.level === "country" || state.level === "province") ? shortName(name) : name;
  }

  function showBingtuan() {
    // 新主图只用分作物像元长势与县级统计，不再叠加旧兵团中心点样本
    return false;
  }

  function ensureBingtuan() {
    BT_READY = false;
    return Promise.resolve();
  }

  function btStatData() {
    var out = [];
    for (var gb in BT_RECORDS) {
      if (!Object.prototype.hasOwnProperty.call(BT_RECORDS, gb)) continue;
      var r = BT_RECORDS[gb];
      if (!r) continue;
      out.push({
        name: r.name || gb,
        gb: gb,
        value: r.index != null ? r.index : null,
        grade: r.grade || null,
        rel_change: r.rel_change != null ? r.rel_change : null,
        confidence: r.confidence || null,
        missing: r.index == null,
        low_base: !!r.low_base
      });
    }
    return out;
  }

  function currentStatData() {
    return (btDrill && state.prov === "65") ? btStatData() : lastData;
  }

  function enterBingtuan() {
    if (btDrill) return;
    Promise.all([ensureGeo("province"), ensureBingtuan()]).then(function () {
      btDrill = true;
      btSelected = null;
      state.level = "province";
      state.prov = "65";
      state.provName = "兵团";
      state.city = null;
      state.cityName = "";
      state.selected = null;
      state.countyName = "";
      render();
    });
  }

  // 返回兵团 12 师市视图
  function backToBingtuan() {
    btDrill = true;
    state.level = "province";
    state.prov = "65";
    state.provName = "兵团";
    state.city = null;
    state.cityName = "";
    state.selected = null;
    state.countyName = "";
    emitSelect("15665", "兵团", "province");
    render();
  }

  // 进入兵团师市 county 视图：师市即县级单元，地图聚焦该师市多边形
  function enterBtCity(gb, name) {
    btDrill = false;
    btSelected = null;
    state.level = "county";
    state.prov = "65";
    state.provName = "兵团";
    state.city = null;
    state.cityName = "";
    state.selected = gb;
    state.countyName = name;
    emitSelect(gb, name, "county");
    withData("county", "65", render);
  }

  function renderBingtuanPoints() {
    var box = document.getElementById("btPoints");
    if (!box) return;
    box.innerHTML = "";
    if (!BT_READY || !showBingtuan()) return;
    var list = [];
    for (var gb in BT_RECORDS) {
      if (!Object.prototype.hasOwnProperty.call(BT_RECORDS, gb)) continue;
      var r = BT_RECORDS[gb];
      if (!r || r.lon == null || r.lat == null) continue;
      var p = geoToPixel(r.lon, r.lat);
      if (!p) continue;
      list.push({ gb: gb, r: r, x: p[0], y: p[1] });
    }
    if (!list.length) return;
    if (state.level === "country" && !btDrill) {
      var cx = 0, cy = 0;
      list.forEach(function (it) { cx += it.x; cy += it.y; });
      cx /= list.length;
      cy /= list.length;
      var entry = document.createElement("button");
      entry.type = "button";
      entry.className = "bt-entry";
      entry.style.left = cx.toFixed(1) + "px";
      entry.style.top = cy.toFixed(1) + "px";
      entry.title = "新疆生产建设兵团 · " + list.length + " 个师市";
      entry.setAttribute("aria-label", entry.title);
      entry.innerHTML = "<i></i>兵团<em>" + list.length + " 师市</em>";
      entry.addEventListener("click", function (ev) {
        ev.stopPropagation();
        enterBingtuan();
      });
      box.appendChild(entry);
      return;
    }
    var sx = 0, sy = 0;
    list.forEach(function (it) {
      var g = it.r.grade ? GRADE_BY_KEY[it.r.grade] : null;
      var color;
      if (layer === "rel") color = it.r.rel_change != null ? relColor(it.r.rel_change) : "#e6ebe6";
      else if (layer === "conf") color = confColor(it.r.confidence);
      else if (layer === "missing") color = it.r.index == null ? "#8b988f" : "#e3eae4";
      else color = g ? g.color : "#8b988f";
      var b = document.createElement("button");
      b.type = "button";
      b.className = "bt-point" + (btSelected === it.gb ? " active" : "");
      b.style.left = it.x.toFixed(1) + "px";
      b.style.top = it.y.toFixed(1) + "px";
      b.style.background = color;
      var grade = it.r.grade || "不参与分级";
      var rel = it.r.rel_change != null
        ? "，同比 " + (it.r.rel_change >= 0 ? "+" : "") + (it.r.rel_change * 100).toFixed(1) + "%"
        : "";
      b.title = it.r.name + "（兵团师市）· " + grade + rel +
        (it.r.ndvi_cur != null ? " · NDVI " + it.r.ndvi_cur.toFixed(2) : "");
      b.setAttribute("aria-label", b.title);
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        enterBtCity(it.gb, it.r.name);
      });
      box.appendChild(b);
      // 兵团下钻显示师市名称
      if (btDrill) {
        var lb = document.createElement("span");
        lb.className = "bt-label";
        lb.textContent = it.r.name;
        lb.style.left = (it.x + 13).toFixed(1) + "px";
        lb.style.top = it.y.toFixed(1) + "px";
        box.appendChild(lb);
      }
      sx += it.x;
      sy += it.y;
    });
    // 兵团下钻时各点位已带师市名称，无需居中大标题
    if (!btDrill) {
      var label = document.createElement("span");
      label.className = "bt-title";
      label.textContent = "兵团师市";
      label.style.left = (sx / list.length).toFixed(1) + "px";
      label.style.top = (sy / list.length - 16).toFixed(1) + "px";
      box.appendChild(label);
    }
  }

  function clearLabels() {
    var wrap = document.getElementById("mapLabels");
    var text = document.getElementById("mapLabelText");
    var lines = document.getElementById("mapLines");
    var bt = document.getElementById("btPoints");
    if (wrap) wrap.style.display = "none";
    if (text) text.innerHTML = "";
    if (lines) lines.innerHTML = "";
    if (bt) bt.innerHTML = "";
  }

  function scheduleLabels() {
    if (!labelsOn || !lastData.length) { clearLabels(); return; }
    if (labelRaf) cancelAnimationFrame(labelRaf);
    labelRaf = requestAnimationFrame(function () {
      labelRaf = requestAnimationFrame(function () {
        labelRaf = 0;
        renderLabels();
      });
    });
  }

  function renderLabels() {
    var wrap = document.getElementById("mapLabels");
    var svg = document.getElementById("mapLines");
    var textBox = document.getElementById("mapLabelText");
    if (!wrap || !svg || !textBox) return;
    if (!labelsOn || !lastData.length) { clearLabels(); return; }

    var W = mapEl.clientWidth, H = mapEl.clientHeight;
    if (!W || !H) { clearLabels(); return; }
    if (btDrill) {
      wrap.style.display = "";
      textBox.innerHTML = "";
      svg.innerHTML = "";
      renderBingtuanPoints();
      return;
    }
    var fs = state.level === "country" ? 9.5 : (window.innerWidth <= 720 ? 9 : 10);

    var entries = [];
    for (var i = 0; i < lastData.length; i++) {
      var d = lastData[i], f = lastFeatures[i];
      if (!d || !f) continue;
      var box = featurePixelBox(f);
      if (!box) continue;
      var rec = MAOQING[d.gb];
      var anchor = rec ? geoToPixel(rec.lon, rec.lat) : null;
      if (!anchor) anchor = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
      var txt = labelTextFor(d.name);
      if (!txt) continue;
      var w = Math.max(12, measureLabel(txt, fs) + 6);
      var h = fs + 4;
      entries.push({
        text: txt, gb: d.gb, anchor: anchor, box: box, w: w, h: h,
        area: Math.max(1, (box.x1 - box.x0) * (box.y1 - box.y0))
      });
    }
    if (!entries.length) { clearLabels(); return; }
    // 大区域优先占位，小区域再外置引线
    entries.sort(function (a, b) { return b.area - a.area; });

    var placed = overlayObstacles(W, H);
    var labels = [], lines = [];

    entries.forEach(function (en) {
      var b = en.box, w = en.w, h = en.h;
      var best = null, outside = false;

      // 1) 优先放在辖区内
      if (b.x1 - b.x0 >= w + 4 && b.y1 - b.y0 >= h + 4) {
        var cx = clamp(en.anchor[0], b.x0 + w / 2 + 1, b.x1 - w / 2 - 1);
        var cy = clamp(en.anchor[1], b.y0 + h / 2 + 1, b.y1 - h / 2 - 1);
        var cands = [[cx, cy], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]];
        for (var ci = 0; ci < cands.length; ci++) {
          var rc = rectOf(cands[ci][0], cands[ci][1], w, h);
          if (rc.x0 < b.x0 + 1 || rc.x1 > b.x1 - 1 || rc.y0 < b.y0 + 1 || rc.y1 > b.y1 - 1) continue;
          var hit = false;
          for (var pi = 0; pi < placed.length; pi++) {
            if (overlaps(rc, placed[pi])) { hit = true; break; }
          }
          if (!hit) { best = { x: cands[ci][0], y: cands[ci][1], rect: rc }; break; }
        }
      }

      // 2) 放不下则外置，优先向右/上下展开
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
            for (var pj = 0; pj < placed.length; pj++) {
              if (overlaps(lr, placed[pj])) { bad = true; break; }
            }
            if (!bad) { best = { x: lx, y: ly, rect: lr }; break; }
          }
        }
        // 3) 仍冲突时只避开其他名称/浮层，保证名称不缺失
        if (!best) {
          for (var r2 = 0; r2 < rings.length && !best; r2++) {
            var lx2 = clamp(b.x1 + rings[r2] + w / 2, w / 2 + 2, W - w / 2 - 2);
            var ly2 = clamp(my, h / 2 + 2, H - h / 2 - 2);
            var lr2 = rectOf(lx2, ly2, w, h);
            var bad2 = false;
            for (var pk = 0; pk < placed.length; pk++) {
              if (overlaps(lr2, placed[pk])) { bad2 = true; break; }
            }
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
        selected: !!en.gb && en.gb === state.selected
      });

      if (outside) {
        var a = en.anchor, r = best.rect;
        var ex = clamp(a[0], r.x0, r.x1);
        var ey = clamp(a[1], r.y0, r.y1);
        if (ex !== a[0] || ey !== a[1]) {
          lines.push({ x1: a[0], y1: a[1], x2: ex, y2: ey });
        }
      }
    });

    wrap.style.display = "";
    textBox.innerHTML = labels.map(function (l) {
      return '<span class="map-label' + (l.outside ? " outside" : "") +
        (l.selected ? " selected" : "") + '" style="left:' + l.x.toFixed(1) +
        "px;top:" + l.y.toFixed(1) + "px;font-size:" + fs + 'px">' +
        escapeHtml(l.text) + "</span>";
    }).join("");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.innerHTML = lines.map(function (l) {
      return '<path d="M' + l.x1.toFixed(1) + " " + l.y1.toFixed(1) +
        "L" + l.x2.toFixed(1) + " " + l.y2.toFixed(1) + '"></path>';
    }).join("");
    renderBingtuanPoints();
  }

  // ---------- 面包屑与渲染 ----------

  function renderCrumbs() {
    var box = document.getElementById("crumbs");
    var parts = [];
    function makeBtn(label, fn) {
      var b = document.createElement("button");
      b.className = "crumb"; b.type = "button"; b.textContent = label;
      b.addEventListener("click", fn);
      parts.push(b);
    }
    function sep() { var s = document.createElement("span"); s.className = "sep"; s.textContent = "›"; parts.push(s); }
    function cur(t) { var c = document.createElement("span"); c.className = "current"; c.textContent = t; parts.push(c); }

    if (state.level === "country") {
      if (btDrill) {
        makeBtn("全国", function () { btDrill = false; render(); });
        sep();
        cur("兵团");
      } else {
        cur("全国");
      }
    } else {
      makeBtn("全国", function () { resetTo("country"); });
      sep();
      // 兵团师市 county 视图：全国 › 兵团 › 师市名
      if (state.level === "county" && state.provName === "兵团") {
        makeBtn("兵团", backToBingtuan);
        sep();
        cur(state.countyName);
      } else if (state.level === "province") {
        cur(state.provName);
      } else if (state.city === null) {
        // 直辖市/特别行政区：全国 → 省级即县级视图
        if (state.selected) {
          makeBtn(state.provName, clearSelected);
          sep();
          cur(state.countyName);
        } else {
          cur(state.provName);
        }
      } else {
        makeBtn(state.provName, function () { resetTo("province"); });
        sep();
        if (state.selected) {
          makeBtn(state.cityName, clearSelected);
          sep();
          cur(state.countyName);
        } else {
          cur(state.cityName);
        }
      }
    }
    box.innerHTML = "";
    parts.forEach(function (p) { box.appendChild(p); });
  }

  // ---------- 分作物像元级长势栅格叠加层（ECharts 地图下方 Canvas） ----------

  function ensureOverlayCanvas() {
    var stage = mapEl.parentNode;
    if (!stage) return;
    if (!overlayCanvas || !document.body.contains(overlayCanvas)) {
      overlayCanvas = document.createElement("canvas");
      overlayCanvas.id = "mainRasterCanvas";
      overlayCanvas.setAttribute("aria-hidden", "true");
      overlayCanvas.style.cssText = "position:absolute;pointer-events:none;z-index:0;image-rendering:auto";
      stage.insertBefore(overlayCanvas, mapEl);
      mapEl.style.zIndex = "1";
      mapEl.style.background = "transparent";
      overlayCtx = overlayCanvas.getContext("2d");
    }
  }

  function colorizeRaster(img) {
    var cv = document.createElement("canvas");
    cv.width = img.naturalWidth || img.width;
    cv.height = img.naturalHeight || img.height;
    var cx = cv.getContext("2d");
    cx.drawImage(img, 0, 0);
    var id = cx.getImageData(0, 0, cv.width, cv.height);
    var d = id.data;
    var pal = PIXEL_COLORS.map(function (hex) {
      return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    });
    for (var i = 0; i < d.length; i += 4) {
      var g = d[i];
      if (g >= 255 && d[i + 1] >= 255 && d[i + 2] >= 255) { d[i + 3] = 0; continue; }
      if (d[i + 3] === 0) continue;
      var pv = PIXEL_ENC_MIN + g / 254 * (PIXEL_ENC_MAX - PIXEL_ENC_MIN);
      var idx = pv < -0.1 ? 0 : (pv > 0.1 ? 2 : 1);
      var c = pal[idx];
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 232;
    }
    cx.putImageData(id, 0, 0);
    return cv;
  }

  function loadRaster(url) {
    if (rasterCache[url]) return Promise.resolve(rasterCache[url]);
    if (rasterLoading[url]) return rasterLoading[url];
    var cacheKey = url;
    rasterLoading[cacheKey] = new Promise(function (resolve, reject) {
      var img = new Image();
      // 历史期栅格来自 R2（跨域），需要 CORS 才能读像素着色
      if (/^https?:\/\//i.test(url) && url.indexOf(location.origin) !== 0) img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var cv = colorizeRaster(img);
          rasterCache[url] = cv;
          rasterLoading[url] = null;
          resolve(cv);
        } catch (e) { rasterLoading[url] = null; reject(e); }
      };
      img.onerror = function () { rasterLoading[url] = null; reject(new Error("raster load failed: " + url)); };
      img.src = url;
    });
    return rasterLoading[url];
  }

  function pixelAssetUrl(rel) {
    var base = NQData.pixelSource();
    var gen = PIXEL_META && (PIXEL_META.crop_pixel_generated_at || PIXEL_META.generated_at);
    if (base.indexOf("http") === 0) {
      return base + rel + (gen ? "?v=" + encodeURIComponent(String(gen)) : "");
    }
    return base + rel + "?v=" + (gen ? encodeURIComponent(String(gen)) : PIXEL_VER);
  }

  function getRasterSpec() {
    if (!PIXEL_META) return null;
    var crops = PIXEL_META.crops || {};
    var cm = crops[curCrop];
    if (!cm) return null;
    if (state.level === "country" && !btDrill) {
      if (!cm.national_file) return null;
      return {
        url: pixelAssetUrl(cm.national_file),
        bbox: PIXEL_META.national_bbox,
        label: "全国 " + curCropName
      };
    }
    var prov = state.prov;
    if (!prov) return null;
    var pm = (cm.provinces || {})[prov];
    if (!pm) return null;
    return {
      url: pixelAssetUrl(pm.file),
      bbox: pm.bbox,
      label: prov + " " + curCropName
    };
  }

  // 把像元栅格裁切到当前视图行政区范围内：下钻到省/市/县后只显示本区域结果，避免相邻区域串色
  function clipOverlayToFeatures(feats) {
    if (!overlayCtx || !feats || !feats.length) return;
    var bb = lonLatBounds(feats);
    if (!bb) return;
    var a = geoToPixel(bb.lonMin, bb.latMin);
    var b = geoToPixel(bb.lonMax, bb.latMax);
    if (!a || !b) return;
    var dLon = bb.lonMax - bb.lonMin, dLat = bb.latMax - bb.latMin;
    if (!(dLon > 0) || !(dLat > 0)) return;
    var sx = (b[0] - a[0]) / dLon, sy = (b[1] - a[1]) / dLat;
    function px(lon, lat) {
      return [a[0] + (lon - bb.lonMin) * sx, a[1] + (lat - bb.latMin) * sy];
    }
    overlayCtx.save();
    overlayCtx.globalCompositeOperation = "destination-in";
    overlayCtx.beginPath();
    var hasPath = false;
    function addRing(ring) {
      if (!ring || ring.length < 3) return;
      for (var i = 0; i < ring.length; i++) {
        var pt = px(ring[i][0], ring[i][1]);
        if (i === 0) overlayCtx.moveTo(pt[0], pt[1]);
        else overlayCtx.lineTo(pt[0], pt[1]);
      }
      overlayCtx.closePath();
      hasPath = true;
    }
    function addPolygon(poly) {
      if (!poly) return;
      for (var i = 0; i < poly.length; i++) addRing(poly[i]);
    }
    for (var fi = 0; fi < feats.length; fi++) {
      var geom = feats[fi] && feats[fi].geometry;
      if (!geom || !geom.coordinates) continue;
      if (geom.type === "Polygon") addPolygon(geom.coordinates);
      else if (geom.type === "MultiPolygon") {
        for (var pi = 0; pi < geom.coordinates.length; pi++) addPolygon(geom.coordinates[pi]);
      }
    }
    if (hasPath) {
      overlayCtx.fillStyle = "#000";
      overlayCtx.fill("evenodd");
    } else {
      overlayCtx.clearRect(0, 0, overlayW || overlayCanvas.width, overlayH || overlayCanvas.height);
    }
    overlayCtx.restore();
  }

  // 当前下钻区域的外边界要素：省视图取省界、市视图取市界、选中县取县界
  function currentOutlineFeature() {
    if (btDrill || !state.prov) return null;
    if (state.level === "province") {
      var pgb = "156" + state.prov + "0000";
      var pf = (DATA.province && DATA.province.features) || [];
      for (var i = 0; i < pf.length; i++) if (gbOf(pf[i]) === pgb) return pf[i];
      return null;
    }
    if (state.level === "city") {
      if (state.selected) {
        var cf = (DATA.county && DATA.county[state.prov] && DATA.county[state.prov].features) || [];
        for (var j = 0; j < cf.length; j++) if (gbOf(cf[j]) === state.selected) return cf[j];
        return null;
      }
      if (state.city !== null && state.city !== undefined) {
        var mf = (DATA.city && DATA.city[state.prov] && DATA.city[state.prov].features) || [];
        var target = String(state.city);
        for (var k = 0; k < mf.length; k++) if (gbOf(mf[k]) === target) return mf[k];
      }
      // 直辖市/特别行政区：市视图实际是全部区县，外边界用省级要素
      var dgb = "156" + state.prov + "0000";
      var df = (DATA.province && DATA.province.features) || [];
      for (var m = 0; m < df.length; m++) if (gbOf(df[m]) === dgb) return df[m];
    }
    return null;
  }

  // 在像元栅格之上补描当前区域外边界（市界/县界比内部行政界线更粗更黑）
  function drawBoundaryOverlay() {
    if (!overlayCtx || !overlayCanvas) return;
    var feat = currentOutlineFeature();
    if (!feat || !feat.geometry) return;
    var bb = lonLatBounds([feat]);
    if (!bb) return;
    var a = geoToPixel(bb.lonMin, bb.latMin);
    var b = geoToPixel(bb.lonMax, bb.latMax);
    if (!a || !b) return;
    var dLon = bb.lonMax - bb.lonMin, dLat = bb.latMax - bb.latMin;
    if (!(dLon > 0) || !(dLat > 0)) return;
    var sx = (b[0] - a[0]) / dLon, sy = (b[1] - a[1]) / dLat;
    function px(lon, lat) {
      return [a[0] + (lon - bb.lonMin) * sx, a[1] + (lat - bb.latMin) * sy];
    }
    overlayCtx.save();
    overlayCtx.beginPath();
    var hasPath = false;
    function addRing(ring) {
      if (!ring || ring.length < 3) return;
      for (var i = 0; i < ring.length; i++) {
        var pt = px(ring[i][0], ring[i][1]);
        if (i === 0) overlayCtx.moveTo(pt[0], pt[1]);
        else overlayCtx.lineTo(pt[0], pt[1]);
      }
      overlayCtx.closePath();
      hasPath = true;
    }
    function addPolygon(poly) {
      if (!poly) return;
      for (var i = 0; i < poly.length; i++) addRing(poly[i]);
    }
    var geom = feat.geometry;
    if (geom.type === "Polygon") addPolygon(geom.coordinates);
    else if (geom.type === "MultiPolygon") {
      for (var pi = 0; pi < geom.coordinates.length; pi++) addPolygon(geom.coordinates[pi]);
    }
    if (hasPath) {
      overlayCtx.lineJoin = "round";
      overlayCtx.lineCap = "round";
      overlayCtx.strokeStyle = "#020617";
      overlayCtx.lineWidth = (state.level === "city" && state.selected) ? 2.0 : 1.8;
      overlayCtx.stroke();
    }
    overlayCtx.restore();
  }

  function schedulePixelOverlay() {
    if (overlayRaf) return;
    overlayRaf = requestAnimationFrame(function () {
      overlayRaf = 0;
      drawPixelOverlay();
    });
  }

  function drawPixelOverlay() {
    ensureOverlayCanvas();
    if (!overlayCanvas || !overlayCtx) return;
    var seq = ++overlaySeq;
    var W = mapEl.clientWidth || 0, H = mapEl.clientHeight || 0;
    if (!W || !H) return;
    var stage = mapEl.parentNode;
    var sr = stage.getBoundingClientRect();
    var mr = mapEl.getBoundingClientRect();
    overlayCanvas.style.left = Math.max(0, Math.round(mr.left - sr.left)) + "px";
    overlayCanvas.style.top = Math.max(0, Math.round(mr.top - sr.top)) + "px";
    // 画布按设备像素比分配缓冲区，避免高分屏/页面缩放下被浏览器二次拉伸发虚
    var scale = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
    var bw = Math.round(W * scale), bh = Math.round(H * scale);
    if (overlayCanvas.width !== bw || overlayCanvas.height !== bh) {
      overlayCanvas.width = bw;
      overlayCanvas.height = bh;
    }
    overlayCanvas.style.width = W + "px";
    overlayCanvas.style.height = H + "px";
    overlayScale = scale;
    overlayW = W;
    overlayH = H;
    overlayCtx.setTransform(scale, 0, 0, scale, 0, 0);
    overlayCtx.clearRect(0, 0, W, H);
    drawBoundaryOverlay();
    if (!hasActiveCropInView()) return;
    var spec = getRasterSpec();
    if (!spec || !spec.bbox) return;
    loadRaster(spec.url).then(function (colored) {
      if (seq !== overlaySeq) return;
      var cur = getRasterSpec();
      if (!cur || cur.url !== spec.url) return;
      var p0 = geoToPixel(spec.bbox[0], spec.bbox[3]);
      var p1 = geoToPixel(spec.bbox[2], spec.bbox[1]);
      if (!p0 || !p1) { drawBoundaryOverlay(); return; }
      overlayCtx.clearRect(0, 0, W, H);
      var dw = p1[0] - p0[0], dh = p1[1] - p0[1];
      // 缩小时保留平滑过滤；放大显示像元时关闭插值，避免边缘糊成一片
      var upscaling = dw * overlayScale >= colored.width || dh * overlayScale >= colored.height;
      overlayCtx.imageSmoothingEnabled = !upscaling;
      overlayCtx.imageSmoothingQuality = "high";
      overlayCtx.drawImage(colored, p0[0], p0[1], dw, dh);
      clipOverlayToFeatures(lastFeatures);
      drawBoundaryOverlay();
    }).catch(function (e) {
      drawBoundaryOverlay();
      console.warn("像元长势栅格加载失败：", e && e.message);
    });
  }

  // 地图当前展示区域：全国 / 省 / 市 / 县（含直辖市与兵团的特殊层级）
  function currentViewRegion() {
    var selectedCounty = (state.level === "city" || state.level === "county") && state.selected;
    if (selectedCounty) return { kind: "county", gb: String(state.selected), prov: state.prov };
    if (state.level === "country" || !state.prov) return { kind: "country" };
    if (state.level === "province") {
      return { kind: "province", gb: "156" + state.prov + "0000", prov: state.prov };
    }
    if (state.level === "city") {
      if (state.city !== null && state.city !== undefined && state.city !== "") {
        return { kind: "city", gb: String(state.city), prov: state.prov };
      }
      // 直辖市/特别行政区：level 为 city 但 city 为空，展示的是全省范围
      return { kind: "province", gb: "156" + state.prov + "0000", prov: state.prov };
    }
    return { kind: "country" };
  }

  function cropRegionRecord(cropKey, region) {
    var crops = (ADMIN_INDEX && ADMIN_INDEX.crops) || {};
    var c = crops[cropKey];
    if (!c) return null;
    if (region.kind === "country") return c.provinces || {};
    if (region.kind === "province") {
      return (c.provinces && c.provinces[region.gb]) || null;
    }
    var doc = ADMIN_PROV[region.prov];
    var cc = doc && doc.crops && doc.crops[cropKey];
    if (!doc || !doc.crops) {
      // 省域统计尚未加载完成时先按省级记录判断，加载完成后会再次刷新选项
      return (c.provinces && c.provinces["156" + region.prov + "0000"]) || null;
    }
    if (!cc) return null;
    if (region.kind === "city") return (cc.cities && cc.cities[region.gb]) || null;
    if (region.kind === "county") return (cc.counties && cc.counties[region.gb]) || null;
    return null;
  }

  function cropInSeasonInRegion(cropKey, region) {
    var rec = cropRegionRecord(cropKey, region);
    if (region.kind === "country") {
      if (!rec) return false;
      for (var gb in rec) {
        if (Object.prototype.hasOwnProperty.call(rec, gb)) {
          var r = rec[gb];
          if (r && r.reason !== "off_season") return true;
        }
      }
      return false;
    }
    return !!rec && rec.reason !== "off_season";
  }

  function activeCropsInView() {
    var crops = (ADMIN_INDEX && ADMIN_INDEX.crops) || {};
    var order = CROP_ORDER.map(function (p) { return p[0]; });
    Object.keys(crops).forEach(function (k) {
      if (order.indexOf(k) < 0) order.push(k);
    });
    // 基础数据未就绪时保留原下拉列表，避免首屏闪成占位文案
    if (!Object.keys(crops).length) return order.slice();
    var region = currentViewRegion();
    return order.filter(function (k) { return cropInSeasonInRegion(k, region); });
  }

  function hasActiveCropInView() {
    return !VIEW_ACTIVE_CROPS || VIEW_ACTIVE_CROPS.indexOf(curCrop) >= 0;
  }

  function populateCropSelect() {
    var sel = document.getElementById("mainCrop");
    if (!sel) return;
    var crops = (ADMIN_INDEX && ADMIN_INDEX.crops) || {};
    var names = {};
    Object.keys(crops).forEach(function (k) {
      names[k] = crops[k].name || (CROP_NAMES[k] || k);
    });
    var active = activeCropsInView();
    VIEW_ACTIVE_CROPS = active;
    var changed = false;
    if (active.length) {
      if (active.indexOf(curCrop) < 0) {
        curCrop = active[0];
        changed = true;
      }
      curCropName = names[curCrop] || CROP_NAMES[curCrop] || curCrop;
      if (changed) rebuildRecords();
      sel.disabled = false;
      sel.title = "仅显示当前地图区域本旬处于生长期的作物";
      sel.innerHTML = active.map(function (k) {
        var nm = names[k] || CROP_NAMES[k] || k;
        return '<option value="' + escapeHtml(k) + '">' + escapeHtml(nm) + "</option>";
      }).join("");
      sel.value = curCrop;
    } else {
      curCropName = names[curCrop] || CROP_NAMES[curCrop] || curCrop;
      sel.disabled = true;
      sel.title = "当前地图区域本旬暂无处于生长期的作物，可切换旬期或返回上级区域";
      sel.innerHTML = '<option value="">暂无生长期作物</option>';
      sel.value = "";
    }
    if (changed) {
      window.dispatchEvent(new CustomEvent("cropchange", { detail: { crop: curCrop, name: curCropName } }));
    }
    renderMeta();
    if (!sel._nqBound) {
      sel._nqBound = true;
      sel.addEventListener("change", function () {
        if (!sel.value) return;
        curCrop = sel.value;
        var c = (ADMIN_INDEX && ADMIN_INDEX.crops && ADMIN_INDEX.crops[curCrop]) || {};
        curCropName = c.name || CROP_NAMES[curCrop] || curCrop;
        rebuildRecords();
        renderMeta();
        render();
        window.dispatchEvent(new CustomEvent("cropchange", { detail: { crop: curCrop, name: curCropName } }));
      });
    }
  }

  function render() {
    if (!DATA.province) return;
    var feats = viewFeatures();
    if (!feats.length && state.level === "city" && state.selected) {
      // 选中的县级要素不存在时先退回该市全部县级
      state.selected = null; state.countyName = "";
      feats = viewFeatures();
    }
    if (!feats.length) {
      if (state.level === "city") {
        // 该市在县级边界里没有任何匹配要素：退回市级视图，避免显示成“全省县级”
        state.level = "province"; state.city = null; state.cityName = ""; state.selected = null; state.countyName = "";
      } else if (state.level === "province") {
        state.level = "country"; state.prov = null; state.provName = ""; state.selected = null; state.countyName = "";
      }
      feats = viewFeatures();
    }

    // 下拉选项随“当前地图区域 + 旬期”变化：只保留本区域处于生长期的作物
    populateCropSelect();
    var fc = { type: "FeatureCollection", features: feats };
    echarts.registerMap(MAP_NAME, fc);

    var data = feats.map(function (f) {
      var p = f.properties || {};
      var nm = p.name || p.gb || "未命名";
      var rec = MAOQING[p.gb];
      var sel = p.gb && p.gb === state.selected;
      var missing = !rec || rec.value == null;
      var reason = rec ? (rec.reason || "") : "";
      var noS2 = !!(rec && reason === "no_valid_s2_pixel");
      return {
        name: nm,
        value: rec && rec.value != null ? rec.value : null,
        grade: rec ? rec.grade : null,
        gb: p.gb,
        level: rec ? rec.level : null,
        valid_px: rec ? rec.valid_px : null,
        prior_px: rec ? rec.prior_px : null,
        area_wanmu: rec ? rec.area_wanmu : null,
        prior_area_wanmu: rec ? rec.prior_area_wanmu : null,
        no_data: rec ? !!rec.no_data : false,
        reason: reason,
        n_counties: rec ? rec.n_counties : null,
        n_valid: rec ? rec.n_valid : null,
        missing: missing,
        itemStyle: {
          areaColor: noS2 ? "rgba(148,163,184,0.32)" : "rgba(0,0,0,0)",
          borderColor: sel ? "#020617" : "#0f172a",
          borderWidth: sel ? 1.5 :
            (state.level === "country" ? 0.7 : (state.level === "province" ? 1.0 : 0.6))
        }
      };
    });
    lastData = data;
    lastFeatures = feats;

    var stageW = mapEl.clientWidth || 600;
    var stageH = mapEl.clientHeight || 400;
    var geoAspect;
    var mapBBox;
    if (state.level === "country") {
      geoAspect = (135.5 - 73) / (54 - 15);
      mapBBox = [[73, 15], [135.5, 54]];
    } else {
      var bb = lonLatBounds(feats);
      geoAspect = (bb && bb.latMax > bb.latMin)
        ? (bb.lonMax - bb.lonMin) / (bb.latMax - bb.latMin) : 1.5;
      mapBBox = bb ? [[bb.lonMin, bb.latMin], [bb.lonMax, bb.latMax]] : [[73, 15], [135.5, 54]];
    }
    if (!isFinite(geoAspect) || geoAspect <= 0) geoAspect = 1.5;
    // ECharts 地图纵向比例 = 经纬宽高比 × aspectScale；0.75 为标准中国地图比例
    var mapAspect = geoAspect * 0.75;
    var mapSize = mapAspect >= 1
      ? Math.min(stageW, stageH * mapAspect)
      : Math.min(stageH, stageW / mapAspect);
    var mapCenter = ["50%", "50%"];
    if (window.NQMapFit) {
      var fit = window.NQMapFit.layout({
        W: stageW, H: stageH, aspect: mapAspect, bbox: mapBBox, features: feats,
        overlays: window.NQMapFit.overlays(mapEl, ["#mapLegend", "#mapSouthInset"], document, 4),
        pad: 4
      });
      mapSize = fit.size;
      mapCenter = fit.center;
    }

    var mapSeries = {
      name: "分作物像元级长势",
      type: "map",
      map: MAP_NAME,
      roam: true,
      zoom: 1,
      layoutCenter: mapCenter,
      layoutSize: Math.round(mapSize),
      aspectScale: 0.75,
      scaleLimit: { min: 0.8, max: 20 },
      label: { show: false },
      itemStyle: {
        areaColor: "#f3f6f2",
        borderColor: "#0f172a",
        borderWidth: state.level === "country" ? 0.7 : (state.level === "province" ? 1.0 : 0.6)
      },
      emphasis: {
        itemStyle: { areaColor: "rgba(37,99,235,0.16)", borderColor: "#020617", borderWidth: 1.4 }
      },
      select: { disabled: true },
      data: data
    };
    // 全国视图只框定大陆 + 海南岛 + 台湾，避免南海诸岛把主体压到上方、四周留白过多
    if (state.level === "country") {
      mapSeries.boundingCoords = [[73, 15], [135.5, 54]];
    }

    var option = {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(21,36,28,0.92)",
        borderWidth: 0,
        textStyle: { color: "#fff", fontSize: 12 },
        formatter: function (p) {
          if (!hasActiveCropInView()) {
            return "<b>" + escapeHtml(p.name || "") + "</b><br/>当前地图区域本旬暂无处于生长期的作物";
          }
          var d = p.data || {};
          if (!d.gb) return "<b>" + p.name + "</b>";
          if (d.value == null) {
            var ek = emptyKind(d);
            var noDataMsg = ek === "off"
              ? "该作物处于非生长期"
              : (ek === "s2"
                ? "无有效 S2/HLS 像元（云/雪遮挡或缺景）"
                : "无该作物稳定种植分布");
            return "<b>" + p.name + "</b>" + (d.level ? "（" + regionLevelName(d.level) + "）" : "") +
              "<br/>作物：" + escapeHtml(curCropName) + "<br/>" + noDataMsg +
              '<br/><span style="opacity:.75">' + adminCodeLine(d.gb, d.level) + "</span>";
          }
          var g = gradeOf(d) || { key: "—", color: "#7c8b81" };
          var extra = d.level === "county"
            ? "（有值像元 " + d.valid_px + " 个）"
            : "（" + d.n_valid + " 个有值县均值）";
          return "<b>" + p.name + "</b>（" + regionLevelName(d.level) + "）" +
            "<br/>作物：" + escapeHtml(curCropName) +
            "<br/>长势等级：<span style='color:" + g.color + "'>" + g.key + "</span>" +
            "<br/>均值 P：<b>" + fmtDiff(d.value) + "</b> " + extra +
            "<br/>" + adminCodeLine(d.gb, d.level);
        }
      },
      series: [mapSeries]
    };

    chart.setOption(option, true);
    var statData = currentStatData();
    var activeCrop = hasActiveCropInView();
    renderStat(activeCrop ? statData : []);
    renderLegend(activeCrop ? statData : []);
    renderRank(activeCrop ? statData : []);
    renderCrumbs();
    syncLayerButtons();
    document.getElementById("btnUp").hidden = state.level === "country" && !btDrill;
    scheduleLabels();
    renderInset();
    drawPixelOverlay();
    setTimeout(drawPixelOverlay, 60);
  }

  function resetTo(level) {
    locateSeq++;
    btDrill = false;
    if (level === "country") {
      state = { level: "country", prov: null, provName: "", city: null, cityName: "", selected: null, countyName: "" };
      emitSelect("", "全国", "country");
    } else if (level === "province") {
      state.level = "province"; state.city = null; state.cityName = ""; state.selected = null; state.countyName = "";
    }
    render();
  }

  // 取消县级选中，恢复该市（或直辖市）全部区县
  function clearSelected() {
    state.selected = null; state.countyName = "";
    render();
  }

  // 下钻到指定省份（地图点击、全国省级列表、搜索共用）
  function selectProvince(gb, name) {
    locateSeq++;
    btDrill = false;
    var prov = provCode(gb);
    var direct = !!DIRECT_COUNTY_PROV[prov];
    if (state.level !== "country") {
      state = { level: "country", prov: null, provName: "", city: null, cityName: "", selected: null, countyName: "" };
    }
    withData(direct ? "county" : "city", prov, function () {
      emitSelect(gb, name, "province");
      state.prov = prov; state.provName = name;
      state.selected = null; state.countyName = "";
      state.level = direct ? "city" : "province";
      state.city = null; state.cityName = "";
      render();
    });
  }

  function activateRegion(gb, name) {
    if (!gb) return;
    locateSeq++;
    if (btDrill) {
      // 兵团层：点击师市进入该师市 county 视图（师市即县级单元，下辖为团场）
      if (BT_RECORDS[gb]) enterBtCity(gb, name);
      return;
    }
    if (state.level === "country") {
      selectProvince(gb, name);
    } else if (state.level === "province") {
      withData("county", provCode(gb), function () {
        emitSelect(gb, name, "city");
        state.level = "city"; state.city = gb; state.cityName = name;
        state.selected = null; state.countyName = "";
        render();
      });
    } else {
      // 县级为最末级：选中后地图仅保留该区县
      state.selected = gb; state.countyName = name;
      emitSelect(gb, name, "county");
      render();
    }
  }

  // 把搜索到的 9 位行政区代码解析成当前省 city 边界里的市级要素 gb：
// 普通地级市用 7 位前缀 + 00，省直辖县级市/县直接用自身 gb（不再都归到 xx9000）。
  function resolveCityGb(prov, gb) {
    var feats = (DATA.city && DATA.city[prov] && DATA.city[prov].features) || [];
    var pref = gb.slice(0, 7) + "00";
    var i;
    for (i = 0; i < feats.length; i++) {
      if (gbOf(feats[i]) === gb) return gb;
    }
    for (i = 0; i < feats.length; i++) {
      if (gbOf(feats[i]) === pref) return pref;
    }
    return pref;
  }

  // 搜索定位：先显示省级市级边界（快），县级边界在后台加载后升级
  var locateSeq = 0;
  function locateRegion(gb, name, level) {
    if (!gb) return;
    if (level === "province") { selectProvince(gb, name); return; }
    var seq = ++locateSeq;
    var prov = provCode(gb);
    var provGb = "156" + prov + "0000";
    var provRec = (CENTROIDS && CENTROIDS[provGb]) || MAOQING[provGb] || null;
    var cityGb = gb.slice(0, 7) + "00";
    var cityRec = (CENTROIDS && CENTROIDS[cityGb]) || MAOQING[cityGb] || null;

    // 先用已加载的全国省界把目标省份高亮出来，避免等待市级/县级边界时地图毫无反馈
    state.prov = prov;
    state.provName = (provRec && provRec.name) || "";
    state.level = "country";
    state.city = null;
    state.cityName = "";
    state.selected = provGb;
    state.countyName = "";
    render();
    emitSelect(gb, name, level === "county" ? "county" : "city");

    // 直辖市/特别行政区没有“市级”这一层，直接按县级加载
    if (DIRECT_COUNTY_PROV[prov]) {
      state.city = null;
      state.cityName = "";
      state.level = "city";
      state.selected = level === "county" ? gb : null;
      state.countyName = level === "county" ? name : "";
      withData("county", prov, function () {
        if (seq !== locateSeq) return;
        render();
      });
      return;
    }

    // 市级边界小，先渲染出“已进入该市”的可见结果
    withData("city", prov, function () {
      if (seq !== locateSeq) return;
      var unitGb = resolveCityGb(prov, gb);
      var unitRec = MAOQING[unitGb] || null;
      state.level = "province";
      state.city = unitGb;
      state.cityName = (unitRec && unitRec.name) || (cityRec && cityRec.name) || name;
      state.selected = unitGb;
      state.countyName = "";
      render();
      // 县级边界较大，后台静默加载，加载期间保留市级预览，不盖 loading 遮罩
      Promise.all([ensureGeo("county", prov), ensureMaoqing(prov)]).then(function () {
        if (seq !== locateSeq) return;
        state.level = "city";
        if (level === "county") {
          state.selected = gb;
          state.countyName = name;
        } else {
          state.selected = null;
          state.countyName = "";
        }
        render();
      }).catch(function () {});
    }, true);
  }

  window.addEventListener("nq:selectprovince", function (ev) {
    var d = ev.detail || {};
    if (d.gb) selectProvince(d.gb, d.name);
  });

  chart.on("click", function (p) {
    if (btDrill) return;
    if (!p.data || !p.data.gb) return;
    activateRegion(p.data.gb, p.name);
  });

  // 缩放/拖动地图后，名称与指引线跟随重排
  chart.on("georoam", function () { scheduleLabels(); schedulePixelOverlay(); });

  document.getElementById("btnUp").addEventListener("click", function () {
    if (btDrill) { resetTo("country"); return; }
    if (state.level === "county" && state.provName === "兵团") { backToBingtuan(); return; }
    if (state.level === "city") {
      if (state.selected) clearSelected();
      else if (state.city === null) resetTo("country");
      else resetTo("province");
    } else if (state.level === "province") resetTo("country");
  });

  // ---------- 图层 / 标签 / 排行交互 ----------

  function syncLayerButtons() {
    var sel = document.getElementById("mainCrop");
    if (sel && !sel.disabled && sel.value !== curCrop) sel.value = curCrop;
  }

  // 异常与排行 KPI：点击展开完整明细
  var rankPopover = document.getElementById("rankPopover");

  function setRankPopover(open) {
    rankPopover.hidden = !open;
    var btn = document.querySelector("[data-rank-toggle]");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    scheduleLabels();
  }

  document.getElementById("statBar").addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-rank-toggle]") : null;
    if (!b) return;
    setRankPopover(rankPopover.hidden);
  });

  document.addEventListener("click", function (e) {
    if (rankPopover.hidden) return;
    if (e.target.closest && (e.target.closest("[data-rank-toggle]") || rankPopover.contains(e.target))) return;
    setRankPopover(false);
  });

  document.getElementById("rankTabs").addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest(".rank-tab") : null;
    if (!b) return;
    rankTab = b.getAttribute("data-tab") || "improve";
    renderRank(currentStatData());
  });

  document.getElementById("rankList").addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest(".rank-item") : null;
    if (!b) return;
    activateRegion(b.getAttribute("data-gb"), b.getAttribute("data-name"));
  });

  // ---------- 搜索 ----------

  var searchInput = document.getElementById("mapSearch");
  var searchDrop = document.getElementById("searchDrop");
  var searchWrap = document.getElementById("mapSearchWrap");

  function hideSearchDrop() {
    searchDrop.hidden = true;
    searchDrop.innerHTML = "";
  }

  function loadCentroids() {
    if (CENTROIDS_LIST) return Promise.resolve(CENTROIDS_LIST);
    if (!CENTROIDS_P) {
      CENTROIDS_P = NQData.centroids().then(function (j) {
        CENTROIDS = j || {};
        var list = [];
        for (var gb in CENTROIDS) {
          if (!Object.prototype.hasOwnProperty.call(CENTROIDS, gb)) continue;
          var v = CENTROIDS[gb] || {};
          if (!v.name) continue;
          list.push({ gb: gb, name: v.name, level: v.level || "", norm: normName(v.name) });
        }
        list.sort(function (a, b) { return a.name.localeCompare(b.name, "zh"); });
        CENTROIDS_LIST = list;
        return list;
      }).catch(function (e) { CENTROIDS_P = null; throw e; });
    }
    return CENTROIDS_P;
  }

  function currentItemLevel() {
    return state.level === "country" ? "province" : (state.level === "province" ? "city" : "county");
  }

  function localSearch(q) {
    var lv = currentItemLevel();
    var hits = [];
    for (var i = 0; i < lastData.length && hits.length < 8; i++) {
      if ((lastData[i].name || "").indexOf(q) >= 0) {
        hits.push({ gb: lastData[i].gb, name: lastData[i].name, level: lv });
      }
    }
    return hits;
  }

  function showHits(hits, q) {
    if (!hits.length) {
      searchDrop.hidden = false;
      searchDrop.innerHTML = '<div class="sd-empty">未找到「' + escapeHtml(q) + "」</div>";
      return;
    }
    var lvNames = { province: "省级", city: "市级", county: "县级" };
    searchDrop.innerHTML = hits.map(function (it) {
      return '<button type="button" class="sd-item" data-gb="' + escapeHtml(it.gb) +
        '" data-name="' + escapeHtml(it.name) + '" data-level="' + it.level + '">' +
        '<span class="sd-name">' + escapeHtml(it.name) + "</span>" +
        '<span class="sd-lv">' + (lvNames[it.level] || "") + "</span></button>";
    }).join("");
    searchDrop.hidden = false;
  }

  function renderSearchResults(q) {
    if (!q) { hideSearchDrop(); return; }
    if (!CENTROIDS_LIST) {
      searchDrop.hidden = false;
      searchDrop.innerHTML = '<div class="sd-empty">正在加载行政区索引…</div>';
      loadCentroids().then(function () {
        if (searchInput.value.trim() === q) renderSearchResults(q);
      }).catch(function () {
        showHits(localSearch(q), q);
      });
      return;
    }
    var nq = normName(q);
    var hits = [];
    var lvRank = { province: 0, city: 1, county: 2 };
    for (var i = 0; i < CENTROIDS_LIST.length && hits.length < 60; i++) {
      if (CENTROIDS_LIST[i].norm.indexOf(nq) >= 0) hits.push(CENTROIDS_LIST[i]);
    }
    hits.sort(function (a, b) {
      // 原名称完全一致最优先：输入“黄山区”应先命中黄山区，而不是同名的黄山市。
      var an = a.name === q ? 0 : 1;
      var bn = b.name === q ? 0 : 1;
      // 完全同名优先：输入“河南省”应先命中河南省，而不是“河南蒙古族自治县”。
      var ae = a.norm === nq ? 0 : 1;
      var be = b.norm === nq ? 0 : 1;
      var ap = a.norm.indexOf(nq) === 0 ? 0 : 1;
      var bp = b.norm.indexOf(nq) === 0 ? 0 : 1;
      return an - bn || ae - be || ap - bp || (lvRank[a.level] || 9) - (lvRank[b.level] || 9) ||
        a.norm.length - b.norm.length;
    });
    showHits(hits.slice(0, 8), q);
    prefetchForHits(hits);
  }

  // 输入阶段就预取可能命中的整省县级边界与苗情，点击/回车时不再等十几秒
  function prefetchForHits(hits) {
    var seen = {};
    for (var i = 0; i < hits.length && i < 6; i++) {
      var it = hits[i];
      if (!it || it.level === "province") continue;
      var prov = provCode(it.gb);
      if (!prov || seen[prov]) continue;
      seen[prov] = 1;
      ensureGeo("city", prov).catch(function () {});
      ensureGeo("county", prov).catch(function () {});
      ensureMaoqing(prov).catch(function () {});
    }
  }

  searchInput.addEventListener("focus", function () {
    loadCentroids().catch(function () {});
    if (searchInput.value.trim()) renderSearchResults(searchInput.value.trim());
  });
  searchInput.addEventListener("input", function () {
    renderSearchResults(searchInput.value.trim());
  });
  searchInput.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { hideSearchDrop(); searchInput.blur(); return; }
    if (e.key !== "Enter") return;
    var q = searchInput.value.trim();
    if (!q) return;
    e.preventDefault();
    var chooseFirst = function () {
      var b = searchDrop.querySelector(".sd-item");
      if (b) {
        var gb = b.getAttribute("data-gb");
        var nm = b.getAttribute("data-name");
        var lv = b.getAttribute("data-level");
        searchInput.value = "";
        hideSearchDrop();
        searchInput.blur();
        if (gb) locateRegion(gb, nm, lv);
        return;
      }
      showHits(localSearch(q), q);
    };
    if (!CENTROIDS_LIST) {
      loadCentroids().then(function () {
        if (searchInput.value.trim() !== q) return;
        renderSearchResults(q);
        chooseFirst();
      }).catch(function () { chooseFirst(); });
      return;
    }
    renderSearchResults(q);
    chooseFirst();
  });
  searchInput.addEventListener("blur", function () {
    setTimeout(hideSearchDrop, 140);
  });
  searchDrop.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest(".sd-item") : null;
    if (!b) return;
    var gb = b.getAttribute("data-gb");
    var name = b.getAttribute("data-name");
    var lv = b.getAttribute("data-level");
    hideSearchDrop();
    searchInput.value = "";
    searchInput.blur();
    locateRegion(gb, name, lv);
  });
  document.addEventListener("click", function (e) {
    if (searchWrap && !searchWrap.contains(e.target)) hideSearchDrop();
  });

  document.getElementById("btnResetView").addEventListener("click", function () {
    hideSearchDrop();
    searchInput.value = "";
    rankTab = "improve";
    resetTo("country");
  });

  // ---------- 数据快照 ----------

  function renderMeta() {
    var periodEl = document.getElementById("maoPeriod");
    if (periodEl) {
      if (!ADMIN_INDEX) {
        periodEl.textContent = "分作物长势加载中…";
      } else {
        var yr = ADMIN_INDEX.year || (PIXEL_META && PIXEL_META.year) || "";
        var py = ADMIN_INDEX.prev_year || (PIXEL_META && PIXEL_META.prev_year) || "";
        var wc = fmtWindow(ADMIN_INDEX.window_primary || ADMIN_INDEX.window_cur || ADMIN_INDEX.window || "");
        var wp = fmtWindow(ADMIN_INDEX.window_prev || "");
        var mixedWin = false;
        if (PIXEL_META) {
          if ((Number(PIXEL_META.window_pad_days) || 0) > 0) mixedWin = true;
          var pm = PIXEL_META.provinces || {};
          for (var pk in pm) { if (pm[pk] && (Number(pm[pk].window_pad_days) || 0) > 0) { mixedWin = true; break; } }
        }
        periodEl.textContent = (hasActiveCropInView() ? curCropName + " · " : "当前区域暂无生长期作物 · ") + yr + " " + wc +
          (wp ? (" vs " + py + " " + wp) : (py ? (" vs " + py + " 同期") : "")) +
          (mixedWin ? " · 部分省份仍为旧版邻窗结果（严格时段重算未完成）" : "");
      }
    }

    var freshEl = document.getElementById("dataFresh");
    if (!freshEl) return;
    var gen = (ADMIN_INDEX && (ADMIN_INDEX.crop_pixel_generated_at || ADMIN_INDEX.generated_at)) ||
      (PIXEL_META && (PIXEL_META.crop_pixel_generated_at || PIXEL_META.generated_at));
    if (!gen) {
      freshEl.textContent = "数据更新时间未知";
      freshEl.className = "data-fresh warn";
      return;
    }
    var t = new Date(gen);
    var days = isNaN(t.getTime()) ? null : Math.floor((Date.now() - t.getTime()) / 86400000);
    freshEl.textContent = String(gen).slice(5, 10) +
      (days == null ? "" : (days > 0 ? "（" + days + " 天前）" : "（今日）"));
    freshEl.title = "分作物像元级长势数据生成时间，不是实时流；页面每 6 小时自动检查更新，也可点右上角刷新";
    freshEl.className = "data-fresh" + (days != null && days >= 2 ? " warn" : "");
    if (days != null && days >= 2) freshEl.textContent += " · 每6小时自动检查";
  }

  chart.showLoading({ text: "加载省级边界…", color: "#1f7a4d", textColor: "#5c6b61", maskColor: "rgba(255,255,255,0.7)" });

  // 先出省界底图，再叠加苗情颜色，避免等待数据期间白屏
  loadGeo(FILES.province)
    .then(function (gj) {
      DATA.province = gj;
      chart.hideLoading();
      render();
      window.dispatchEvent(new Event("mapready"));
    })
    .catch(function (e) {
      chart.hideLoading();
      mapEl.innerHTML =
        '<p style="color:#e03131;font-size:13px;text-align:center;padding:30px">省级边界加载失败：' +
        (e && e.message) + "</p>";
    });

  // 南海诸岛附图（与主图解耦，加载失败不影响主图）
  if (insetEl) {
    loadGeo(FILES.southSea, true)
      .then(function (gj) {
        insetGeo = gj;
        renderInset();
      })
      .catch(function (e) {
        insetEl.style.display = "none";
        console.warn("南海诸岛附图加载失败：", e);
      });
  }

  populateCropSelect();

  // ---------- 期次追溯（严格时段：上/中/下旬 + 上半月/下半月；默认上一旬） ----------
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function parsePeriod(key) {
    var m = /^(\d{4})-(\d{2})-(1|2|3|H1|H2)$/.exec(String(key || ""));
    return m ? { y: Number(m[1]), m: Number(m[2]), x: m[3] } : null;
  }
  function periodKeyOf(y, m, x) { return String(y) + "-" + pad2(m) + "-" + x; }
  function periodLabel(key) {
    var p = parsePeriod(key);
    if (!p) return key || "";
    var names = { "1": "上旬", "2": "中旬", "3": "下旬", "H1": "上半月", "H2": "下半月" };
    return p.y + "年" + p.m + "月" + (names[p.x] || "");
  }
  function periodStartTime(key) {
    var p = parsePeriod(key);
    if (!p) return 0;
    if (p.x === "1" || p.x === "H1") return new Date(p.y, p.m - 1, 1).getTime();
    if (p.x === "2") return new Date(p.y, p.m - 1, 11).getTime();
    if (p.x === "H2") return new Date(p.y, p.m - 1, 16).getTime();
    return new Date(p.y, p.m - 1, 21).getTime();
  }
  function latestPeriodKey() {
    var d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    if (day <= 10) return m === 1 ? periodKeyOf(y - 1, 12, 3) : periodKeyOf(y, m - 1, 3);
    if (day <= 20) return periodKeyOf(y, m, 1);
    return periodKeyOf(y, m, 2);
  }
  function periodEndTime(key) {
    var p = parsePeriod(key);
    if (!p) return 0;
    if (p.x === "1") return new Date(p.y, p.m - 1, 11).getTime();
    if (p.x === "2") return new Date(p.y, p.m - 1, 21).getTime();
    if (p.x === "H1") return new Date(p.y, p.m - 1, 16).getTime();
    if (p.x === "H2") return new Date(p.y, p.m, 1).getTime();
    return new Date(p.y, p.m, 1).getTime();
  }
  function isPeriodFinished(key) {
    var t = periodEndTime(key);
    return !!t && Date.now() >= t;
  }
  function setPeriodStatus(text, warn, title) {
    var el = document.getElementById("periodHint");
    if (!el) return;
    el.textContent = text || "";
    el.title = title || text || "";
    el.className = "period-hint" + (warn ? " warn" : "");
  }
  function setPeriodControls(key) {
    var p = parsePeriod(key);
    var monthEl = document.getElementById("periodMonth");
    var xunEl = document.getElementById("periodXun");
    if (!p) return;
    if (monthEl) monthEl.value = p.y + "-" + pad2(p.m);
    if (xunEl) xunEl.value = String(p.x);
  }
  function readPeriodControls() {
    var monthEl = document.getElementById("periodMonth");
    var xunEl = document.getElementById("periodXun");
    if (!monthEl || !monthEl.value || !xunEl) return "";
    return monthEl.value + "-" + xunEl.value;
  }
  function resolvePeriodBases(key) {
    var out = [];
    function add(u) {
      if (u && typeof u === "string" && out.indexOf(u) < 0) out.push(u);
    }
    var m = PERIOD_MANIFEST || {};
    var e = m.periods && m.periods[key];
    if (key === m.latest) {
      // 最新期：同源站点优先 → 同源相对路径 → GitHub raw 兜底
      add(m.latest_base);
      add(m.latest_fallback);
      add("data/pixel-growth/");
      if (m.raw_base && m.latest) add(m.raw_base + m.latest + "/");
      if (e) { add(e.fallback_base); }
    } else if (e) {
      // 历史期：CNB/R2 镜像同源目录优先 → GitHub raw 兜底
      add(e.base);
      add(e.fallback_base);
      if (m.history_base) add(m.history_base + key + "/");
      if (m.history_fallback_base) add(m.history_fallback_base + key + "/");
      if (m.raw_base) add(m.raw_base + key + "/");
    }
    if (!out.length && key === CURRENT_PERIOD) add(NQData.pixelSource());
    if (!out.length && m.raw_base && m.latest) add(m.raw_base + m.latest + "/");
    if (!out.length) add("data/pixel-growth/");
    return out;
  }
  // 统一最新期 URL 版本参数，避免历史清单 updated_at 与 period.generated_at 不一致导致重复拉取
  function periodVerKey(m, key) {
    var e = m && m.periods && m.periods[key];
    return (e && e.generated_at) || (m && m.updated_at) || key || "";
  }
  function resolvePeriodBase(key) {
    var arr = resolvePeriodBases(key);
    return arr.length ? arr[0] : null;
  }
  function resetPixelCaches() {
    PIXEL_META = null;
    ADMIN_INDEX = null;
    ADMIN_PROV = {};
    ADMIN_LOADING = {};
    rasterCache = {};
    rasterLoading = {};
    metaReady = false;
  }
  function applyPeriod(key, base, verKey, forceReload) {
    if (PERIOD_BUSY) return Promise.resolve(false);
    var bases = Array.isArray(base) ? base.slice() : [base];
    bases = bases.filter(function (u, i, a) { return u && a.indexOf(u) === i; });
    if (!bases.length) bases = resolvePeriodBases(key);
    return new Promise(function (resolve) {
      var prevPeriod = CURRENT_PERIOD;
      var prevBase = NQData.pixelSource();
      var bi = 0;
      var lastErr = null;
      PERIOD_BUSY = true;
      function tryNext() {
        if (bi >= bases.length) return Promise.reject(lastErr || new Error("无可用数据源"));
        var cand = bases[bi++];
        if (bi > 1) setPeriodStatus("当前源不可用，尝试备用源（" + (bi - 1) + "/" + bases.length + "）…", false);
        else setPeriodStatus("加载 " + periodLabel(key) + "…", false);
        NQData.setPixelSource(cand, verKey || key, !!forceReload);
        resetPixelCaches();
        return loadFoundation().then(function () {
          if (PIXEL_META && PIXEL_META.period && key && PIXEL_META.period !== key) {
            throw new Error("期次不匹配：" + PIXEL_META.period + " != " + key);
          }
          CURRENT_PERIOD = (PIXEL_META && PIXEL_META.period) || key;
          var lvl = state.level, prov = state.prov;
          if (lvl !== "country" && prov) {
            return ensureMaoqing(prov).then(function () { render(); });
          }
          render();
          return null;
        }).catch(function (e) {
          lastErr = e;
          console.warn("期次数据源失败，切换候选：", key, cand, e);
          return tryNext();
        });
      }
      tryNext().then(function () {
        PERIOD_BUSY = false;
        setPeriodControls(CURRENT_PERIOD);
        setPeriodStatus("", false);
        emitPeriodChange();
        resolve(true);
      }).catch(function (e) {
        PERIOD_BUSY = false;
        console.warn("期次加载失败：", key, e);
        setPeriodStatus("加载失败，已恢复上期结果", true);
        if (prevPeriod) {
          var restoreBases = [];
          if (prevBase) restoreBases.push(prevBase);
          var localLatest = "data/pixel-growth/";
          if (restoreBases.indexOf(localLatest) < 0) restoreBases.push(localLatest);
          var ri = 0;
          function tryRestore() {
            if (ri >= restoreBases.length) { setPeriodControls(prevPeriod); resolve(false); return; }
            var rb = restoreBases[ri++];
            NQData.setPixelSource(rb, prevPeriod);
            resetPixelCaches();
            loadFoundation().then(function () {
              CURRENT_PERIOD = (PIXEL_META && PIXEL_META.period) || prevPeriod;
              setPeriodControls(CURRENT_PERIOD);
              var lvl = state.level, prov = state.prov;
              if (lvl !== "country" && prov) {
                return ensureMaoqing(prov).then(function () { render(); emitPeriodChange(); resolve(false); });
              }
              render();
              emitPeriodChange();
              resolve(false);
            }).catch(function () { tryRestore(); });
          }
          tryRestore();
        } else {
          setPeriodControls(prevPeriod || latestPeriodKey());
          resolve(false);
        }
      });
    });
  }
  function stopPeriodPoll() {
    if (PERIOD_POLL) { clearInterval(PERIOD_POLL); PERIOD_POLL = 0; }
  }
  function pollPeriodReady(key) {
    stopPeriodPoll();
    var tries = 0;
    PERIOD_POLL = setInterval(function () {
      tries += 1;
      NQData.pixelHistory().then(function (m) {
        if (!m) return;
        PERIOD_MANIFEST = m;
        if (key !== PERIOD_PENDING) { stopPeriodPoll(); return; }
        var e = m.periods && m.periods[key];
        if (!e || !e.base) {
          if (tries >= 180) {
            stopPeriodPoll();
            setPeriodStatus("该期已转入后台自动补算，完成后刷新页面即可查看", true);
          }
          return;
        }
        stopPeriodPoll();
        PERIOD_PENDING = null;
        applyPeriod(key, resolvePeriodBases(key), e.generated_at);
      });
    }, 20000);
  }
  function requestBackfill(key) {
    var ep = PERIOD_MANIFEST && PERIOD_MANIFEST.worker_endpoint;
    if (!ep) {
      setPeriodStatus("该旬暂无结果（未配置自动补算）", true);
      return false;
    }
    PERIOD_PENDING = key;
    setPeriodStatus("该旬暂无结果，已转入后台自动补算…", true, "该旬暂无结果，平台后台会自动补算，完成后自动加载");
    fetch(ep + (ep.indexOf("?") >= 0 ? "&" : "?") + "period=" + encodeURIComponent(key),
          { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      if (j && (j.status === "ready" || j.status === "exists")) {
        NQData.pixelHistory().then(function (m) { PERIOD_MANIFEST = m || PERIOD_MANIFEST; });
      }
    }).catch(function (e) {
      console.warn("补算申请失败：", e);
      setPeriodStatus("补算申请失败，请稍后再试", true);
      if (/^HTTP 4\d\d/.test(String(e && e.message || ""))) {
        stopPeriodPoll();
        PERIOD_PENDING = null;
      }
    });
    pollPeriodReady(key);
    return true;
  }
  function goPeriod(key) {
    if (!parsePeriod(key)) return;
    if (periodStartTime(key) < new Date(2016, 0, 1).getTime()) {
      setPeriodStatus("仅支持 2016 年 1 月及之后、已结束的旬/半月时段", true);
      setPeriodControls(CURRENT_PERIOD || latestPeriodKey());
      return;
    }
    if (!isPeriodFinished(key)) {
      setPeriodStatus("该时段尚未结束", true);
      setPeriodControls(CURRENT_PERIOD || latestPeriodKey());
      return;
    }
    if (PERIOD_PENDING && key !== PERIOD_PENDING) {
      stopPeriodPoll();
      PERIOD_PENDING = null;
    }
    if (key === CURRENT_PERIOD && !PERIOD_BUSY) {
      setPeriodControls(key);
      setPeriodStatus("", false);
      return;
    }
    var bases = resolvePeriodBases(key);
    var entry = PERIOD_MANIFEST && PERIOD_MANIFEST.periods && PERIOD_MANIFEST.periods[key];
    if (!bases.length) {
      if (!requestBackfill(key)) setPeriodControls(CURRENT_PERIOD || latestPeriodKey());
      return;
    }
    // 若清单里没有该期（且最新期也不是它），先判断是否需要补算
    var known = entry || (PERIOD_MANIFEST && key === PERIOD_MANIFEST.latest);
    if (!known) {
      if (!requestBackfill(key)) setPeriodControls(CURRENT_PERIOD || latestPeriodKey());
      return;
    }
    applyPeriod(key, bases, entry && entry.generated_at);
  }
  function bindPeriodControls() {
    var monthEl = document.getElementById("periodMonth");
    var xunEl = document.getElementById("periodXun");
    var btnGet = document.getElementById("periodLatest");
    function onPick() {
      // 只选择不立即请求；由“获取”按钮加载所选旬，避免中途切换月份/旬触发误补算
      if (PERIOD_PENDING) stopPeriodPoll();
      PERIOD_PENDING = null;
    }
    if (monthEl) monthEl.addEventListener("change", onPick);
    if (xunEl) xunEl.addEventListener("change", onPick);
    if (btnGet) btnGet.addEventListener("click", function () {
      var key = readPeriodControls();
      if (key) goPeriod(key);
    });
  }
  // 右上角“刷新”按钮调用：重新读期次清单并切到最新旬，而不是停留在历史追溯期
  function refreshLatestPeriod() {
    stopPeriodPoll();
    PERIOD_PENDING = null;
    return NQData.pixelHistory().then(function (m) {
      if (m) PERIOD_MANIFEST = m;
      var latest = (m && m.latest) || latestPeriodKey();
      var e = m && m.periods && m.periods[latest];
      return applyPeriod(latest, resolvePeriodBases(latest), periodVerKey(m, latest) || latest, true);
    }).catch(function (e) {
      console.warn("刷新最新旬失败：", e);
      setPeriodStatus("刷新失败，请稍后重试", true);
    });
  }
  bindPeriodControls();
  window.NQMapRefreshLatest = refreshLatestPeriod;
  function emitPeriodChange() {
    window.dispatchEvent(new CustomEvent("periodchange", { detail: { period: CURRENT_PERIOD || "" } }));
  }

  function loadFoundation() {
    return Promise.all([NQData.pixelMeta(), NQData.pixelAdminIndex()]).then(function (res) {
      PIXEL_META = res[0] || {};
      ADMIN_INDEX = res[1] || {};
      metaReady = true;
      rebuildRecords();
      populateCropSelect();
      renderMeta();
      render();
    });
  }

  // 先读期次清单：最新期先走同源站点，失败再回退 GitHub raw / 本地最新期
  function bootLatest() {
    var m = PERIOD_MANIFEST || {};
    var key = (m && m.latest) || latestPeriodKey();
    var bases = resolvePeriodBases(key);
    var ver = periodVerKey(m, key);
    var bi = 0;
    function attempt() {
      if (bi >= bases.length) {
        console.warn("分作物像元级长势数据所有候选源均加载失败");
        metaReady = true;
        CURRENT_PERIOD = key;
        setPeriodControls(CURRENT_PERIOD);
        setPeriodStatus("数据源加载失败，请稍后刷新", true);
        renderMeta();
        render();
        return Promise.resolve();
      }
      var base = bases[bi++];
      if (bi > 1) setPeriodStatus("最新期同源失败，尝试备用源（" + (bi - 1) + "/" + bases.length + "）…", false);
      NQData.setPixelSource(base, ver, false);
      resetPixelCaches();
      return loadFoundation().then(function () {
        if (PIXEL_META && PIXEL_META.period && key && PIXEL_META.period !== key) {
          throw new Error("期次不匹配：" + PIXEL_META.period + " != " + key);
        }
        CURRENT_PERIOD = (PIXEL_META && PIXEL_META.period) || key;
        setPeriodControls(CURRENT_PERIOD);
        setPeriodStatus("", false);
        emitPeriodChange();
      }).catch(function (e) {
        console.warn("最新期数据源加载失败，切换候选：", base, e);
        return attempt();
      });
    }
    return attempt();
  }
  NQData.pixelHistory().then(function (m) {
    PERIOD_MANIFEST = m || null;
    if (m) {
      var lp = m.periods && m.periods[m.latest];
      var lb = resolvePeriodBases(m.latest)[0];
      if (lb) NQData.setPixelSource(lb, periodVerKey(m, m.latest) || m.latest || "");
      if (PERIOD_PENDING && m.periods) {
        var e = m.periods[PERIOD_PENDING];
        if (e && e.base) {
          var k = PERIOD_PENDING;
          stopPeriodPoll();
          PERIOD_PENDING = null;
          goPeriod(k);
        }
      }
    }
    return bootLatest();
  }).catch(function () {
    return bootLatest();
  });

  // 定时刷新：重新读取期次清单、像元 meta、省级索引与当前省份统计；若原来在看最新期，自动跟进新一期
  window.addEventListener("dataupdate", function () {
    if (PERIOD_BUSY) return;
    var oldLatest = PERIOD_MANIFEST && PERIOD_MANIFEST.latest;
    var curPeriod = CURRENT_PERIOD || (PIXEL_META && PIXEL_META.period) || "";
    var wasLatest = !curPeriod || !oldLatest || curPeriod === oldLatest;
    NQData.pixelHistory().catch(function () { return null; }).then(function (m) {
      if (m) {
        PERIOD_MANIFEST = m;
        if (wasLatest && m.latest) {
          var e = m.periods && m.periods[m.latest];
          var base = m.latest_base || (e && e.base);
          if (base) NQData.setPixelSource(base, periodVerKey(m, m.latest) || m.latest, true);
        }
      }
      resetPixelCaches();
      rebuildRecords();
      return loadFoundation().then(function () {
        CURRENT_PERIOD = (PIXEL_META && PIXEL_META.period) || CURRENT_PERIOD || latestPeriodKey();
        setPeriodControls(CURRENT_PERIOD);
        var lvl = state.level, prov = state.prov;
        if (lvl === "country" || !prov) { render(); emitPeriodChange(); return; }
        return ensureMaoqing(prov).then(function () { render(); emitPeriodChange(); });
      });
    }).catch(function (e) { console.warn("分作物长势刷新失败：", e); });
  });

  // 对外只读桥接：供“详细”面板读取当前区域、作物、像元分级与行政单元明细
  window.NQMapBridge = {
    getContext: function () {
      // state.level 仍为 city 时若已选中县，实际上下文是县级，优先按县返回
      var selectedCounty = (state.level === "city" || state.level === "county") && state.selected;
      var lvl = selectedCounty ? "county" : state.level;
      var regionGb = null;
      if (lvl === "province") {
        regionGb = "156" + state.prov + "0000";
      } else if (lvl === "city") {
        regionGb = (state.city !== null && state.city !== undefined)
          ? String(state.city)
          : ("156" + state.prov + "0000");
      } else if (lvl === "county" && state.selected) {
        regionGb = state.selected;
      }
      var rec = regionGb ? (MAOQING[regionGb] || null) : null;
      var regionName = "全国";
      if (lvl === "county") regionName = state.countyName || (rec && rec.name) || "县级单元";
      else if (lvl === "city") regionName = state.cityName || (rec && rec.name) || state.provName || "市级单元";
      else if (lvl === "province") regionName = state.provName || "省级单元";
      return {
        level: lvl,
        regionGb: regionGb,
        regionName: regionName,
        prov: state.prov,
        city: state.city,
        crop: curCrop,
        period: CURRENT_PERIOD,
        cropName: curCropName,
        noActiveCrop: !hasActiveCropInView(),
        activeCrops: VIEW_ACTIVE_CROPS ? VIEW_ACTIVE_CROPS.slice() : null,
        meta: PIXEL_META,
        adminIndex: ADMIN_INDEX,
        record: rec,
        viewData: lastData.map(function (d) {
          return {
            gb: d.gb, name: d.name, value: d.value, grade: d.grade, level: d.level,
            valid_px: d.valid_px, prior_px: d.prior_px, area_wanmu: d.area_wanmu,
            prior_area_wanmu: d.prior_area_wanmu, no_data: d.no_data,
            reason: d.reason, n_counties: d.n_counties, n_valid: d.n_valid
          };
        })
      };
    }
  };
})();



