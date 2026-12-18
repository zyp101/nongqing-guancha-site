# 分作物 × 像元级长势同比栅格图（`pixel_growth/`）

本目录由 `.github/workflows/refresh-pixel-growth.yml` 生成并提交，保存**最新一旬**的结果；历史旬归档到 Cloudflare R2（`history/<period>/`），期次清单见仓库根目录 `pixel_growth_history.json`。

## 口径

- **数据源**：Microsoft Planetary Computer `sentinel-2-l2a`（B08/B04，SCL 只保留 4/5/7），按 baseline≥04 官方反射率换算（`DN*0.0001 - 0.1`）。
- **时间窗**：日历同期单窗口——**今年当前日期所属旬的上一旬（10 天）对比上年同期同旬**（默认）；也可指定历史旬 `YYYY-MM-1/2/3` 追溯。窗口内多景取 NDVI **最大值合成**（MVC）。
- **空间网格**：EPSG:4326，约 250 m（`0.0022457882°`），按省输出；全国概览 `national.png` 为 0.02°（约 2 km）。
- **全耕地掩膜**：ESA WorldCover 2021 class 40（耕地）∩ 省界。
- **分作物掩膜**：县级 250 m 作物稳定种植区先验（`crop_masks_250m/`，来自 CN_Wheat10 2018–2024 / EARice10 2023 / 清华 CCOM 2018–2021），把县域覆盖最大值对齐到 250 m 网格；占比 ≥1%（`crop_pixel_threshold`）视为该作物分布像元。8 类作物：冬小麦、春小麦、水稻、玉米、大豆、油菜、甘蔗、棉花；同一像元可属于多种作物。
- **值**：\(P = \mathrm{NDVI}_{今年所选旬最大值} / \mathrm{NDVI}_{上年同旬最大值} - 1\)，稳定种植区内做均值±2σ去极值；PNG 为 8-bit 灰度 + tRNS 透明（0..254 → -1.00..+1.00，255=无效）。
- **展示分级**：三级：\(P>+0.1\) 好、\(P<-0.1\) 差、其余持平。

## 目录结构

- `national.png`、`national_bbox`：全耕地全国 2 km 概览；
- `<prov>.png`：全耕地省级 250 m 栅格；
- `crops/<crop>/<prov>.png`：分作物省级 250 m 栅格；
- `crops/<crop>/national.png`：分作物全国 2 km 概览；
- `meta.json`：含 `period`、`period_label`、`window_cur`、`window_prev`、`provinces`、`crops` 等元数据；
- `admin_index.json`、`admin/<prov>.json`：省/市/县分作物统计（县=像元均值；市/省=县级算术平均不加权）。

## 更新与追溯

- 定时：每月 4/14/24 日 08:40 北京时间（00:40 UTC）自动计算上一旬并发布最新期。
- 手动：Actions → `像元级长势同比栅格图（Planetary Computer S2 250 m）`；`period` 留空为上一旬，或填 `YYYY-MM-1/2/3` 补算历史旬；`prov` 留空、`publish=true` 为全国发布。
- 历史期需要配置 R2 secrets（`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`R2_PUBLIC_BASE`）；未配置时只允许发布最新期。
- merge 阶段：合并全耕地栅格 → 重建全国概览 → `build_crop_pixel_growth.py` → `build_crop_admin_stats.py` → `archive_pixel_growth.py` 归档并更新期次清单；历史期只更新清单并触发部署，不覆盖 `pixel_growth/`。
- 前端默认展示当前日期上一旬；左侧“时段”可按年/月＋上中下旬追溯；缺失旬在配置 `PIXEL_BACKFILL_ENDPOINT` 后可由 Cloudflare Worker 触发补算。