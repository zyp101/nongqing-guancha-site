#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公开仓源码泄露与明文密钥扫描。

公开仓只允许存放静态站点产物、部署守卫和公开工作流；
任何计算/后台源码或疑似令牌/私钥进入公开仓历史都应拦截。
"""
from __future__ import annotations

import os
import re
import subprocess
import sys

ALLOWED_PYTHON = {
    "publish_guard.py",
    "site_data_guard.py",
    "sync_from_cnb.py",
    "sync_snapshot.py",
    "source_leak_guard.py",
}
FORBIDDEN_PATH_PARTS = (
    ".cnb_src_overlay",
    "data_src",
    "admin/src",
    "patrol/",
    "worker/index.js",
    "worker/wrangler.toml",
    "refresh_pixel_growth.py",
    "build_disaster.py",
    "refresh_climate_daily.py",
    "refresh_disaster_openmeteo.py",
    "security_guard.py",
)
SECRET_PATTERNS = [
    re.compile(r"github_pat_[A-Za-z0-9_]{20,}"),
    re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(r"-----BEGIN (?:RSA |OPENSSH |EC |)PRIVATE KEY-----"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
]
SKIP_PARTS = {".git", "node_modules", "__pycache__"}


def tracked_files() -> list[str]:
    try:
        out = subprocess.check_output(["git", "ls-files"], text=True)
        return [x.strip() for x in out.splitlines() if x.strip()]
    except Exception:
        result = []
        for root, dirs, files in os.walk("."):
            dirs[:] = [d for d in dirs if d not in SKIP_PARTS]
            for fn in files:
                result.append(os.path.relpath(os.path.join(root, fn), ".").replace("\\", "/"))
        return result


def main() -> int:
    issues: list[str] = []
    files = tracked_files()
    for path in files:
        norm = path.replace("\\", "/")
        base = os.path.basename(norm)
        if any(part in norm for part in FORBIDDEN_PATH_PARTS):
            issues.append(f"公开仓出现私有源码路径：{norm}")
        if base.endswith((".py", ".sh", ".rb", ".go", ".java", ".ts")) and base not in ALLOWED_PYTHON and norm != ".github/scripts/commit_public_main.sh":
            issues.append(f"公开仓出现未允许的脚本源码：{norm}")
        # 公开仓只允许 public/ 下的前端静态 JS；根目录/Worker/巡检源码一律视为后台源码。
        if base.endswith(".js") and not norm.startswith("public/"):
            issues.append(f"公开仓出现允许范围外（非 public/）的 JS 源码：{norm}")
        if not os.path.isfile(norm):
            continue
        try:
            if os.path.getsize(norm) > 2_000_000:
                continue
            text = open(norm, "r", encoding="utf-8", errors="ignore").read()
        except Exception:
            continue
        for pat in SECRET_PATTERNS:
            if pat.search(text):
                issues.append(f"公开仓文件疑似包含明文密钥：{norm}")
                break

    if issues:
        print("公开仓源码/密钥扫描未通过：")
        for x in issues:
            print(" -", x)
        return 1
    print(f"公开仓源码/密钥扫描通过：检查 {len(files)} 个文件")
    return 0


if __name__ == "__main__":
    sys.exit(main())