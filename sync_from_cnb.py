#!/usr/bin/env python3
"""从 CNB 公开镜像仓向 GitHub 公开仓同步（带完整性、期次、时间戳、来源校验）。

原则：
  1. 只用通过完整性校验的数据（缺失/损坏/旧期/回退源一律拒绝，保留本地版本）；
  2. 长势按期次 + generated_at 比较，只进不退；灾害按 generated_at + 来源等级比较；
  3. 历史长势按期合并，保留 GitHub 独有历史，不再整目录覆盖；
  4. 所有替换均为同目录临时目录 + 原子替换，失败不破坏现有数据；
  5. 顶层前端文件仅在 CNB 构建产物完整时同步。
"""
from __future__ import annotations

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import site_data_guard as guard  # noqa: E402


def log(msg: str) -> None:
    print(f"[sync-from-cnb] {msg}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cnb-root", required=True, help="CNB 镜像仓克隆根目录")
    ap.add_argument("--dest-root", default=".", help="GitHub 公开仓根目录")
    args = ap.parse_args()
    cnb_public = os.path.join(args.cnb_root, "public")
    dest = os.path.abspath(args.dest_root)
    dest_public = os.path.join(dest, "public")
    if not os.path.isdir(os.path.join(cnb_public, "data")):
        log(f"CNB 镜像目录不完整，跳过：{cnb_public}")
        return 0
    changed = {"pixel": False, "history": False, "disaster": False, "frontend": False}

    # ---------- 1) 长势当前期 ----------
    cnb_p_dir = os.path.join(cnb_public, "data", "pixel-growth")
    dst_p_dir = os.path.join(dest_public, "data", "pixel-growth")
    cand_p = None
    try:
        cand_p = guard.validate_pixel_growth_dir(
            cnb_p_dir, reject_origin=("peer", "github")
        )
        log(f"CNB 长势校验通过：period={cand_p['period']} generated_at={cand_p['generated_at']} origin={cand_p['origin']} rank={cand_p['rank']}")
    except guard.GuardError as exc:
        log(f"CNB 长势未通过校验，保留 GitHub 本地版本：{exc}")
    if cand_p:
        local_p = guard.pixel_info(dst_p_dir)
        take, reason = guard.decide_take_pixel(local_p, cand_p)
        log(f"长势比较：take={take}（{reason}）")
        if take:
            guard.replace_dir(cnb_p_dir, dst_p_dir)
            guard.replace_dir(dst_p_dir, os.path.join(dest, "pixel_growth"))
            changed["pixel"] = True
        else:
            mirror = os.path.join(dest, "pixel_growth")
            if not os.path.isdir(mirror) and os.path.isdir(dst_p_dir):
                guard.replace_dir(dst_p_dir, mirror)

    # ---------- 2) 长势历史期按期合并 ----------
    cnb_h_root = os.path.join(cnb_public, "data", "pixel-growth-history")
    cnb_h_manifest = os.path.join(cnb_public, "data", "pixel-growth-history.json")
    dst_h_root = os.path.join(dest_public, "data", "pixel-growth-history")
    dst_h_manifest = os.path.join(dest_public, "data", "pixel-growth-history.json")
    try:
        hr = guard.merge_pixel_history(
            cnb_h_root,
            cnb_h_manifest,
            dst_h_root,
            dst_h_manifest,
            reject_origin=("peer", "github"),
            keep_periods=18,
        )
        log(f"历史合并：changed={hr['changed']} taken={hr['taken']} kept={len(hr['kept'])} errors={hr['errors']} latest={hr['latest']}")
        if hr["changed"]:
            changed["history"] = True
            if os.path.isdir(dst_h_root):
                guard.replace_dir(dst_h_root, os.path.join(dest, "pixel_growth_history"))
            if os.path.isfile(dst_h_manifest):
                guard.copy_file_atomic(dst_h_manifest, os.path.join(dest, "pixel_growth_history.json"))
        else:
            # 本地无根镜像时补齐，不改动已有镜像
            root_h = os.path.join(dest, "pixel_growth_history")
            if not os.path.isdir(root_h) and os.path.isdir(dst_h_root):
                guard.replace_dir(dst_h_root, root_h)
            if not os.path.isfile(os.path.join(dest, "pixel_growth_history.json")) and os.path.isfile(dst_h_manifest):
                guard.copy_file_atomic(dst_h_manifest, os.path.join(dest, "pixel_growth_history.json"))
    except Exception as exc:  # noqa: BLE001
        log(f"历史合并失败（保留 GitHub 历史不变）：{exc}")

    # ---------- 3) 灾害监测 ----------
    cnb_d_dir = os.path.join(cnb_public, "data", "disaster")
    dst_d_dir = os.path.join(dest_public, "data", "disaster")
    cand_d = None
    try:
        cand_d = guard.validate_disaster_dir(cnb_d_dir, reject_origin=("peer",))
        log(f"CNB 灾害校验通过：generated_at={cand_d['generated_at']} origin={cand_d['origin']} rank={cand_d['rank']}")
    except guard.GuardError as exc:
        log(f"CNB 灾害未通过校验，保留 GitHub 本地版本：{exc}")
    if cand_d:
        local_d = guard.disaster_info(dst_d_dir)
        take, reason = guard.decide_take_disaster(local_d, cand_d)
        log(f"灾害比较：take={take}（{reason}）")
        if take:
            guard.replace_disaster_preserving_history(cnb_d_dir, dst_d_dir, keep_county=18, keep_pixel=3)
            changed["disaster"] = True

    # ---------- 3b) 灾害县级旬度历史 + 完整像元层最近3期（独立同步并执行保留策略） ----------
    try:
        cnb_dh_root = os.path.join(cnb_d_dir, "history")
        cnb_dh_manifest = os.path.join(cnb_d_dir, "history.json")
        dst_dh_root = os.path.join(dst_d_dir, "history")
        dst_dh_manifest = os.path.join(dst_d_dir, "history.json")
        dh = guard.merge_disaster_history(cnb_dh_root, cnb_dh_manifest, dst_dh_root, dst_dh_manifest, keep_periods=18)
        log(f"灾害旬度历史合并：changed={dh.get('changed')} taken={dh.get('taken')} removed={dh.get('removed')} errors={dh.get('errors')}")
        if dh.get("changed"):
            changed["disaster"] = True
        cnb_ph_root = os.path.join(cnb_d_dir, "pixel-history")
        cnb_ph_manifest = os.path.join(cnb_d_dir, "pixel-history.json")
        dst_ph_root = os.path.join(dst_d_dir, "pixel-history")
        dst_ph_manifest = os.path.join(dst_d_dir, "pixel-history.json")
        ph = guard.sync_disaster_pixel_history(cnb_ph_root, cnb_ph_manifest, dst_ph_root, dst_ph_manifest, keep_total=3)
        log(f"灾害像元层历史同步：changed={ph.get('changed')} copied={ph.get('copied')} removed={ph.get('removed')}")
        if ph.get("changed"):
            changed["disaster"] = True
    except Exception as exc:  # noqa: BLE001
        log(f"灾害历史同步失败（保留 GitHub 本地灾害历史）：{exc}")

    # ---------- 4) 顶层前端构建产物 ----------
    try:
        required_static = ("index.html", "data.js", "styles.css", "sw.js")
        for name in required_static:
            p = os.path.join(cnb_public, name)
            if not os.path.isfile(p) or os.path.getsize(p) < 200:
                raise guard.GuardError(f"CNB 前端缺少/过小：{name}")
        with open(os.path.join(cnb_public, "index.html"), encoding="utf-8", errors="ignore") as f:
            html = f.read(20000).lower()
        if "<html" not in html:
            raise guard.GuardError("CNB index.html 不完整")
        os.makedirs(dest_public, exist_ok=True)
        for entry in os.listdir(cnb_public):
            src = os.path.join(cnb_public, entry)
            if os.path.isfile(src):
                dst = os.path.join(dest_public, entry)
                # 只补缺，不覆盖 GitHub 已有前端文件，避免 CNB 旧快照回退 GitHub 新版本
                if not os.path.isfile(dst):
                    guard.copy_file_atomic(src, dst)
                    changed["frontend"] = True
        for sub in ("data/agromet", "data/maintenance"):
            src_dir = os.path.join(cnb_public, sub)
            dst_dir = os.path.join(dest_public, sub)
            if os.path.isdir(src_dir):
                # 目录内 JSON 必须能解析，防止把半成品目录同步过来；仅补缺不覆盖
                for root, _dirs, files in os.walk(src_dir):
                    for fn in files:
                        if fn.endswith(".json"):
                            guard.load_json(os.path.join(root, fn))
                copied_any = False
                for root, _dirs, files in os.walk(src_dir):
                    rel = os.path.relpath(root, src_dir)
                    out_root = dst_dir if rel == "." else os.path.join(dst_dir, rel)
                    os.makedirs(out_root, exist_ok=True)
                    for fn in files:
                        src_f = os.path.join(root, fn)
                        dst_f = os.path.join(out_root, fn)
                        if not os.path.isfile(dst_f):
                            guard.copy_file_atomic(src_f, dst_f)
                            copied_any = True
                if copied_any:
                    changed["frontend"] = True
        phen = os.path.join(cnb_public, "data", "phenology-county.json")
        if os.path.isfile(phen):
            guard.load_json(phen)
            dst_phen = os.path.join(dest_public, "data", "phenology-county.json")
            if not os.path.isfile(dst_phen):
                guard.copy_file_atomic(phen, dst_phen)
                changed["frontend"] = True
        # 共享状态文件只在本地缺失时补齐；不覆盖 GitHub 已有 health/version，避免数据与状态错配
        for shared in ("health.json", "version.json"):
            src = os.path.join(cnb_public, "data", shared)
            if os.path.isfile(src):
                guard.load_json(src)
                dst = os.path.join(dest_public, "data", shared)
                if not os.path.isfile(dst):
                    guard.copy_file_atomic(src, dst)
                    changed["frontend"] = True
    except Exception as exc:  # noqa: BLE001
        log(f"顶层前端同步跳过（保留 GitHub 本地文件）：{exc}")

    log("同步完成：" + " ".join(f"{k}={v}" for k, v in changed.items()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())