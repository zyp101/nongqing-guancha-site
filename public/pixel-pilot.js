/* 详细：读取地图当前区域 + 当前作物的平台数据（250 m 像元长势指数 P 与三级分级、行政单元统计），
   在弹层展示分级像元明细与行政单元明细。不再使用旧周口试点静态数据。 */
(function () {
  "use strict";
  var COLORS = ["#c0392b", "#f5c518", "#2f8a4c"];
  var LABELS = ["P < -0.1（差）", "-0.1 ≤ P ≤ 0.1（持平）", "P > 0.1（好）"];

  var CSS = "" +
    ".px-btn{height:30px;padding:0 12px;border:1px solid #b7cfe3;border-radius:999px;background:#eef5fc;color:#155a99;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;line-height:28px}" +
    ".px-btn:hover{background:#e2effa}.px-btn:active{transform:translateY(1px)}" +
    ".px-mask{position:fixed;inset:0;background:rgba(18,32,24,.42);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px}" +
    ".px-panel{background:#fff;border-radius:10px;max-width:760px;width:100%;max-height:84vh;overflow:auto;padding:14px 16px;box-shadow:0 12px 36px rgba(0,0,0,.22);font-size:12px;color:#25332a;line-height:1.5}" +
    ".px-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}" +
    ".px-head h3{margin:0;font-size:15px;color:#123c2a;font-weight:700}" +
    ".px-sub{color:#6b7a70;font-size:11px;margin:2px 0 8px}" +
    ".px-close{border:0;background:none;font-size:20px;line-height:1;cursor:pointer;color:#6b7a70;padding:0 2px}" +
    ".px-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;margin:6px 0 9px}" +
    ".px-kpi{border:1px solid #e3ebe6;border-radius:7px;padding:5px 8px;background:#fbfdfc;min-width:0}" +
    ".px-kpi span{display:block;font-size:10px;color:#6b7a70;margin-bottom:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".px-kpi b{font-size:13.5px;color:#185FA5;white-space:nowrap}" +
    ".px-kpi b.good{color:#1e7a3c}.px-kpi b.bad{color:#b42318}.px-kpi b.mid{color:#8a5a00}" +
    ".px-tabs{display:flex;gap:6px;margin:2px 0 8px}" +
    ".px-tab{border:1px solid #cfdcd4;background:#fff;color:#4c5c52;border-radius:999px;padding:3px 11px;font-size:11.5px;cursor:pointer}" +
    ".px-tab.on{border-color:#185FA5;background:#185FA5;color:#fff}" +
    ".px-scroll{max-height:310px;overflow:auto;border:1px solid #e3ebe6;border-radius:6px}" +
    ".px-table{width:100%;border-collapse:collapse;font-size:11.5px}" +
    ".px-table th,.px-table td{border-bottom:1px solid #edf2ee;padding:4px 7px;text-align:right;white-space:nowrap}" +
    ".px-table th{position:sticky;top:0;background:#f3f7f5;color:#4c5c52;font-weight:600;text-align:right;z-index:1}" +
    ".px-table td:first-child,.px-table th:first-child{text-align:left}" +
    ".px-table tr:last-child td{border-bottom:0}" +
    ".px-dot{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:middle}" +
    ".px-badge{display:inline-block;padding:1px 6px;border-radius:999px;font-size:10.5px}" +
    ".px-badge.good{background:#e6f4ea;color:#1e7a3c}.px-badge.mid{background:#fff4db;color:#8a5a00}.px-badge.bad{background:#fde8e8;color:#b42318}.px-badge.none{background:#f0f2f1;color:#8a968f}" +
    ".px-foot{font-size:10px;color:#8a968f;margin-top:7px;line-height:1.45}" +
    ".px-empty{padding:18px;text-align:center;color:#6b7a70}" +
    "@media(max-width:720px){.px-kpis{grid-template-columns:1fr 1fr}.px-panel{padding:12px}.px-table{font-size:10.5px}.px-table th,.px-table td{padding:3px 5px}}";

  var modal = null;
  var activeTab = "classes";

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtDiff(v) { return v == null || isNaN(v) ? "—" : (v >= 0 ? "+" : "") + (Number(v) * 100).toFixed(1) + "%"; }
  function fmtInt(n) { return n == null || isNaN(n) ? "—" : Number(n).toLocaleString("zh-CN"); }
  function fmtArea(v) { return v == null || isNaN(v) ? "—" : Number(v).toLocaleString("zh-CN", { maximumFractionDigits: 2, minimumFractionDigits: 2 }); }
  function fmtPct(n) { return n == null || isNaN(n) ? "—" : (n * 100).toFixed(2) + "%"; }
  function gradeOf(v) { return v == null || isNaN(v) ? null : (v > 0.1 ? "好" : (v < -0.1 ? "差" : "持平")); }
  function gradeCls(g) { return g === "好" ? "good" : g === "差" ? "bad" : g === "持平" ? "mid" : "none"; }
  function clsOf3(i) { return ["差", "持平", "好"][i] || "—"; }

  function fmtWin(w, year) {
    if (Object.prototype.toString.call(w) === "[object Array]" && w.length === 2) {
      var a = String(w[0]), b = String(w[1]);
      try { var d = new Date(b + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); b = d.toISOString().slice(0, 10); } catch (e) {}
      return (year ? String(year) + "-" : "") + a.slice(5) + "~" + b.slice(5);
    }
    return w ? String(w) : "";
  }

  function sumProvinceClass(ctx) {
    var crop = ctx.adminIndex && ctx.adminIndex.crops && ctx.adminIndex.crops[ctx.crop];
    var provs = (crop && crop.provinces) || {};
    var out = [0, 0, 0];
    var any = false;
    Object.keys(provs).forEach(function (gb) {
      var cp = provs[gb] && provs[gb].class_px;
      if (cp && cp.length === 3) {
        any = true;
        for (var i = 0; i < 3; i++) out[i] += Number(cp[i]) || 0;
      }
    });
    return any ? out : null;
  }

  function classCounts(ctx) {
    if (ctx.level === "country") {
      var s = sumProvinceClass(ctx);
      if (s) return s;
    }
    var rec = ctx.record;
    if (rec && rec.class_px && rec.class_px.length === 3) {
      return rec.class_px.map(function (x) { return Number(x) || 0; });
    }
    var cm = ctx.meta && ctx.meta.crops && ctx.meta.crops[ctx.crop];
    if (cm && ctx.level !== "country" && ctx.prov) {
      var pm = (cm.provinces || {})[ctx.prov];
      if (pm && pm.class_px && pm.class_px.length === 3) return pm.class_px;
    }
    return null;
  }

  function regionMean(ctx) {
    if (ctx.level === "country") {
      var crop = ctx.adminIndex && ctx.adminIndex.crops && ctx.adminIndex.crops[ctx.crop];
      var provs = (crop && crop.provinces) || {};
      var vals = [];
      Object.keys(provs).forEach(function (gb) {
        var v = provs[gb] && provs[gb].value;
        if (v != null && !isNaN(v)) vals.push(v);
      });
      if (!vals.length) return null;
      var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      return { value: mean, grade: gradeOf(mean) };
    }
    var rec = ctx.record;
    if (rec && rec.value != null && !isNaN(rec.value)) {
      return { value: rec.value, grade: rec.grade || gradeOf(rec.value) };
    }
    return null;
  }

  function countryProvRecords(ctx) {
    var crop = ctx.adminIndex && ctx.adminIndex.crops && ctx.adminIndex.crops[ctx.crop];
    return (crop && crop.provinces) || {};
  }

  function isOffSeason(ctx) {
    if (ctx && ctx.record && ctx.record.reason === "off_season") return true;
    if (ctx && ctx.level === "country") {
      var provs = countryProvRecords(ctx);
      var keys = Object.keys(provs);
      return keys.length > 0 && keys.every(function (gb) {
        return provs[gb] && provs[gb].reason === "off_season";
      });
    }
    return false;
  }

  function emptyMessage(ctx) {
    if (isOffSeason(ctx)) return "所选旬该作物处于非生长期，不进行长势同比计算";
    var rec = ctx && ctx.record;
    if (rec && (rec.reason === "no_valid_s2_pixel" || rec.no_data || rec.prior_px > 0)) {
      return "当前旬该区域有稳定种植区先验，但无有效 Sentinel-2 像元（云/雪遮挡或缺景），暂不能计算长势";
    }
    if (ctx && ctx.level === "country") {
      var provs = countryProvRecords(ctx);
      var keys = Object.keys(provs);
      var hasOff = false, hasS2 = false, hasPrior = false;
      keys.forEach(function (gb) {
        var p = provs[gb] || {};
        if (p.reason === "off_season") hasOff = true;
        else if (p.reason === "no_valid_s2_pixel" || p.no_data || p.prior_px > 0) hasS2 = true;
        if (p.prior_px > 0 || p.n_counties > 0) hasPrior = true;
      });
      if (hasOff && hasS2) return "所选旬部分地区处于非生长期，其余有先验区域无有效 Sentinel-2 像元（云/雪遮挡或缺景），暂无长势结果";
      if (hasS2 && (hasPrior || keys.length)) return "当前旬有稳定种植区先验的区域无有效 Sentinel-2 像元（云/雪遮挡或缺景），暂不能计算长势";
    }
    return "当前区域无该作物稳定种植分布";
  }

  function regionArea(ctx) {
    if (ctx.level === "country") {
      var crop = ctx.adminIndex && ctx.adminIndex.crops && ctx.adminIndex.crops[ctx.crop];
      var provs = (crop && crop.provinces) || {};
      var sum = 0, any = false;
      Object.keys(provs).forEach(function (gb) {
        var a = provs[gb] && provs[gb].area_wanmu;
        if (a != null && !isNaN(a)) { sum += Number(a); any = true; }
      });
      return any ? sum : null;
    }
    var rec = ctx.record;
    return rec && rec.area_wanmu != null && !isNaN(rec.area_wanmu) ? Number(rec.area_wanmu) : null;
  }

  function sourceText() {
    return "数据来源：本平台 250 m 分作物长势指数 P 栅格（Sentinel-2 L2A 为主，所选严格时段 NDVI 最大值合成，不外扩；云雪缺口同窗口用 HLS L30/S30 晴空像元补测；默认当前日期上一旬，对比上年同期），叠加作物稳定种植区先验（CN_Wheat10 10 m 冬小麦按 250 m 块内像元占比重聚合、NESDC 10 m 水稻、清华 CCOM、XJ_COTTON10 新疆棉花、甘蔗多源一致性，250 m 占比≥1%）。" +
      "口径：P = 所选严格时段（上/中/下旬或上/下半月，不外扩）NDVI 最大值 / 上年同期 NDVI 最大值 − 1，仅作物生长周期内阶段参与计算（按县级物候表，缺月回退农事历；越冬期属于生长周期、正常参与计算；仅休耕/非生长期等全周期外阶段不计算且不计入均值；仅低纬晚稻/玉米/大豆保留成熟期晚熟例外），逐县按县均值±2σ 缩尾（winsorize，保留像元，改变边界附近像元分级）；县=县界内有值像元 P 均值；市/省/全国=下辖有值单元算术平均（不加权）；三级：P>+0.1 好、P<-0.1 差、其余持平，仅反映长势相对变化，不直接等同增产/减产；监测覆盖面积为估算值：Σ(有效像元 × 作物先验占比 × 纬度校正像元面积)，不是统计播种面积；严格时段内无有效S2/HLS像元（云/雪遮挡或缺景）的县明确标注且不纳入统计。";
  }

  function classesTable(counts, total, ctx, areaTotal) {
    if (!counts || !total) {
      return "<div class='px-empty'>" + emptyMessage(ctx) + "</div>";
    }
    var rows = "";
    for (var i = 0; i < LABELS.length; i++) {
      var n = counts[i] || 0;
      rows += "<tr><td><span class='px-dot' style='background:" + COLORS[i] + "'></span>" + LABELS[i] + "</td>" +
        "<td><span class='px-badge " + gradeCls(clsOf3(i)) + "'>" + clsOf3(i) + "</span></td>" +
        "<td>" + fmtInt(n) + "</td>" +
        "<td>" + fmtPct(total ? n / total : null) + "</td>" +
        "<td>" + fmtArea(areaTotal == null ? null : areaTotal * n / total) + "</td></tr>";
    }
    rows += "<tr style='background:#f7faf8;font-weight:600'><td>合计</td><td>—</td><td>" + fmtInt(total) +
      "</td><td>100.00%</td><td>" + fmtArea(areaTotal) + "</td></tr>";
    return "<div class='px-scroll'><table class='px-table'><thead><tr><th>长势指数 P 分级</th><th>等级</th><th>像元数</th><th>占比</th><th>监测覆盖面积（估算，万亩）</th></tr></thead><tbody>" + rows + "</tbody></table></div>";
  }

  function unitsTable(ctx) {
    var list = (ctx.viewData || []).slice();
    if (!list.length) return "<div class='px-empty'>当前视图暂无行政单元</div>";
    list.sort(function (a, b) {
      var av = a.value == null || isNaN(a.value) ? -999 : a.value;
      var bv = b.value == null || isNaN(b.value) ? -999 : b.value;
      return bv - av;
    });
    var withData = list.filter(function (d) { return d.value != null && !isNaN(d.value); }).length;
    var rows = list.map(function (d) {
      var has = d.value != null && !isNaN(d.value);
      var grade = has ? (d.grade || gradeOf(d.value)) : null;
      var unit = (d.level === "city" || d.level === "province")
        ? ((d.n_valid == null ? "—" : d.n_valid) + " / " + (d.n_counties == null ? "—" : d.n_counties))
        : "—";
      return "<tr><td>" + esc(d.name || d.gb || "—") + "</td>" +
        "<td>" + (grade ? "<span class='px-badge " + gradeCls(grade) + "'>" + esc(grade) + "</span>"
          : (d.reason === "off_season" ? "<span class='px-badge none'>非生长期</span>"
          : (d.no_data || d.reason === "no_valid_s2_pixel" || (d.prior_px != null && d.prior_px > 0)
            ? "<span class='px-badge none'>无有效S2/HLS像元</span>"
            : "<span class='px-badge none'>无分布</span>"))) + "</td>" +
        "<td>" + (has ? fmtDiff(d.value) : "—") + "</td>" +
        "<td>" + (has ? fmtInt(d.valid_px || 0) : "0") + "</td>" +
        "<td>" + unit + "</td></tr>";
    }).join("");
    return "<div class='px-sub' style='margin:0 0 5px'>共 " + list.length + " 个行政单元，其中 " + withData + " 个本旬有效（按均值从高到低排列）</div>" +
      "<div class='px-scroll'><table class='px-table'><thead><tr><th>行政单元</th><th>等级</th><th>均值 P</th><th>有效像元</th><th>有值县 / 总县</th></tr></thead><tbody>" + rows + "</tbody></table></div>";
  }

  function openModal() {
    if (!$("px-style")) { var st = document.createElement("style"); st.id = "px-style"; st.textContent = CSS; document.head.appendChild(st); }
    closeModal();
    activeTab = "classes";
    modal = document.createElement("div");
    modal.className = "px-mask";
    modal.addEventListener("click", function (e) { if (e.target === modal) closeModal(); });
    document.body.appendChild(modal);
    renderModal();
  }

  function closeModal() {
    if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
    modal = null;
  }

  function renderModal() {
    if (!modal) return;
    modal.innerHTML = "";
    var panel = document.createElement("div");
    panel.className = "px-panel";
    modal.appendChild(panel);
    var bridge = window.NQMapBridge;
    if (!bridge || !bridge.getContext) {
      panel.innerHTML = "<div class='px-empty'>地图数据桥接尚未就绪，请刷新页面后重试。</div>";
      return;
    }
    var ctx = bridge.getContext();
    if (!ctx.meta || !ctx.adminIndex) {
      panel.innerHTML = "<div class='px-head'><div><h3>详细计算结果</h3></div><button type='button' class='px-close' aria-label='关闭'>×</button></div><div class='px-empty'>分作物像元数据加载中，请稍候再点“详细”。</div>";
      panel.querySelector(".px-close").addEventListener("click", closeModal);
      return;
    }
    if (ctx.noActiveCrop) {
      panel.innerHTML = "<div class='px-head'><div><h3>" + esc(ctx.regionName) + " · 详细计算结果</h3></div><button type='button' class='px-close' aria-label='关闭'>×</button></div>" +
        "<div class='px-empty'>当前地图区域在本旬暂无处于生长期的作物，不进行长势同比计算。可切换旬期或返回上级区域后再查看。</div>";
      panel.querySelector(".px-close").addEventListener("click", closeModal);
      return;
    }

    var counts = classCounts(ctx);
    var total = counts ? counts.reduce(function (a, b) { return a + b; }, 0) : (ctx.record ? (ctx.record.valid_px || 0) : 0);
    var mean = regionMean(ctx);
    var goodPx = counts ? counts[2] : 0;
    var flatPx = counts ? counts[1] : 0;
    var badPx = counts ? counts[0] : 0;
    var grade = mean && mean.grade;

    var idx = ctx.adminIndex;
    var sub = fmtWin(idx.window_primary || idx.window_cur || idx.window, idx.year) +
      (idx.window_prev || idx.prev_year ? " 对比 " + fmtWin(idx.window_prev, idx.prev_year) : "") +
      " · 250 m 像元 · 当前范围：" + ctx.regionName + " · " + ctx.cropName;

    var areaTotal = regionArea(ctx);
    var off = isOffSeason(ctx);
    var kpis = "<div class='px-kpis'>" +
      "<div class='px-kpi'><span>有效像元</span><b>" + fmtInt(total) + "</b></div>" +
      "<div class='px-kpi'><span>监测覆盖面积（估算，万亩）</span><b>" + fmtArea(areaTotal) + "</b></div>" +
      "<div class='px-kpi'><span>均值 P / 等级</span><b class='" + gradeCls(grade) + "'>" + (mean ? fmtDiff(mean.value) : (off ? "非生长期" : "—")) +
        (grade ? " · " + esc(grade) : "") + "</b></div>" +
      "<div class='px-kpi'><span>好·持平·差（像元占比）</span><b>" +
        (total ? fmtPct(goodPx / total) + "·" + fmtPct(flatPx / total) + "·" + fmtPct(badPx / total) : "—") + "</b></div>" +
      "</div>";

    var tabs = "<div class='px-tabs'><button type='button' class='px-tab " + (activeTab === "classes" ? "on" : "") +
      "' data-tab='classes'>分级统计（三级）</button><button type='button' class='px-tab " + (activeTab === "units" ? "on" : "") +
      "' data-tab='units'>行政单元明细</button></div>";

    var body = activeTab === "units" ? unitsTable(ctx) : classesTable(counts, total, ctx, areaTotal);

    panel.innerHTML =
      "<div class='px-head'><div><h3>" + esc(ctx.regionName) + " · " + esc(ctx.cropName) + " · 详细计算</h3>" +
      "<div class='px-sub'>" + esc(sub) + "</div></div><button type='button' class='px-close' aria-label='关闭'>×</button></div>" +
      kpis + tabs + body +
      "<div class='px-foot'>" + esc(sourceText()) + "</div>";

    panel.querySelector(".px-close").addEventListener("click", closeModal);
    panel.querySelectorAll(".px-tab").forEach(function (b) {
      b.addEventListener("click", function () { activeTab = b.getAttribute("data-tab"); renderModal(); });
    });
  }

  function mount() {
    var sel = $("mainCrop");
    if (!sel || !sel.parentNode) return;
    // 清理旧版本在顶栏挂载的试点按钮
    document.querySelectorAll(".topbar .px-btn").forEach(function (b) { b.remove(); });
    var old = $("px-btn");
    if (old) old.remove();
    var btn = document.createElement("button");
    btn.id = "px-btn";
    btn.type = "button";
    btn.className = "px-btn";
    btn.textContent = "详细";
    btn.title = "查看当前地图区域与所选作物的像元分级及行政单元详细计算结果";
    btn.addEventListener("click", openModal);
    sel.parentNode.insertBefore(btn, sel.nextSibling);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
  // 路由/刷新后若控件重建，确保按钮仍在下拉框后
  setTimeout(mount, 300);
  window.addEventListener("regionselect", function () { if (modal) renderModal(); });
  window.addEventListener("cropchange", function () { if (modal) renderModal(); });
  window.addEventListener("periodchange", function () { if (modal) renderModal(); });
  window.addEventListener("dataupdate", function () { if (modal) renderModal(); });
  window.NQPixelPilot = { open: openModal };
})();