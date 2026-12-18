/* 分作物长势同比空间分布：独立弹层，按县（省→县）展示主要作物关键物候期 NDVI 同比距平。
   数据来自 refresh_crop_growth.py（Planetary Computer S2 250 m，不消耗 GEE 配额）。
   不改变原有地图/数据链路；入口按钮挂在地图图层切换条末尾。 */
(function () {
  "use strict";
  if (window.__NQ_CROP_GROWTH_LOADED__) return;
  window.__NQ_CROP_GROWTH_LOADED__ = true;

  var DATA = null;
  var DATA_P = null;
  var geoCache = {};
  var geoP = {};
  var chart = null;
  var mode = "nation";     // nation | province
  var curProv = "";
  var curCrop = "";

  var BINS = [
    { max: -0.08, c: "#b3392b", lab: "偏差 ≤-0.08" },
    { max: -0.04, c: "#e07a5f", lab: "-0.04~-0.08" },
    { max: -0.015, c: "#f2c0ad", lab: "-0.015~-0.04" },
    { max: 0.015, c: "#eef1ec", lab: "±0.015 持平" },
    { max: 0.04, c: "#b7dfb6", lab: "+0.015~0.04" },
    { max: 0.08, c: "#5dbd78", lab: "+0.04~0.08" },
    { max: Infinity, c: "#1f8a4c", lab: "偏好 ≥+0.08" }
  ];
  var NODATA_COLOR = "#e3e8e5";

  function colorFor(diff) {
    if (diff === null || diff === undefined || isNaN(diff)) return NODATA_COLOR;
    for (var i = 0; i < BINS.length; i++) {
      if (diff <= BINS[i].max) return BINS[i].c;
    }
    return BINS[BINS.length - 1].c;
  }

  function fmtNum(v, digits) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    return Number(v).toFixed(digits === undefined ? 3 : digits);
  }
  function fmtPct(v) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    return (v > 0 ? "+" : "") + Number(v).toFixed(1) + "%";
  }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + " HTTP " + r.status);
      return r.json();
    });
  }

  function loadData(force) {
    if (DATA && !force) return Promise.resolve(DATA);
    if (DATA_P && !force) return DATA_P;
    var verP = window.NQData && window.NQData.version;
    if (typeof verP === "function") verP = window.NQData.version();
    if (!verP || typeof verP.then !== "function") verP = Promise.resolve(verP || {});
    DATA_P = verP.catch(function () { return {}; }).then(function (v) {
      var q = (v && v.build) ? ("?v=" + encodeURIComponent(String(v.build))) : ("?_=" + Date.now());
      return getJSON("data/crop-growth.json" + q);
    }).then(function (d) {
      DATA = d;
      return d;
    }).catch(function (err) {
      DATA_P = null;
      throw err;
    });
    return DATA_P;
  }

  function loadProvinceGeo(prov) {
    if (geoCache["c" + prov]) return Promise.resolve(geoCache["c" + prov]);
    if (geoP["c" + prov]) return geoP["c" + prov];
    geoP["c" + prov] = getJSON("geo/county/" + prov + ".geojson").then(function (gj) {
      var feats = (gj.features || []).map(function (f) {
        var p = f.properties || {};
        var code = String(p.gb || "");
        return {
          type: "Feature",
          properties: { name: code, label: p.name || code },
          geometry: f.geometry
        };
      });
      var out = { type: "FeatureCollection", features: feats };
      geoCache["c" + prov] = out;
      return out;
    });
    return geoP["c" + prov];
  }

  function loadNationGeo() {
    if (geoCache.prov) return Promise.resolve(geoCache.prov);
    if (geoP.prov) return geoP.prov;
    geoP.prov = getJSON("geo/china_province.geojson").then(function (gj) {
      var feats = (gj.features || []).map(function (f) {
        var p = f.properties || {};
        var gb = String(p.gb || "");
        var code = gb.length >= 5 ? gb.slice(3, 5) : gb;
        return {
          type: "Feature",
          properties: { name: code, label: p.name || code },
          geometry: f.geometry
        };
      });
      var out = { type: "FeatureCollection", features: feats };
      geoCache.prov = out;
      return out;
    });
    return geoP.prov;
  }

  function ensureChart() {
    if (!chart) {
      var el = document.getElementById("cgChart");
      chart = window.echarts.init(el, null, { renderer: "canvas" });
      window.addEventListener("resize", function () {
        if (chart && !document.getElementById("cgOverlay").hidden) chart.resize();
      });
    }
    return chart;
  }

  function renderLegend() {
    var box = document.getElementById("cgLegend");
    if (!box) return;
    var html = "";
    for (var i = 0; i < BINS.length; i++) {
      html += '<span class="cg-sw" style="background:' + BINS[i].c + '"></span>';
    }
    html += '<span class="cg-lab">绿：同比偏好　红：同比偏差　灰：无该作物/无值</span>';
    box.innerHTML = html;
  }

  function setLoading(on, text) {
    var el = document.getElementById("cgLoading");
    if (!el) return;
    if (text) el.textContent = text;
    if (on) el.removeAttribute("hidden"); else el.setAttribute("hidden", "hidden");
  }

  function updateCropSelect(data) {
    var sel = document.getElementById("cgCrop");
    var crops = Object.keys(data.crops || {});
    // 保持排序：按有值县数降序
    crops.sort(function (a, b) { return (data.crops[b] || 0) - (data.crops[a] || 0); });
    sel.innerHTML = crops.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '（' + (data.crops[c] || 0) + ' 县）</option>';
    }).join("");
    if (!curCrop || crops.indexOf(curCrop) < 0) curCrop = crops[0] || "";
    sel.value = curCrop;
  }

  function updateRegionSelect(data) {
    var sel = document.getElementById("cgRegion");
    var provs = Object.keys(data.provinces || {}).sort();
    var html = '<option value="">全国（省级汇总）</option>';
    html += provs.map(function (p) {
      return '<option value="' + esc(p) + '">' + esc(data.provinces[p].n || p) + '</option>';
    }).join("");
    sel.innerHTML = html;
    sel.value = curProv;
  }

  // 第二步：优先展示作物分布掩膜口径；没有掩膜或像元不足时回退全耕地口径
  function recView(r) {
    if (!r) return null;
    if (r.mode === "mask" && r.mcur != null && r.mly != null) {
      return {
        cur: r.mcur, ly: r.mly, diff: r.mdiff, pct: r.mpct,
        px: r.mpx, mode: "mask", frac: r.mfrac, maskName: r.mask_name || "",
        baseCur: r.cur, baseLy: r.ly, baseDiff: r.diff
      };
    }
    return {
      cur: r.cur, ly: r.ly, diff: r.diff, pct: r.pct,
      px: r.px, mode: "base", frac: null, maskName: ""
    };
  }

  function renderStats(data) {
    var el = document.getElementById("cgStats");
    if (!el) return;
    var crop = curCrop;
    if (mode === "nation") {
      var n = 0, wSum = 0, wPx = 0, up = 0, down = 0, nn = 0, nm = 0;
      var provs = data.provinces || {};
      Object.keys(provs).forEach(function (p) {
        var r = (provs[p].crops || {})[crop];
        if (!r) return;
        n++;
        wSum += r.diff * (r.n || 1);
        wPx += (r.n || 1);
        nn += (r.n || 0);
        nm += (r.n_mask || 0);
        if (r.diff > 0.015) up++; else if (r.diff < -0.015) down++;
      });
      el.textContent = "全国有值省 " + n + " · 省县数加权 ΔNDVI " +
        (wPx ? fmtNum(wSum / wPx, 4) : "—") + " · 偏好省 " + up + " / 偏差省 " + down +
        (nm ? " · 掩膜口径县 " + nm + "/" + nn : "");
    } else {
      var cArr = [];
      var counties = data.counties || {};
      Object.keys(counties).forEach(function (gb) {
        if (counties[gb].p !== curProv) return;
        var r = (counties[gb].crops || {})[crop];
        if (r) cArr.push(r);
      });
      var n2 = cArr.length, w = 0, px = 0, u2 = 0, d2 = 0;
      cArr.forEach(function (r) {
        var v = recView(r);
        w += v.diff * (v.px || 1);
        px += (v.px || 1);
        if (v.diff > 0.015) u2++; else if (v.diff < -0.015) d2++;
      });
      var pr = (data.provinces && data.provinces[curProv]) || {};
      var pcr = (pr.crops || {})[crop];
      el.textContent = (pr.n || curProv) +
        " · 有值县 " + n2 + " · 像元加权 ΔNDVI " + (px ? fmtNum(w / px, 4) : "—") +
        " · 偏好 " + u2 + " / 偏差 " + d2 +
        (pcr && pcr.n_mask ? " · 掩膜口径县 " + pcr.n_mask + "/" + pcr.n : "");
    }
  }

  function tooltipHtml(name, rec, label, isCounty) {
    if (!rec) {
      return '<div style="font-weight:700;margin-bottom:3px">' + esc(label) + '</div>' +
        '<div style="color:#6b7d70">该区域无「' + esc(curCrop) + '」同比结果</div>';
    }
    var v = isCounty ? recView(rec) : rec;
    var arrow = v.diff > 0.015 ? "↑ 偏好" : (v.diff < -0.015 ? "↓ 偏差" : "→ 持平");
    var html = '<div style="font-weight:700;margin-bottom:4px">' + esc(label) + ' · ' + esc(curCrop) + '</div>';
    html += '<div>当期 NDVI：<b>' + fmtNum(v.cur, 3) + '</b>　上年同期：' + fmtNum(v.ly, 3) + '</div>';
    html += '<div>同比 Δ：<b style="color:' + (v.diff >= 0 ? "#1f7a4d" : "#b3392b") + '">' +
      (v.diff > 0 ? "+" : "") + fmtNum(v.diff, 3) + '（' + fmtPct(v.pct) + '）</b>　' + arrow + '</div>';
    if (isCounty) {
      html += '<div>关键物候期：' + esc(rec.stage || "—") + '　合成起始：' + esc(rec.win || "—") + '</div>';
      if (v.mode === "mask") {
        html += '<div style="color:#2f6f4a">口径：作物掩膜（' + esc(v.maskName || "") + ' · 10 m 源 250 m 稳定种植区占比）</div>';
        html += '<div>掩膜有效像元：' + (v.px || 0) + '　县内作物占比均值：' +
          (v.frac != null ? fmtNum(v.frac * 100, 1) + '%' : "—") + '</div>';
        html += '<div style="color:#6b7d70;font-size:11px">全耕地口径：' + fmtNum(v.baseCur, 3) + ' vs ' +
          fmtNum(v.baseLy, 3) + '，Δ ' + (v.baseDiff > 0 ? "+" : "") + fmtNum(v.baseDiff, 3) + '</div>';
      } else {
        html += '<div style="color:#6b7d70">口径：全耕地（该县无可用作物掩膜或有效像元不足）</div>';
        html += '<div>有效耕地像元：' + (rec.px || 0) + '</div>';
      }
    } else if (rec.n) {
      html += '<div>覆盖县数：' + rec.n + (rec.n_mask ? '（掩膜口径 ' + rec.n_mask + '）' : '') + '</div>';
    }
    return html;
  }

  function render() {
    if (!DATA) return;
    var data = DATA;
    renderStats(data);
    var ch = ensureChart();
    var mapping = {};
    var seriesData = [];
    var mapName;
    var sub = document.getElementById("cgSub");
    if (sub) {
      sub.textContent = "当年 " + data.data_year + " vs 上年 " + data.compare_year +
        " · Sentinel-2 500 m · 县农业物候关键期窗口 · 作物掩膜优先 · 点省份可下钻到县";
    }

    if (mode === "nation") {
      mapName = "cg-prov";
      var provs = data.provinces || {};
      var g = geoCache.prov;
      (g ? g.features : []).forEach(function (f) {
        var code = f.properties.name;
        var rec = provs[code] && provs[code].crops ? provs[code].crops[curCrop] : null;
        mapping[code] = { rec: rec, label: f.properties.label || code };
        seriesData.push({
          name: code,
          value: rec ? rec.diff : null,
          itemStyle: { areaColor: rec ? colorFor(rec.diff) : NODATA_COLOR }
        });
      });
    } else {
      mapName = "cg-county-" + curProv;
      var g2 = geoCache["c" + curProv];
      var cts = data.counties || {};
      (g2 ? g2.features : []).forEach(function (f) {
        var code = f.properties.name;
        var crec = cts[code] ? (cts[code].crops || {})[curCrop] : null;
        var cv = recView(crec);
        mapping[code] = { rec: crec, label: f.properties.label || code };
        seriesData.push({
          name: code,
          value: cv ? cv.diff : null,
          itemStyle: { areaColor: cv ? colorFor(cv.diff) : NODATA_COLOR }
        });
      });
    }

    ch.setOption({
      animationDuration: 350,
      tooltip: {
        trigger: "item",
        confine: true,
        backgroundColor: "rgba(255,255,255,0.97)",
        borderColor: "#cfe0d2",
        textStyle: { color: "#1c3a29", fontSize: 12 },
        formatter: function (p) {
          var m = mapping[p.name];
          if (!m) return esc(p.name);
          return tooltipHtml(p.name, m.rec, m.label, mode === "province");
        }
      },
      series: [{
        type: "map",
        map: mapName,
        roam: true,
        zoom: mode === "nation" ? 1.18 : 1.12,
        scaleLimit: { min: 0.8, max: 8 },
        selectedMode: false,
        label: { show: false },
        itemStyle: {
          areaColor: NODATA_COLOR,
          borderColor: "#ffffff",
          borderWidth: 0.45
        },
        emphasis: {
          label: {
            show: true,
            color: "#1c3a29",
            fontSize: 10,
            formatter: function (p) {
              var m = mapping[p.name];
              return m ? m.label : p.name;
            }
          },
          itemStyle: { areaColor: "#ffe08a", borderColor: "#ffffff", borderWidth: 0.8 }
        },
        data: seriesData
      }]
    }, true);

    ch.off("click");
    ch.on("click", function (p) {
      if (mode === "nation" && p && p.name && data.provinces && data.provinces[p.name]) {
        curProv = p.name;
        mode = "province";
        var sel = document.getElementById("cgRegion");
        if (sel) sel.value = curProv;
        switchRegion(curProv);
      }
    });
  }

  function switchRegion(prov) {
    if (!DATA) return;
    if (!prov) {
      mode = "nation";
      curProv = "";
      setLoading(true, "加载全国省级边界…");
      loadNationGeo().then(function (gj) {
        geoCache.prov = gj;
        window.echarts.registerMap("cg-prov", gj);
        setLoading(false);
        render();
        if (chart) chart.resize();
      }).catch(function (err) {
        setLoading(true, "加载失败：" + err.message);
      });
      return;
    }
    mode = "province";
    curProv = prov;
    setLoading(true, "加载 " + ((DATA.provinces && DATA.provinces[prov] && DATA.provinces[prov].n) || prov) + " 县级边界…");
    loadProvinceGeo(prov).then(function (gj) {
      geoCache["c" + prov] = gj;
      window.echarts.registerMap("cg-county-" + prov, gj);
      setLoading(false);
      render();
      if (chart) chart.resize();
    }).catch(function (err) {
      setLoading(true, "加载失败：" + err.message);
    });
  }

  function openModal() {
    var ov = document.getElementById("cgOverlay");
    if (!ov) return;
    ov.removeAttribute("hidden");
    renderLegend();
    setLoading(true, "正在加载分作物长势数据…");
    loadData().then(function (data) {
      updateCropSelect(data);
      updateRegionSelect(data);
      var note = document.getElementById("cgNote");
      if (note) note.textContent = data.note || "";
      return loadNationGeo().then(function (gj) {
        geoCache.prov = gj;
        window.echarts.registerMap("cg-prov", gj);
        setLoading(false);
        render();
        if (chart) chart.resize();
      });
    }).catch(function (err) {
      setLoading(true, "分作物长势数据加载失败：" + err.message);
    });
  }

  function closeModal() {
    var ov = document.getElementById("cgOverlay");
    if (ov) ov.setAttribute("hidden", "hidden");
  }

  function injectUi() {
    var layerBar = document.getElementById("mapLayer");
    if (layerBar && !document.getElementById("cgTrigger")) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.id = "cgTrigger";
      btn.className = "layer-btn cg-trigger";
      btn.textContent = "分作物长势";
      btn.title = "按作物关键物候期看县域 NDVI 同比空间分布（Planetary Computer S2）";
      btn.addEventListener("click", openModal);
      layerBar.appendChild(btn);
    }

    if (document.getElementById("cgOverlay")) return;
    var ov = document.createElement("div");
    ov.id = "cgOverlay";
    ov.className = "cg-overlay";
    ov.setAttribute("hidden", "hidden");
    ov.innerHTML =
      '<div class="cg-modal" role="dialog" aria-modal="true" aria-label="分作物长势同比空间分布">' +
        '<div class="cg-head">' +
          '<div><h3>分作物长势同比空间分布</h3><div class="cg-sub" id="cgSub"></div></div>' +
          '<button type="button" class="cg-close" id="cgClose" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="cg-bar">' +
          '<label>作物 <select id="cgCrop"></select></label>' +
          '<label>区域 <select id="cgRegion"></select></label>' +
          '<span class="cg-stats" id="cgStats"></span>' +
        '</div>' +
        '<div class="cg-chart-wrap">' +
          '<div id="cgChart"></div>' +
          '<div class="cg-loading" id="cgLoading">加载中…</div>' +
        '</div>' +
        '<div class="cg-foot">' +
          '<div class="cg-legend" id="cgLegend"></div>' +
          '<div class="cg-note" id="cgNote"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    ov.addEventListener("click", function (e) {
      if (e.target === ov) closeModal();
    });
    document.getElementById("cgClose").addEventListener("click", closeModal);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !ov.hidden) closeModal();
    });
    document.getElementById("cgCrop").addEventListener("change", function (e) {
      curCrop = e.target.value;
      render();
    });
    document.getElementById("cgRegion").addEventListener("change", function (e) {
      switchRegion(e.target.value);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectUi);
  } else {
    injectUi();
  }
})();