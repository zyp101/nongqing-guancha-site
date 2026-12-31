#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""CNB / GitHub Actions 双发布守卫。

功能：
  1. push-gh-pages：以 CNB main 最新提交为发布序号，向 GitHub gh-pages 发布；
     不 force push，先比较远端 .publish_meta.json，旧提交不会覆盖新提交；
  2. check-health：校验 GitHub Pages 的长势/灾害健康数据与版本指纹自洽，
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
    try:
        agromet = fetch_json(base + "data/agromet/provinces.json")
    except Exception:  # noqa: BLE001
        agromet = {}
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
            "generated_at": pixel.get("crop_pixel_generated_at") or pixel.get("generated_at"),
            "source_provider": pixel.get("source_provider"),
        },
        "disaster": {
            "generated_at": alerts.get("generated_at") or alerts.get("built_at"),
            "provider_class": alerts.get("provider_class"),
            "era_cutoff": alerts.get("era_cutoff") or "",
        },
        "climate": {
            "generated_at": climate.get("generated_at"),
            "count": climate.get("count"),
        },
        "agromet": {
            "generated_at": agromet.get("generated_at"),
            "period": agromet.get("period"),
            "province_count": len(agromet.get("provinces") or {}) if isinstance(agromet.get("provinces"), dict) else 0,
            "stale_provinces": agromet.get("stale_provinces") if isinstance(agromet.get("stale_provinces"), list) else [],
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
        h_as_of = hdoc.get("data_as_of") or {}
        for k in ("agromet", "pixel_growth", "ndvi_curve", "soil_moisture"):
            if _norm(as_of.get(k)) != _norm(h_as_of.get(k)):
                out.append(f"snapshot.data_as_of.{k} 与 health.data_as_of.{k} 不一致")
    dep = site.get("deploy") or {}
    if dep.get("snapshot_id") and sid and _norm(dep.get("snapshot_id")) != sid:
        out.append(f"deploy.snapshot_id={dep.get('snapshot_id')!r} != snapshot_id={sid!r}")
    hd = hdoc.get("disaster") or {}
    d = site.get("disaster") or {}
    if _norm(hd.get("generated_at")) != _norm(d.get("generated_at")):
        out.append(f"health.disaster.generated_at={hd.get('generated_at')!r} != alerts.generated_at={d.get('generated_at')!r}")
    if _norm(hd.get("provider_class")).lower() != _norm(d.get("provider_class")).lower():
        out.append(f"health.disaster.provider_class={hd.get('provider_class')!r} != alerts.provider_class={d.get('provider_class')!r}")
    hp = hdoc.get("pixel_growth") or {}
    p = site.get("pixel") or {}
    p_as_of = p.get("crop_pixel_generated_at") or p.get("generated_at")
    if _norm(hp.get("generated_at")) != _norm(p_as_of):
        out.append(f"health.pixel_growth.generated_at={hp.get('generated_at')!r} != pixel.generated_at={p_as_of!r}")
    hc = hdoc.get("climate") or {}
    c = site.get("climate") or {}
    if _norm(hc.get("generated_at")) != _norm(c.get("generated_at")):
        out.append(f"health.climate.generated_at={hc.get('generated_at')!r} != climate.generated_at={c.get('generated_at')!r}")
    if _norm(hc.get("count")) != _norm(c.get("count")):
        out.append(f"health.climate.count={hc.get('count')!r} != climate.count={c.get('count')!r}")
    ag = hdoc.get("agromet") or {}
    a = site.get("agromet") or {}
    if _norm(ag.get("generated_at")) != _norm(a.get("generated_at")):
        out.append(f"health.agromet.generated_at={ag.get('generated_at')!r} != agromet.generated_at={a.get('generated_at')!r}")
    if _norm(ag.get("province_count")) != _norm(a.get("province_count")):
        out.append(f"health.agromet.province_count={ag.get('province_count')!r} != agromet.province_count={a.get('province_count')!r}")
    # schema 2：新鲜度、NDVI 覆盖率、订阅健康字段必须存在且不能明显退化
    if int(hdoc.get("schema") or 0) < 2:
        out.append("health.json schema<2，缺少新鲜度/覆盖率/订阅健康检查字段")
    else:
        cov = ((hdoc.get("ndvi_curve") or {}).get("coverage") or {})
        if not isinstance(cov, dict):
            out.append("health.ndvi_curve.coverage 缺失")
        else:
            nfiles = int(cov.get("ndvi_county_files") or 0)
            if nfiles < 2500:
                out.append(f"NDVI 县级覆盖不足：ndvi_county_files={nfiles} < 2500")
            mask_n = int(cov.get("crop_mask_counties") or 0)
            ratio = cov.get("ndvi_mask_coverage")
            if mask_n and isinstance(ratio, (int, float)) and ratio < 0.9:
                out.append(f"NDVI 相对掩膜县覆盖率过低：{ratio} < 0.9")
        fr = hdoc.get("freshness") or {}
        items = fr.get("items") if isinstance(fr, dict) else None
        if not isinstance(items, dict) or not items:
            out.append("health.freshness.items 缺失")
        else:
            today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date()
            for name, item in sorted(items.items()):
                if not isinstance(item, dict):
                    continue
                as_of = _norm(item.get("as_of"))
                hard = item.get("hard_max_age_days")
                if not as_of:
                    out.append(f"health.freshness.{name} 缺少 as_of")
                    continue
                try:
                    age = (today - dt.date.fromisoformat(as_of)).days
                except Exception:
                    out.append(f"health.freshness.{name}.as_of 无法解析：{as_of!r}")
                    continue
                if isinstance(hard, (int, float)) and age > hard:
                    out.append(f"数据过期：{name} as_of={as_of} 距今 {age} 天 > 允许 {hard} 天")
        sub = hdoc.get("subscription") or {}
        if not isinstance(sub, dict) or "ok" not in sub:
            out.append("health.subscription 缺少订阅健康检查字段")
    return out


def health_diagnostics(site: dict) -> list[str]:
    """非阻断诊断：订阅探活、覆盖率告警、提前预警的新鲜度。"""
    out: list[str] = []
    hdoc = site.get("health") or {}
    for name, item in sorted(((hdoc.get("freshness") or {}).get("items") or {}).items()):
        if isinstance(item, dict) and item.get("stale"):
            out.append(f"数据新鲜度预警：{name} as_of={item.get('as_of')} age={item.get('age_days')}天 > {item.get('max_age_days')}天")
    cov = ((hdoc.get("ndvi_curve") or {}).get("coverage") or {})
    if isinstance(cov, dict):
        ratio = cov.get("ndvi_mask_coverage")
        if cov.get("crop_mask_counties") and isinstance(ratio, (int, float)) and ratio < 1.0:
            out.append(f"NDVI 覆盖预警：{cov.get('ndvi_missing_mask_counties')} 个掩膜县暂无 NDVI 曲线（覆盖率 {ratio}）")
    sub = hdoc.get("subscription") or {}
    if isinstance(sub, dict) and not sub.get("ok"):
        out.append(f"订阅探活预警：store={sub.get('store')!r} error={sub.get('error')!r}")
    return out


def canonical(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def check_health(args: argparse.Namespace) -> int:
    deadline = time.time() + max(10, args.timeout)
    last_pages = None
    last_err = ""
    attempt = 0
    while True:
        attempt += 1
        try:
            p = site_snapshot(args.pages_url)
            last_pages = p
            sp = self_warnings(p)
            if not sp:
                for item in health_diagnostics(p):
                    log("WARN " + item)
                log(
                    "健康检查通过：GitHub Pages health 自洽 "
                    f"pixel={p['pixel'].get('period')}/{p['pixel'].get('generated_at')} "
                    f"disaster={p['disaster'].get('generated_at')} "
                    f"climate={p['climate'].get('generated_at')} "
                    f"agromet={p['agromet'].get('generated_at')} sw={p['sw_version']}"
                )
                return 0
            for item in sp:
                log("Pages health 不自洽：" + item)
        except Exception as exc:  # noqa: BLE001
            last_err = str(exc)
            log(f"第 {attempt} 次健康检查请求失败：{last_err[:300]}")
        if time.time() >= deadline:
            break
        time.sleep(max(1, args.interval))

    log("健康检查未通过（等待超时）")
    if last_pages is not None:
        for line in self_warnings(last_pages)[:20]:
            log("  SELF-Pages " + line)
    elif last_err:
        log("  最后错误：" + last_err[:500])
    if args.allow_unreachable and last_pages is None:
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


HEALTH_API_DEFAULT = "https://cloud1-d5g3eh9oybd981523-1317560672.ap-shanghai.app.tcloudbase.com/nq-admin-api/api/health?probe=1"


def _date_only(value) -> str:
    m = re.search(r"(20\d{2}-\d{2}-\d{2})", str(value or ""))
    return m.group(1) if m else ""


def _freshness_item(as_of: str, warn_days: int, hard_days: int, ref_date: str) -> dict:
    as_of = _date_only(as_of)
    age = None
    if as_of and ref_date:
        try:
            age = (dt.date.fromisoformat(ref_date) - dt.date.fromisoformat(as_of)).days
        except Exception:
            age = None
    return {
        "as_of": as_of,
        "age_days": age,
        "max_age_days": warn_days,
        "hard_max_age_days": hard_days,
        "stale": bool(age is None or age > warn_days),
        "hard_stale": bool(age is None or age > hard_days),
    }


def _ndvi_coverage(public_dir: str) -> dict:
    counties_dir = os.path.join(public_dir, "data", "ndvi-curve", "counties")
    ndvi_ids = set()
    all_ids = set()
    crop_pairs = 0
    if os.path.isdir(counties_dir):
        for name in sorted(os.listdir(counties_dir)):
            if not name.endswith(".json"):
                continue
            gid = name[:-5]
            all_ids.add(gid)
            try:
                doc = json.load(open(os.path.join(counties_dir, name), encoding="utf-8"))
                crops = doc.get("crops") if isinstance(doc, dict) else None
                if isinstance(crops, dict) and len(crops) > 0:
                    ndvi_ids.add(gid)
                    crop_pairs += sum(1 for v in crops.values() if isinstance(v, dict))
            except Exception:
                continue
    masks_dir = ""
    for cand in (
        os.path.join(public_dir, "crop_masks_250m"),
        os.path.join(os.path.dirname(os.path.abspath(public_dir)), "crop_masks_250m"),
        os.path.join(os.getcwd(), "crop_masks_250m"),
    ):
        if os.path.isdir(cand):
            masks_dir = cand
            break
    mask_ids = set()
    if masks_dir:
        for root, dirs, files in os.walk(masks_dir):
            dirs[:] = sorted(dirs)
            for fn in files:
                if fn.endswith(".npz"):
                    mask_ids.add(fn[:-4])
    missing = sorted(mask_ids - ndvi_ids)
    covered = len(mask_ids & ndvi_ids)
    total_units = set()
    geo_dir = os.path.join(public_dir, "geo", "county")
    if os.path.isdir(geo_dir):
        for fn in os.listdir(geo_dir):
            if not fn.endswith(".geojson"):
                continue
            try:
                with open(os.path.join(geo_dir, fn), encoding="utf-8") as f:
                    gj = json.load(f)
                for ft in (gj.get("features") or []):
                    gb = (ft.get("properties") or {}).get("gb")
                    if gb:
                        total_units.add(str(gb))
            except Exception:
                continue
    return {
        "ndvi_county_files": len(all_ids),
        "ndvi_valid_county_files": len(ndvi_ids),
        "ndvi_empty_counties": len(all_ids - ndvi_ids),
        "ndvi_county_crops": crop_pairs,
        "crop_mask_counties": len(mask_ids),
        "total_county_units": len(total_units),
        "no_mask_counties": max(0, len(total_units) - len(mask_ids)) if total_units else None,
        "ndvi_missing_mask_counties": len(missing),
        "ndvi_mask_coverage": round(covered / len(mask_ids), 4) if mask_ids else None,
        "ndvi_national_coverage": round(covered / len(total_units), 4) if total_units else None,
    }


PHENOLOGY_FAMILY_ALIASES = {
    "冬小麦": ["冬小麦", "小麦", "旱茬冬小麦", "稻茬冬小麦"],
    "春小麦": ["春小麦"],
    "玉米": ["玉米", "春玉米", "夏玉米", "秋玉米", "冬玉米", "鲜食玉米", "青贮玉米", "复播青贮玉米", "青玉米", "甜玉米", "半夏玉米", "秋冬玉米"],
    "大豆": ["大豆", "春大豆", "夏大豆", "秋大豆", "秋收大豆", "夏豆"],
    "油菜": ["油菜", "冬油菜", "春油菜", "直播油菜籽", "冬油菜籽", "移栽油菜籽"],
    "中稻和一季晚稻": ["中稻和一季晚稻", "中稻", "水稻", "粳稻", "旱稻"],
    "早稻": ["早稻"],
    "双季晚稻": ["双季晚稻", "晚稻"],
    "马铃薯": ["马铃薯", "土豆", "春马铃薯", "夏马铃薯", "秋马铃薯", "冬马铃薯", "冬种马铃薯", "春种马铃薯", "冬播马铃薯"],
    "甘蔗": ["甘蔗", "果蔗", "黑皮果蔗", "糖料"],
    "棉花": ["棉花"],
}
PHENOLOGY_SOURCE_DEF = ("以现行县级长势数据中有值（value≠null）的‘县-作物’组合为分母："
                        "①本县实测：本县物候表中该作物家族任一别名有非零物候序列；"
                        "②省级参考：本县无记录，但同省省级物候表中存在该作物家族任一别名；"
                        "③参考农事历：本县与同省均无记录，前端按内置参考农事历与纬度估算。")


def _phenology_coverage(public_dir: str) -> dict:
    """统计物候来源覆盖率：本县实测 / 省级参考 / 参考农事历（按县级长势有值县-作物组合计）。"""
    import glob as _glob
    data_dir = os.path.join(public_dir, "data")
    try:
        phen = json.load(open(os.path.join(data_dir, "phenology-county.json"), encoding="utf-8"))
    except Exception:
        phen = {}
    county_ph = phen.get("county") if isinstance(phen, dict) else {}
    prov_ph = phen.get("province") if isinstance(phen, dict) else {}
    county_ph = county_ph if isinstance(county_ph, dict) else {}
    prov_ph = prov_ph if isinstance(prov_ph, dict) else {}
    try:
        idx = json.load(open(os.path.join(data_dir, "pixel-growth", "admin_index.json"), encoding="utf-8"))
        crops = idx.get("crops") if isinstance(idx, dict) else {}
    except Exception:
        crops = {}
    crops = crops if isinstance(crops, dict) else {}
    admin_docs = []
    for fp in sorted(_glob.glob(os.path.join(data_dir, "pixel-growth", "admin", "*.json"))):
        try:
            doc = json.load(open(fp, encoding="utf-8"))
            if isinstance(doc, dict):
                admin_docs.append(doc)
        except Exception:
            continue

    def has_local(rec, aliases):
        c = (rec or {}).get("c") if isinstance(rec, dict) else None
        if not isinstance(c, dict):
            return False
        for a in aliases:
            x = c.get(a)
            if isinstance(x, dict):
                v = x.get("v") or []
                if any(isinstance(q, (int, float)) and q > 0 for q in v):
                    return True
        return False

    def has_prov(rec, aliases):
        c = (rec or {}).get("c") if isinstance(rec, dict) else None
        if not isinstance(c, dict):
            return False
        for a in aliases:
            x = c.get(a)
            if isinstance(x, (int, float)) and x > 0:
                return True
        return False

    by_crop = {}
    total = local_n = prov_n = cal_n = 0
    for ck, meta in crops.items():
        cn = (meta or {}).get("name") or ck
        aliases = PHENOLOGY_FAMILY_ALIASES.get(cn, [cn])
        seen = {}
        for doc in admin_docs:
            c = (doc.get("crops") or {}).get(ck) if isinstance(doc.get("crops"), dict) else None
            if not isinstance(c, dict):
                continue
            for gb, rec in (c.get("counties") or {}).items():
                if isinstance(rec, dict) and rec.get("value") is not None:
                    seen[str(gb)] = rec
        st = [0, 0, 0]
        for gb, rec in seen.items():
            code = gb[-6:]
            if has_local(county_ph.get(code), aliases):
                st[0] += 1
            elif has_prov(prov_ph.get(str(rec.get("prov") or code[:2])), aliases):
                st[1] += 1
            else:
                st[2] += 1
        n = sum(st)
        if n:
            by_crop[ck] = {
                "name": cn, "total": n,
                "local": st[0], "province_reference": st[1], "reference_calendar": st[2],
                "local_ratio": round(st[0] / n, 4),
                "province_reference_ratio": round(st[1] / n, 4),
                "reference_calendar_ratio": round(st[2] / n, 4),
            }
        total += n
        local_n += st[0]
        prov_n += st[1]
        cal_n += st[2]
    return {
        "total_county_crops": total,
        "local": local_n,
        "province_reference": prov_n,
        "reference_calendar": cal_n,
        "local_ratio": round(local_n / total, 4) if total else None,
        "province_reference_ratio": round(prov_n / total, 4) if total else None,
        "reference_calendar_ratio": round(cal_n / total, 4) if total else None,
        "by_crop": by_crop,
        "definition": PHENOLOGY_SOURCE_DEF,
    }


def _probe_subscription() -> dict:
    url = os.environ.get("NQ_HEALTH_API", HEALTH_API_DEFAULT).strip() or HEALTH_API_DEFAULT
    res = {"ok": False, "store": "", "active_subscribers": None, "endpoint": "/api/health?probe=1"}
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "nq-health/2"})
        with urllib.request.urlopen(req, timeout=15) as r:
            body = json.loads(r.read().decode("utf-8"))
        db = ((body.get("probe") or {}).get("database") or {}) if isinstance(body, dict) else {}
        res["store"] = str(body.get("store") or "") if isinstance(body, dict) else ""
        res["active_subscribers"] = db.get("active_subscribers")
        res["ok"] = bool(isinstance(body, dict) and body.get("ok") and isinstance(db, dict) and db.get("ok"))
        if not res["ok"]:
            res["error"] = "probe_failed"
    except Exception as exc:  # noqa: BLE001
        res["error"] = str(exc)[:120]
    return res


