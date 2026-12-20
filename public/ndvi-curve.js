/* 县级 NDVI 历年同期曲线（2021–2025 基准 + 2026 当年）
   数据按“县 × 作物”预计算为 data/ndvi-curve/counties/<gb>.json，打开对应县及作物时懒加载；
   图下注明云雪缺值、传感器一致性与物候窗口定义。 */
(function () {
  "use strict";

  var BASE = "data/ndvi-curve/";
  var selectedGb = null;
  var selectedName = "";
  var currentCrop = "winter_wheat";
  var currentCropName = "冬小麦";
  var chart = null;
  var metaCache = null;
  var metaPromise = null;
  var countyCache = {};
  var loadSeq = 0;
  var wrap = null;
  var elStats = null;
  var elChart = null;
  var elNote = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function ensureDom() {
    if (wrap) return true;
    var analysis = document.getElementById("analysis");
    if (!analysis || !analysis.parentNode) return false;
    var div = document.createElement("div");
    div.id = "ndviCurveWrap";
    div.hidden = true;
    div.innerHTML =
      '<h3 class="block-title">NDVI 历年同期（县级 · 当前作物）</h3>' +
      '<div class="card chart-card">' +
      '  <p class="ndvi-stats" id="ndviCurveStats">加载中…</p>' +
      '  <div id="ndviCurve" class="chart"></div>' +
      '  <div class="ndvi-note" id="ndviCurveNote"></div>' +
      "</div>";
    analysis.parentNode.insertBefore(div, analysis);
    wrap = div;
    elStats = document.getElementById("ndviCurveStats");
    elChart = document.getElementById("ndviCurve");
    elNote = document.getElementById("ndviCurveNote");
    return true;
  }

  function fetchJson(rel) {
    var base = BASE + rel;
    var vp = (window.NQData && window.NQData.version) ? Promise.resolve(window.NQData.version) : Promise.resolve(null);
    return vp.then(function (v) {
      var b = v && v.build;
      var url = base + (b ? "?v=" + encodeURIComponent(String(b)) : "?_=" + Date.now());
      return fetch(url, { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error(rel + " HTTP " + r.status);
        return r.json();
      });
    });
  }

  function loadMeta() {
    if (metaCache) return Promise.resolve(metaCache);
    if (!metaPromise) {
      metaPromise = fetchJson("meta.json").then(function (m) { metaCache = m; return m; }).catch(function (e) {
        metaPromise = null; throw e;
      });
    }
    return metaPromise;
  }

  function loadCounty(gb) {
    if (countyCache[gb]) return Promise.resolve(countyCache[gb]);
    return fetchJson("counties/" + gb + ".json").then(function (d) { countyCache[gb] = d; return d; });
  }

  function ensureChart() {
    if (chart || typeof echarts === "undefined" || !elChart) return;
    chart = echarts.init(elChart);
    window.addEventListener("resize", function () { if (chart && !chart.isDisposed()) chart.resize(); });
    if (typeof ResizeObserver !== "undefined") {
      var ro = new ResizeObserver(function () { if (chart && !chart.isDisposed()) chart.resize(); });
      ro.observe(elChart);
    }
  }

  function num(v, d) {
    return v == null || isNaN(v) ? "—" : Number(v).toFixed(d == null ? 3 : d);
  }

  function explainNoData(gb) {
    if (!wrap) return;
    if (elStats) elStats.textContent = "该县暂无 NDVI 历年同期统计（无作物先验掩膜或掩膜占比不足 1%）。";
    elNote.textContent = "NDVI 曲线仅对存在作物先验掩膜（crop_masks_250m 中该作物占比≥1% 的县）生成。";
    if (chart) { chart.clear(); }
  }

  function render(gb, name, crop, cropName) {
    if (!ensureDom()) return;
    var seq = ++loadSeq;
    elStats.textContent = "正在加载 " + (name || gb) + " · " + (cropName || crop) + " 的 NDVI 历年同期曲线…";
    elNote.textContent = "";
    ensureChart();
    Promise.all([loadMeta(), loadCounty(gb).catch(function () { return null; })]).then(function (arr) {
      if (seq !== loadSeq || selectedGb !== gb) return;
      var meta = arr[0] || {};
      var doc = arr[1];
      if (!doc || !doc.crops) { explainNoData(gb); return; }
      var c = doc.crops[crop];
      if (!c) {
        elStats.textContent = "该县无「" + (cropName || crop) + "」作物先验掩膜或物候匹配记录，无法生成 NDVI 曲线。";
        elNote.textContent = "可用作物：" + Object.keys(doc.crops).map(function (k) { return doc.crops[k].crop || k; }).join("、") + "。";
        if (chart) chart.clear();
        return;
      }
      draw(meta, doc, c, cropName || c.crop || crop);
    }).catch(function (e) {
      if (seq !== loadSeq) return;
      elStats.textContent = "NDVI 曲线数据加载失败：" + (e && e.message ? e.message : e);
      elNote.textContent = "请确认 data/ndvi-curve/ 已随站点数据发布。";
    });
  }

  function draw(meta, doc, c, cropName) {
    var periods = meta.periods || [];
    var labels = periods.map(function (p) { return p.label || ("k" + p.k); });
    var mean = (c.mean || []).map(function (v) { return v == null ? null : +v; });
    var std = (c.std || []).map(function (v) { return v == null ? null : +v; });
    var cur = (c.cur || []).map(function (v) { return v == null ? null : +v; });
    var band = mean.map(function (m, i) {
      if (m == null || std[i] == null) return null;
      return +((std[i] * 2)).toFixed(3);
    });
    // 把均值±1σ 的连续有效段拆成多边形，避免缺测期把波动带连成一条直线
    function sigmaPolygons(api) {
      var polys = [];
      var seg = [];
      function pushSeg() {
        if (seg.length >= 2) {
          var pts = seg.map(function (i) { return api.coord([i, Math.max(0, mean[i] - std[i])]); });
          var back = seg.slice().reverse().map(function (i) { return api.coord([i, Math.min(1, mean[i] + std[i])]); });
          polys.push({ type: "polygon", shape: { points: pts.concat(back) }, style: { fill: "rgba(22,101,52,0.16)" } });
        }
        seg = [];
      }
      for (var i = 0; i < mean.length; i++) {
        if (mean[i] != null && std[i] != null) seg.push(i);
        else pushSeg();
      }
      pushSeg();
      return polys.length ? { type: "group", children: polys } : null;
    }
    var curAux = c.current;
    // 当前点：用单点 line 系列表示（页面 ECharts 为 map/bar/line 精简构建，不含 scatter/custom 系列）
    var curPointData = labels.map(function (_, i) {
      return curAux && curAux.k === i && curAux.ndvi != null ? curAux.ndvi : null;
    });
    var upper = mean.map(function (m, i) {
      return m == null || std[i] == null ? null : Math.min(1, +(m + std[i]).toFixed(3));
    });
    var lower = mean.map(function (m, i) {
      return m == null || std[i] == null ? null : Math.max(0, +(m - std[i]).toFixed(3));
    });
    var stats = "2026 当前期：<b>" + esc(curAux ? (curAux.period || "") : "—") + "</b>";
    if (curAux) {
      var rankTxt = "近 5 年同期第 <b>" + curAux.rank_high + "</b> 高 / 第 <b>" + curAux.rank_low + "</b> 低";
      var nTxt = "（n=" + curAux.n_base + " 个历史年）";
      stats += " · 2026 NDVI <b>" + num(curAux.ndvi) + "</b>" +
        "（近5年均值 " + num(curAux.mean5) + "，距平 <b>" + (curAux.anom > 0 ? "+" : "") + num(curAux.anom) + "</b>）" +
        " · 分位 <b>" + num(curAux.pct, 1) + "%</b> · " + rankTxt + nTxt;
    } else {
      stats += "（2026 年当前无有效 NDVI 或非生长期；仅展示历史同期均值）";
    }
    elStats.innerHTML = stats;
    elNote.innerHTML =
      "数据：MODIS MOD13Q1 16 天合成（Terra，250 m 源；在 2 km 概览网格上按同一 250 m 作物先验掩膜面积加权统计，非 250 m/10 m 像元级曲线）；" +
      "NDVI<0 视为云/雪/水体等无效值，缺测期在曲线上留空。传感器一致性：S2/HLS 与 MODIS 的时相、空间尺度、云筛方式不同，本曲线与长势模块的 S2/HLS 严格时段 P 产品独立，不混用。" +
      "物候窗口：县级物候表「全生长期」= 该作物全年全部活跃物候旬（排除非生长期/休耕/休眠/收获后清理等；本县缺记录时按同省同作物县级物候并集回退，当前口径来源：<b>" + esc(c.window_source || "—") + "</b>）。" +
      "历史基准：2021–2025 年按每年第 k 个 16 天合成期同期对齐，给出 5 年均值与 ±1σ 波动带；距平 = 当前 − 5 年均值；分位/排名按近 5 年有值年数计算。";

    if (!chart) ensureChart();
    if (!chart) return;
    var markLine = [];
    if (curAux && curAux.k != null) {
      markLine.push({ xAxis: curAux.k, lineStyle: { color: "#e8590c", type: "dashed", width: 1 }, label: { show: false } });
    }
    var series = [
      {
        // ±1σ 波动带：上界浅绿面积 + 下界白色遮罩，等价于两条线之间的带状区域
        name: "±1σ 上界", type: "line", data: upper, smooth: 0.2, showSymbol: false,
        connectNulls: false, silent: true, z: 1,
        lineStyle: { opacity: 0, width: 0 }, itemStyle: { opacity: 0 },
        areaStyle: { color: "rgba(22,101,52,0.16)" },
        tooltip: { show: false },
      },
      {
        name: "±1σ 下界", type: "line", data: lower, smooth: 0.2, showSymbol: false,
        connectNulls: false, silent: true, z: 2,
        lineStyle: { opacity: 0, width: 0 }, itemStyle: { opacity: 0 },
        areaStyle: { color: "#ffffff" },
        tooltip: { show: false },
      },
      {
        name: "2021–2025 均值", type: "line", data: mean, smooth: 0.2, z: 3,
        symbol: "circle", symbolSize: 5, connectNulls: false,
        lineStyle: { color: "#166534", width: 2.2 }, itemStyle: { color: "#166534" },
        markLine: markLine.length ? { symbol: "none", silent: true, data: markLine } : undefined,
      },
      {
        name: "2026 当年", type: "line", data: cur, smooth: 0.2, z: 4,
        symbol: "circle", symbolSize: 5, connectNulls: false,
        lineStyle: { color: "#e8590c", width: 2 }, itemStyle: { color: "#e8590c" },
      },
      {
        name: "2026 当前点", type: "line", data: curPointData, smooth: false, z: 5,
        symbol: "circle", symbolSize: 9, showSymbol: true, connectNulls: false,
        lineStyle: { opacity: 0, width: 0 },
        itemStyle: { color: "#e8590c", borderColor: "#fff", borderWidth: 1.5 },
        label: { show: true, position: "top", formatter: function (p) { return p.value != null ? Number(p.value).toFixed(2) : ""; }, fontSize: 10, color: "#9a3412" },
      },
    ];
    chart.setOption({
      animation: false,
      tooltip: {
        trigger: "axis",
        confine: true,
        formatter: function (ps) {
          if (!ps || !ps.length) return "";
          var k = ps[0].dataIndex;
          var p = periods[k] || {};
          var s = "<b>" + esc(p.label || ("k" + k)) + "</b>";
          var fmt = function (v) { return v == null || isNaN(v) ? "—" : Number(v).toFixed(3); };
          s += "<br/>2021–2025 均值：" + fmt(mean[k]) + (std[k] != null ? "（±1σ " + fmt(std[k]) + "）" : "");
          s += "<br/>2026 当年：" + fmt(cur[k]);
          if (curAux && curAux.k === k) {
            s += "<br/>当前距平：" + (curAux.anom > 0 ? "+" : "") + fmt(curAux.anom) + " · 分位 " + num(curAux.pct, 1) + "%";
          }
          return s;
        },
      },
      legend: { top: 0, right: 4, itemWidth: 14, itemHeight: 8, textStyle: { fontSize: 10, color: "#475569" }, data: ["2021–2025 均值", "2026 当年", "2026 当前点"] },
      grid: { left: 44, right: 16, top: 34, bottom: 42 },
      xAxis: {
        type: "category", data: labels, boundaryGap: false,
        axisLabel: { fontSize: 9, color: "#64748b", interval: 2, rotate: 0 },
        axisTick: { show: false }, axisLine: { lineStyle: { color: "#cbd5e1" } },
      },
      yAxis: {
        type: "value", name: "NDVI", nameTextStyle: { fontSize: 10, color: "#64748b" },
        min: 0, max: 1, interval: 0.2,
        axisLabel: { fontSize: 9, color: "#64748b" }, splitLine: { lineStyle: { color: "#eef2f7" } },
      },
      series: series,
    }, true);
  }

  function onRegion(ev) {
    var d = ev.detail || {};
    if (d.level !== "county" || !d.gb) {
      selectedGb = null;
      if (wrap) wrap.hidden = true;
      if (chart) { chart.clear(); }
      return;
    }
    var gb = String(d.gb).replace(/^156/, "");
    gb = "156" + gb;
    selectedGb = gb;
    selectedName = d.name || "";
    if (!ensureDom()) return;
    wrap.hidden = false;
    render(selectedGb, selectedName, currentCrop, currentCropName);
  }

  function onCrop(ev) {
    var d = ev.detail || {};
    if (d.crop) currentCrop = d.crop;
    if (d.name) currentCropName = d.name;
    if (selectedGb && wrap && !wrap.hidden) render(selectedGb, selectedName, currentCrop, currentCropName);
  }

  function init() {
    ensureDom();
    window.addEventListener("regionselect", onRegion);
    window.addEventListener("cropchange", onCrop);
    window.addEventListener("dataupdate", function () {
      countyCache = {};
      metaCache = null; metaPromise = null;
      if (selectedGb && wrap && !wrap.hidden) render(selectedGb, selectedName, currentCrop, currentCropName);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();