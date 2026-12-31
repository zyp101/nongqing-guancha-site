/* 农情观察 · 平台数据健康状态入口
   读取 data/health.json，显示各监测模块数据日期、距今天数、是否偏旧，以及订阅存储健康。 */
(function () {
  "use strict";
  if (window.__nqHealthUI) return;
  window.__nqHealthUI = true;

  var LABELS = {
    agromet: "农业气象", climate: "农业气候", disaster: "灾害监测", soil_moisture: "土壤墒情",
    pixel_growth: "分作物像元长势", ndvi_curve: "NDVI 历年同期"
  };
  var ORDER = ["climate", "agromet", "disaster", "soil_moisture", "pixel_growth", "ndvi_curve"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }
  function fmtTime(v) {
    if (!v) return "—";
    var d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    try {
      return d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return String(v); }
  }
  function modalEl() { return document.getElementById("nqHealthModal"); }
  function closeModal() {
    var m = modalEl();
    if (m) m.hidden = true;
    document.body.classList.remove("nq-method-open");
  }
  function openModal() {
    var m = modalEl();
    if (!m) return;
    m.hidden = false;
    document.body.classList.add("nq-method-open");
    var body = document.getElementById("nqHealthBody");
    var sub = document.getElementById("nqHealthSub");
    if (body) body.innerHTML = '<div class="nq-health-loading">正在读取数据健康快照…</div>';
    if (sub) sub.textContent = "读取中…";
    fetch("data/health.json", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (h) {
      renderHealth(h);
    }).catch(function (e) {
      if (sub) sub.textContent = "数据状态读取失败";
      if (body) body.innerHTML = '<div class="nq-health-error">数据健康快照读取失败：' + esc((e && e.message) || e) + "。请稍后刷新页面重试。</div>";
    });
  }
  function renderHealth(h) {
    var body = document.getElementById("nqHealthBody");
    var sub = document.getElementById("nqHealthSub");
    var fresh = (h && h.freshness) || {};
    var items = fresh.items || {};
    var stale = ORDER.filter(function (k) { return items[k] && items[k].stale; });
    var hard = ORDER.filter(function (k) { return items[k] && items[k].hard_max_age_days != null && items[k].age_days != null && Number(items[k].age_days) > Number(items[k].hard_max_age_days); });
    var btn = document.getElementById("nqHealthOpen");
    if (btn) btn.classList.toggle("nq-has-stale", stale.length > 0);
    if (sub) sub.textContent = "快照参考日 " + (fresh.reference_date || "—") + " · " + (stale.length ? (stale.length + " 个模块偏旧，请以“历史参考”看待") : "全部模块在阈值内");
    var html = "";
    html += '<div class="nq-health-summary">';
    html += '<span class="nq-health-pill' + (stale.length ? " bad" : "") + '">' + (stale.length ? ("偏旧模块 " + stale.length + " 个") : "数据新鲜度正常") + "</span>";
    if (hard.length) html += '<span class="nq-health-pill bad">超过最大滞后 ' + hard.length + " 个</span>";
    var subInfo = h && h.subscription;
    if (subInfo) {
      var ok = !!subInfo.ok;
      html += '<span class="nq-health-pill' + (ok ? "" : " bad") + '">订阅存储：' + esc(subInfo.store || "—") + " · " + (ok ? "正常" : "异常") + " · 有效订阅 " + esc(subInfo.active_subscribers != null ? subInfo.active_subscribers : "—") + "</span>";
    }
    html += "</div>";
    html += '<table class="nq-health-table"><thead><tr><th>监测模块</th><th>数据日期</th><th class="num">距参考日（天）</th><th>阈值（天）</th><th>状态</th></tr></thead><tbody>';
    ORDER.forEach(function (k) {
      var it = items[k];
      if (!it) return;
      var st = !!it.stale;
      var hardOver = it.hard_max_age_days != null && it.age_days != null && Number(it.age_days) > Number(it.hard_max_age_days);
      var badgeCls = hardOver ? "hard" : (st ? "stale" : "");
      var badgeTxt = hardOver ? "超过最大滞后" : (st ? "偏旧 · 历史参考" : "正常");
      html += "<tr><td><b>" + esc(LABELS[k] || k) + "</b></td><td>" + esc(it.as_of || "—") + '</td><td class="num">' + esc(it.age_days != null ? it.age_days : "—") + "</td><td>" + esc(it.max_age_days != null ? (it.max_age_days + " / " + (it.hard_max_age_days != null ? it.hard_max_age_days : "—")) : "—") + '</td><td><span class="nq-health-badge ' + badgeCls + '">' + badgeTxt + "</span></td></tr>";
    });
    html += "</tbody></table>";
    if (stale.length) {
      html += '<p class="nq-health-note"><b>偏旧提示：</b>' + stale.map(function (k) { return esc(LABELS[k] || k) + "（" + esc((items[k] && items[k].as_of) || "—") + "）"; }).join("、") + " 超过常规时效阈值；对应页面与订阅简报会标注“历史参考”，不代表当日实况。</p>";
    }
    var cov = h && h.ndvi_curve && h.ndvi_curve.coverage;
    if (cov) {
      html += '<p class="nq-health-note"><b>长势/NDVI 覆盖：</b>作物掩膜县 ' + esc(cov.crop_mask_counties != null ? cov.crop_mask_counties : "—") + " 个，有作物数据的 NDVI 县文件 " + esc(cov.ndvi_valid_county_files != null ? cov.ndvi_valid_county_files : (cov.ndvi_county_files != null ? cov.ndvi_county_files : "—")) + " 个（空文件 " + esc(cov.ndvi_empty_counties != null ? cov.ndvi_empty_counties : "—") + " 个），" +
  "已建掩膜县内覆盖率 " + (cov.ndvi_mask_coverage != null ? esc((Number(cov.ndvi_mask_coverage) * 100).toFixed(2) + "%") : "—") +
  (cov.total_county_units ? "，占全部 " + esc(cov.total_county_units) + " 个县级单元 " + (cov.ndvi_national_coverage != null ? esc((Number(cov.ndvi_national_coverage) * 100).toFixed(1) + "%") : "—") : "") +
  "；无作物掩膜县 " + esc(cov.no_mask_counties != null ? cov.no_mask_counties : "—") + " 个，掩膜县中暂无 NDVI 作物曲线 " + esc(cov.ndvi_missing_mask_counties != null ? cov.ndvi_missing_mask_counties : "—") + " 个。</p>";
    }
    var ps = h && h.phenology_sources;
    if (ps && ps.total_county_crops) {
      function pctText(v) { return v != null ? (Number(v) * 100).toFixed(1) + "%" : "—"; }
      html += '<div class="nq-health-subhead"><b>物候来源覆盖率</b>（按县级长势有值“县-作物”组合，共 ' + esc(ps.total_county_crops) + ' 个）</div>';
      html += '<table class="nq-health-table"><thead><tr><th>来源</th><th class="num">县-作物组合</th><th class="num">占比</th><th>含义</th></tr></thead><tbody>';
      html += '<tr><td><b>本县实测</b></td><td class="num">' + esc(ps.local) + '</td><td class="num">' + pctText(ps.local_ratio) + '</td><td>本县物候表有该作物物候记录</td></tr>';
      html += '<tr><td><b>省级参考</b></td><td class="num">' + esc(ps.province_reference) + '</td><td class="num">' + pctText(ps.province_reference_ratio) + '</td><td>本县无记录，回退同省省级物候表</td></tr>';
      html += '<tr><td><b>参考农事历</b></td><td class="num">' + esc(ps.reference_calendar) + '</td><td class="num">' + pctText(ps.reference_calendar_ratio) + '</td><td>本县与同省均无记录，按内置参考农事历与纬度估算</td></tr>';
      html += '</tbody></table>';
      var pc = ps.by_crop || {};
      var pcRows = Object.keys(pc).filter(function (k) { return pc[k] && (pc[k].province_reference || pc[k].reference_calendar); }).map(function (k) {
        var o = pc[k];
        return "<tr><td>" + esc(o.name || k) + "</td><td class='num'>" + esc(o.total) + "</td><td class='num'>" + esc(o.local) + "（" + pctText(o.local_ratio) + "）</td><td class='num'>" + esc(o.province_reference) + "</td><td class='num'>" + esc(o.reference_calendar) + "</td></tr>";
      }).join("");
      if (pcRows) {
        html += '<table class="nq-health-table"><thead><tr><th>含非本县实测的作物</th><th class="num">合计</th><th class="num">本县实测</th><th class="num">省级参考</th><th class="num">参考农事历</th></tr></thead><tbody>' + pcRows + '</tbody></table>';
      }
      html += '<p class="nq-health-note">' + esc(ps.definition || "本县实测 / 省级参考 / 参考农事历口径见方法说明。") + '</p>';
    }
    html += '<p class="nq-health-note"><b>口径：</b>' + esc((h && h.climate && h.climate.source) || "Open-Meteo 代表点；全国为省级代表点按省界球面面积加权估算") + "。</p>";
    html += '<p class="nq-health-note">数据健康由统一快照生成；农业气象与农业气候为不同产品：农业气象为省会/首府代表点，农业气候省/市/县为行政区几何中心附近代表点，二者均非全省面积加权实况。</p>';
    if (body) body.innerHTML = html;
  }
  function init() {
    var right = document.querySelector(".topbar-right");
    if (!right) return;
    if (!document.getElementById("nqHealthOpen")) {
      var btn = document.createElement("button");
      btn.id = "nqHealthOpen";
      btn.type = "button";
      btn.className = "nq-sub-open nq-health-open";
      btn.textContent = "数据状态";
      btn.title = "查看各监测模块数据新鲜度与订阅健康";
      var sub = document.getElementById("nqSubOpen");
      if (sub && sub.parentNode === right) right.insertBefore(btn, sub);
      else right.appendChild(btn);
      btn.addEventListener("click", openModal);
    }
    if (!document.getElementById("nqHealthModal")) {
      var modal = document.createElement("div");
      modal.id = "nqHealthModal";
      modal.className = "nq-method-modal";
      modal.hidden = true;
      modal.innerHTML =
        '<div class="nq-method-backdrop" data-health-close></div>' +
        '<div class="nq-method-dialog nq-health-dialog" role="dialog" aria-modal="true" aria-labelledby="nqHealthTitle">' +
          '<div class="nq-method-head"><div><h3 id="nqHealthTitle">平台数据状态</h3><p id="nqHealthSub">读取中…</p></div>' +
          '<button type="button" class="nq-method-close" data-health-close aria-label="关闭">×</button></div>' +
          '<div class="nq-method-body nq-health-body" id="nqHealthBody"><div class="nq-health-loading">加载中…</div></div>' +
        "</div>";
      document.body.appendChild(modal);
      modal.addEventListener("click", function (e) {
        if (e.target && e.target.closest && e.target.closest("[data-health-close]")) closeModal();
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && modal && !modal.hidden) closeModal();
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
