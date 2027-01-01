/* 站点 Service Worker：抵消平台 CDN 的 Cache-Control: no-store，缓存应用外壳、
   行政边界与带版本参数的数据文件。
   策略：
   - 导航：首页网络优先、失败回退 index.html；后台等其他页面按自身 URL 网络优先/回退，互不覆盖缓存
   - data/version.json：网络优先，保证能发现新构建
   - /data/：网络优先（URL 带 ?v=build 版本化，离线回退缓存；避免旧数据长期滞留）
   - /geo/：缓存优先（边界很少变化）
   - JS/CSS/字体：stale-while-revalidate；data.js 与物候期资源网络优先，保证版本立即生效
   只处理同源 GET；跨域请求（如浏览器直连 Open-Meteo）不拦截。
   修改外壳资源后请递增 CACHE_VERSION，旧缓存会在 activate 时清理。 */
const CACHE_VERSION = "v38695d962e64a185";
const SHELL = `nq-shell-${CACHE_VERSION}`;
// 边界与数据缓存不随外壳版本清理：否则每次发版都会重新下载整省边界，搜索会长期很慢。
const GEO = "nq-geo-stable";
const DATA_JSON = "nq-data-json-stable";
const DATA_IMG = "nq-data-img-stable";
// JSON 与图片分缓存，分别限额，避免大量 PNG 把常用 JSON 挤出缓存
const MAX_JSON_ENTRIES = 600;
const MAX_IMG_ENTRIES = 180;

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
    const keep = [SHELL, GEO, DATA_JSON, DATA_IMG];
    const keys = await caches.keys();
    // 把旧版本的边界/数据缓存迁移到稳定缓存，避免升级后重新下载整省边界
    async function migrate(prefix, target) {
      try {
        const targetCache = await caches.open(target);
        for (const key of keys) {
          if (key === target || key.indexOf(prefix) !== 0) continue;
          const old = await caches.open(key);
          const reqs = await old.keys();
          for (const req of reqs) {
            try {
              if (await targetCache.match(req)) continue;
              const res = await old.match(req);
              if (res) await targetCache.put(req, res);
            } catch (err) {}
          }
        }
      } catch (err) {}
    }
    async function migrateData() {
      for (const key of keys) {
        if (key === DATA_JSON || key === DATA_IMG || key.indexOf("nq-data-") !== 0) continue;
        try {
          const old = await caches.open(key);
          const jsonCache = await caches.open(DATA_JSON);
          const imgCache = await caches.open(DATA_IMG);
          const reqs = await old.keys();
          for (const req of reqs) {
            try {
              const isImg = /\.(?:png|jpe?g|webp)$/i.test(new URL(req.url).pathname);
              const target = isImg ? imgCache : jsonCache;
              if (await target.match(req)) continue;
              const res = await old.match(req);
              if (res) await target.put(req, res);
            } catch (err) {}
          }
        } catch (err) {}
      }
    }
    await migrate("nq-geo-", GEO);
    await migrateData();
    await Promise.all(keys.map((key) => {
      if (key.startsWith("nq-") && keep.indexOf(key) < 0) return caches.delete(key);
      return null;
    }));
    await self.clients.claim();
  })());
});

async function putQuiet(cache, req, res) {
  try {
    if (res && res.ok) await cache.put(req, res.clone());
  } catch (err) {
    // 配额不足或响应不可缓存时忽略，不能影响页面拿到网络响应
  }
}

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req, { cache: "no-store" });
    if (res && res.ok) await putQuiet(cache, fallbackUrl || req, res);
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
  const res = await fetch(req, { cache: "no-store" });
  if (res && res.ok) await putQuiet(cache, req, res);
  return res;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const update = fetch(req).then(async (res) => {
    if (res && res.ok) await putQuiet(cache, req, res);
    return res;
  }).catch((err) => {
    if (hit) return hit;
    throw err;
  });
  return hit || update;
}

async function trim(cacheName, max) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= max) return;
    await Promise.all(keys.slice(0, keys.length - max).map((key) => cache.delete(key).catch(() => false)));
  } catch (err) {}
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (req.mode === "navigate") {
    // 仅首页把响应写入/回退到 index.html 缓存键；后台等其他页面按自身 URL 缓存，
    // 避免访问后台后污染首页缓存（离线打开首页误显示后台登录页）。
    const homePath = new URL("./", self.location.href).pathname;
    const indexPath = new URL("./index.html", self.location.href).pathname;
    const isHome = path === homePath || path === indexPath;
    event.respondWith(isHome ? networkFirst(req, SHELL, abs("./index.html")) : networkFirst(req, SHELL));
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
  if (/\/(?:data\.js|phenology-kpi\.(?:js|css))$/.test(path)) {
    event.respondWith(networkFirst(req, SHELL, req));
    return;
  }
  if (path.indexOf("/data/") >= 0) {
    const isImg = /\.(?:png|jpe?g|webp)$/i.test(path);
    const target = isImg ? DATA_IMG : DATA_JSON;
    const limit = isImg ? MAX_IMG_ENTRIES : MAX_JSON_ENTRIES;
    event.respondWith(networkFirst(req, target).then(async (res) => {
      await trim(target, limit);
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






