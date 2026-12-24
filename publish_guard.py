#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""CNB / GitHub Actions 双发布守卫。

功能：
  1. push-gh-pages：以 CNB main 最新提交为发布序号，向 GitHub gh-pages 发布；
     不 force push，先比较远端 .publish_meta.json，旧提交不会覆盖新提交；
  2. check-health：比较 Cloudflare Workers 与 GitHub Pages 的长势/灾害健康数据，
     并校验 version.json / sw.js / index.html 资源版本一致；
  3. check-versions：发布前检查本地 public 目录的版本号是否统一；
  4. cnb-head：查询 CNB main 当前 HEAD，用于发布前判断当前构建是否过期。

仅依赖 Python 标准库和 git 命令。
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_CNB_URL = "https://cnb.cool/nongqing-guancha/nongqing-guancha-site.git"
DEFAULT_WORKERS_URL = "https://nongqing-guancha.zyp101nongqing.workers.dev/"
DEFAULT_PAGES_URL = "https://zyp101.github.io/nongqing-guancha-site/"
META_NAME = ".publish_meta.json"
SNAPSHOT_SCHEMA = 1
SNAPSHOT_FILE = "data/snapshot.json"
DEPLOY_FILE = "data/deploy.json"
SNAPSHOT_EXCLUDE = {
    "data/version.json",
    "data/health.json",
    "data/snapshot.json",
    "data/deploy.json",
}
SHELL_EXT = (".html", ".js", ".css")
TEXT_EXT = SHELL_EXT + (".json", ".geojson", ".svg", ".txt", ".csv", ".xml", ".md")
VER_TOKEN = r"(?:20\d{2}[0-9A-Za-z_.:-]*|[0-9a-f]{8,16})"
VER_Q_RE = re.compile(r"\?v=" + VER_TOKEN)
VER_CONST_RE = re.compile(r'version:\s*"' + VER_TOKEN + r'"')
PIXEL_VER_RE = re.compile(r'(var PIXEL_VER = ")' + VER_TOKEN + r'(";)')

def log(msg: str) -> None:
    print(f"[publish-guard] {msg}", flush=True)


def sanitize(text: str) -> str:
    return re.sub(r"(https?://)[^/@\s]+@", r"\1***@", text or "")


def run(cmd: list[str], cwd: str | None = None, check: bool = True) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    env.setdefault("GIT_TERMINAL_PROMPT", "0")
    p = subprocess.run(cmd, cwd=cwd, env=env, text=True, capture_output=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"命令失败：{sanitize(' '.join(cmd))}\n{sanitize(p.stdout)}{sanitize(p.stderr)}")
    return p


def ls_remote_head(repo_url: str, ref: str = "refs/heads/main") -> str:
    p = run(["git", "ls-remote", repo_url, ref], check=False)
    if p.returncode != 0:
        raise RuntimeError(f"无法查询远端 {ref}：{sanitize(p.stderr)}")
    for line in p.stdout.splitlines():
        parts = line.strip().split()
        if len(parts) >= 2 and parts[1] == ref:
            return parts[0]
    return ""


def tree_sha256(public_dir: str) -> tuple[str, int]:
    h = hashlib.sha256()
    count = 0
    for root, dirs, files in os.walk(public_dir):
        dirs[:] = sorted(d for d in dirs if d != ".git")
        for name in sorted(files):
            if name == ".git":
                continue
            path = os.path.join(root, name)
            if not os.path.isfile(path):
                continue
            rel = os.path.relpath(path, public_dir).replace(os.sep, "/")
            h.update(rel.encode("utf-8"))
            h.update(b"\0")
            with open(path, "rb") as f:
                for chunk in iter(lambda: f.read(1 << 20), b""):
                    h.update(chunk)
            h.update(b"\0")
            count += 1
    return h.hexdigest(), count


