/* 中国 DEM 山体阴影底图（离线预生成，经纬度线性等距投影，与 ECharts geo 坐标对齐）。
   数据来源：AWS Terrain Tiles（Mapzen Terrarium，z7 重采样，仅作地形底纹参考）。
   所有地图只把它作为低对比度底图/纹理层，不参与业务分级与数值计算。 */
(function () {
  if (window.NQDem) return;
<<<<<<< HEAD
  var SRC = "geo/china_dem_hillshade.webp?v=202612183b214d05";
=======
  var SRC = "geo/china_dem_hillshade.webp?v=202612189f6e5c9c";
>>>>>>> 241589d0 (chore(climate): 每日刷新农业气象/气候快照)
  var BBOX = [73, 15, 135.5, 54]; // lon_min, lat_min, lon_max, lat_max
  var img = null;
  var loading = null;
  var listeners = [];

  function load() {
    if (img && img.complete && img.naturalWidth) return Promise.resolve(img);
    if (loading) return loading;
    loading = new Promise(function (resolve) {
      var im = new Image();
      im.decoding = "async";
      im.onload = function () {
        if (!im.naturalWidth) { loading = null; resolve(null); return; }
        img = im;
        for (var i = 0; i < listeners.length; i++) {
          try { listeners[i](); } catch (e) {}
        }
        listeners = [];
        resolve(img);
      };
      im.onerror = function () {
        loading = null;
        resolve(null);
      };
      im.src = SRC;
    });
    return loading;
  }

  function isReady() {
    return !!(img && img.complete && img.naturalWidth);
  }

  function onReady(fn) {
    if (typeof fn !== "function") return;
    if (isReady()) fn();
    else {
      listeners.push(fn);
      load();
    }
  }

  function traceFeatures(ctx, features, geoToPixel) {
    if (!features || !features.length || !geoToPixel) return false;
    var has = false;
    function addRing(ring) {
      if (!ring || ring.length < 3) return;
      var started = false;
      for (var i = 0; i < ring.length; i++) {
        var p = geoToPixel(ring[i][0], ring[i][1]);
        if (!p) continue;
        if (!started) { ctx.moveTo(p[0], p[1]); started = true; }
        else ctx.lineTo(p[0], p[1]);
      }
      if (started) {
        ctx.closePath();
        has = true;
      }
    }
    function addPoly(poly) {
      if (!poly) return;
      for (var i = 0; i < poly.length; i++) addRing(poly[i]);
    }
    for (var fi = 0; fi < features.length; fi++) {
      var g = features[fi] && features[fi].geometry;
      if (!g || !g.coordinates) continue;
      if (g.type === "Polygon") addPoly(g.coordinates);
      else if (g.type === "MultiPolygon") {
        for (var pi = 0; pi < g.coordinates.length; pi++) addPoly(g.coordinates[pi]);
      }
    }
    return has;
  }

  /* 在当前画布上下文中绘制 DEM。
     opts = { W, H, features, geoToPixel, blend, opacity }
     - features 用于裁剪到当前视域行政区，避免下钻后显示辖区外地貌
     - blend: "source-over"（底图，浅色地形）或 "multiply"（专题填色上的低对比纹理） */
  function paint(ctx, opts) {
    if (!ctx || !isReady() || !opts) return false;
    var W = opts.W || 0, H = opts.H || 0;
    if (!W || !H || !opts.geoToPixel) return false;
    var features = opts.features || [];
    if (!features.length) return false;
    var p0, p1;
    try {
      p0 = opts.geoToPixel(BBOX[0], BBOX[3]);
      p1 = opts.geoToPixel(BBOX[2], BBOX[1]);
    } catch (e) { return false; }
    if (!p0 || !p1 || !isFinite(p0[0]) || !isFinite(p0[1]) || !isFinite(p1[0]) || !isFinite(p1[1])) return false;
    var dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    if (!(dx > 0) || !(dy > 0)) return false;
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();
      ctx.beginPath();
      if (!traceFeatures(ctx, features, opts.geoToPixel)) { ctx.restore(); return false; }
      if (ctx.clip.length >= 1) ctx.clip("evenodd"); else ctx.clip();
      ctx.globalCompositeOperation = opts.blend || "source-over";
      ctx.globalAlpha = opts.opacity == null ? 0.5 : opts.opacity;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, p0[0], p0[1], dx, dy);
    } catch (e) {
      ctx.restore();
      return false;
    }
    ctx.restore();
    return true;
  }

  window.NQDem = {
    bbox: BBOX,
    src: SRC,
    load: load,
    onReady: onReady,
    isReady: isReady,
    paint: paint
  };
})();