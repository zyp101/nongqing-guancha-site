/* 每日监测简报订阅：提交邮箱 + 省份到 Cloudflare Worker，由后端写入 KV。 */
(function () {
  "use strict";

  var PROVINCES = [
    ["11", "北京市"], ["12", "天津市"], ["13", "河北省"], ["14", "山西省"], ["15", "内蒙古"],
    ["21", "辽宁省"], ["22", "吉林省"], ["23", "黑龙江省"], ["31", "上海市"], ["32", "江苏省"],
    ["33", "浙江省"], ["34", "安徽省"], ["35", "福建省"], ["36", "江西省"], ["37", "山东省"],
    ["41", "河南省"], ["42", "湖北省"], ["43", "湖南省"], ["44", "广东省"], ["45", "广西"],
    ["46", "海南省"], ["50", "重庆市"], ["51", "四川省"], ["52", "贵州省"], ["53", "云南省"],
    ["54", "西藏"], ["61", "陕西省"], ["62", "甘肃省"], ["63", "青海省"], ["64", "宁夏"],
    ["65", "新疆"], ["71", "台湾省"], ["81", "香港"], ["82", "澳门"]
  ];
  var WORKER_FALLBACK = "https://nongqing-pixel-backfill.zyp101nongqing.workers.dev";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var workerBasePromise = null;
  var tsScriptPromise = null;

  function $(id) { return document.getElementById(id); }
  function setMsg(text, cls) {
    var el = $("nqSubMsg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "nq-sub-msg" + (cls ? " " + cls : "");
  }

  function workerBase() {
    if (workerBasePromise) return workerBasePromise;
    workerBasePromise = fetch("data/pixel-growth-history.json", { cache: "no-store" }).then(function (r) {
      return r && r.ok ? r.json() : null;
    }).then(function (j) {
      var ep = j && j.worker_endpoint ? String(j.worker_endpoint) : "";
      if (ep) return ep.replace(/\/ensure.*$/, "").replace(/\/+$/, "");
      return WORKER_FALLBACK;
    }).catch(function () { return WORKER_FALLBACK; });
    return workerBasePromise;
  }

  function buildProvinceGrid() {
    var box = $("nqSubProvinces");
    if (!box || box.childNodes.length) return;
    var html = "";
    for (var i = 0; i < PROVINCES.length; i++) {
      var code = PROVINCES[i][0], name = PROVINCES[i][1];
      html += '<label class="nq-sub-prov"><input type="checkbox" name="nqSubProv" value="' + code + '"><span>' + name + "</span></label>";
    }
    box.innerHTML = html;
  }

  function selectedProvinces() {
    var nodes = document.querySelectorAll('input[name="nqSubProv"]:checked');
    var out = [];
    for (var i = 0; i < nodes.length; i++) out.push(nodes[i].value);
    return out;
  }

  function openModal() {
    var modal = $("nqSubModal");
    if (!modal) return;
    buildProvinceGrid();
    modal.hidden = false;
    document.body.classList.add("nq-method-open");
    var email = $("nqSubEmail");
    if (email && email.focus) email.focus();
  }

  function closeModal() {
    var modal = $("nqSubModal");
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("nq-method-open");
  }

  function loadTurnstileScript() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (tsScriptPromise) return tsScriptPromise;
    tsScriptPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = function () { window.turnstile ? resolve(window.turnstile) : reject(new Error("人机校验脚本加载失败")); };
      s.onerror = function () { reject(new Error("人机校验脚本加载失败")); };
      document.head.appendChild(s);
    });
    return tsScriptPromise;
  }

  function getTurnstileToken(base) {
    return fetch(base + "/", { cache: "no-store" }).then(function (r) {
      return r && r.ok ? r.json() : {};
    }).then(function (cfg) {
      if (!cfg || !cfg.turnstile_required) return "";
      if (!cfg.turnstile_site_key) throw new Error("人机校验尚未配置，请联系管理员");
      return loadTurnstileScript().then(function (ts) {
        return new Promise(function (resolve, reject) {
          var box = document.createElement("div");
          box.style.display = "none";
          document.body.appendChild(box);
          var done = false;
          var timer = setTimeout(function () {
            if (done) return;
            done = true;
            try { ts.remove(box); } catch (e) { if (box.parentNode) box.parentNode.removeChild(box); }
            reject(new Error("人机校验超时，请稍后重试"));
          }, 40000);
          function finish(fn, arg) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            try { ts.remove(box); } catch (e) { if (box.parentNode) box.parentNode.removeChild(box); }
            fn(arg);
          }
          var widget = ts.render(box, {
            sitekey: cfg.turnstile_site_key,
            size: "invisible",
            execution: "execute",
            callback: function (token) { finish(resolve, token); },
            "error-callback": function () { finish(reject, new Error("人机校验失败，请刷新页面后重试")); },
            "timeout-callback": function () { finish(reject, new Error("人机校验超时，请稍后重试")); }
          });
          try { ts.execute(widget); } catch (e) { finish(reject, e); }
        });
      });
    });
  }

  function submitSubscription(e) {
    if (e && e.preventDefault) e.preventDefault();
    var emailEl = $("nqSubEmail");
    var consentEl = $("nqSubConsent");
    var btn = $("nqSubSubmit");
    var email = String(emailEl && emailEl.value || "").trim().toLowerCase();
    var provinces = selectedProvinces();
    if (!email || !EMAIL_RE.test(email)) { setMsg("请输入有效的邮箱地址", "err"); if (emailEl) emailEl.focus(); return; }
    if (!provinces.length) { setMsg("请至少选择一个省份", "err"); return; }
    if (!consentEl || !consentEl.checked) { setMsg("请勾选同意接收每日监测简报", "err"); return; }
    if (btn) btn.disabled = true;
    setMsg("正在进行人机校验并提交订阅…", "");
    workerBase().then(function (base) {
      return getTurnstileToken(base).then(function (token) { return { base: base, token: token }; });
    }).then(function (ctx) {
      return fetch(ctx.base + "/subscribe", {
        method: "POST",
        mode: "cors",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-NQ-Client": "web" },
        body: JSON.stringify({ email: email, provinces: provinces, turnstile_token: ctx.token })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error((j && j.message) || ("提交失败（HTTP " + r.status + "）"));
          return j;
        });
      });
    }).then(function (j) {
      setMsg((j && j.message) || "订阅成功", "ok");
      if (btn) btn.disabled = false;
    }).catch(function (err) {
      setMsg(err && err.message ? err.message : "提交失败，请稍后再试", "err");
      if (btn) btn.disabled = false;
    });
  }

  function init() {
    var modal = $("nqSubModal");
    if (!modal) return;
    buildProvinceGrid();
    var openBtn = $("nqSubOpen");
    if (openBtn) openBtn.addEventListener("click", openModal);
    modal.addEventListener("click", function (e) {
      var t = e.target;
      if (t && t.closest && t.closest("[data-sub-close]")) { e.preventDefault(); closeModal(); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !modal.hidden) closeModal();
    });
    var form = $("nqSubForm");
    if (form) form.addEventListener("submit", submitSubscription);
    var allBtn = $("nqSubAll");
    if (allBtn) allBtn.addEventListener("click", function () {
      var nodes = document.querySelectorAll('input[name="nqSubProv"]');
      for (var i = 0; i < nodes.length; i++) nodes[i].checked = true;
    });
    var clearBtn = $("nqSubClear");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      var nodes = document.querySelectorAll('input[name="nqSubProv"]');
      for (var i = 0; i < nodes.length; i++) nodes[i].checked = false;
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();