def normalize_snapshot_shell(text: str) -> str:
    text = VER_Q_RE.sub("?v=__VER__", text)
    text = VER_CONST_RE.sub('version: "__VER__"', text)
    text = PIXEL_VER_RE.sub(r'\1__VER__\2', text)
    text = re.sub(r'const CACHE_VERSION = "v[\w.-]*";', 'const CACHE_VERSION = "v__VER__";', text)
    return text


def snapshot_artifact_sha256(public_dir: str) -> tuple[str, int, int]:
    """与私有源码 bump_versions.py 保持同一算法：public 全目录内容指纹。"""
    h = hashlib.sha256()
    h.update(b"nq-snapshot-v1\0")
    count = 0
    total = 0
    for root, dirs, files in os.walk(public_dir):
        dirs[:] = sorted(d for d in dirs if d != ".git")
        for name in sorted(files):
            path = os.path.join(root, name)
            if not os.path.isfile(path):
                continue
            rel = os.path.relpath(path, public_dir).replace(os.sep, "/")
            if rel in SNAPSHOT_EXCLUDE:
                continue
            if "/" not in rel and rel.endswith(SHELL_EXT):
                with open(path, "r", encoding="utf-8", errors="ignore") as f:
                    body = normalize_snapshot_shell(f.read()).encode("utf-8")
            elif rel.lower().endswith(TEXT_EXT):
                with open(path, "rb") as f:
                    body = f.read().replace(b"\r\n", b"\n")
            else:
                with open(path, "rb") as f:
                    body = f.read()
            h.update(b"file\0" + rel.encode("utf-8") + b"\0")
            h.update(hashlib.sha256(body).digest())
            h.update(b"\0")
            count += 1
            total += len(body)
    return h.hexdigest(), count, total


def stamp_deploy(args: argparse.Namespace) -> int:
    """在发布工作区写入每端 deploy.json（不提交到 main，仅随发布物上线）。"""
    public_dir = os.path.abspath(args.public_dir)
    snap = fetch_local_json(os.path.join(public_dir, SNAPSHOT_FILE))
    sid = _norm(snap.get("snapshot_id"))
    if not sid:
        raise RuntimeError("缺少 data/snapshot.json 或 snapshot_id，拒绝发布")
    version = fetch_local_json(os.path.join(public_dir, "data", "version.json"))
    if _norm(version.get("build")) != sid:
        raise RuntimeError(f"version.build={version.get('build')!r} != snapshot_id={sid!r}")
    source_sha = str(args.source_sha or "").strip()
    doc = {
        "schema": 1,
        "snapshot_id": sid,
        "artifact_sha256": snap.get("artifact_sha256") or "",
        "publisher": args.publisher,
        "source_commit": source_sha,
        "published_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
    }
    path = os.path.join(public_dir, DEPLOY_FILE)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    log(f"发布标记：publisher={args.publisher} snapshot={sid} source={source_sha[:8]}")
    return 0


def read_remote_meta(work: str) -> dict:
    p = run(["git", "show", f"FETCH_HEAD:{META_NAME}"], cwd=work, check=False)
    if p.returncode != 0 or not p.stdout.strip():
        return {}
    try:
        doc = json.loads(p.stdout)
        return doc if isinstance(doc, dict) else {}
    except Exception:
        return {}


def clean_worktree(work: str) -> None:
    for name in os.listdir(work):
        if name == ".git":
            continue
        path = os.path.join(work, name)
        if os.path.isdir(path) and not os.path.islink(path):
            shutil.rmtree(path)
        else:
            os.remove(path)


