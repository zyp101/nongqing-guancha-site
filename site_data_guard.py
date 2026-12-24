#!/usr/bin/env python3
"""跨平台数据同步守卫：完整性校验、期次/时间戳比较、防回灌与原子替换。

只依赖 Python 标准库；GitHub Actions、CNB 定时脚本与本地回归共用同一套规则。
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import tempfile
import time
import uuid
from typing import Any, Dict, Iterable, Optional, Tuple


class GuardError(RuntimeError):
    pass


PERIOD_RE = re.compile(r"^(\d{4})-(\d{1,2})-(1|2|3|H1|H2)$")
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def load_json(path: str) -> Any:
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception as exc:  # noqa: BLE001
        raise GuardError(f"无法读取 JSON {path}: {exc}") from exc


def parse_ts(value: Any) -> Optional[dt.datetime]:
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    candidates = [s]
    m = re.match(r"^(\d{4})/(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})$", s)
    if m:
        candidates.append(
            f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}T"
            f"{int(m.group(4)):02d}:{m.group(5)}:{m.group(6)}+08:00"
        )
    for cand in candidates:
        try:
            d = dt.datetime.fromisoformat(cand)
            if d.tzinfo is None:
                d = d.replace(tzinfo=dt.timezone(dt.timedelta(hours=8)))
            return d.astimezone(dt.timezone.utc)
        except Exception:  # noqa: BLE001
            continue
    return None


def period_key(period: Any) -> Tuple[int, int, int]:
    m = PERIOD_RE.match(str(period or "").strip())
    if not m:
        raise GuardError(f"非法期次：{period!r}")
    year, month, suffix = int(m.group(1)), int(m.group(2)), m.group(3)
    if not (1 <= month <= 12):
        raise GuardError(f"非法期次月份：{period!r}")
    order = 1 if suffix in ("1", "H1") else (2 if suffix == "2" else 3)
    return year, month, order


def period_sort_key(period: Any) -> Tuple[int, int, int]:
    return period_key(period)


def _require_file(path: str, min_bytes: int = 1) -> int:
    if not os.path.isfile(path):
        raise GuardError(f"缺少文件：{path}")
    size = os.path.getsize(path)
    if size < min_bytes:
        raise GuardError(f"文件过小/损坏：{path} ({size} B < {min_bytes} B)")
    return size


def _check_png(path: str, min_bytes: int = 16) -> int:
    size = _require_file(path, min_bytes)
    with open(path, "rb") as f:
        head = f.read(8)
    if head != PNG_MAGIC:
        raise GuardError(f"非 PNG 文件：{path}")
    return size


def _rel_under(base: str, rel: str) -> str:
    rel = str(rel or "").replace("\\", "/")
    if not rel or rel.startswith("/") or ".." in rel.split("/"):
        raise GuardError(f"非法相对路径：{rel!r}")
    p = os.path.abspath(os.path.join(base, rel))
    base_abs = os.path.abspath(base)
    if p != base_abs and not p.startswith(base_abs + os.sep):
        raise GuardError(f"路径越界：{rel!r}")
    return p


def _pixel_origin(meta: Dict[str, Any]) -> str:
    sp = str(meta.get("source_provider") or "").strip().lower()
    cb = str(meta.get("computed_by") or "").strip().lower()
    fb = str(meta.get("fallback_from") or "").strip().lower()
    if sp == "peer_fallback" or fb or meta.get("peer_fallback"):
        return "peer"
    if sp.startswith("cnb_") or cb == "cnb":
        return "cnb"
    if sp.startswith("github_") or cb == "github-actions":
        return "github"
    return "unknown"


def _disaster_origin(doc: Dict[str, Any]) -> str:
    cls = str(doc.get("provider_class") or "").strip().lower()
    fb = str(doc.get("fallback_from") or "").strip().lower()
    if cls == "peer_fallback" or fb or doc.get("peer_fallback"):
        return "peer"
    if cls.startswith("cnb_"):
        return "cnb"
    if cls.startswith("github_") or "github" in str(doc.get("provider") or "").lower():
        return "github"
    return "unknown"


def pixel_rank(meta: Dict[str, Any]) -> int:
    origin = _pixel_origin(meta)
    if origin == "peer":
        return 0
    sp = str(meta.get("source_provider") or "").strip().lower()
    if sp in (
        "cnb_aws_earth_search",
        "github_aws_earth_search",
        "github_planetary_computer",
        "aws",
        "pc",
        "planetary_computer",
    ):
        return 3
    # 历史数据或未标注来源的独立主计算结果按主结果对待，避免被低等级回退覆盖
    return 2


def disaster_rank(doc: Dict[str, Any]) -> int:
    cls = str(doc.get("provider_class") or "").strip().lower()
    if cls == "peer_fallback":
        return 0
    if cls.startswith("cnb_openmeteo"):
        return 1
    if cls in ("cnb_cds_gesdisc", "cnb_cds_era5", "gee", "gee_imerg", "cds_era5_land", "cds_era5") or cls.startswith("github_"):
        return 3
    return 2


def _check_origin(origin: str, reject_origin: Iterable[str]) -> None:
    rejected = {str(x).lower() for x in (reject_origin or ())}
    if origin != "unknown" and origin in rejected:
        raise GuardError(f"拒绝来源 {origin}（防回灌/防同源回传）")


def validate_pixel_growth_dir(
    path: str,
    expected_period: Optional[str] = None,
    reject_origin: Iterable[str] = (),
    strict_required: bool = True,
) -> Dict[str, Any]:
    """校验一个 pixel-growth 目录，返回 {period, period_key, generated_at, ts, origin, rank}。"""
    if not os.path.isdir(path):
        raise GuardError(f"缺少长势目录：{path}")
    meta_path = os.path.join(path, "meta.json")
    meta = load_json(meta_path)
    if not isinstance(meta, dict):
        raise GuardError(f"meta.json 格式错误：{meta_path}")
    period = str(meta.get("period") or "").strip()
    pkey = period_key(period)
    if expected_period is not None and period != expected_period:
        raise GuardError(f"期次不一致：目录 {period} != 期望 {expected_period}")
    if strict_required:
        if meta.get("strict_window") is not True:
            raise GuardError(f"非严格旬窗口结果：strict_window={meta.get('strict_window')!r}")
        if int(meta.get("window_pad_days") or 0) != 0:
            raise GuardError(f"窗口外扩不为 0：window_pad_days={meta.get('window_pad_days')!r}")
    else:
        # 历史期兼容旧版存档：不得显式为 False 或存在窗口外扩；新版写出的严格标记必须为 True
        if meta.get("strict_window") is False:
            raise GuardError("历史期显式标记为非严格窗口")
        if int(meta.get("window_pad_days") or 0) != 0:
            raise GuardError(f"历史期窗口外扩不为 0：window_pad_days={meta.get('window_pad_days')!r}")
    ts = parse_ts(meta.get("generated_at"))
    if ts is None:
        raise GuardError(f"generated_at 无法解析：{meta.get('generated_at')!r}")
    origin = _pixel_origin(meta)
    _check_origin(origin, reject_origin)

    national = str(meta.get("national_file") or "")
    if not national:
        raise GuardError("meta.json 缺少 national_file")
    _check_png(_rel_under(path, national), 500)

    provinces = meta.get("provinces")
    if not isinstance(provinces, dict) or not provinces:
        raise GuardError("meta.json 缺少省级 provinces 映射")
    declared = meta.get("province_count")
    if declared is not None and int(declared) != len(provinces):
        raise GuardError(f"province_count 不一致：meta={declared}, 实际={len(provinces)}")
    for code in provinces.keys():
        _check_png(os.path.join(path, f"{code}.png"), 50)

    admin_index = str(meta.get("admin_index") or "")
    if admin_index:
        ai_path = _rel_under(path, admin_index)
        _require_file(ai_path, 100)
        ai = load_json(ai_path)
        if not isinstance(ai, dict):
            raise GuardError(f"admin_index 格式错误：{admin_index}")

    crops = meta.get("crops")
    if not isinstance(crops, dict) or not crops:
        raise GuardError("meta.json 缺少分作物 crops 结果")
    checked = 0
    for crop_key, crop in crops.items():
        if not isinstance(crop, dict):
            raise GuardError(f"作物 {crop_key} 结构错误")
        cfile = str(crop.get("national_file") or "")
        if not cfile:
            raise GuardError(f"作物 {crop_key} 缺少 national_file")
        _check_png(_rel_under(path, cfile), 50)
        cprovs = crop.get("provinces")
        if not isinstance(cprovs, dict) or not cprovs:
            raise GuardError(f"作物 {crop_key} 缺少省级文件清单")
        for _code, pinfo in cprovs.items():
            if not isinstance(pinfo, dict):
                raise GuardError(f"作物 {crop_key} 省级条目结构错误")
            pf = str(pinfo.get("file") or "")
            if not pf:
                raise GuardError(f"作物 {crop_key} 省级条目缺少 file")
            pfp = _rel_under(path, pf)
            if os.path.isfile(pfp):
                _check_png(pfp, 16)
            elif not pinfo.get("no_data"):
                raise GuardError(f"缺少作物省级文件：{pf}")
            checked += 1
    total = meta.get("total_valid_px")
    if total is not None and int(total) < 0:
        raise GuardError("total_valid_px 为负")
    return {
        "period": period,
        "period_key": pkey,
        "generated_at": str(meta.get("generated_at") or ""),
        "ts": ts,
        "origin": origin,
        "rank": pixel_rank(meta),
        "province_count": len(provinces),
        "crop_count": len(crops),
        "checked_crop_province_files": checked,
    }


def pixel_info(
    path: str, expected_period: Optional[str] = None, strict_required: bool = True
) -> Optional[Dict[str, Any]]:
    try:
        return validate_pixel_growth_dir(
            path, expected_period=expected_period, strict_required=strict_required
        )
    except Exception:  # noqa: BLE001
        return None


def decide_take_pixel(
    local_info: Optional[Dict[str, Any]], cand_info: Dict[str, Any]
) -> Tuple[bool, str]:
    """最新版优先：期次/时间严格更新即接收；同一时间戳用来源等级做平手裁决。"""
    if local_info is None:
        return True, "本地缺失或校验失败"
    lk, ck = local_info["period_key"], cand_info["period_key"]
    if ck < lk:
        return False, f"候选期次更旧 {cand_info['period']} < 本地 {local_info['period']}"
    if ck > lk:
        return True, f"候选期次更新 {cand_info['period']} > {local_info['period']}"
    if cand_info["ts"] < local_info["ts"]:
        return False, "同期次候选时间更旧"
    if cand_info["ts"] > local_info["ts"]:
        return True, "同期次候选时间更新"
    if cand_info["rank"] > local_info["rank"]:
        return True, f"时间相同但候选来源等级更高 {cand_info['rank']} > {local_info['rank']}"
    return False, "期次/时间/来源等级均不占优（一致，无需同步）"


def validate_disaster_dir(
    path: str,
    reject_origin: Iterable[str] = (),
) -> Dict[str, Any]:
    """校验 disaster 目录（主灾害数据 + 像元代理层），返回 {generated_at, ts, origin, rank}。"""
    if not os.path.isdir(path):
        raise GuardError(f"缺少灾害目录：{path}")
    alerts_path = os.path.join(path, "alerts.json")
    alerts = load_json(alerts_path)
    if not isinstance(alerts, dict):
        raise GuardError("alerts.json 格式错误")
    ts = parse_ts(alerts.get("generated_at") or alerts.get("built_at"))
    if ts is None:
        raise GuardError(f"alerts.generated_at 无法解析：{alerts.get('generated_at')!r}")
    origin = _disaster_origin(alerts)
    _check_origin(origin, reject_origin)

    # 主灾害数据必需文件
    for name in ("baseline.json", "soil_moisture.json", "water_area.json"):
        p = os.path.join(path, name)
        if os.path.exists(p):
            load_json(p)
        elif name != "baseline.json":
            raise GuardError(f"缺少灾害必需文件：{name}")

    grid = alerts.get("grid") or {}
    if not isinstance(grid, dict):
        raise GuardError("alerts.grid 结构错误")
    seen_png = set()
    for rel in grid.values():
        if not isinstance(rel, str) or not rel:
            continue
        if not (rel.endswith(".png") or "grid/" in rel):
            continue
        rel = rel.replace("data/disaster/", "").lstrip("/")
        if rel in seen_png:
            continue
        seen_png.add(rel)
        _check_png(_rel_under(path, rel), 500)
    for rel in ("grid/drought.png", "grid/heat.png", "grid/flood.png", "grid/freeze.png"):
        if not os.path.isfile(os.path.join(path, rel)):
            raise GuardError(f"缺少灾害格点图：{rel}")

    county_files = alerts.get("county_grid_files") or {}
    if not isinstance(county_files, dict) or not county_files:
        raise GuardError("alerts.county_grid_files 缺失")
    for _k, rel in county_files.items():
        rel = str(rel or "").replace("data/disaster/", "").lstrip("/")
        p = _rel_under(path, rel)
        doc = load_json(p)
        if not isinstance(doc, (dict, list)):
            raise GuardError(f"县级格点文件格式错误：{rel}")

    pixel = alerts.get("pixel")
    n_pixel = 0
    if isinstance(pixel, dict) and isinstance(pixel.get("types"), dict) and pixel["types"]:
        for tkey, obj in pixel["types"].items():
            if not isinstance(obj, dict):
                raise GuardError(f"灾害像元类型 {tkey} 结构错误")
            nat = obj.get("national") or {}
            rel = str(nat.get("file") or "").replace("data/disaster/", "").lstrip("/")
            if not rel:
                raise GuardError(f"灾害像元 {tkey} 缺少 national.file")
            sz = _check_png(_rel_under(path, rel), 50)
            if nat.get("bytes") is not None and int(nat["bytes"]) != sz:
                raise GuardError(f"灾害像元 {rel} 字节数不一致：{sz} != {nat['bytes']}")
            for _code, meta in (obj.get("provinces") or {}).items():
                rel = str((meta or {}).get("file") or "").replace("data/disaster/", "").lstrip("/")
                if not rel:
                    continue
                sz = _check_png(_rel_under(path, rel), 16)
                if meta.get("bytes") is not None and int(meta["bytes"]) != sz:
                    raise GuardError(f"灾害像元 {rel} 字节数不一致：{sz} != {meta['bytes']}")
                n_pixel += 1
    return {
        "generated_at": str(alerts.get("generated_at") or alerts.get("built_at") or ""),
        "ts": ts,
        "origin": origin,
        "rank": disaster_rank(alerts),
        "pixel_files": n_pixel,
    }


def disaster_info(path: str) -> Optional[Dict[str, Any]]:
    try:
        return validate_disaster_dir(path)
    except Exception:  # noqa: BLE001
        return None


def decide_take_disaster(
    local_info: Optional[Dict[str, Any]], cand_info: Dict[str, Any]
) -> Tuple[bool, str]:
    """最新版优先：时间戳严格更新即接收；同一时间戳用来源等级做平手裁决。"""
    if local_info is None:
        return True, "本地缺失或校验失败"
    if cand_info["ts"] < local_info["ts"]:
        return False, "候选时间更旧"
    if cand_info["ts"] > local_info["ts"]:
        return True, "候选时间更新"
    if cand_info["rank"] > local_info["rank"]:
        return True, f"时间相同但候选来源等级更高 {cand_info['rank']} > {local_info['rank']}"
    return False, "时间/来源等级均不占优（一致，无需同步）"


def replace_dir(src: str, dst: str) -> None:
    """同文件系统原子替换目录；失败时恢复旧目录。"""
    src = os.path.abspath(src)
    dst = os.path.abspath(dst)
    if not os.path.isdir(src):
        raise GuardError(f"替换源目录不存在：{src}")
    parent = os.path.dirname(dst)
    os.makedirs(parent, exist_ok=True)
    token = uuid.uuid4().hex[:8]
    tmp = f"{dst}.tmp-{token}"
    bak = f"{dst}.bak-{token}"
    if os.path.exists(tmp):
        shutil.rmtree(tmp)
    shutil.copytree(src, tmp)
    existed = os.path.exists(dst)
    try:
        if existed:
            os.replace(dst, bak)
        os.replace(tmp, dst)
    except Exception:
        if existed and os.path.exists(bak) and not os.path.exists(dst):
            os.replace(bak, dst)
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    if existed and os.path.exists(bak):
        shutil.rmtree(bak, ignore_errors=True)


def copy_file_atomic(src: str, dst: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    tmp = f"{dst}.tmp-{uuid.uuid4().hex[:8]}"
    shutil.copy2(src, tmp)
    os.replace(tmp, dst)


def write_json_atomic(path: str, doc: Any) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.tmp-{uuid.uuid4().hex[:8]}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def merge_pixel_history(
    src_history_root: str,
    src_manifest_path: Optional[str],
    dst_history_root: str,
    dst_manifest_path: str,
    reject_origin: Iterable[str] = (),
    keep_periods: int = 18,
) -> Dict[str, Any]:
    """按期合并历史目录与清单：只补新/更新期，不回退旧期；默认保留最近 18 期，keep_periods<=0 也按 18 期处理。"""
    if not os.path.isdir(src_history_root):
        return {"changed": False, "reason": "源历史目录不存在", "taken": [], "kept": []}
    dst_manifest = load_json(dst_manifest_path) if os.path.isfile(dst_manifest_path) else {}
    if not isinstance(dst_manifest, dict):
        dst_manifest = {}
    src_manifest = load_json(src_manifest_path) if src_manifest_path and os.path.isfile(src_manifest_path) else {}
    if not isinstance(src_manifest, dict):
        src_manifest = {}
    dst_periods = dict(dst_manifest.get("periods") or {})
    src_periods = src_manifest.get("periods") or {}
    os.makedirs(dst_history_root, exist_ok=True)
    taken, kept, errors = [], [], []
    changed = False

    src_dirs = []
    for name in os.listdir(src_history_root):
        d = os.path.join(src_history_root, name)
        if os.path.isdir(d):
            try:
                period_key(name)
                src_dirs.append(name)
            except GuardError:
                continue
    for period in sorted(src_dirs, key=period_sort_key):
        src_dir = os.path.join(src_history_root, period)
        dst_dir = os.path.join(dst_history_root, period)
        try:
            cand = validate_pixel_growth_dir(
                src_dir, expected_period=period, reject_origin=reject_origin, strict_required=False
            )
        except GuardError as exc:
            errors.append(f"{period}: 源目录校验失败 {exc}")
            continue
        local = pixel_info(dst_dir, expected_period=period, strict_required=False)
        # 本地目录缺失但清单已有条目时，以清单 generated_at 做保守比较
        local_entry = dst_periods.get(period) if isinstance(dst_periods.get(period), dict) else None
        if local is None and local_entry:
            lts = parse_ts(local_entry.get("generated_at"))
            if lts is not None:
                local = {
                    "period": period,
                    "period_key": period_key(period),
                    "ts": lts,
                    "rank": 2,
                }
        take, reason = decide_take_pixel(local, cand)
        if not take:
            kept.append(f"{period}({reason})")
            continue
        replace_dir(src_dir, dst_dir)
        entry = src_periods.get(period)
        if not isinstance(entry, dict):
            entry = {"period": period, "generated_at": cand["generated_at"]}
        else:
            entry = dict(entry)
            entry.setdefault("period", period)
            entry.setdefault("generated_at", cand["generated_at"])
        dst_periods[period] = entry
        taken.append(period)
        changed = True

    # 保留本地已有期与已取期；只保留最近 keep_periods 期，超过时删除最旧目录和清单条目
    valid_periods = []
    for p in dst_periods.keys():
        try:
            period_key(p)
            valid_periods.append(p)
        except GuardError:
            continue
    ordered_valid = sorted(valid_periods, key=period_sort_key)
    removed = []
    keep = max(1, int(keep_periods or 18))
    if keep > 0 and len(ordered_valid) > keep:
        for p in ordered_valid[:-keep]:
            dst_periods.pop(p, None)
            old_dir = os.path.join(dst_history_root, p)
            if os.path.isdir(old_dir):
                shutil.rmtree(old_dir, ignore_errors=True)
            removed.append(p)
            changed = True
        valid_periods = ordered_valid[-keep:]
    latest = max(valid_periods, key=period_sort_key) if valid_periods else None
    if changed:
        for k in ("schema", "latest_base", "history_base", "worker_endpoint", "crops", "latest_fallback", "history_fallback_base", "raw_base"):
            if k not in dst_manifest and k in src_manifest:
                dst_manifest[k] = src_manifest[k]
        dst_manifest["periods"] = dst_periods
        dst_manifest["latest"] = latest
        dst_manifest["retention_periods"] = keep
        dst_manifest["updated_at"] = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        write_json_atomic(dst_manifest_path, dst_manifest)
    elif dst_manifest.get("latest") != latest and latest:
        dst_manifest["periods"] = dst_periods
        dst_manifest["latest"] = latest
        write_json_atomic(dst_manifest_path, dst_manifest)
        changed = True
    return {"changed": changed, "taken": taken, "kept": kept, "errors": errors, "latest": latest, "removed": removed}


def _validate_disaster_history_snapshot(snapshot_dir: str) -> Dict[str, Any]:
    alerts_path = os.path.join(snapshot_dir, "alerts.json")
    doc = load_json(alerts_path)
    if not isinstance(doc, dict):
        raise GuardError("历史灾害快照缺少 alerts.json")
    types = doc.get("types")
    if not isinstance(types, dict) or not types:
        raise GuardError("历史灾害快照 alerts.json 缺少 types")
    return doc


def replace_disaster_preserving_history(
    src_dir: str,
    dst_dir: str,
    keep_county: int = 18,
    keep_pixel: int = 3,
) -> Dict[str, Any]:
    """用源端最新灾害目录替换目标端，同时合并两端已有的县级旬度历史与像元层历史。"""
    backup = tempfile.mkdtemp(dir=os.path.dirname(os.path.abspath(dst_dir)) or ".", prefix=".disaster_hist_bak-")
    try:
        for sub in ("history", "pixel-history"):
            s = os.path.join(dst_dir, sub)
            if os.path.isdir(s):
                shutil.copytree(s, os.path.join(backup, sub))
        for fn in ("history.json", "pixel-history.json"):
            s = os.path.join(dst_dir, fn)
            if os.path.isfile(s):
                shutil.copy2(s, os.path.join(backup, fn))
        replace_dir(src_dir, dst_dir)
        out = {"county": {"changed": False}, "pixel": {"changed": False}}
        if os.path.isdir(os.path.join(backup, "history")) and os.path.isfile(os.path.join(backup, "history.json")):
            out["county"] = merge_disaster_history(
                os.path.join(backup, "history"), os.path.join(backup, "history.json"),
                os.path.join(dst_dir, "history"), os.path.join(dst_dir, "history.json"),
                keep_periods=keep_county,
            )
        if os.path.isdir(os.path.join(backup, "pixel-history")) and os.path.isfile(os.path.join(backup, "pixel-history.json")):
            pdoc = load_json(os.path.join(backup, "pixel-history.json")) or {}
            if isinstance(pdoc, dict):
                pdoc = dict(pdoc)
                pdoc["entries"] = [e for e in (pdoc.get("entries") or []) if isinstance(e, dict) and not e.get("is_current")]
                tmp_manifest = os.path.join(backup, "pixel-history.nocurrent.json")
                write_json_atomic(tmp_manifest, pdoc)
                out["pixel"] = sync_disaster_pixel_history(
                    os.path.join(backup, "pixel-history"), tmp_manifest,
                    os.path.join(dst_dir, "pixel-history"), os.path.join(dst_dir, "pixel-history.json"),
                    keep_total=keep_pixel,
                )
        return out
    finally:
        shutil.rmtree(backup, ignore_errors=True)


def merge_disaster_history(
    src_root: str,
    src_manifest_path: Optional[str],
    dst_root: str,
    dst_manifest_path: str,
    keep_periods: int = 18,
) -> Dict[str, Any]:
    """合并灾害县级主灾情旬度历史；只保留最近 keep_periods 期并删除最旧目录。"""
    if not os.path.isdir(src_root):
        return {"changed": False, "taken": [], "removed": [], "reason": "源灾害历史目录不存在"}
    dst_manifest = load_json(dst_manifest_path) if os.path.isfile(dst_manifest_path) else {}
    if not isinstance(dst_manifest, dict):
        dst_manifest = {}
    src_manifest = load_json(src_manifest_path) if src_manifest_path and os.path.isfile(src_manifest_path) else {}
    if not isinstance(src_manifest, dict):
        src_manifest = {}
    os.makedirs(dst_root, exist_ok=True)
    dst_periods = dict(dst_manifest.get("periods") or {})
    src_periods = dict(src_manifest.get("periods") or {})
    taken, removed, errors = [], [], []
    changed = False
    src_names = sorted(
        [n for n in os.listdir(src_root) if n in src_periods and os.path.isdir(os.path.join(src_root, n))],
        key=lambda p: period_sort_key(p) if PERIOD_RE.match(p) else (0, 0, 0),
    )
    for period in src_names:
        src_dir = os.path.join(src_root, period)
        dst_dir = os.path.join(dst_root, period)
        try:
            src_doc = _validate_disaster_history_snapshot(src_dir)
        except GuardError as exc:
            errors.append(f"{period}: {exc}")
            continue
        dst_doc = None
        if os.path.isdir(dst_dir):
            try:
                dst_doc = _validate_disaster_history_snapshot(dst_dir)
            except GuardError:
                dst_doc = None
        src_ts = parse_ts(src_doc.get("generated_at") or src_doc.get("built_at"))
        dst_ts = parse_ts((dst_doc or {}).get("generated_at") or (dst_doc or {}).get("built_at"))
        if dst_doc is not None and src_ts is not None and (dst_ts is None or src_ts <= dst_ts):
            continue
        replace_dir(src_dir, dst_dir)
        entry = src_periods.get(period)
        if not isinstance(entry, dict):
            entry = {"period": period, "base": f"data/disaster/history/{period}/"}
        else:
            entry = dict(entry)
        dst_periods[period] = entry
        taken.append(period)
        changed = True
    ordered = sorted([p for p in dst_periods.keys() if PERIOD_RE.match(p)], key=period_sort_key)
    keep = max(1, int(keep_periods or 0))
    if len(ordered) > keep:
        for old in ordered[:-keep]:
            dst_periods.pop(old, None)
            old_dir = os.path.join(dst_root, old)
            if os.path.isdir(old_dir):
                shutil.rmtree(old_dir, ignore_errors=True)
            removed.append(old)
            changed = True
        ordered = ordered[-keep:]
    # 清理目录中未被清单引用的残留期（防止替换目录后遗留旧快照）
    keep_set = set(ordered)
    try:
        for name in os.listdir(dst_root):
            if name in keep_set:
                continue
            d = os.path.join(dst_root, name)
            if os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
                if name not in removed:
                    removed.append(name)
                changed = True
    except OSError:
        pass
    if changed:
        cand = dict(dst_manifest) if dst_manifest else {}
        for k in ("schema", "kind", "retention_periods"):
            if k in src_manifest and k not in cand:
                cand[k] = src_manifest[k]
        cand["schema"] = cand.get("schema", 1)
        cand["kind"] = cand.get("kind", "disaster_county_xun")
        cand["retention_periods"] = keep
        cand["periods"] = dst_periods
        cand["latest"] = ordered[-1] if ordered else None
        cand["updated_at"] = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
        write_json_atomic(dst_manifest_path, cand)
    return {"changed": changed, "taken": taken, "removed": removed, "errors": errors}


def sync_disaster_pixel_history(
    src_root: str,
    src_manifest_path: str,
    dst_root: str,
    dst_manifest_path: str,
    keep_total: int = 3,
) -> Dict[str, Any]:
    """双向合并完整 MODIS 像元层历史（对端独有快照保留），只保留最近 keep_total 期（含当前）。"""
    src_doc = load_json(src_manifest_path) if os.path.isfile(src_manifest_path) else None
    dst_doc = load_json(dst_manifest_path) if os.path.isfile(dst_manifest_path) else None
    src_entries = [e for e in (src_doc.get("entries") or []) if isinstance(e, dict)] if isinstance(src_doc, dict) else []
    dst_entries = [e for e in (dst_doc.get("entries") or []) if isinstance(e, dict)] if isinstance(dst_doc, dict) else []
    if not src_entries and not dst_entries:
        return {"changed": False, "reason": "两端像元历史清单均不存在"}
    os.makedirs(dst_root, exist_ok=True)
    keep_total = max(1, int(keep_total or 0))

    # 归档快照按 key 取并集；同 key 以 generated_at 较新者为准
    merged: Dict[str, Dict[str, Any]] = {}
    for e in dst_entries + src_entries:
        key = str(e.get("key") or "")
        if e.get("is_current") or not key:
            continue
        prev = merged.get(key)
        if prev is None or str(e.get("generated_at") or "") >= str(prev.get("generated_at") or ""):
            merged[key] = e
    all_archived = sorted(
        merged.values(),
        key=lambda e: (str(e.get("generated_at") or ""), str(e.get("key"))),
        reverse=True,
    )
    keep_archived = all_archived[:max(0, keep_total - 1)]
    keep_keys = {str(e["key"]) for e in keep_archived}
    old_sig = None
    if isinstance(dst_doc, dict):
        old_sig = json.dumps({
            "retention_periods": dst_doc.get("retention_periods"),
            "entries": dst_doc.get("entries"),
        }, ensure_ascii=False, sort_keys=True)
    copied, removed = [], []

    def _entry_ts(path: str) -> str:
        try:
            m = load_json(os.path.join(path, "meta.json")) or {}
            return str(m.get("generated_at") or "")
        except Exception:
            return ""

    for e in keep_archived:
        key = str(e["key"])
        srcdir = os.path.join(src_root, key)
        dstdir = os.path.join(dst_root, key)
        if not os.path.isdir(srcdir):
            continue
        src_ts = _entry_ts(srcdir)
        dst_ts = _entry_ts(dstdir) if os.path.isdir(dstdir) else ""
        if not os.path.isdir(dstdir) or (src_ts and src_ts != dst_ts):
            # 目的端同 key 更新则保留目的端
            if dst_ts and src_ts and dst_ts > src_ts:
                continue
            replace_dir(srcdir, dstdir)
            copied.append(key)
    for name in os.listdir(dst_root):
        d = os.path.join(dst_root, name)
        if os.path.isdir(d) and name not in keep_keys:
            shutil.rmtree(d, ignore_errors=True)
            removed.append(name)
    current_entries = [e for e in src_entries if e.get("is_current")] or [e for e in dst_entries if e.get("is_current")]
    out_entries = (current_entries[:1] + keep_archived) if current_entries else keep_archived
    new_sig = json.dumps({
        "retention_periods": keep_total,
        "entries": out_entries,
    }, ensure_ascii=False, sort_keys=True)
    if copied or removed or old_sig != new_sig:
        doc = {
            "schema": 1,
            "kind": "disaster_pixel",
            "retention_periods": keep_total,
            "updated_at": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds"),
            "entries": out_entries,
        }
        write_json_atomic(dst_manifest_path, doc)
    return {"changed": bool(copied or removed or old_sig != new_sig), "copied": copied, "removed": removed}