/* 像元分级试点：顶栏按钮 + 三级/五级面积表。 */
(function () {
  "use strict";
  var CSS = "" +
    ".px-btn{border:1px solid #185FA5;background:#eef5fc;color:#185FA5;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;white-space:nowrap}" +
    ".px-mask{position:fixed;inset:0;background:rgba(18,32,24,.45);z-index:10000;display:flex;align-items:center;justify-content:center;padding:18px}" +
    ".px-panel{background:#fff;border-radius:12px;max-width:860px;width:100%;max-height:88vh;overflow:auto;padding:18px 20px;box-shadow:0 12px 40px rgba(0,0,0,.25);font-size:13px;color:#25332a;line-height:1.55}" +
    ".px-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}" +
    ".px-head h3{margin:0;font-size:17px;color:#123c2a}" +
    ".px-sub{color:#6b7a70;font-size:11.5px;margin:3px 0 12px}" +
    ".px-close{border:0;background:none;font-size:20px;line-height:1;cursor:pointer;color:#6b7a70}" +
    ".px-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0 12px}" +
    ".px-kpi{border:1px solid #e3ebe6;border-radius:8px;padding:7px 9px;background:#fbfdfc;min-width:0}" +
    ".px-kpi span{display:block;font-size:10.5px;color:#6b7a70;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".px-kpi b{font-size:15px;color:#185FA5}.px-kpi b.good{color:#1e7a3c}.px-kpi b.bad{color:#b42318}" +
    ".px-tabs{display:flex;gap:8px;margin:2px 0 10px}" +
    ".px-tab{border:1px solid #cfdcd4;background:#fff;color:#4c5c52;border-radius:999px;padding:4px 12px;font-size:12px;cursor:pointer}" +
    ".px-tab.on{border-color:#185FA5;background:#185FA5;color:#fff}" +
    ".px-table{width:100%;border-collapse:collapse;font-size:12px}" +
    ".px-table th,.px-table td{border:1px solid #e3ebe6;padding:6px 7px;text-align:right;white-space:nowrap}" +
    ".px-table th{background:#f3f7f5;color:#4c5c52;font-weight:600;text-align:center}" +
    ".px-table td:first-child,.px-table th:first-child{text-align:left}" +
    ".px-badge{display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px}" +
    ".px-badge.good{background:#e6f4ea;color:#1e7a3c}.px-badge.mid{background:#fff4db;color:#8a5a00}.px-badge.bad{background:#fde8e8;color:#b42318}" +
    ".px-note{font-size:11px;color:#8a6d1f;background:#fdf6e3;border:1px solid #f2e3b3;border-radius:8px;padding:8px 10px;line-height:1.6;margin-top:12px}" +
    ".px-foot{font-size:10.5px;color:#8a968f;margin-top:8px}" +
    "@media(max-width:720px){.px-kpis{grid-template-columns:1fr 1fr}.px-panel{padding:14px}.px-table{font-size:11px}.px-table th,.px-table td{padding:4px 5px}}";

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function fmt(n, d) { return n == null || isNaN(n) ? "—" : Number(n).toFixed(d == null ? 1 : d); }
  function pct(n) { return n == null || isNaN(n) ? "—" : (n * 100).toFixed(2) + "%"; }
  function cls(name) { return (name === "好" || name === "较好") ? "good" : (name === "差" || name === "较差") ? "bad" : "mid"; }

  function table(level) {
    var classes = level.classes || {};
    var rows = Object.keys(classes).map(function (name) {
      var v = classes[name];
      return "<tr><td><span class='px-badge " + cls(name) + "'>" + esc(name) + "</span></td>" +
        "<td>" + (v.pixels == null ? "—" : v.pixels.toLocaleString()) + "</td>" +
        "<td>" + fmt(v.area_mu, 1) + "</td><td>" + pct(v.proportion) + "</td>" +
        "<td>" + fmt(v.ndvi_cur, 4) + "</td><td>" + fmt(v.ndvi_prev, 4) + "</td><td>" + fmt(v.ratio, 4) + "</td></tr>";
    }).join("");
    return "<table class='px-table'><thead><tr><th>类别</th><th>像元数</th><th>面积(亩)</th><th>占比</th><th>本年NDVI</th><th>上年NDVI</th><th>比值</th></tr></thead><tbody>" + rows + "</tbody></table>";
  }

  function render(panel, data, key) {
    var level = data[key] || {};
    var is5 = key === "levels5";
    var rel = data.levels3 ? data.levels3.rel_change : null;
    var sub = "本期 " + (data.period ? data.period.cur : "—") + " / 上年 " + (data.period ? data.period.prev : "—") +
      " · " + data.resolution_m + " m · " + data.grid[0] + "×" + data.grid[1] + " · " + data.mask;
    var kpis = "<div class='px-kpis'>" +
      "<div class='px-kpi'><span>参与统计像元</span><b>" + (data.total_pixels ? data.total_pixels.toLocaleString() : "—") + "</b></div>" +
      "<div class='px-kpi'><span>总面积（亩）</span><b>" + fmt(data.total_area_mu, 1) + "</b></div>" +
      "<div class='px-kpi'><span>" + (is5 ? "（好+较好）−（较差+差）" : "好减差") + "</span><b class='" + (level.evaluation === "Fine" ? "good" : level.evaluation === "Inferior" ? "bad" : "mid") + "'>" + pct(level.eval_index) + "</b></div>" +
      "<div class='px-kpi'><span>NDVI 同比</span><b class='" + (rel > 0.1 ? "good" : rel < -0.1 ? "bad" : "mid") + "'>" + (rel == null ? "—" : (rel >= 0 ? "+" : "") + pct(rel)) + "</b></div></div>";
    var tabs = "<div class='px-tabs'><button type='button' class='px-tab " + (!is5 ? "on" : "") + "' data-level='levels3'>三级</button><button type='button' class='px-tab " + (is5 ? "on" : "") + "' data-level='levels5'>五级</button></div>";
    var note = "<div class='px-note'><b>口径：</b>P = 本年 NDVI / 上年 NDVI − 1；三级 P&gt;0.1 好、−0.1~0.1 持平、P&lt;−0.1 差；五级 high=" + (data.levels5 && data.levels5.high != null ? data.levels5.high : "—") + "，low=" + (data.levels5 && data.levels5.low != null ? data.levels5.low : "—") + "。像元面积按 20 m 网格计算，1 亩=666.667 m²。<br><b>边界：</b>" + (data.caveats || []).map(esc).join(" ") + "</div>" +
      "<div class='px-foot'>数据源：Sentinel-2 L2A（Planetary Computer）+ ESA WorldCover 2021；当前仅周口试点，未接全国。</div>";
    panel.innerHTML = "<div class='px-head'><div><h3>" + esc(data.name) + " · 像元级长势分级</h3><div class='px-sub'>" + esc(sub) + "</div></div><button type='button' class='px-close' aria-label='关闭'>×</button></div>" + kpis + tabs + table(level) + note;
    panel.querySelector(".px-close").addEventListener("click", function () { if (panel.parentNode) panel.parentNode.removeChild(panel); });
    panel.querySelectorAll(".px-tab").forEach(function (b) { b.addEventListener("click", function () { render(panel, data, b.getAttribute("data-level")); }); });
    var tbody = panel.querySelector(".px-table tbody");
    if (tbody) { var tr = document.createElement("tr"); tr.innerHTML = "<td><b>合计</b></td><td><b>" + (data.total_pixels ? data.total_pixels.toLocaleString() : "—") + "</b></td><td><b>" + fmt(data.total_area_mu, 1) + "</b></td><td><b>100.00%</b></td><td>—</td><td>—</td><td>—</td>"; tr.style.background = "#f7faf8"; tbody.appendChild(tr); }
  }

  function openModal() {
    if (!$("px-style")) { var s = document.createElement("style"); s.id = "px-style"; s.textContent = CSS; document.head.appendChild(s); }
    var mask = document.createElement("div"); mask.className = "px-mask";
    var panel = document.createElement("div"); panel.className = "px-panel";
    panel.innerHTML = "<div style='padding:24px;text-align:center;color:#6b7a70'>正在读取周口试点成果…</div>";
    mask.appendChild(panel);
    mask.addEventListener("click", function (e) { if (e.target === mask && mask.parentNode) mask.parentNode.removeChild(mask); });
    document.body.appendChild(mask);
    fetch("data/pixel/zhoukou.json", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) { render(panel, data, "levels3"); })
      .catch(function (e) { panel.innerHTML = "<div class='px-head'><div><h3>像元分级试点</h3><div class='px-sub'>读取失败：" + esc(e && e.message ? e.message : e) + "</div></div><button type='button' class='px-close'>×</button></div><div class='px-note'>试点数据文件尚未发布。</div>"; var b = panel.querySelector(".px-close"); if (b) b.addEventListener("click", function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }); });
  }

  function mount() {
    var host = document.querySelector(".topbar-right");
    if (!host || $("px-btn")) return;
    var btn = document.createElement("button"); btn.id = "px-btn"; btn.type = "button"; btn.className = "px-btn"; btn.textContent = "像元分级试点"; btn.title = "周口试点：逐像元 NDVI 比值分级、面积账、三级/五级"; btn.addEventListener("click", openModal); host.insertBefore(btn, host.firstChild);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
  window.NQPixelPilot = { open: openModal };
})();
