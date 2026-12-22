const WORKERS_URL = "https://nongqing-guancha.zyp101nongqing.workers.dev/";
const PAGES_URL = "https://zyp101.github.io/nongqing-guancha-site/";

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

async function fetchText(url) {
  const sep = url.includes("?") ? "&" : "?";
  const full = `${url}${sep}_nq=${Date.now()}`;
  const res = await fetch(full, {
    headers: { "Cache-Control": "no-cache", "User-Agent": "nq-health-patrol/1.0" },
    cf: { cacheTtl: 0, cacheEverything: false },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url));
}

async function snapshot(base) {
  base = base.replace(/\/+$/, "") + "/";
  const [health, pixel, alerts, swText] = await Promise.all([
    fetchJson(base + "data/health.json"),
    fetchJson(base + "data/pixel-growth/meta.json"),
    fetchJson(base + "data/disaster/alerts.json"),
    fetchText(base + "sw.js"),
  ]);
  const m = swText.match(/const\s+CACHE_VERSION\s*=\s*"([^"]*)"/);
  return {
    health,
    pixel: {
      period: pixel.period,
      generated_at: pixel.generated_at,
      source_provider: pixel.source_provider,
    },
    disaster: {
      generated_at: alerts.generated_at || alerts.built_at,
      provider_class: alerts.provider_class,
    },
    sw_version: m ? m[1] : "",
  };
}

function diffKeys(a, b, prefix = "") {
  const out = [];
  const keys = Array.from(new Set([...Object.keys(a || {}), ...Object.keys(b || {})])).sort();
  for (const k of keys) {
    const va = a ? a[k] : undefined;
    const vb = b ? b[k] : undefined;
    const path = prefix ? `${prefix}.${k}` : k;
    if (va && vb && typeof va === "object" && typeof vb === "object" && !Array.isArray(va) && !Array.isArray(vb)) {
      out.push(...diffKeys(va, vb, path));
    } else if (canonical({ v: va }) !== canonical({ v: vb })) {
      out.push(`${path}: Workers=${JSON.stringify(va)} / Pages=${JSON.stringify(vb)}`);
    }
  }
  return out;
}

async function runCheck() {
  const checked_at = new Date().toISOString();
  try {
    const [workers, pages] = await Promise.all([snapshot(WORKERS_URL), snapshot(PAGES_URL)]);
    const ok = canonical(workers) === canonical(pages);
    const result = { ok, checked_at, workers, pages };
    if (!ok) result.diffs = diffKeys(workers, pages).slice(0, 30);
    return result;
  } catch (err) {
    return { ok: false, checked_at, error: String(err && err.stack ? err.stack : err) };
  }
}

async function notifyIfConfigured(env, result) {
  const webhook = env && env.ALERT_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        subject: "农情观察 · 双站点一致性巡检告警",
        text: JSON.stringify(result, null, 2).slice(0, 6000),
      }),
    });
  } catch (err) {
    console.error("HEALTH_PATROL_ALERT_FAILED", String(err));
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/status" || url.pathname === "/") {
      const result = await runCheck();
      if (!result.ok) console.error("HEALTH_PATROL_MISMATCH", JSON.stringify(result));
      return Response.json(result, {
        status: result.ok ? 200 : 503,
        headers: { "cache-control": "no-store" },
      });
    }
    return new Response("nq health patrol", { status: 200, headers: { "cache-control": "no-store" } });
  },

  async scheduled(event, env, ctx) {
    const result = await runCheck();
    if (!result.ok) {
      console.error("HEALTH_PATROL_MISMATCH", JSON.stringify(result));
      await notifyIfConfigured(env, result);
      throw new Error("health patrol mismatch: " + JSON.stringify(result.diffs || result.error).slice(0, 2000));
    }
    console.log("HEALTH_PATROL_OK", result.checked_at);
  },
};