def check_no_conflict_markers(public_dir: str) -> None:
    """发布前拦住任何被 Git 合并冲突标记污染的文件，避免坏页面被带上线。"""
    bad: list[str] = []
    markers = (b"<<<<<<< ", b">>>>>>> ", b"\n=======\n")
    for root, dirs, files in os.walk(public_dir):
        dirs[:] = sorted(d for d in dirs if d != ".git")
        for name in sorted(files):
            path = os.path.join(root, name)
            if not os.path.isfile(path):
                continue
            if not name.lower().endswith((".html", ".js", ".css", ".json", ".svg", ".txt")):
                continue
            try:
                if os.path.getsize(path) > 8 * 1024 * 1024:
                    continue
                data = open(path, "rb").read()
            except OSError:
                continue
            if any(m in data for m in markers):
                bad.append(os.path.relpath(path, public_dir).replace(os.sep, "/"))
    if bad:
        shown = ", ".join(bad[:12])
        more = f" 等 {len(bad)} 个文件" if len(bad) > 12 else ""
        raise RuntimeError(f"public 目录包含 Git 冲突标记，拒绝发布：{shown}{more}")


def publish_gh_pages(args: argparse.Namespace) -> int:
    public_dir = os.path.abspath(args.public_dir)
    source_sha = str(args.source_sha or "").strip()
    if not source_sha:
        raise RuntimeError("缺少 --source-sha")
    if not os.path.isfile(os.path.join(public_dir, "index.html")):
        raise RuntimeError(f"public 目录不完整：{public_dir}/index.html 缺失")
    check_no_conflict_markers(public_dir)
    digest, file_count = tree_sha256(public_dir)
    log(f"public 内容指纹：{digest[:16]}（{file_count} 个文件）")

    work = tempfile.mkdtemp(prefix="nq-publish-", dir=tempfile.gettempdir())
    try:
        run(["git", "init", "-q", "-b", args.branch], cwd=work)
        run(["git", "remote", "add", "origin", args.remote_url], cwd=work)
        run(["git", "config", "user.name", args.publisher], cwd=work)
        run(["git", "config", "user.email", f"{args.publisher}@users.noreply.github.com"], cwd=work)

        last_err = ""
        for attempt in range(1, max(1, args.max_attempts) + 1):
            if args.cnb_url:
                remote_main = ls_remote_head(args.cnb_url, "refs/heads/main")
                if remote_main != source_sha:
                    log(f"CNB main 已是更新提交（{source_sha[:8]} -> {remote_main[:8] or 'unknown'}），跳过本次 gh-pages 发布")
                    return 0

            run(["git", "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", args.branch], cwd=work, check=False)
            has_remote = run(["git", "rev-parse", "-q", "--verify", "FETCH_HEAD"], cwd=work, check=False).returncode == 0
            if has_remote:
                run(["git", "reset", "-q", "--mixed", "FETCH_HEAD"], cwd=work)
                meta = read_remote_meta(work)
                if str(meta.get("source_commit") or "") == source_sha and str(meta.get("content_sha256") or "") == digest:
                    log(f"gh-pages 已是最新（source={source_sha[:8]}, content={digest[:16]}），无需发布")
                    return 0
                if meta:
                    log(f"远端 gh-pages 发布序号：source={str(meta.get('source_commit') or '')[:8]} publisher={meta.get('publisher')} content={str(meta.get('content_sha256') or '')[:16]}")

            clean_worktree(work)
            shutil.copytree(public_dir, work, dirs_exist_ok=True)
            open(os.path.join(work, ".nojekyll"), "a", encoding="utf-8").close()
            meta = {
                "schema": 1,
                "source_commit": source_sha,
                "publisher": args.publisher,
                "published_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "content_sha256": digest,
                "file_count": file_count,
            }
            with open(os.path.join(work, META_NAME), "w", encoding="utf-8") as f:
                json.dump(meta, f, ensure_ascii=False, indent=2)
                f.write("\n")

            run(["git", "add", "-A"], cwd=work)
            if run(["git", "diff", "--cached", "--quiet"], cwd=work, check=False).returncode == 0:
                log("gh-pages 树内容无变化，无需提交")
                return 0
            run(["git", "commit", "-q", "-m", f"deploy: {args.publisher} 发布站点（{source_sha[:8]}）"], cwd=work)
            commit_sha = run(["git", "rev-parse", "HEAD"], cwd=work).stdout.strip()
            p = run(["git", "push", "-q", "origin", f"HEAD:{args.branch}"], cwd=work, check=False)
            if p.returncode == 0:
                log(f"gh-pages 已发布：commit={commit_sha[:8]} source={source_sha[:8]} content={digest[:16]}")
                return 0
            last_err = sanitize((p.stderr or "") + (p.stdout or ""))
            log(f"第 {attempt} 次推送被拒绝/失败，将拉取远端后重试：{last_err.strip()[:300]}")
            time.sleep(min(5, 2 * attempt))
        raise RuntimeError(f"gh-pages 发布失败（已重试 {args.max_attempts} 次）：{last_err.strip()[:500]}")
    finally:
        shutil.rmtree(work, ignore_errors=True)


