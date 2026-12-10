#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Mirror the public 农情观察 site into public/ and add the pixel pilot panel.
Runs on GitHub Actions. The source site is public; this avoids copying ~45 MB
of site data through the model or depending on Trae for deployment.
"""
from __future__ import annotations
import os
import shutil
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
BASE = "https://37mei2jm0rt1q37djii.traesite.cn/"
PUBLIC = "public"
CODES = [
    "11", "12", "13", "14", "15", "21", "22", "23",
    "31", "32", "33", "34", "35", "36", "37",
    "41", "42", "43", "44", "45", "46",
    "50", "51", "52", "53", "54", "61", "62", "63", "64", "65",
    "71", "81", "82",
]
TOP_FILES = [
    "index.html",
    "styles.css",
    "data.js",
    "map.js",
    "report.js",
    "sw.js",
    "centroids.json",
    "vendor/echarts.min.js",
    "data/centroids.json",
    "data/phenology.json",
    "data/version.json",
    "geo/china_province.geojson",
    "geo/china_south_sea.geojson",
    "data/maoqing/province.json",
    "data/climate/national.json",
]
CRITICAL = {
    "index.html", "styles.css", "data.js", "map.js", "report.js",
    "vendor/echarts.min.js", "geo/china_province.geojson",
    "data/centroids.json", "data/maoqing/province.json",
}
def all_paths() -> list[str]:
    paths = list(TOP_FILES)
    for code in CODES:
        paths.extend([
            f"geo/city/{code}.geojson",
            f"geo/county/{code}.geojson",
            f"data/maoqing/{code}.json",
            f"data/climate/{code}.json",
        ])
    return paths
def fetch_one(path: str) -> tuple[str, str | None]:
    url = BASE + path
    last = None
    for attempt in range(3):
        try:
            req = Request(url, headers={"User-Agent": "nongqing-guancha-site sync/1.0"})
            with urlopen(req, timeout=90) as resp:
                data = resp.read()
            dest = os.path.join(PUBLIC, path)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(data)
            return path, None
        except HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code in (401, 403, 404):
                break
        except (URLError, TimeoutError, OSError) as e:
            last = str(e)
        time.sleep(1.5 * (attempt + 1))
    return path, last or "unknown error"
def add_pixel_panel() -> None:
    data_js = os.path.join(PUBLIC, "data.js")
    with open(data_js, "r", encoding="utf-8") as f:
        text = f.read()
    if "pixel-pilot.js" not in text:
        loader = (
            "\n/* 像元分级试点：按需加载独立面板，不改变现有地图与数据链路 */\n"
            "(function(){var s=document.createElement('script');"
            "s.src='pixel-pilot.js?v=20261209a';s.defer=true;"
            "document.head.appendChild(s);})();\n"
        )
        with open(data_js, "a", encoding="utf-8") as f:
            f.write(loader)
    os.makedirs(os.path.join(PUBLIC, "data", "pixel"), exist_ok=True)
    shutil.copyfile("overrides/pixel-pilot.js", os.path.join(PUBLIC, "pixel-pilot.js"))
    shutil.copyfile("overrides/zhoukou.json", os.path.join(PUBLIC, "data", "pixel", "zhoukou.json"))
    open(os.path.join(PUBLIC, ".nojekyll"), "a").close()
def add_phenology_panel() -> None:
    data_js = os.path.join(PUBLIC, "data.js")
    with open(data_js, "r", encoding="utf-8") as f:
        text = f.read()
    if "phenology-kpi.js" not in text:
        loader = (
            "\n/* 物候期 KPI：按需加载，不改变现有地图与数据链路 */\n"
            "(function(){var l=document.createElement('link');l.rel='stylesheet';"
            "l.href='phenology-kpi.css?v=20261210f';document.head.appendChild(l);"
            "var s=document.createElement('script');s.src='phenology-kpi.js?v=20261210f';"
            "s.defer=true;document.head.appendChild(s);})();\n"
        )
        with open(data_js, "a", encoding="utf-8") as f:
            f.write(loader)
    shutil.copyfile("overrides/phenology-kpi.js", os.path.join(PUBLIC, "phenology-kpi.js"))
    shutil.copyfile("overrides/phenology-kpi.css", os.path.join(PUBLIC, "phenology-kpi.css"))
    shutil.copyfile("overrides/sw.js", os.path.join(PUBLIC, "sw.js"))
def main() -> None:
    os.makedirs(PUBLIC, exist_ok=True)
    paths = all_paths()
    print(f"mirroring {len(paths)} files from {BASE}")
    errors: list[tuple[str, str]] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {pool.submit(fetch_one, p): p for p in paths}
        done = 0
        for fut in as_completed(futures):
            path, err = fut.result()
            done += 1
            if err:
                errors.append((path, err))
                print(f"  [{done}/{len(paths)}] FAIL {path}: {err}")
            else:
                print(f"  [{done}/{len(paths)}] ok   {path}")
    if not os.path.exists(os.path.join(PUBLIC, "index.html")):
        sys.exit("index.html 未下载成功，终止发布")
    add_pixel_panel()
    add_phenology_panel()
    missing_critical = [p for p, _ in errors if p in CRITICAL]
    if missing_critical:
        print("关键文件缺失：" + ", ".join(missing_critical))
        sys.exit(1)
    if errors:
        print(f"警告：{len(errors)} 个非关键文件未下载，站点仍可发布：")
        for p, e in errors:
            print(f"  - {p}: {e}")
    print("done")
if __name__ == "__main__":
    main()





