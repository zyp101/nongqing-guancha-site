/* 右侧农业气象分析 · 数据源：流水线预生成（Open-Meteo forecast + archive）
   站点读取 data/climate.json；若某区域缺失则回退到浏览器端实时拉取 Open-Meteo。
   随地图所选区域联动：省/市/县 → 读取该行政区的结果
   展示：实况 + 本月上/中/下旬 与 上年同期 对比 */
(function () {
  "use strict";

  var TENDAY = ["上旬", "中旬", "下旬"];
  var LEVEL_CN = { province: "省级", city: "市级", county: "县级" };

  function levelLabel(gb, level) {
    if (gb && String(gb).slice(-4) === "0000") {
      var p = String(gb).slice(3, 5);
      if (p === "11" || p === "12" || p === "31" || p === "50") return "直辖市";
      if (p === "81" || p === "82") return "";   // 名称已含“特别行政区”
      return "省级";
    }
    return LEVEL_CN[level] || "";
  }

  function regionTitle(gb, name, level) {
    var s = levelLabel(gb, level);
    return name + (s ? "（" + s + "）" : "");
  }

  var CLIMATE_REGIONS = {};    // 已加载省份的气象记录
  var GROWTH_REGIONS = {};     // 分作物像元级长势：当前作物的省/市/县统计记录
  var GROWTH_CROP = "winter_wheat";
  var GROWTH_CROP_NAME = "冬小麦";
  var ADMIN_INDEX = null;
  var mergedProv = {};
  var growthProvMerged = {};
  var charts = { weather: null, countryWeather: null };
  var regionSeq = 0;

  function $(id) { return document.getElementById(id); }
  function fmt(n, d) { if (n == null || isNaN(n)) return "—"; return Number(n).toFixed(d == null ? 1 : d); }

  // 时间展示统一走北京时间；长势生成时间与气象更新时间分两个独立 span，不再共用一个 #rpUpdated。
  var wxCtx = { live: false, snapshot: "", stale: false };
  function growthStamp() {
    return (ADMIN_INDEX && (ADMIN_INDEX.crop_pixel_generated_at || ADMIN_INDEX.generated_at)) || "";
  }
  function isStaleSnapshot(value) {
    var h = (window.NQTime && NQTime.ageHours(value));
    return h != null && h > 36;
  }
  function setGrowthTime(value) {
    var el = $("rpGrowthTime");
    if (!el) return;
    var cls = "rp-updated rp-growth-time";
    if (value === "loading") {
      el.textContent = "长势数据：加载中…";
      el.className = cls;
      el.title = "正在加载分作物像元级长势数据（北京时间）";
      return;
    }
    var s = (window.NQTime && NQTime.fmtDateTime(value)) || "";
    if (!s || s === "—") {
      el.textContent = "长势数据：—";
      el.className = cls;
      el.title = "分作物像元级长势数据生成时间未知";
      return;
    }
    el.textContent = "长势数据：" + s;
    el.className = cls;
    el.title = "分作物像元级长势数据生成时间（北京时间），不是实时流";
  }
  function setWxTime(value, opts) {
    var el = $("rpWxTime");
    if (!el) return;
    opts = opts || {};
    var cls = "rp-updated rp-wx-time";
    if (value === "loading") {
      el.textContent = "气象数据：加载中…";
      el.className = cls;
      el.title = "正在加载气象数据（北京时间）";
      return;
    }
    if (value === "empty") {
      el.textContent = "气象数据：暂无";
      el.className = cls;
      el.title = "该区域暂无气象数据";
      return;
    }
    if (value === "error") {
      el.textContent = "气象数据：获取失败";
      el.className = cls + " stale";
      el.title = "气象数据获取失败，请刷新重试";
      return;
    }
    var s = (window.NQTime && NQTime.fmtDateTime(value)) || "";
    if (!s || s === "—") {
      el.textContent = "气象数据：—";
      el.className = cls;
      el.title = "气象数据时间未知";
      return;
    }
    var txt = (opts.live ? "气象数据（实时）：" : "气象数据：") + s;
    if (opts.stale) txt += "（快照偏旧）";
    el.textContent = txt;
    el.className = cls + (opts.stale ? " stale" : "");
    el.title = (opts.live
      ? "Open-Meteo 实时回退数据，非每日快照"
      : "气象快照的观测/生成时间（北京时间）" + (opts.snapshotAt ? "；生成于 " + NQTime.fmtDateTime(opts.snapshotAt) : "")) +
      "；与长势数据时间相互独立";
  }

  var WMO = {
    0: "晴", 1: "晴间多云", 2: "多云", 3: "阴", 45: "雾", 48: "雾凇",
    51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 56: "冻毛毛雨", 57: "冻毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨", 66: "冻雨", 67: "冻雨",
    71: "小雪", 73: "中雪", 75: "大雪", 77: "米雪",
    80: "阵雨", 81: "强阵雨", 82: "强阵雨", 85: "阵雪", 86: "强阵雪",
    95: "雷阵雨", 96: "雷阵雨伴冰雹", 99: "强雷阵雨伴冰雹"
  };
  function wmoDesc(code) { return WMO[code] || "—"; }

  function tenIdx(ds) { var d = +ds.slice(8, 10); return d <= 10 ? 0 : (d <= 20 ? 1 : 2); }

  // 日均气温优先使用 Open-Meteo temperature_2m_mean，缺失时才回退 (Tmax+Tmin)/2
  function tempMeanAt(tmean, tmax, tmin, i) {
    var v = tmean && tmean[i];
    if (v != null && !isNaN(v)) return +v;
    var a = tmax && tmax[i], b = tmin && tmin[i];
    return (a != null && b != null) ? (a + b) / 2 : null;
  }

  function aggTenDays(times, tmean, prec) {
    var buckets = [[], [], []];
    for (var i = 0; i < times.length; i++) {
      var t = tmean[i];
      if (t == null || isNaN(t)) continue;
      buckets[tenIdx(times[i])].push({ t: t, p: prec[i] || 0 });
    }
    return buckets.map(function (bk) {
      if (!bk.length) return null;
      var st = 0, sp = 0;
      bk.forEach(function (x) { st += x.t; sp += x.p; });
      return { temp: st / bk.length, precip: sp, days: bk.length };
    });
  }

  function monthAgg(times, tmean, prec) {
    var st = 0, sp = 0, n = 0;
    for (var i = 0; i < times.length; i++) {
      var t = tmean[i];
      if (t == null || isNaN(t)) continue;
      st += t; sp += (prec[i] || 0); n++;
    }
    return n ? { temp: st / n, precip: sp, days: n } : null;
  }

  function fetchJSON(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }

  function deltaTemp(d) {
    if (d == null || isNaN(d)) return "";
    if (Math.abs(d) < 0.05) return "较上年持平";
    return "较上年" + (d > 0 ? "偏高 " : "偏低 ") + Math.abs(d).toFixed(1) + "℃";
  }
  function deltaPrecip(d) {
    if (d == null || isNaN(d)) return "";
    if (Math.abs(d) < 0.05) return "较上年持平";
    return "较上年" + (d > 0 ? "偏多 " : "偏少 ") + Math.abs(d).toFixed(1) + "mm";
  }

  function median(arr) {
    if (!arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function kpisHtml(thisMonth, lyMonth, avg) {
    var dT = (thisMonth && lyMonth) ? (thisMonth.temp - lyMonth.temp) : null;
    var dP = (thisMonth && lyMonth) ? (thisMonth.precip - lyMonth.precip) : null;
    var kpis = [
      { label: avg ? "省级代表点降水" : "代表点本月降水", value: fmt(thisMonth && thisMonth.precip, 1), unit: "mm", delta: deltaPrecip(dP) },
      { label: avg ? "省级代表点气温" : "代表点本月气温", value: fmt(thisMonth && thisMonth.temp, 1), unit: "℃", delta: deltaTemp(dT) },
      { label: "上年同期降水", value: fmt(lyMonth && lyMonth.precip, 1), unit: "mm", delta: "" },
      { label: "上年同期气温", value: fmt(lyMonth && lyMonth.temp, 1), unit: "℃", delta: "" }
    ];
    return kpis.map(function (k) {
      var cls = k.delta.indexOf("偏高") >= 0 || k.delta.indexOf("偏多") >= 0 ? "up"
        : (k.delta.indexOf("偏低") >= 0 || k.delta.indexOf("偏少") >= 0 ? "down" : "flat");
      return '<div class="kpi"><div class="label">' + k.label + '</div><div class="value">' +
        k.value + "<small>" + k.unit + '</small></div><div class="delta ' + cls + '">' +
        (k.delta || "&nbsp;") + "</div></div>";
    }).join("");
  }

  // 全国气象 KPI：实况 + 省级月均 + 上年同期，全部压在一行
  function wxStripHtml(cur, thisMonth, lyMonth) {
    var time = cur && cur.time ? String(cur.time).slice(11, 16) : "";
    var dT = (thisMonth && lyMonth) ? (thisMonth.temp - lyMonth.temp) : null;
    var dP = (thisMonth && lyMonth) ? (thisMonth.precip - lyMonth.precip) : null;
    var items = [
      { label: "省级代表点降水", value: fmt(thisMonth && thisMonth.precip, 1), unit: "mm", delta: deltaPrecip(dP) },
      { label: "省级代表点气温", value: fmt(thisMonth && thisMonth.temp, 1), unit: "℃", delta: deltaTemp(dT) },
      { label: "上年同期降水", value: fmt(lyMonth && lyMonth.precip, 1), unit: "mm" },
      { label: "上年同期气温", value: fmt(lyMonth && lyMonth.temp, 1), unit: "℃" }
    ];
    return items.map(function (k) {
      var foot = k.delta ? k.delta.replace(/^较上年/, "") : (k.sub || "&nbsp;");
      var cls = foot.indexOf("偏高") >= 0 || foot.indexOf("偏多") >= 0 ? "up"
        : (foot.indexOf("偏低") >= 0 || foot.indexOf("偏少") >= 0 ? "down" : "flat");
      var tip = k.label + " " + k.value + k.unit + (k.delta ? "，" + k.delta : "");
      return '<div class="kpi wx-kpi" title="' + tip + '"><div class="label">' + k.label + '</div><div class="value">' +
        k.value + "<small>" + k.unit + '</small></div><div class="delta ' + cls + '">' + foot + "</div></div>";
    }).join("");
  }

  function tensRowsHtml(thisTens, lyTens) {
    var rows = "";
    for (var i = 0; i < 3; i++) {
      var t = thisTens[i], l = lyTens[i];
      var tdT = (t && l) ? (t.temp - l.temp) : null;
      var tdP = (t && l) ? (t.precip - l.precip) : null;
      rows += "<tr>" +
        "<td>" + TENDAY[i] + "</td>" +
        "<td>" + (t ? fmt(t.temp, 1) : "—") + "</td>" +
        "<td>" + (l ? fmt(l.temp, 1) : "—") + "</td>" +
        '<td class="' + (tdT == null ? "dnone" : (tdT >= 0 ? "dpos" : "dneg")) + '">' +
          (tdT == null ? "—" : (tdT >= 0 ? "+" : "") + fmt(tdT, 1)) + "</td>" +
        "<td>" + (t ? fmt(t.precip, 1) : "—") + "</td>" +
        "<td>" + (l ? fmt(l.precip, 1) : "—") + "</td>" +
        '<td class="' + (tdP == null ? "dnone" : (tdP >= 0 ? "dpos" : "dneg")) + '">' +
          (tdP == null ? "—" : (tdP >= 0 ? "+" : "") + fmt(tdP, 1)) + "</td>" +
        "</tr>";
    }
    return rows;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtDiff(v) {
    if (v == null || isNaN(v)) return "—";
    return (v >= 0 ? "+" : "") + (Number(v) * 100).toFixed(1) + "%";
  }

  function renderMaoqing(gb) {
    var box = $("maoKpis");
    if (!box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    var rec = GROWTH_REGIONS[gb] || null;

    function kpi(label, value, cls, title) {
      var d = el("div", "kpi kpi-compact");
      if (title) d.title = title;
      d.appendChild(el("span", "label", label));
      d.appendChild(el("b", "value " + (cls || ""), value));
      return d;
    }
    if (!rec || rec.value == null) {
      var onlySmall = !!(rec && rec.reason === "small_sample_only");
      box.appendChild(kpi("作物", GROWTH_CROP_NAME));
      box.appendChild(kpi("长势等级", onlySmall ? "样本不足（不参与统计）" : "无该作物分布", "none"));
      box.appendChild(kpi("均值 P", "—", "", onlySmall ? "下辖县均为小样本（有效像元或先验像元 < 30），不参与市/省/全国统计" : ""));
      box.appendChild(kpi("有效像元", "0"));
      box.appendChild(kpi("县级单元", onlySmall ? ("0 / " + (rec.n_counties != null ? rec.n_counties : "—") + "（样本不足 " + (rec.n_small_sample != null ? rec.n_small_sample : "—") + "）") : "0"));
      return;
    }
    var gradeCls = rec.grade === "好" ? "good" : (rec.grade === "差" ? "bad" : "mid");
    var smallSample = rec.small_sample != null ? !!rec.small_sample :
      ((rec.valid_px != null && rec.valid_px < 30) || (rec.prior_px != null && rec.prior_px < 30));
    var gradeText = smallSample ? "样本不足（不参与统计，仅供参考）" : (rec.grade || "—");
    var gradeTitle = smallSample
      ? "有效像元 " + (rec.valid_px != null ? rec.valid_px : "—") + " / 同期像元 " + (rec.prior_px != null ? rec.prior_px : "—") + " 少于 30，不参与统计与排行，仅供参考"
      : "";
    box.appendChild(kpi("作物", GROWTH_CROP_NAME));
    box.appendChild(kpi("长势等级", gradeText, gradeCls, gradeTitle));
    box.appendChild(kpi("均值 P", fmtDiff(rec.value), rec.value >= 0 ? "good" : "bad"));
    box.appendChild(kpi("有效像元", rec.valid_px != null ? String(rec.valid_px) : "—", "", smallSample ? "有效像元/先验像元少于 30，样本不足" : ""));
    box.appendChild(kpi("县级单元", rec.level === "county" ? "1" :
      ((rec.n_valid != null ? rec.n_valid : "—") + " / " + (rec.n_counties != null ? rec.n_counties : "—") +
        (rec.n_small_sample ? "（小样本 " + rec.n_small_sample + "）" : "")),
      "", "分子为大样本有效县级单元（已剔除样本不足县）"));
  }

  function loadRegion(gb) {
    var prov = gb.slice(3, 5);
    var seq = ++regionSeq;
    countrySeq++;   // 使尚未返回的全国概览请求失效，避免覆盖已选省份
    setMode("region");
    setWxTime("loading");
    if (!ADMIN_INDEX) setGrowthTime("loading");
    Promise.all([
      NQData.climateProv(prov).catch(function () { return null; }),
      NQData.pixelAdminProv(prov).catch(function () { return null; }),
      NQData.pixelAdminIndex().catch(function () { return null; })
    ]).then(function (res) {
      if (seq !== regionSeq) return;
      var clim = res[0] || {};
      var doc = res[1] || {};
      if (res[2]) ADMIN_INDEX = res[2];
      setGrowthTime(growthStamp());
      if (!mergedProv[prov]) {
        for (var k in clim.regions || {}) {
          if (Object.prototype.hasOwnProperty.call(clim.regions, k)) CLIMATE_REGIONS[k] = clim.regions[k];
        }
        mergedProv[prov] = true;
      }
      if (!growthProvMerged[prov + ":" + GROWTH_CROP]) {
        var cdoc = doc && doc.crops && doc.crops[GROWTH_CROP];
        if (cdoc) {
          var groups = [cdoc.cities, cdoc.counties];
          for (var gi = 0; gi < groups.length; gi++) {
            var obj = groups[gi] || {};
            for (var m in obj) {
              if (Object.prototype.hasOwnProperty.call(obj, m)) GROWTH_REGIONS[m] = obj[m];
            }
          }
          if (cdoc.province) GROWTH_REGIONS[cdoc.province.gb] = cdoc.province;
        }
        growthProvMerged[prov + ":" + GROWTH_CROP] = true;
      }
      var rec = CLIMATE_REGIONS[gb];
      var c = GROWTH_REGIONS[gb];
      if (rec && rec.current && rec.this && clim.period && clim.period.month) {
        renderFromPipeline(gb, rec, c, clim);
      } else if (c) {
        loadRegionLive(gb, c, seq);
      } else {
        $("rpRegion").textContent = "暂无数据";
        setWxTime("empty");
      }
      renderMaoqing(gb);
    }).catch(function (e) {
      if (seq !== regionSeq) return;
      console.warn("区域数据加载失败：", e);
      setWxTime("error");
      $("analysis").textContent = "区域数据加载失败，请切换区域重试。";
      renderMaoqing(gb);
    });
  }

  function renderFromPipeline(gb, rec, c, doc) {
    liveFallback = false;
    var p = doc.period;
    var name = (c && c.name) || gb;
    var lvl = (c && c.level) || "";
    $("rpRegion").textContent = regionTitle(gb, name, lvl);
    wxCtx = { live: false, snapshot: doc.generated_at || "", stale: isStaleSnapshot(doc.generated_at) };
    setWxTime(doc.generated_at, { snapshotAt: doc.generated_at, stale: wxCtx.stale });

    var thisTens = (rec.this && rec.this.tens) || [null, null, null];
    var lyTens = (rec.last && rec.last.tens) || [null, null, null];
    var lyYear = +(String(p.last_year_month || "").slice(0, 4)) || (p.month ? +p.month.slice(0, 4) - 1 : null);
    render(rec.current || {}, thisTens, rec.this && rec.this.month,
      lyTens, rec.last && rec.last.month, p.month, p.day, lyYear,
      rec.this && rec.this.daily, rec.last && rec.last.daily,
      rec.this && rec.this.daily3m, rec.last && rec.last.daily3m);
  }

  function loadRegionLive(gb, c, seq) {
    if (seq !== regionSeq) return;
    if (!c || c.lat == null || c.lon == null) {
      if (c && !c._centroidTried) {
        c = Object.assign({}, c, { _centroidTried: true });
        NQData.centroids().then(function (cs) {
          if (seq !== regionSeq) return;
          var z = cs && cs[gb];
          if (z && z.lat != null && z.lon != null) {
            loadRegionLive(gb, Object.assign({}, c, { lat: z.lat, lon: z.lon }), seq);
          } else {
            setWxTime("empty");
          }
        }).catch(function () { setWxTime("empty"); });
      } else {
        setWxTime("empty");
      }
      return;
    }

    $("rpRegion").textContent = regionTitle(gb, c.name, c.level);
    wxCtx = { live: true, snapshot: "", stale: false };
    setWxTime("loading");
    $("analysis").textContent = "正在获取气象数据…";

    var lat = Number(c.lat).toFixed(4), lon = Number(c.lon).toFixed(4);
    var fUrl = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
      "&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m" +
      "&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum" +
      "&past_days=92&forecast_days=1&timezone=Asia%2FShanghai";

    fetchJSON(fUrl).then(function (f) {
      if (seq !== regionSeq) return;
      var cur = f.current || {};
      var nowTime = (cur.time || "").slice(0, 10);
      var curMonth = nowTime.slice(0, 7);
      var curDay = +nowTime.slice(8, 10);
      if (!curMonth) throw new Error("缺少实况时间");
      var ws = new Date(+nowTime.slice(0, 4), +nowTime.slice(5, 7) - 1, +nowTime.slice(8, 10) - 91);
      var winStart = ws.getFullYear() + "-" + ("0" + (ws.getMonth() + 1)).slice(-2) + "-" + ("0" + ws.getDate()).slice(-2);

      var d = f.daily || { time: [], temperature_2m_max: [], temperature_2m_min: [], temperature_2m_mean: [], precipitation_sum: [] };
      var dTime = d.time || [], dTmax = d.temperature_2m_max || [], dTmin = d.temperature_2m_min || [];
      var dTmean = d.temperature_2m_mean || [], dPrec = d.precipitation_sum || [];
      var dMean = [];
      for (var di = 0; di < dTime.length; di++) dMean.push(tempMeanAt(dTmean, dTmax, dTmin, di));
      var sel = { time: [], tmean: [], prec: [] };
      for (var i = 0; i < dTime.length; i++) {
        if (dTime[i].slice(0, 7) === curMonth && +dTime[i].slice(8, 10) <= curDay) {
          sel.time.push(dTime[i]); sel.tmean.push(dMean[i]); sel.prec.push(dPrec[i]);
        }
      }
      var thisTens = aggTenDays(sel.time, sel.tmean, sel.prec);
      var thisMonth = monthAgg(sel.time, sel.tmean, sel.prec);
      var thisDaily = toDaily(sel.time, sel.tmean, sel.prec);
      var thisDaily3m = toDaily3m(dTime, dMean, dPrec, winStart, nowTime);

      var lyYear = (+curMonth.slice(0, 4)) - 1;
      var lyWinStart = lyYear + winStart.slice(4);
      var lyToday = lyYear + nowTime.slice(4);
      var aUrl = "https://archive-api.open-meteo.com/v1/archive?latitude=" + lat + "&longitude=" + lon +
        "&start_date=" + lyWinStart + "&end_date=" + lyToday +
        "&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum&timezone=Asia%2FShanghai";

      return fetchJSON(aUrl).then(function (a) {
        if (seq !== regionSeq) return;
        var ad = a.daily || { time: [], temperature_2m_max: [], temperature_2m_min: [], temperature_2m_mean: [], precipitation_sum: [] };
        // 上年同期只聚合“上年同月 1 日至当天”，与本月口径一致；上年 92 天窗口只用于 3 个月曲线
        var aTime = ad.time || [], aTmax = ad.temperature_2m_max || [], aTmin = ad.temperature_2m_min || [];
        var aTmean = ad.temperature_2m_mean || [], aPrec = ad.precipitation_sum || [];
        var aMean = [];
        for (var ai = 0; ai < aTime.length; ai++) aMean.push(tempMeanAt(aTmean, aTmax, aTmin, ai));
        var lyMonthStart = lyYear + "-" + curMonth.slice(5, 7) + "-01";
        var lsel = { time: [], tmean: [], prec: [] };
        for (var mi = 0; mi < aTime.length; mi++) {
          var mt = aTime[mi];
          if (mt >= lyMonthStart && mt <= lyToday) {
            lsel.time.push(mt);
            lsel.tmean.push(aMean[mi]);
            lsel.prec.push(aPrec[mi]);
          }
        }
        var lyTens = aggTenDays(lsel.time, lsel.tmean, lsel.prec);
        var lyMon = monthAgg(lsel.time, lsel.tmean, lsel.prec);
        var lyDaily = toDaily(lsel.time, lsel.tmean, lsel.prec);
        var lyDaily3m = toDaily3m(aTime, aMean, aPrec, lyWinStart, lyToday);
        render(cur, thisTens, thisMonth, lyTens, lyMon, curMonth, curDay, lyYear,
          thisDaily, lyDaily, thisDaily3m, lyDaily3m);
      }).catch(function () {
        if (seq !== regionSeq) return;
        render(cur, thisTens, thisMonth, [null, null, null], null, curMonth, curDay, lyYear,
          thisDaily, null, thisDaily3m, null);
      });
    }).catch(function (err) {
      if (seq !== regionSeq) return;
      setWxTime("error");
      $("analysis").textContent = "气象数据获取失败，请稍后重试或切换区域。";
    });
  }

  var liveFallback = false; // 当前区域是否为 Open-Meteo 实时回退（非管线快照）

  function render(cur, thisTens, thisMonth, lyTens, lyMonth, curMonth, curDay, lyYear, thisDaily, lyDaily, thisDaily3m, lyDaily3m) {
    // 气象更新时间与长势数据生成时间分开显示：实时回退标“实时”，快照过旧标“快照偏旧”
    if (wxCtx.live) {
      setWxTime(cur.time || wxCtx.snapshot, { live: true });
    } else {
      setWxTime(wxCtx.snapshot || cur.time, { stale: wxCtx.stale, snapshotAt: wxCtx.snapshot });
    }
    var dT = (thisMonth && lyMonth) ? (thisMonth.temp - lyMonth.temp) : null;
    var dP = (thisMonth && lyMonth) ? (thisMonth.precip - lyMonth.precip) : null;
    $("wxStats").innerHTML =
      "代表点本月气温 <b>" + fmt(thisMonth && thisMonth.temp, 1) + " ℃</b>" +
      (dT != null && Math.abs(dT) >= 0.05
        ? ' <span class="' + (dT > 0 ? "up" : "down") + '">较上年' + (dT > 0 ? "偏高 " : "偏低 ") + Math.abs(dT).toFixed(1) + " ℃</span>" : "") +
      " · 代表点本月降水 <b>" + fmt(thisMonth && thisMonth.precip, 1) + " mm</b>" +
      (dP != null && Math.abs(dP) >= 0.05
        ? ' <span class="' + (dP > 0 ? "up" : "down") + '">较上年' + (dP > 0 ? "偏多 " : "偏少 ") + Math.abs(dP).toFixed(1) + " mm</span>" : "") +
      " · 上年同期：降水 " + fmt(lyMonth && lyMonth.precip, 1) + " mm · 气温 " + fmt(lyMonth && lyMonth.temp, 1) + " ℃（行政区几何中心附近）";

    // 图表：逐日优先，缺逐日数据时回退到上/中/下旬
    var d3 = thisDaily3m && thisDaily3m.length && lyDaily3m && lyDaily3m.length
      ? daily3mCurve(thisDaily3m, lyDaily3m, curMonth) : null;
    wxCurves.weather = d3;
    var daily = d3 ? null : dailyCurve(thisDaily, lyDaily);
    setWeatherTitle("weatherTitle", !!(d3 || daily));
    if (d3) {
      drawRangeChart("weather", "chartWeather");
    } else if (daily) {
      drawWeatherChart("chartWeather", "weather", {
        daily: true, days: daily.days, labels: daily.labels,
        thisT: daily.thisT, lyT: daily.lyT, thisP: daily.thisP, lyP: daily.lyP
      });
    } else {
      var thisT = [], lyT = [], thisP = [], lyP = [];
      for (var j = 0; j < 3; j++) {
        thisT.push(thisTens[j] ? +thisTens[j].temp.toFixed(1) : null);
        lyT.push(lyTens[j] ? +lyTens[j].temp.toFixed(1) : null);
        thisP.push(thisTens[j] ? +thisTens[j].precip.toFixed(1) : null);
        lyP.push(lyTens[j] ? +lyTens[j].precip.toFixed(1) : null);
      }
      drawWeatherChart("chartWeather", "weather", {
        daily: false, labels: TENDAY,
        thisT: thisT, lyT: lyT, thisP: thisP, lyP: lyP
      });
    }

    // 分析
    $("analysis").innerHTML = buildAnalysis(thisMonth, lyMonth, thisTens, lyTens, curMonth, curDay, lyYear, thisDaily);
  }

  function buildAnalysis(thisMonth, lyMonth, thisTens, lyTens, curMonth, curDay, lyYear, thisDaily) {
    if (!thisMonth) return "暂无足够数据生成分析。";
    var m = +curMonth.slice(5, 7);
    var s = "<b>" + m + " 月（截至 " + curDay + " 日）</b>代表点气温 <b>" + thisMonth.temp.toFixed(1) +
      "℃</b>，代表点累计降水 <b>" + thisMonth.precip.toFixed(1) + " mm</b>（行政区几何中心附近）。";
    if (lyMonth) {
      var dt = thisMonth.temp - lyMonth.temp, dp = thisMonth.precip - lyMonth.precip;
      s += "较上年同期（" + lyYear + " 年）气温" +
        (Math.abs(dt) < 0.05 ? "基本持平" : (dt > 0 ? "偏高 " : "偏低 ") + Math.abs(dt).toFixed(1) + "℃") + "，降水" +
        (Math.abs(dp) < 0.05 ? "基本持平" : (dp > 0 ? "偏多 " : "偏少 ") + Math.abs(dp).toFixed(1) + " mm") + "。";
    } else {
      s += "（上年同期数据暂不可用）";
    }
    if (thisTens[0] && thisTens[2]) {
      var d = thisTens[2].temp - thisTens[0].temp;
      s += "月内气温由上旬 " + thisTens[0].temp.toFixed(1) + "℃ 变化至下旬以来（截至 " + curDay + " 日）" + thisTens[2].temp.toFixed(1) +
        "℃，" + (d >= 0 ? "回升 " : "下降 ") + Math.abs(d).toFixed(1) + "℃。";
    }
    var wetDays = null;
    if (thisDaily && thisDaily.length) {
      wetDays = thisDaily.filter(function (x) { return x && x.p != null && +x.p > 0; }).length;
    }
    if (wetDays != null) {
      s += "本月降水日数 " + wetDays + " 天（日降水量≥0.1 mm），关注降水对农田墒情的影响。";
    } else {
      s += "关注降水对农田墒情的影响。";
    }
    return s;
  }

  function setWeatherTitle(id, daily) {
    var el = $(id);
    if (!el) return;
    el.textContent = daily
      ? "逐日气温（折线，℃）与降水（柱状，mm）"
      : "上中下旬气温（折线，℃）与降水（柱状，mm）";
  }

  // 范围切换：cm=当月，1m/2m/3m=近1/2/3月（30/61/92 天滚动窗口）
  var RANGES = {
    cm: { take: 0, name: "本月" },
    "1m": { take: 30, name: "近1月" },
    "2m": { take: 61, name: "近2月" },
    "3m": { take: 92, name: "近3月" }
  };
  var wxRange = { weather: "1m", countryWeather: "1m" };
  var wxCurves = { weather: null, countryWeather: null };

  function daily3mCurve(this3m, ly3m, curMonth) {
    var mm = "0" + (+String(curMonth || "").slice(5, 7));
    mm = mm.slice(-2);
    var cm = {}, lm = {}, keys = {};
    (this3m || []).forEach(function (x) {
      if (x && x.dt) { cm[x.dt] = x; keys[x.dt] = 1; }
    });
    (ly3m || []).forEach(function (x) {
      if (x && x.dt) { lm[x.dt] = x; keys[x.dt] = 1; }
    });
    var ks = Object.keys(keys).sort();
    if (!ks.length) return null;
    function build(list) {
      return {
        days: list.map(function (s) { return +s.slice(3, 5); }),
        labels: list.map(function (s) { return s.replace("-", "/"); }),
        thisT: list.map(function (s) { return cm[s] && cm[s].t != null ? +cm[s].t : null; }),
        lyT: list.map(function (s) { return lm[s] && lm[s].t != null ? +lm[s].t : null; }),
        thisP: list.map(function (s) { return cm[s] && cm[s].p != null ? +cm[s].p : null; }),
        lyP: list.map(function (s) { return lm[s] && lm[s].p != null ? +lm[s].p : null; })
      };
    }
    var cmList = ks.filter(function (s) { return s.slice(0, 2) === mm; });
    return { all: build(ks), cm: build(cmList.length ? cmList : ks) };
  }

  function sliceLast(c, n) {
    if (!c || c.labels.length <= n) return c;
    return {
      days: c.days.slice(-n),
      labels: c.labels.slice(-n),
      thisT: c.thisT.slice(-n),
      lyT: c.lyT.slice(-n),
      thisP: c.thisP.slice(-n),
      lyP: c.lyP.slice(-n)
    };
  }

  function drawRangeChart(key, elId) {
    var d3 = wxCurves[key];
    if (!d3) return;
    var r = RANGES[wxRange[key]] || RANGES.cm;
    var c = r.take ? sliceLast(d3.all, r.take) : d3.cm;
    drawWeatherChart(elId, key, {
      daily: true, days: c.days, labels: c.labels,
      thisT: c.thisT, lyT: c.lyT, thisP: c.thisP, lyP: c.lyP,
      nameThis: r.name, isWindow: !!r.take
    });
  }

  function setWxTabsActive(key) {
    document.querySelectorAll(".range-tabs").forEach(function (box) {
      box.querySelectorAll(".range-tab").forEach(function (btn) {
        btn.classList.toggle("active", btn.dataset.range === wxRange[key] && btn.parentElement === box);
      });
    });
  }

  function bindWxTabs() {
    document.querySelectorAll(".range-tabs").forEach(function (box) {
      box.addEventListener("click", function (ev) {
        var btn = ev.target.closest(".range-tab");
        if (!btn) return;
        var range = btn.dataset.range;
        var redraw = false;
        ["weather", "countryWeather"].forEach(function (key) {
          var d3 = wxCurves[key];
          if (d3 && wxRange[key] !== range) { wxRange[key] = range; redraw = true; }
        });
        if (!redraw) return;
        if (currentLevel === "country") {
          setWxTabsActive("countryWeather");
          drawRangeChart("countryWeather", "chartCountryWeather");
        } else {
          setWxTabsActive("weather");
          drawRangeChart("weather", "chartWeather");
        }
      });
    });
  }

  function dailyCurve(curArr, lyArr) {
    var cm = {}, lm = {}, days = {};
    (curArr || []).forEach(function (x) {
      if (x && x.d != null) { cm[x.d] = x; days[x.d] = 1; }
    });
    (lyArr || []).forEach(function (x) {
      if (x && x.d != null) { lm[x.d] = x; days[x.d] = 1; }
    });
    var keys = Object.keys(days).map(Number).sort(function (a, b) { return a - b; });
    if (!keys.length) return null;
    return {
      days: keys,
      labels: keys.map(function (d) { return d + "日"; }),
      thisT: keys.map(function (d) { return cm[d] && cm[d].t != null ? +cm[d].t : null; }),
      lyT: keys.map(function (d) { return lm[d] && lm[d].t != null ? +lm[d].t : null; }),
      thisP: keys.map(function (d) { return cm[d] && cm[d].p != null ? +cm[d].p : null; }),
      lyP: keys.map(function (d) { return lm[d] && lm[d].p != null ? +lm[d].p : null; })
    };
  }

  function toDaily(time, tmean, prec) {
    var out = [];
    for (var i = 0; i < time.length; i++) {
      out.push({
        d: +time[i].slice(8, 10),
        t: (tmean[i] != null && !isNaN(tmean[i])) ? +(+tmean[i]).toFixed(1) : null,
        p: prec[i] == null ? null : +(+prec[i]).toFixed(1)
      });
    }
    return out;
  }

  function toDaily3m(time, tmean, prec, startIso, endIso) {
    var out = [];
    for (var i = 0; i < time.length; i++) {
      var ds = time[i];
      if (ds < startIso || ds > endIso) continue;
      out.push({
        dt: ds.slice(5, 10),
        t: (tmean[i] != null && !isNaN(tmean[i])) ? +(+tmean[i]).toFixed(1) : null,
        p: prec[i] == null ? null : +(+prec[i]).toFixed(1)
      });
    }
    return out;
  }

  function drawWeatherChart(elId, key, opt) {
    var el = $(elId);
    if (!el || typeof echarts === "undefined") return;
    if (!charts[key]) {
      charts[key] = echarts.init(el);
      window.addEventListener("resize", function () { charts[key].resize(); });
      // flex 布局挤压容器时（卡片陆续渲染、视图切换）画布需跟随重算，避免溢出
      if (typeof ResizeObserver !== "undefined") {
        var ro = new ResizeObserver(function () {
          if (!charts[key] || charts[key].isDisposed()) return;
          charts[key].resize();
        });
        ro.observe(el);
      }
    }
    var daily = !!opt.daily;
    var labels = opt.labels || TENDAY;
    var thisT = opt.thisT || [], lyT = opt.lyT || [];
    var thisP = opt.thisP || [], lyP = opt.lyP || [];
    var days = opt.days || null;
    var nameThis = opt.nameThis || "本月";
    var nameLy = nameThis === "本月" ? "上年" : "上年同期";
    var T_CUR = "#e8590c", T_LY = "#f3b27f", P_CUR = "#1c7ed6", P_LY = "#b7d3ea";
    function num(v) { return v == null || isNaN(v) ? "—" : (+v).toFixed(1); }
    function delta(a, b, unit) {
      if (a == null || b == null || isNaN(a) || isNaN(b)) return "";
      var d = a - b;
      return "，距平 " + (Math.abs(d) < 0.05 ? "0.0" : (d > 0 ? "+" : "") + d.toFixed(1)) + unit;
    }

    // 图例移到图表正下方的 HTML 行（避免与 x 轴标签重叠/被裁切）
    var lg = document.getElementById(elId + "Legend");
    if (lg) {
      var LG = [
        { t: "气温·" + nameThis, c: T_CUR, line: false },
        { t: "气温·上年", c: T_LY, line: true },
        { t: "降水·" + nameThis, c: P_CUR, line: false },
        { t: "降水·上年", c: P_LY, line: false }
      ];
      lg.innerHTML = LG.map(function (it) {
        return '<span class="lg-item"><i class="' + (it.line ? "lg-line" : "lg-bar") +
          '" style="' + (it.line
            ? "border-color:" + it.c
            : "background:" + it.c) + '"></i>' + it.t + "</span>";
      }).join("");
    }

    var series = [
      {
        name: "降水·" + nameThis, type: "bar", yAxisIndex: 1, data: thisP,
        barWidth: daily ? "30%" : "24%", barMaxWidth: daily ? 5 : 18,
        barGap: "10%", z: 2,
        itemStyle: { color: P_CUR, borderRadius: [2, 2, 0, 0] }
      },
      {
        name: "降水·上年", type: "bar", yAxisIndex: 1, data: lyP,
        barWidth: daily ? "30%" : "24%", barMaxWidth: daily ? 5 : 18, z: 2,
        itemStyle: { color: P_LY, borderRadius: [2, 2, 0, 0] }
      }
    ];
    series.push({
      name: "气温·" + nameThis, type: "line", yAxisIndex: 0, data: thisT,
      smooth: false, symbol: daily ? "none" : "circle", symbolSize: daily ? 0 : 5, z: 5,
      lineStyle: { width: daily ? 1.6 : 2, color: T_CUR }, itemStyle: { color: T_CUR }
    });
    series.push({
      name: "气温·上年", type: "line", yAxisIndex: 0, data: lyT,
      smooth: false, symbol: daily ? "none" : "emptyCircle", symbolSize: daily ? 0 : 4, z: 4,
      lineStyle: { width: daily ? 1.3 : 1.5, type: "dashed", color: T_LY }, itemStyle: { color: T_LY }
    });

    charts[key].setOption({
      tooltip: {
        trigger: "axis",
        formatter: function (ps) {
          var i = ps && ps.length ? ps[0].dataIndex : 0;
          return "<b>" + (labels[i] || "") + "</b><br/>" +
            "<span style='color:" + T_CUR + "'>●</span> 气温：" + nameThis + " " + num(thisT[i]) +
            "℃ · 上年 " + num(lyT[i]) + "℃" + delta(thisT[i], lyT[i], "℃") + "<br/>" +
            "<span style='color:" + P_CUR + "'>●</span> 降水：" + nameThis + " " + num(thisP[i]) +
            " mm · 上年 " + num(lyP[i]) + " mm" + delta(thisP[i], lyP[i], " mm");
        }
      },
      legend: { show: false },
      grid: { left: 34, right: 34, top: 14, bottom: 20 },
      xAxis: {
        type: "category", data: labels,
        axisLine: { lineStyle: { color: "#d7ded6" } }, axisTick: { show: false },
        axisLabel: {
          color: "#5c6b61", fontSize: 10.5, interval: 0,
          formatter: function (v, i) {
            if (opt.isWindow) return (i % 7 === 0 || i === labels.length - 1) ? v : "";
            if (!daily) return v;
            var d = days ? days[i] : (i + 1);
            return (d === 1 || d % 5 === 0) ? String(d) : "";
          }
        }
      },
      yAxis: [
        {
          type: "value", name: "℃",
          nameTextStyle: { fontSize: 9, color: "#b06a3b" },
          axisLabel: { color: "#8a6a52", fontSize: 9.5 },
          splitLine: { lineStyle: { color: "#eef2ec" } }
        },
        {
          type: "value", name: "mm",
          nameTextStyle: { fontSize: 9, color: "#3d7fb5" },
          axisLabel: { color: "#5c7f9b", fontSize: 9.5 },
          splitLine: { show: false }
        }
      ],
      series: series
    }, true);
  }

  // ---------- 全国视图（默认） ----------
  var userSelected = false;
  var currentGb = null;
  var currentLevel = "country";
  var countrySeq = 0;

  function setMode(mode) {
    var country = mode === "country";
    var cv = $("countryView"), rv = $("regionView");
    if (cv) cv.hidden = !country;
    if (rv) rv.hidden = country;
    $("rpTitle").textContent = country ? "全国分作物长势与气象概览" : "区域分作物长势与农业气象";
    setTimeout(function () {
      ["weather", "countryWeather"].forEach(function (k) {
        if (charts[k]) charts[k].resize();
      });
    }, 0);
  }

  function renderCountryMetrics(list, observed, total) {
    var box = $("countryMetrics");
    if (!box) return;
    var vals = [], good = 0, flat = 0, bad = 0, countyUnits = 0;
    list.forEach(function (x) {
      var r = x.rec || {};
      if (r.value != null && !isNaN(r.value)) {
        vals.push(r.value);
        if (r.grade === "好") good++;
        else if (r.grade === "差") bad++;
        else flat++;
      }
      if (r.n_valid != null) countyUnits += r.n_valid;
    });
    var mean = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    var meanTip = "每省先剔除样本不足县（有效像元<30或先验像元<30），再取大样本有值县级单元算术平均；全国为省级单元等权平均；详见“口径与方法说明”";
    box.innerHTML =
      '<div class="cm-item"><span>作物</span><b>' + GROWTH_CROP_NAME + "</b></div>" +
      '<div class="cm-item"><span title="' + meanTip + '">省级均值 P（' + vals.length + ' 省）</span><b title="' + meanTip + '">' + (mean == null ? "—" : fmtDiff(mean)) + "</b></div>" +
      '<div class="cm-item"><span title="' + meanTip + '">省级等级</span><b>' + good + "·" + flat + "·" + bad + "</b></div>" +
      '<div class="cm-item"><span>省级单元 / 县级单元</span><b>' + observed + " / " + total + " 省 · " + countyUnits + " 县（仅大样本有效单元）</b></div>";
  }

  function renderCountryWeather(nat, mao) {
    var cur = (nat && nat.current) || {};
    var thisTens = (nat && nat.this && nat.this.tens) || [];
    var lyTens = (nat && nat.last && nat.last.tens) || [];
    var thisMonth = nat && nat.this && nat.this.month;
    var lyMonth = nat && nat.last && nat.last.month;
    var wxBox = $("countryWxKpis");

    if (!nat) {
      if (wxBox) wxBox.innerHTML = "";
      if (charts.countryWeather) charts.countryWeather.clear();
      setWxTime("empty");
      $("countryWxNote").textContent = "全国气象摘要生成中，稍后刷新或查看具体省份。";
      return;
    }
    var wxAt = (nat.current && nat.current.time) || nat.generated_at;
    setWxTime(wxAt, {
      stale: isStaleSnapshot(nat.generated_at || wxAt),
      snapshotAt: nat.generated_at
    });

    if (wxBox) wxBox.innerHTML = wxStripHtml(cur, thisMonth, lyMonth);
    $("countryWxNote").textContent = "全国气象为 " + (nat.count || "—") + " 个省级代表点（行政区几何中心附近的单个 Open-Meteo 点）按省界球面面积加权估算，不是全省格点实况；省 / 市 / 县为对应行政区单个代表点，未做面积加权。";

    var d3 = (nat.this && nat.this.daily3m && nat.last && nat.last.daily3m &&
      nat.this.daily3m.length && nat.last.daily3m.length)
      ? daily3mCurve(nat.this.daily3m, nat.last.daily3m, (nat.period && nat.period.month) || "")
      : null;
    wxCurves.countryWeather = d3;
    var daily = d3 ? null : dailyCurve(nat.this && nat.this.daily, nat.last && nat.last.daily);
    setWeatherTitle("countryWeatherTitle", !!(d3 || daily));
    if (d3) {
      drawRangeChart("countryWeather", "chartCountryWeather");
    } else if (daily) {
      drawWeatherChart("chartCountryWeather", "countryWeather", {
        daily: true, days: daily.days, labels: daily.labels,
        thisT: daily.thisT, lyT: daily.lyT, thisP: daily.thisP, lyP: daily.lyP
      });
    } else {
      var thisT = [], lyT = [], thisP = [], lyP = [];
      for (var j = 0; j < 3; j++) {
        thisT.push(thisTens[j] && thisTens[j].temp != null ? +thisTens[j].temp.toFixed(1) : null);
        lyT.push(lyTens[j] && lyTens[j].temp != null ? +lyTens[j].temp.toFixed(1) : null);
        thisP.push(thisTens[j] && thisTens[j].precip != null ? +thisTens[j].precip.toFixed(1) : null);
        lyP.push(lyTens[j] && lyTens[j].precip != null ? +lyTens[j].precip.toFixed(1) : null);
      }
      drawWeatherChart("chartCountryWeather", "countryWeather", {
        daily: false, labels: TENDAY,
        thisT: thisT, lyT: lyT, thisP: thisP, lyP: lyP
      });
    }
  }

  function renderCountry() {
    var seq = ++countrySeq;
    regionSeq++;
    setMode("country");
    setWxTime("loading");
    if (!ADMIN_INDEX) setGrowthTime("loading");
    Promise.all([
      NQData.pixelAdminIndex().catch(function () { return null; }),
      NQData.nationalClimate().catch(function () { return null; })
    ]).then(function (res) {
      var idx = res[0], nat = res[1];
      if (seq !== countrySeq) return;
      ADMIN_INDEX = idx || {};
      var idxCrop = (ADMIN_INDEX.crops || {})[GROWTH_CROP] || null;
      if (idxCrop && idxCrop.name) GROWTH_CROP_NAME = idxCrop.name;
      var provs = (idxCrop && idxCrop.provinces) || {};
      var list = [];
      for (var gb in provs) {
        if (!Object.prototype.hasOwnProperty.call(provs, gb)) continue;
        list.push({ gb: gb, name: provs[gb].name || gb, rec: provs[gb] });
      }
      list.sort(function (a, b) {
        var av = a.rec && a.rec.value != null ? a.rec.value : -999;
        var bv = b.rec && b.rec.value != null ? b.rec.value : -999;
        return bv - av;
      });
      var observed = 0;
      list.forEach(function (x) {
        var r = x.rec || {};
        if (r.value != null) observed++;
      });
      var total = list.length;
      var rw = ADMIN_INDEX.window_primary || ADMIN_INDEX.window_cur || ADMIN_INDEX.window || "";
      var range = (Object.prototype.toString.call(rw) === "[object Array]" && rw.length === 2)
        ? (function () {
            var a = String(rw[0]), b = String(rw[1]);
            try { var d = new Date(b + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); b = d.toISOString().slice(0, 10); } catch (e) {}
            return a.slice(5, 10) + "~" + b.slice(5, 10);
          })()
        : (rw ? String(rw) : "");
      var year = ADMIN_INDEX.year || "";
      $("rpRegion").textContent = "全国 · " + GROWTH_CROP_NAME + " · " + total +
        " 个省级单元" + (range ? " · " + year + " " + range : "");
      setGrowthTime(growthStamp());

      renderCountryMetrics(list, observed, total);
      renderCountryWeather(nat, ADMIN_INDEX);
    }).catch(function (e) {
      if (seq !== countrySeq) return;
      $("rpRegion").textContent = "全国分作物长势加载失败";
      setWxTime("error");
      console.warn("全国分作物长势加载失败：", e);
    });
  }

  window.addEventListener("cropchange", function (ev) {
    var d = ev.detail || {};
    GROWTH_CROP = d.crop || GROWTH_CROP;
    GROWTH_CROP_NAME = d.name || GROWTH_CROP_NAME;
    GROWTH_REGIONS = {};
    growthProvMerged = {};
    ADMIN_INDEX = null;
    if (currentGb && currentLevel !== "country") loadRegion(currentGb);
    else renderCountry();
  });

  window.addEventListener("regionselect", function (ev) {
    var d = ev.detail;
    if (!d) return;
    if (d.level === "country") {
      userSelected = false;
      currentGb = null;
      currentLevel = "country";
      renderCountry();
      return;
    }
    if (!d.gb) return;
    userSelected = true;
    currentGb = d.gb;
    currentLevel = d.level || "province";
    // 先给出区域标题，避免边界/数据仍在加载时右侧仍显示上一个区域或“全国”
    var lvText = currentLevel === "city" ? "（市级）" : (currentLevel === "county" ? "（县级）" : (currentLevel === "province" ? "（省级）" : ""));
    $("rpRegion").textContent = (d.name || d.gb) + lvText;
    setWxTime("loading");
    if (ADMIN_INDEX) setGrowthTime(growthStamp());
    // 行政区图沿用全国图当前选中的时间范围，保证图表与高亮一致
    if (wxRange.countryWeather) wxRange.weather = wxRange.countryWeather;
    loadRegion(d.gb);
  });

  // 切换追溯旬期后清掉本模块的作物统计缓存，重载当前区域/全国概览
  window.addEventListener("periodchange", function () {
    GROWTH_REGIONS = {};
    growthProvMerged = {};
    ADMIN_INDEX = null;
    if (!currentGb || currentLevel === "country") { renderCountry(); return; }
    loadRegion(currentGb);
  });

  // 定时刷新：数据版本变化后重载当前区域或全国概览
  window.addEventListener("dataupdate", function () {
    CLIMATE_REGIONS = {};
    GROWTH_REGIONS = {};
    mergedProv = {};
    growthProvMerged = {};
    ADMIN_INDEX = null;
    if (!currentGb || currentLevel === "country") { renderCountry(); return; }
    loadRegion(currentGb);
  });

  // 默认展示全国，不再默认加载某个省
  bindWxTabs();

  // 数据刷新：data.js 每 6 小时检查一次构建；手动按钮强制跳过版本比对。
  (function () {
    var btn = document.getElementById("btnRefresh");
    if (!btn) return;
    btn.addEventListener("click", function () {
      if (!window.NQData || typeof NQData.refresh !== "function") {
        location.reload();
        return;
      }
      btn.disabled = true;
      btn.classList.add("is-loading");
      var p = (typeof window.NQMapRefreshLatest === "function")
        ? Promise.resolve(window.NQMapRefreshLatest())
        : Promise.resolve();
      p.then(function () {
        return Promise.resolve(NQData.refresh(true));
      }).catch(function (e) {
        console.warn("手动刷新失败：", e);
      }).then(function () {
        btn.disabled = false;
        btn.classList.remove("is-loading");
      });
    });
  })();

  // 苗情口径说明：感叹号按钮点开/收起
  (function () {
    var btn = document.getElementById("maoInfoBtn");
    var pop = document.getElementById("maoInfoPop");
    if (!btn || !pop) return;
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
    });
    document.addEventListener("click", function (e) {
      if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) pop.hidden = true;
    });
  })();

  renderCountry();
})();
