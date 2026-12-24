#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""按“整份快照”从 CNB 镜像同步到 GitHub 公开仓（只进不退）。

与旧版模块级合并不同：只在 CNB 镜像存在完整、自洽、且数据时间晚于本地的快照时，
整份替换 public/，从而保证 GitHub main 与 CNB 备用发布的是同一个 snapshot_id。
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import sys
import tempfile


def log(msg: str) -> None:
    print(f"[sync-snapshot] {msg}", flush=True)


def read_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        return doc if isinstance(doc, dict) else {}
    except Exception:
        return {}


def parse_ts(value) -> dt.datetime | None:
    s = str(value or "").strip()
    if not s:
        return None
    try:
        d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=dt.timezone(dt.timedelta(hours=8)))
        return d.astimezone(dt.timezone.utc)
    except Exception:
        return None


def snapshot_age(doc: dict) -> dt.datetime:
    as_of = doc.get("data_as_of") or {}
    vals = [parse_ts(as_of.get(k)) for k in ("disaster", "climate", "pixel_growth", "ndvi_curve")]
    vals = [v for v in vals if v is not None]
    return max(vals) if vals else dt.datetime.min.replace(tzinfo=dt.timezone.utc)


def norm_date_cst(value) -> str:
    d = parse_ts(value)
    if not d:
        return ""
    return d.astimezone(dt.timezone(dt.timedelta(hours=8))).date().isoformat()


def completeness(doc: dict) -> tuple[bool, str]:
    """气候与灾害必须同时存在且属于同一北京时间日期，拒绝半成品快照。"""
    as_of = doc.get("data_as_of") or {} if isinstance(doc, dict) else {}
    c = norm_date_cst(as_of.get("climate"))
    d = norm_date_cst(as_of.get("disaster"))
    if not c or not d:
        return False, f"climate={c or 'missing'} disaster={d or 'missing'}"
    if c != d:
        return False, f"climate={c} disaster={d} 日期不一致"
    return True, f"{c}"


def check_no_regression(src: dict, dst: dict) -> tuple[bool, str]:
    """整份替换前要求每个模块都不比本地旧，避免用新快照整体回退某个模块。"""
    if not isinstance(dst, dict) or not dst.get("snapshot_id"):
        return True, "本地无旧快照"
    s_as_of = src.get("data_as_of") or {}
    d_as_of = dst.get("data_as_of") or {}
    for key in ("climate", "disaster", "pixel_growth", "ndvi_curve"):
        s_ts = parse_ts(s_as_of.get(key))
        d_ts = parse_ts(d_as_of.get(key))
        if s_ts is None and d_ts is not None:
            return False, f"{key} 在 CNB 快照中缺失，本地为 {d_as_of.get(key)}"
        if s_ts is not None and d_ts is not None and s_ts < d_ts:
            return False, f"{key} 回退：cnb={s_as_of.get(key)} 本地={d_as_of.get(key)}"
    return True, "各模块时间均不落后于本地"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cnb-root", required=True)
    ap.add_argument("--dest-root", default=".")
    args = ap.parse_args()

    sys.path.insert(0, os.path.abspath(args.dest_root))
    import publish_guard  # noqa: E402

    cnb_public = os.path.join(args.cnb_root, "public")
    dest_public = os.path.join(args.dest_root, "public")
    src_snap = read_json(os.path.join(cnb_public, "data", "snapshot.json"))
    dst_snap = read_json(os.path.join(dest_public, "data", "snapshot.json"))
    if not src_snap.get("snapshot_id"):
        log("CNB 镜像缺少 data/snapshot.json，跳过（不导入无快照旧数据）")
        return 0
    try:
        cnb_digest, cnb_count, _ = publish_guard.snapshot_artifact_sha256(cnb_public)
    except Exception as exc:  # noqa: BLE001
        log(f"计算 CNB 快照指纹失败，跳过：{exc}")
        return 0
    if str(src_snap.get("artifact_sha256") or "") != cnb_digest:
        log(
            "CNB 快照清单与内容不一致，拒绝导入："
            f"manifest={str(src_snap.get('artifact_sha256') or '')[:16]} actual={cnb_digest[:16]}"
        )
        return 0
    cnb_build = read_json(os.path.join(cnb_public, "data", "version.json")).get("build")
    if str(cnb_build or "") != str(src_snap.get("snapshot_id") or ""):
        log("CNB version.build 与 snapshot_id 不一致，拒绝导入")
        return 0
    cnb_id = str(src_snap.get("snapshot_id"))
    dst_id = str(dst_snap.get("snapshot_id") or "")
    if dst_id == cnb_id:
        log(f"快照一致（snapshot_id={cnb_id}），无需同步")
        return 0
    if dst_id:
        try:
            dst_digest, _, _ = publish_guard.snapshot_artifact_sha256(dest_public)
        except Exception:  # noqa: BLE001
            dst_digest = ""
        if dst_digest and str(dst_snap.get("artifact_sha256") or "") and str(dst_snap.get("artifact_sha256")) != dst_digest:
            log("本地快照清单与本地内容不一致（可能正在构建）；若 CNB 更新则仍按其完整快照接管")
    complete_ok, complete_reason = completeness(src_snap)
    if not complete_ok:
        log(f"CNB 快照双项不完整，拒绝整份回写：{complete_reason}")
        return 0
    mono_ok, mono_reason = check_no_regression(src_snap, dst_snap)
    if not mono_ok:
        log(f"CNB 快照存在模块回退，拒绝整份回写：{mono_reason}")
        return 0
    log(f"CNB 快照完整性检查通过：{complete_reason}；模块时间检查通过：{mono_reason}")

    log(f"采用 CNB 完整快照：{dst_id or '(无)'} -> {cnb_id}（{cnb_count} 个文件）")
    stage = tempfile.mkdtemp(prefix="nq-sync-stage-", dir=os.path.abspath(args.dest_root))
    try:
        staged_public = os.path.join(stage, "public")
        shutil.copytree(cnb_public, staged_public, ignore=shutil.ignore_patterns(".git"))
        old_public = dest_public + ".old-sync"
        if os.path.exists(old_public):
            shutil.rmtree(old_public, ignore_errors=True)
        os.replace(dest_public, old_public)
        os.replace(staged_public, dest_public)
        shutil.rmtree(old_public, ignore_errors=True)
    finally:
        shutil.rmtree(stage, ignore_errors=True)
    manifest = os.path.join(dest_public, "data", "pixel-growth-history.json")
    if os.path.isfile(manifest):
        shutil.copy2(manifest, os.path.join(args.dest_root, "pixel_growth_history.json"))
    log("快照同步完成")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())