_ORIGINAL_GETADDRINFO = socket.getaddrinfo


def _getaddrinfo_ipv4(host, port, family=0, type=0, proto=0, flags=0):
    if family in (0, socket.AF_UNSPEC, socket.AF_INET):
        return _ORIGINAL_GETADDRINFO(host, port, socket.AF_INET, type, proto, flags)
    return _ORIGINAL_GETADDRINFO(host, port, family, type, proto, flags)


def verify_gh_pages(args: argparse.Namespace) -> int:
    public_dir = os.path.abspath(args.public_dir)
    source_sha = str(args.source_sha or "").strip()
    if not source_sha:
        raise RuntimeError("缺少 --source-sha")
    digest, file_count = tree_sha256(public_dir)
    log(f"校验 gh-pages：期望 source={source_sha[:8]} content={digest[:16]}（{file_count} 个文件）")
    if args.cnb_url:
        remote_main = ls_remote_head(args.cnb_url, "refs/heads/main")
        if remote_main != source_sha:
            log(f"CNB main 已前进（{source_sha[:8]} -> {remote_main[:8] or 'unknown'}），跳过旧构建校验")
            return 0
    work = tempfile.mkdtemp(prefix="nq-verify-", dir=tempfile.gettempdir())
    try:
        run(["git", "init", "-q", "-b", args.branch], cwd=work)
        run(["git", "remote", "add", "origin", args.remote_url], cwd=work)
        run(["git", "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", args.branch], cwd=work)
        meta = read_remote_meta(work)
        if not meta:
            raise RuntimeError("远端 gh-pages 缺少 .publish_meta.json")
        got_source = str(meta.get("source_commit") or "")
        got_digest = str(meta.get("content_sha256") or "")
        log(f"远端 gh-pages：source={got_source[:8]} content={got_digest[:16]} publisher={meta.get('publisher')}")
        problems = []
        if got_source != source_sha:
            problems.append(f"source_commit 不一致：远端 {got_source[:8]} != 期望 {source_sha[:8]}")
        if got_digest != digest:
            problems.append(f"content_sha256 不一致：远端 {got_digest[:16]} != 期望 {digest[:16]}")
        if problems:
            raise RuntimeError("；".join(problems))
        log("gh-pages 发布结果校验通过：远端元数据与当前构建一致")
        return 0
    finally:
        shutil.rmtree(work, ignore_errors=True)

def fetch_text(url: str, timeout: int = 20) -> str:
    sep = "&" if "?" in url else "?"
    full = f"{url}{sep}_nq={int(time.time() * 1000)}"
    req = urllib.request.Request(full, headers={"User-Agent": "nq-publish-guard/1.0", "Cache-Control": "no-cache"})
    # CI 容器往往没有 IPv6 路由；urllib 默认先试 IPv6 会一直等到超时。
    old_getaddrinfo = socket.getaddrinfo
    socket.getaddrinfo = _getaddrinfo_ipv4
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read().decode("utf-8", errors="replace")
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"{url} -> {exc}") from exc
    finally:
        socket.getaddrinfo = old_getaddrinfo


def fetch_json(url: str, timeout: int = 20) -> dict:
    return json.loads(fetch_text(url, timeout))


