/* 站点 Service Worker：抵消平台 CDN 的 Cache-Control: no-store，缓存应用外壳、
   行政边界与带版本参数的数据文件。
   策略：
   - 导航：网络优先，失败回退首页
   - data/version.json：网络优先，保证能发现新构建
   - /data/：缓存优先（URL 带 ?v=build，天然版本化）
   - /geo/：缓存优先（边界很少变化）
   - JS/CSS/字体：stale-while-revalidate；data.js 与物候期资源网络优先，保证版本立即生效
   只处理同源 GET；跨域请求（如浏览器直连 Open-Meteo）不拦截。
   修改外壳资源后请递增 CACHE_VERSION，旧缓存会在 activate 时清理。 */
const CACHE_VERSION = "v202612185f4e85c3";
const SHELL = `nq-shell-${CACHE_VERSION}`;
// 边界与数据缓存不随外壳版本清理：否则每次发版都会重新下载整省边界，搜索会长期很慢。
const GEO = "nq-geo-stable";
const DATA = "nq-data-stable";
const MAX_DATA_ENTRIES = 120;

const abs = (p) => new URL(p, self.location.href).href;

// 动态解析 index.html 的 script/link 引用，避免外壳版本号两处不同步
async function shellAssets() {
  try {
    const res = await fetch(abs("./"), { cache: "reload" });
    if (!res || !res.ok) return [abs("./")];
    const html = await res.text();
    const urls = [abs("./")];
    const re = /(?:src|href)="(\.[^"]+\.(?:js|css))"/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      const u = abs(m[1]);
      if (urls.indexOf(u) < 0) urls.push(u);
    }
    return urls;
  } catch (err) {
    return [abs("./")];
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const urls = await shellAssets();
    await Promise.all(urls.map(async (url) => {
      try {
        const res = await fetch(url, { cache: "reload" });
        if (res && res.ok) await cache.put(url, res);
      } catch (err) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL, GEO, DATA];
    const keys = await caches.keys();
    // 把旧版本的边界/数据缓存迁移到稳定缓存，避免升级后重新下载整省边界
    async function migrate(prefix, target) {
      const targetCache = await caches.open(target);
      for (const key of keys) {
        if (key === target || key.indexOf(prefix) !== 0) continue;
        const old = await caches.open(key);
        const reqs = await old.keys();
        for (const req of reqs) {
          if (await targetCache.match(req)) continue;
          const res = await old.match(req);
          if (res) await targetCache.put(req, res);
        }
      }
    }
    await migrate("nq-geo-", GEO);
    await migrate("nq-data-", DATA);
    await Promise.all(keys.map((key) => {
      if (key.startsWith("nq-") && keep.indexOf(key) < 0) return caches.delete(key);
      return null;
    }));
    await self.clients.claim();
  })());
});

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req, { cache: "no-store" });
    if (res && res.ok) await cache.put(fallbackUrl || req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(fallbackUrl || req);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) await cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const update = fetch(req).then(async (res) => {
    if (res && res.ok) await cache.put(req, res.clone());
    return res;
  }).catch((err) => {
    if (hit) return hit;
    throw err;
  });
  return hit || update;
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= max) return;
  await Promise.all(keys.slice(0, keys.length - max).map((key) => cache.delete(key)));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req, SHELL, abs("./index.html")));
    return;
  }
  if (/\/data\/version\.json$/.test(path)) {
    event.respondWith(networkFirst(req, SHELL, abs("./data/version.json")));
    return;
  }
  if (/\/data\/pixel-growth-history\.json$/.test(path)) {
    event.respondWith(networkFirst(req, SHELL));
    return;
  }
  // 物候期/分作物入口与样式脚本网络优先：避免旧 SW 缓存继续返回旧版本 JS。
  if (/\/(?:data\.js|phenology-kpi\.(?:js|css)|crop-growth\.(?:js|css))$/.test(path)) {
    event.respondWith(networkFirst(req, SHELL, req));
    return;
  }
  if (path.indexOf("/data/") >= 0) {
    event.respondWith(cacheFirst(req, DATA).then(async (res) => {
      await trim(DATA, MAX_DATA_ENTRIES);
      return res;
    }));
    return;
  }
  if (path.indexOf("/geo/") >= 0) {
    event.respondWith(cacheFirst(req, GEO));
    return;
  }
  if (/\.(?:js|css|woff2?)$/i.test(path)) {
    event.respondWith(staleWhileRevalidate(req, SHELL));
  }
});