def _climate_source(raw: str) -> str:
    """统一气候指标口径说明；历史快照 source 若仍写“省会代表点”则纠正为真实算法。"""
    s = str(raw or "").strip()
    if (not s) or ("省会代表点" in s):
        return ("Open-Meteo（forecast + ERA5；temperature_2m_mean）· 省/市/县为行政区几何中心附近代表点，"
                "非面积加权；全国层为 34 个省级代表点值按省界球面面积加权估算，非全省格点实况")
    return s


def write_health(public_dir: str) -> dict:
    """与私有仓 bump_versions.write_health 保持同一输出格式。"""
    def lj(rel: str) -> dict:
        try:
            with open(os.path.join(public_dir, rel), encoding="utf-8") as f:
                d = json.load(f)
            return d if isinstance(d, dict) else {}
        except Exception:
            return {}

    def pick(doc: dict, keys: tuple[str, ...]) -> dict:
        return {k: doc[k] for k in keys if doc.get(k) not in (None, "")}

    pg = lj("data/pixel-growth/meta.json")
    dis = lj("data/disaster/alerts.json")
    sm = lj("data/disaster/soil_moisture.json")
    agm = lj("data/agromet/provinces.json")
    ndvi = lj("data/ndvi-curve/meta.json")
    climate = lj("data/climate/national.json")

    # 新鲜度必须以“今天（北京时间）”为参考日，并以真实数据截止日作为 as_of：
    # 若取各文件生成日期的最大值，则全平台停更时 age_days 仍会保持很小，无法发现停更。
    def _today_cn() -> str:
        return dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat()

    def _climate_asof() -> str:
        per = climate.get("period") if isinstance(climate.get("period"), dict) else {}
        mon, day = str(per.get("month") or ""), per.get("day")
        if re.fullmatch(r"20\d{2}-\d{2}", mon) and isinstance(day, (int, float)) and 1 <= int(day) <= 31:
            try:
                return dt.date(int(mon[:4]), int(mon[5:7]), int(day)).isoformat()
            except ValueError:
                pass
        return _date_only(climate.get("generated_at"))

    def _pixel_asof() -> str:
        wc = pg.get("window_cur")
        if isinstance(wc, list) and len(wc) >= 2:
            try:
                s0 = dt.date.fromisoformat(_date_only(wc[0]))
                e0 = dt.date.fromisoformat(_date_only(wc[1]))
                if e0 > s0:
                    e0 -= dt.timedelta(days=1)  # window_cur 右端为开区间，实际观测截止取前一天
                return e0.isoformat()
            except ValueError:
                pass
        win = str(pg.get("window") or "")
        m = re.search(r"(\d{2})-(\d{2})~(\d{2})-(\d{2})", win)
        yr = pg.get("year")
        if m and yr:
            try:
                return dt.date(int(yr), int(m.group(3)), int(m.group(4))).isoformat()
            except ValueError:
                pass
        return _date_only(pg.get("crop_pixel_generated_at") or pg.get("generated_at"))

    def _ndvi_asof() -> str:
        # 真实观测截止日：逐县 NDVI 文件 current.end 的最大值，而不是 meta.periods 中
        # 未来日历期次的结束日（例如 12-19~01-03 在 12-28 时尚未观测完成）。
        best = ""
        cdir = os.path.join(public_dir, "data", "ndvi-curve", "counties")
        if os.path.isdir(cdir):
            for fn in os.listdir(cdir):
                if not fn.endswith(".json"):
                    continue
                try:
                    with open(os.path.join(cdir, fn), encoding="utf-8") as f:
                        doc = json.load(f)
                except Exception:
                    continue
                crops = doc.get("crops") if isinstance(doc, dict) else None
                if not isinstance(crops, dict):
                    continue
                for cv in crops.values():
                    cur = cv.get("current") if isinstance(cv, dict) else None
                    d = _date_only(cur.get("end")) if isinstance(cur, dict) else ""
                    if d and d > best:
                        best = d
        if not best:
            # 兼容没有逐县文件的旧快照：取按当前日期已结束的最后一个合成期
            today = _today_cn()
            ends = []
            for per in (ndvi.get("periods") or []):
                d = _date_only(per.get("end")) if isinstance(per, dict) else ""
                if d and d <= today:
                    ends.append(d)
            best = max(ends) if ends else _date_only(ndvi.get("generated_at"))
        caps = [x for x in (_date_only(ndvi.get("generated_at")), _today_cn()) if x]
        if best and caps:
            best = min([best] + caps)
        return best

    dates = {
        "climate": _climate_asof(),
        "disaster": _date_only(dis.get("era_cutoff") or (dis.get("data_timing") or {}).get("era5_land_cutoff")
                               or dis.get("generated_at") or dis.get("built_at")),
        "agromet": _date_only((agm.get("period") or {}).get("end_date") or agm.get("generated_at")),
        "pixel_growth": _pixel_asof(),
        "ndvi_curve": _ndvi_asof(),
        "soil_moisture": _date_only(sm.get("cutoff") or sm.get("generated_at")),
    }
    ref_date = _today_cn()
    fresh_spec = {
        "climate": (2, 5),
        "disaster": (2, 5),
        "agromet": (2, 5),
        "pixel_growth": (15, 25),
        "ndvi_curve": (30, 60),
        "soil_moisture": (3, 5),
    }
    freshness = {
        "reference_date": ref_date,
        "items": {k: _freshness_item(dates[k], *fresh_spec[k], ref_date) for k in fresh_spec},
    }
    coverage = _ndvi_coverage(public_dir)
    phen_cov = _phenology_coverage(public_dir)
    subscription = _probe_subscription()
    health = {
        "schema": 2,
        "data_as_of": {
            "climate": climate.get("generated_at") or "",
            "disaster": dis.get("generated_at") or dis.get("built_at") or "",
            "agromet": agm.get("generated_at") or "",
            "pixel_growth": pg.get("crop_pixel_generated_at") or pg.get("generated_at") or "",
            "ndvi_curve": ndvi.get("generated_at") or "",
            "soil_moisture": sm.get("generated_at") or "",
            },
        "observed_as_of": {k: dates[k] for k in ("climate", "disaster", "agromet", "pixel_growth", "ndvi_curve", "soil_moisture")},
        "pixel_growth": {
            **pick(pg, (
                "generated_at", "crop_pixel_generated_at", "period", "period_label", "source_provider", "computed_by",
                "fallback_from", "fallback_at", "data_source", "hls_provider", "strict_window",
            )),
            "generated_at": pg.get("crop_pixel_generated_at") or pg.get("generated_at") or "",
        },
        "disaster": {
            **pick(dis, (
                "generated_at", "built_at", "provider", "provider_class", "peer_fallback",
                "fallback_from", "fallback_at", "era_cutoff", "data_timing",
            )),
            "soil_moisture": pick(sm, ("generated_at", "cutoff", "source", "window")),
        },
        "agromet": {
            **pick(agm, ("generated_at", "source")),
            "period": agm.get("period") if isinstance(agm.get("period"), dict) else {},
            "province_count": len(agm.get("provinces") or {}) if isinstance(agm.get("provinces"), dict) else 0,
            "stale_provinces": agm.get("stale_provinces") if isinstance(agm.get("stale_provinces"), list) else [],
        },
        "ndvi_curve": {
            **pick(ndvi, ("generated_at", "source", "base_years", "cur_year", "n_periods")),
            "coverage": coverage,
        },
        "climate": {
            **pick(climate, ("generated_at", "period", "source", "count")),
            "source": _climate_source(climate.get("source")),
            "period_day": (climate.get("period") or {}).get("day") if isinstance(climate.get("period"), dict) else None,
        },
        "phenology_sources": phen_cov,
        "freshness": freshness,
        "subscription": subscription,
    }
    path = os.path.join(public_dir, "data", "health.json")
    text = json.dumps(health, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    old = None
    if os.path.exists(path):
        try:
            old = open(path, encoding="utf-8").read()
        except Exception:
            old = None
    if old != text:
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        log(f"数据健康状态 → {path}")
    else:
        log(f"数据健康状态无变化 → {path}")
    return health


def bump_public(public_dir: str) -> None:
    public_dir = os.path.abspath(public_dir)
    health = write_health(public_dir)
    digest, count, total = snapshot_artifact_sha256(public_dir)
    stamp = digest[:16]
    # snapshot.json
    snap_doc = {
        "schema": SNAPSHOT_SCHEMA,
        "snapshot_id": stamp,
        "artifact_sha256": digest,
        "file_count": count,
        "total_bytes": total,
        "data_as_of": {
            "climate": (health.get("climate") or {}).get("generated_at") or "",
            "disaster": (health.get("disaster") or {}).get("generated_at") or "",
            "pixel_growth": (health.get("pixel_growth") or {}).get("generated_at") or "",
            "ndvi_curve": (health.get("ndvi_curve") or {}).get("generated_at") or "",
            "agromet": (health.get("agromet") or {}).get("generated_at") or "",
            "soil_moisture": ((health.get("data_as_of") or {}).get("soil_moisture") or ""),
        },
        "observed_as_of": health.get("observed_as_of") or {},
    }
    with open(os.path.join(public_dir, SNAPSHOT_FILE), "w", encoding="utf-8", newline="\n") as f:
        json.dump(snap_doc, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    # version.json
    vpath = os.path.join(public_dir, "data", "version.json")
    vdoc = {}
    if os.path.exists(vpath):
        try:
            vdoc = json.load(open(vpath, encoding="utf-8"))
        except Exception:
            vdoc = {}
    old_build = str(vdoc.get("build") or "")
    vdoc.pop("maoqing", None)
    vdoc["build"] = stamp
    vdoc["snapshot_id"] = stamp
    if (health.get("climate") or {}).get("generated_at"):
        vdoc["climate"] = (health.get("climate") or {}).get("generated_at")
    if old_build != stamp:
        vdoc["updated_at"] = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
    with open(vpath, "w", encoding="utf-8", newline="\n") as f:
        json.dump(vdoc, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    # 更新根目录 html/js 资源版本号
    changed = []
    for name in sorted(os.listdir(public_dir)):
        if not name.endswith((".html", ".js")) or name == "sw.js":
            continue
        path = os.path.join(public_dir, name)
        text = open(path, encoding="utf-8").read()
        new = VER_Q_RE.sub("?v=" + stamp, text)
        new = VER_CONST_RE.sub('version: "' + stamp + '"', new)
        new = PIXEL_VER_RE.sub(lambda m: m.group(1) + stamp + m.group(2), new)
        if new != text:
            open(path, "w", encoding="utf-8", newline="\n").write(new)
            changed.append(name)
    sw = os.path.join(public_dir, "sw.js")
    if os.path.exists(sw):
        text = open(sw, encoding="utf-8").read()
        new = re.sub(r'const CACHE_VERSION = "v[\w.-]*";', 'const CACHE_VERSION = "v' + stamp + '";', text)
        if new != text:
            open(sw, "w", encoding="utf-8", newline="\n").write(new)
            changed.append("sw.js")
    log(f"自动 bump 完成：snapshot_id={stamp} 文件={count} 变更={', '.join(changed) if changed else '无'}")


def cmd_bump(args: argparse.Namespace) -> int:
    bump_public(args.public_dir)
    return 0


DEFAULT_MAOZI_URL = "https://nongqing-guancha.maozi.run/"
MIRROR_CHECK_FILES = (
    "data/snapshot.json",
    "data/version.json",
    "data/health.json",
    "data/disaster/alerts.json",
    "data/disaster/soil_moisture.json",
    "data/pixel-growth/admin_index.json",
    "data/phenology-county.json",
)


def _fetch_bytes(url: str, timeout: int = 25) -> bytes:
    sep = "&" if "?" in url else "?"
    req = urllib.request.Request(url + sep + "_mirror_ts=" + str(int(time.time())),
                                 headers={"Cache-Control": "no-cache", "Pragma": "no-cache",
                                          "User-Agent": "nq-mirror-check/1"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _mirror_state(base: str) -> dict:
    base = base.rstrip("/") + "/"
    out = {"base": base, "files": {}, "snapshot": {}, "errors": []}
    for rel in MIRROR_CHECK_FILES:
        try:
            body = _fetch_bytes(base + rel)
            out["files"][rel] = hashlib.sha256(body).hexdigest()
            if rel == "data/snapshot.json":
                out["snapshot"] = json.loads(body.decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            out["errors"].append(f"{rel}: {str(exc)[:80]}")
    return out


def check_mirrors(args: argparse.Namespace) -> int:
    """比对 GitHub Pages 与帽子云双入口的 snapshot_id、内容哈希与关键数据文件是否一致。
    传入 --public-dir 或 --expected-snapshot 时，先等待 GitHub Pages 真正上线到本次快照，
    再与帽子云比对，避免发布刚完成时两个入口同时还是旧快照的假通过。"""
    gh_url, mz_url = args.pages_url, args.maozi_url
    expected = getattr(args, "expected_snapshot", "") or ""
    if not expected and getattr(args, "public_dir", ""):
        try:
            expected = (json.load(open(os.path.join(args.public_dir, "data", "snapshot.json"), encoding="utf-8")) or {}).get("snapshot_id") or ""
        except Exception:
            expected = ""
    deadline = time.time() + max(0, args.timeout)
    last = None
    while True:
        gh = _mirror_state(gh_url)
        mz = _mirror_state(mz_url)
        diffs = []
        for side, st in (("GitHub Pages", gh), ("帽子云", mz)):
            for e in st["errors"]:
                diffs.append(f"{side} 读取失败 {e}")
        gs, ms = gh.get("snapshot") or {}, mz.get("snapshot") or {}
        if expected and gs.get("snapshot_id") != expected:
            diffs.append(f"GitHub Pages 尚未更新到目标快照 {expected}（当前 {gs.get('snapshot_id')!r}）")
        if expected and ms.get("snapshot_id") != expected:
            diffs.append(f"帽子云尚未更新到目标快照 {expected}（当前 {ms.get('snapshot_id')!r}）")
        for k in ("snapshot_id", "artifact_sha256", "file_count", "total_bytes"):
            if gs.get(k) != ms.get(k):
                diffs.append(f"snapshot.{k} 不一致：GH={gs.get(k)!r} / 帽子云={ms.get(k)!r}")
        for rel in MIRROR_CHECK_FILES:
            a, b = gh["files"].get(rel), mz["files"].get(rel)
            if a and b and a != b:
                diffs.append(f"{rel} 哈希不一致：GH={a[:12]} / 帽子云={b[:12]}")
        if not diffs:
            log(f"双入口一致：snapshot_id={gs.get('snapshot_id')} 文件={len(gh['files'])} 个（GitHub Pages = 帽子云）")
            return 0
        last = diffs
        if time.time() >= deadline:
            break
        time.sleep(max(1, args.interval))
    log("双入口不一致：")
    for d in last or []:
        log("  - " + d)
    return 1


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

    p7 = sub.add_parser("bump")
    p7.add_argument("--public-dir", default="public")
    p7.set_defaults(func=cmd_bump)
    p8 = sub.add_parser("check-mirrors")
    p8.add_argument("--pages-url", default=DEFAULT_PAGES_URL)
    p8.add_argument("--maozi-url", default=DEFAULT_MAOZI_URL)
    p8.add_argument("--timeout", type=int, default=0)
    p8.add_argument("--interval", type=int, default=20)
    p8.add_argument("--public-dir", default="")
    p8.add_argument("--expected-snapshot", default="")
    p8.set_defaults(func=check_mirrors)


    args = ap.parse_args()
    try:
        return int(args.func(args))
    except Exception as exc:  # noqa: BLE001
        log("ERROR: " + sanitize(str(exc)))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())