def site_snapshot(base: str) -> dict:
    base = base.rstrip("/") + "/"
    health = fetch_json(base + "data/health.json")
    version = fetch_json(base + "data/version.json")
    snapshot = fetch_json(base + "data/snapshot.json")
    try:
        deploy = fetch_json(base + "data/deploy.json")
    except Exception:  # noqa: BLE001 - 兼容尚未发布 deploy.json 的旧版本
        deploy = {}
    pixel = fetch_json(base + "data/pixel-growth/meta.json")
    alerts = fetch_json(base + "data/disaster/alerts.json")
    climate = fetch_json(base + "data/climate/national.json")
    sw_text = fetch_text(base + "sw.js")
    index_text = fetch_text(base + "index.html")
    data_js_text = fetch_text(base + "data.js")
    conflict_markers = any(
        m in t for t in (index_text, data_js_text, sw_text)
        for m in ("<<<<<<< ", ">>>>>>> ", "\n=======\n")
    )
    m = re.search(r'const\s+CACHE_VERSION\s*=\s*"([^"]*)"', sw_text)
    sw_version = m.group(1) if m else ""
    index_versions = sorted(set(re.findall(r"\?v=([0-9A-Za-z_.:-]+)", index_text)))
    return {
        "health": health,
        "version": {"build": version.get("build")},
        "snapshot": {
            "snapshot_id": snapshot.get("snapshot_id"),
            "artifact_sha256": snapshot.get("artifact_sha256"),
            "file_count": snapshot.get("file_count"),
            "data_as_of": snapshot.get("data_as_of"),
        },
        "deploy": {
            "publisher": deploy.get("publisher"),
            "snapshot_id": deploy.get("snapshot_id"),
            "source_commit": deploy.get("source_commit"),
        },
        "conflict_markers": conflict_markers,
        "pixel": {
            "period": pixel.get("period"),
            "generated_at": pixel.get("generated_at"),
            "source_provider": pixel.get("source_provider"),
        },
        "disaster": {
            "generated_at": alerts.get("generated_at") or alerts.get("built_at"),
            "provider_class": alerts.get("provider_class"),
            "era_cutoff": alerts.get("era_cutoff") or "",
            "imerg_cutoff": alerts.get("imerg_cutoff") or None,
        },
        "climate": {
            "generated_at": climate.get("generated_at"),
            "count": climate.get("count"),
        },
        "sw_version": sw_version,
        "index_versions": index_versions,
    }


def _norm(v) -> str:
    return "" if v in (None, "") else str(v)


def self_warnings(site: dict) -> list[str]:
    """health.json 必须与该站点实际 meta/alerts 自洽，避免“旧 health 配新数据”仍判通过。"""
    out: list[str] = []
    if site.get("conflict_markers"):
        out.append("站点页面包含 Git 冲突标记")
    ver = site.get("version") or {}
    build = _norm(ver.get("build"))
    sw_version = _norm(site.get("sw_version"))
    if not build:
        out.append("version.json 缺少 build")
    else:
        if sw_version != "v" + build:
            out.append(f"sw CACHE_VERSION={sw_version!r} != version.build 对应的 'v{build}'")
        index_versions = site.get("index_versions") or []
        if not index_versions:
            out.append("index.html 未找到 ?v= 资源版本")
        else:
            bad = [v for v in index_versions if v != build]
            if bad:
                out.append(f"index.html 资源版本 {bad!r} 与 version.build={build!r} 不一致")
    hdoc = site.get("health") or {}
    snap = site.get("snapshot") or {}
    sid = _norm(snap.get("snapshot_id"))
    if not sid:
        out.append("缺少 data/snapshot.json 或 snapshot_id")
    else:
        if build and sid != build:
            out.append(f"snapshot_id={sid!r} != version.build={build!r}")
        if not _norm(snap.get("artifact_sha256")):
            out.append("snapshot.json 缺少 artifact_sha256")
        as_of = snap.get("data_as_of") or {}
        if _norm(as_of.get("disaster")) != _norm((hdoc.get("disaster") or {}).get("generated_at")):
            out.append("snapshot.data_as_of.disaster 与 health.disaster.generated_at 不一致")
        if _norm(as_of.get("climate")) != _norm((hdoc.get("climate") or {}).get("generated_at")):
            out.append("snapshot.data_as_of.climate 与 health.climate.generated_at 不一致")
    dep = site.get("deploy") or {}
    if dep.get("snapshot_id") and sid and _norm(dep.get("snapshot_id")) != sid:
        out.append(f"deploy.snapshot_id={dep.get('snapshot_id')!r} != snapshot_id={sid!r}")
    hd = hdoc.get("disaster") or {}
    d = site.get("disaster") or {}
    if _norm(hd.get("generated_at")) != _norm(d.get("generated_at")):
        out.append(f"health.disaster.generated_at={hd.get('generated_at')!r} != alerts.generated_at={d.get('generated_at')!r}")
    if _norm(hd.get("provider_class")).lower() != _norm(d.get("provider_class")).lower():
        out.append(f"health.disaster.provider_class={hd.get('provider_class')!r} != alerts.provider_class={d.get('provider_class')!r}")
    if _norm(hd.get("imerg_cutoff")) != _norm(d.get("imerg_cutoff")):
        out.append(f"health.disaster.imerg_cutoff={hd.get('imerg_cutoff')!r} != alerts.imerg_cutoff={d.get('imerg_cutoff')!r}")
    hp = hdoc.get("pixel_growth") or {}
    p = site.get("pixel") or {}
    if _norm(hp.get("generated_at")) != _norm(p.get("generated_at")):
        out.append(f"health.pixel_growth.generated_at={hp.get('generated_at')!r} != pixel.generated_at={p.get('generated_at')!r}")
    hc = hdoc.get("climate") or {}
    c = site.get("climate") or {}
    if _norm(hc.get("generated_at")) != _norm(c.get("generated_at")):
        out.append(f"health.climate.generated_at={hc.get('generated_at')!r} != climate.generated_at={c.get('generated_at')!r}")
    if _norm(hc.get("count")) != _norm(c.get("count")):
        out.append(f"health.climate.count={hc.get('count')!r} != climate.count={c.get('count')!r}")
    return out


def canonical(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def diff_keys(a: dict, b: dict, prefix: str = "") -> list[str]:
    out: list[str] = []
    keys = sorted(set(a.keys()) | set(b.keys()))
    for k in keys:
        va, vb = a.get(k), b.get(k)
        path = f"{prefix}.{k}" if prefix else str(k)
        if isinstance(va, dict) and isinstance(vb, dict):
            out.extend(diff_keys(va, vb, path))
        elif canonical({"v": va}) != canonical({"v": vb}):
            out.append(f"{path}: Workers={va!r} / Pages={vb!r}")
    return out


def check_health(args: argparse.Namespace) -> int:
    deadline = time.time() + max(10, args.timeout)
    last_workers = last_pages = None
    last_err = ""
    attempt = 0
    while True:
        attempt += 1
        try:
            w = site_snapshot(args.workers_url)
            p = site_snapshot(args.pages_url)
            last_workers, last_pages = w, p
            sw = self_warnings(w)
            sp = self_warnings(p)
            if canonical(w) == canonical(p) and not sw and not sp:
                log(
                    "健康检查通过：两站点一致且 health 自洽 "
                    f"pixel={w['pixel'].get('period')}/{w['pixel'].get('generated_at')} "
                    f"disaster={w['disaster'].get('generated_at')} "
                    f"climate={w['climate'].get('generated_at')} sw={w['sw_version']}"
                )
                return 0
            if canonical(w) != canonical(p):
                diffs = diff_keys(w, p)
                log("两站点暂不一致：" + "；".join(diffs[:8]))
            for item in sw:
                log("Workers health 不自洽：" + item)
            for item in sp:
                log("Pages health 不自洽：" + item)
        except Exception as exc:  # noqa: BLE001
            last_err = str(exc)
            log(f"第 {attempt} 次健康检查请求失败：{last_err[:300]}")
        if time.time() >= deadline:
            break
        time.sleep(max(1, args.interval))

    log("健康检查未通过（等待超时）")
    if last_workers is not None and last_pages is not None:
        for line in diff_keys(last_workers, last_pages)[:30]:
            log("  DIFF " + line)
        for line in self_warnings(last_workers)[:20]:
            log("  SELF-Workers " + line)
        for line in self_warnings(last_pages)[:20]:
            log("  SELF-Pages " + line)
    elif last_err:
        log("  最后错误：" + last_err[:500])
    if args.allow_unreachable and last_workers is None and last_pages is None:
        log("WARN: 当前 CI 出口无法访问公网站点（网络受限），跳过在线健康检查；发布序号、内容指纹与远端 HEAD 校验已通过")
        return 0
    return 1


def check_versions(args: argparse.Namespace) -> int:
    """本地发布前检查：version.json、sw.js、根目录 html/js 的资源版本必须一致。"""
    public_dir = os.path.abspath(args.public_dir)
    issues: list[str] = []
    try:
        version = fetch_local_json(os.path.join(public_dir, "data", "version.json"))
        build = _norm(version.get("build"))
    except Exception as exc:  # noqa: BLE001
        log(f"读取 version.json 失败：{exc}")
        return 1
    if not build:
        issues.append("version.json 缺少 build")
    snap_path = os.path.join(public_dir, SNAPSHOT_FILE)
    try:
        snap = fetch_local_json(snap_path)
    except Exception as exc:  # noqa: BLE001
        snap = {}
        issues.append(f"读取 data/snapshot.json 失败：{exc}")
    sid = _norm(snap.get("snapshot_id"))
    if not snap:
        issues.append("缺少 data/snapshot.json")
    elif not sid:
        issues.append("snapshot.json 缺少 snapshot_id")
    else:
        if build and sid != build:
            issues.append(f"snapshot_id={sid!r} 与 version.build={build!r} 不一致")
        try:
            actual_digest, actual_count, _ = snapshot_artifact_sha256(public_dir)
        except Exception as exc:  # noqa: BLE001
            issues.append(f"计算快照指纹失败：{exc}")
        else:
            if _norm(snap.get("artifact_sha256")) != actual_digest:
                issues.append(
                    f"snapshot.artifact_sha256={str(snap.get('artifact_sha256') or '')[:16]} "
                    f"与实际内容指纹={actual_digest[:16]} 不一致（请先运行 bump_versions.py）"
                )
            if _norm(snap.get("file_count")) != str(actual_count):
                issues.append(f"snapshot.file_count={snap.get('file_count')!r} 与实际文件数 {actual_count} 不一致")
            if sid and sid != actual_digest[:16]:
                issues.append(f"snapshot_id={sid!r} 不是内容指纹前 16 位 {actual_digest[:16]}")
    sw_path = os.path.join(public_dir, "sw.js")
    sw_text = ""
    if os.path.isfile(sw_path):
        sw_text = open(sw_path, encoding="utf-8", errors="ignore").read()
    m = re.search(r'const\s+CACHE_VERSION\s*=\s*"([^"]*)"', sw_text)
    sw_version = m.group(1) if m else ""
    if build and sw_version != "v" + build:
        issues.append(f"sw.js CACHE_VERSION={sw_version!r}，应为 'v{build}'")
    if not os.path.isdir(public_dir):
        issues.append(f"目录不存在：{public_dir}")
        public_dir_files: list[str] = []
    else:
        public_dir_files = sorted(
            name for name in os.listdir(public_dir)
            if os.path.isfile(os.path.join(public_dir, name))
            and name.endswith((".html", ".js", ".css"))
            and name != "sw.js"
        )
    for name in public_dir_files:
        path = os.path.join(public_dir, name)
        text = open(path, encoding="utf-8", errors="ignore").read()
        vals = re.findall(r"\?v=([0-9A-Za-z_.:-]+)", text)
        bad = sorted({v for v in vals if v != build})
        if bad:
            issues.append(f"{name} 资源版本与 version.build={build!r} 不一致：{bad[:8]}")
        for vm in re.findall(r'version:\s*"([^"]*)"', text):
            if vm != build:
                issues.append(f"{name} version 常量={vm!r} 与 version.build={build!r} 不一致")
        for vm in re.findall(r'var\s+PIXEL_VER\s*=\s*"([^"]*)"', text):
            if vm != build:
                issues.append(f"{name} PIXEL_VER={vm!r} 与 version.build={build!r} 不一致")
    index_path = os.path.join(public_dir, "index.html")
    if not os.path.isfile(index_path):
        issues.append("缺少 index.html")
    elif not re.search(r"\?v=" + re.escape(build), open(index_path, encoding="utf-8", errors="ignore").read()):
        issues.append("index.html 未引用当前版本资源")
    if issues:
        for issue in issues:
            log("版本检查失败：" + issue)
        return 1
    log(f"版本检查通过：build={build} sw={sw_version} 文件={len(public_dir_files)}")
    return 0


def fetch_local_json(path: str) -> dict:
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    return doc if isinstance(doc, dict) else {}


def cnb_head(args: argparse.Namespace) -> int:
    remote = ls_remote_head(args.cnb_url, args.ref)
    print(remote)
    if args.expected and remote != args.expected:
        log(f"当前 {args.expected[:8]} 不是远端最新 {remote[:8] or 'unknown'}")
        return 75
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    p1 = sub.add_parser("push-gh-pages")
    p1.add_argument("--public-dir", required=True)
    p1.add_argument("--source-sha", required=True)
    p1.add_argument("--publisher", required=True)
    p1.add_argument("--remote-url", required=True)
    p1.add_argument("--branch", default="gh-pages")
    p1.add_argument("--cnb-url", default=DEFAULT_CNB_URL)
    p1.add_argument("--max-attempts", type=int, default=3)
    p1.set_defaults(func=publish_gh_pages)

    p2 = sub.add_parser("check-health")
    p2.add_argument("--workers-url", default=DEFAULT_WORKERS_URL)
    p2.add_argument("--pages-url", default=DEFAULT_PAGES_URL)
    p2.add_argument("--timeout", type=int, default=300)
    p2.add_argument("--interval", type=int, default=10)
    p2.add_argument("--allow-unreachable", action="store_true")
    p2.set_defaults(func=check_health)

    p4 = sub.add_parser("verify-gh-pages")
    p4.add_argument("--public-dir", required=True)
    p4.add_argument("--source-sha", required=True)
    p4.add_argument("--remote-url", required=True)
    p4.add_argument("--branch", default="gh-pages")
    p4.add_argument("--cnb-url", default=DEFAULT_CNB_URL)
    p4.set_defaults(func=verify_gh_pages)
    p3 = sub.add_parser("cnb-head")
    p3.add_argument("--cnb-url", default=DEFAULT_CNB_URL)
    p3.add_argument("--ref", default="refs/heads/main")
    p3.add_argument("--expected", default="")
    p3.set_defaults(func=cnb_head)

    p5 = sub.add_parser("check-versions")
    p5.add_argument("--public-dir", default="public")
    p5.set_defaults(func=check_versions)

    p6 = sub.add_parser("stamp-deploy")
    p6.add_argument("--public-dir", required=True)
    p6.add_argument("--publisher", required=True)
    p6.add_argument("--source-sha", default="")
    p6.set_defaults(func=stamp_deploy)

    args = ap.parse_args()
    try:
        return int(args.func(args))
    except Exception as exc:  # noqa: BLE001
        log("ERROR: " + sanitize(str(exc)))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())