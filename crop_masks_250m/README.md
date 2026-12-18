# 250 m 县级作物占比先验（10 m 源派生）

本目录用于替代原先 5 km 的 GEOGLAM-BACS 掩膜，作为“分作物长势同比”的作物空间分布先验。
按省、按县存储，每省任务只读取本省目录 `crop_masks_250m/<prov>/<gb>.npz`。

## 数据源

| 作物键 | 作物 | 数据源 | 年份 | 许可/链接 |
|---|---|---|---|---|
| `winter_wheat` | 冬小麦 | CN_Wheat10 `WW_H`（收获面积） | 2018–2024 | Figshare 28852220，https://doi.org/10.6084/m9.figshare.28852220 |
| `spring_wheat` | 春小麦 | CN_Wheat10 `SW_H`（收获面积） | 2018–2024 | 同上 |
| `middle_rice` | 中稻和一季晚稻 | 2017–2025 年中国 10 m/20 m 水稻种植分布数据集（编码 1=单季稻） | 2025 | 国家生态科学数据中心，DOI 10.12199/nesdc.ecodb.rs.2025.012（CC BY-NC 4.0） |
| `late_rice` | 双季晚稻 | 同上（编码 2=双季稻；同一田块早稻后种晚稻，作晚稻先验） | 2025 | 同上 |
| `maize` | 玉米 | 清华大学中国 10 m 作物种植模式（编码 1/11/21） | 2018–2021 | Figshare 30582161，https://doi.org/10.6084/m9.figshare.30582161 |
| `soybean` | 大豆 | 清华大学（编码 4/15/24） | 2018–2021 | 同上 |
| `rapeseed` | 油菜 | 清华大学（编码 5/14/25） | 2018–2021 | 同上 |
| `sugarcane` | 甘蔗 | 清华大学 CCOM（编码 6） + NESDC 2016–2020 中国甘蔗 30 m + 广西甘蔗 2018–2020 10 m（多源一致性筛选） | 2016–2021 | Figshare 30582161；DOI 10.12199/nesdc.ecodb.rs.2022.036；DOI 10.57760/sciencedb.07284 |
| `cotton` | 棉花（新疆） | XJ_COTTON10（2018–2021，10 m，新疆全疆；2019–2021 用 BOA，2018 用 TOA） | 2018–2021 | Zenodo 7856467，https://doi.org/10.5281/zenodo.7856467 |
| `cotton` | 棉花（其他省） | 清华大学（编码 7） | 2018–2021 | Figshare 30582161 |

> 清华分类编码中 21/24/25 为 “Other Multi-Cropped (including X)”，包含对应作物，计入该作物掩膜。

### 长周期辅助校验（不进入主先验）

- **CCD 30 m 中国主要作物 2001–2024**（ScienceDB，DOI 10.57760/sciencedb.32361）：可覆盖冬小麦、玉米、水稻、甘蔗，总体精度约 91%；缺少大豆、油菜、棉花且分辨率为 30 m，**仅作为多年稳定性校验或备用，不替代现有 10 m 主源**。其编码为 0 非农、1 单季稻、2 双季稻、3 冬小麦、4 冬小麦–单季稻、5 甘蔗、6 玉米、9 冬小麦–玉米。
  - 校验入口（只读，不修改掩膜）：将各年 `ccd_YYYY.tif` 放到 `work/ccd/<省>/` 后运行
    `python build_crop_masks_250m.py ccd-validate --in-dir work/ccd/45 --prov 45 --masks-dir crop_masks_250m --out work/ccd_validate_45.json`，输出各作物像元 IoU、精确率、召回率，供人工判断是否启用 CCD 备用方案。

## 处理口径

- 统一到 250 m 网格（EPSG:4326，像元 `0.0022457882°`，约 250 m；由 10 m 源像元 25×25 块平均得到）。
- 输出为 `uint8` 0–100（百分比），表示该 250 m 像元内的作物占比。
- **多年频次 / 一致性稳定区（统一口径）**：所有多年产品先按年计算 250 m 块内作物占比；单年占比 **≥1%**（625 个 10 m 像元中 ≥7 个，或 30 m 源约 69 个像元中 ≥1 个）记为“当年种植”；可用年份中 **≥50% 年份且有种植，且至少 3 年出现**；再叠加 **多年平均占比 ≥1%**，才保留为稳定种植区，输出多年平均占比（百分比）。
  - 例：清华 CCOM 2018–2021 共 4 年，需至少 3 年 ≥1%；XJ_COTTON10 2018–2021 共 4 年，需至少 3 年 ≥1%；中国甘蔗 2016–2020 共 5 年，需至少 3 年 ≥1%；广西甘蔗 2018–2020 共 3 年，需 3 年均 ≥1%；CN_Wheat10 2018–2024 共 7 年，需至少 4 年 ≥1%。
  - 不再用“多年平均占比 ≥50%”作为唯一门槛；低于 1% 的零散像元会被去掉，避免单年误判和跨年口径变化。
- **水稻**仍按单年 2025 年分类逐 250 m 像元平均占比 ≥50% 保留，单季稻归 `middle_rice`（中稻和一季晚稻），双季稻归 `late_rice`（双季晚稻）。
- **新疆棉花**以 XJ_COTTON10 为主源替换 CCOM 棉花，同时日志记录与 CCOM 的像元 IoU（校验用）；其他省份棉花仍为清华 CCOM。
- **甘蔗**：广西用 CCOM + 中国甘蔗 30 m + 广西甘蔗 10 m 三源，广东/海南/云南用 CCOM + 中国甘蔗 30 m 两源；各补充源先按统一多年规则稳定化，再要求 **至少 2 个源同时支持**（多源一致性筛选），输出支持源的平均占比，以降低单源误判。未接入补充源的省份保留 CCOM 原掩膜。
- 每个县一个 `.npz`，包含 `meta`（JSON 字符串：`gb/name/prov/crs/res/x0/y1/width/height/crops/stable_min/stable_rule/sources`）和 9 个 `uint8` 数组（键名见上表）。县界外像元置 0。
- 运行时 `refresh_crop_growth.py` 的 `MaskStore` 读取本省各县 npz，拼到 250 m 局地网格后按面积平均重采样到 500 m 网格，再对 Sentinel-2 NDVI 加权。
- 若某省没有本目录文件，自动回退到旧版 `crop_masks/` 的 GEOGLAM-BACS 5 km 掩膜或全耕地口径。

## 重新生成

水稻数据需在 NESDC 数据集页（https://www.nesdc.org.cn/sdo/detail?id=681089cb7e28174acd118300）填写用途后下载 `China-Rice-10m-20m-2025.zip`，本地执行：
```bash
python build_crop_masks_250m.py rice-zip --zip China-Rice-10m-20m-2025.zip --out-dir work/rice250 --tmp work/tmp
python build_crop_masks_250m.py patch-rice --rice-dir work/rice250 --masks-dir crop_masks_250m
```
`patch-rice` 只替换各县 npz 中旧 `rice` 为 `middle_rice` / `late_rice`，保留小麦与清华 CCOM 掩膜不变。

### 新疆棉花（XJ_COTTON10 增量更新）

数据可从 Zenodo 公开下载（约 25 MB/年）：
```bash
for spec in "2018 Cotton_2018_TOA_10m_filter.zip" "2019 Cotton_2019_BOA_10m_filter.zip" \
            "2020 Cotton_2020_BOA_10m_filter.zip" "2021 Cotton_2021_BOA_10m_filter.zip"; do
  set -- $spec; year=$1; zip=$2
  curl -L --fail -o "$zip" "https://zenodo.org/api/records/7856467/files/$zip/content"
  python build_crop_masks_250m.py xj-cotton-year --year "$year" --zip "$zip" --out-dir work/xjcotton --tmp work/tmp
done
python build_crop_masks_250m.py xj-cotton-merge --in-dir work/xjcotton --out work/xj_cotton_250m.tif
python build_crop_masks_250m.py patch-xj-cotton --mask work/xj_cotton_250m.tif --masks-dir crop_masks_250m
```
也可在 GitHub Actions 手动触发 `build-crop-masks.yml`，`action` 选 `xj-cotton`，只重建并提交新疆 65 省棉花数组。

### 甘蔗多源一致性（需先下载 NESDC / ScienceDB 原始数据）

1. 在 NESDC 数据集页（DOI 10.12199/nesdc.ecodb.rs.2022.036）登录并填写用途后下载 2016–2020 中国甘蔗 30 m；在 ScienceDB（DOI 10.57760/sciencedb.07284）下载 2018–2020 广西甘蔗 10 m。
2. 按年把原始 tif 放入工作目录后，逐省生成 250 m 年均占比（只对广东 44、广西 45、海南 46、云南 53）：
```bash
for year in 2016 2017 2018 2019 2020; do
  python build_crop_masks_250m.py class-year --crop sugarcane --prov 45 --year "$year" \
    --src work/raw/china_sugarcane_${year}.tif --out-dir work/sugarcane/45/china --tmp work/tmp --values 1
done
for year in 2018 2019 2020; do
  python build_crop_masks_250m.py class-year --crop sugarcane --prov 45 --year "$year" \
    --src work/raw/guangxi_sugarcane_${year}.tif --out-dir work/sugarcane/45/guangxi --tmp work/tmp --values 1
done
python build_crop_masks_250m.py sugarcane-merge --prov 45 --in-dir work/sugarcane/45 --masks-dir crop_masks_250m
```
   - 若源数据是二进制 0/1 或任意非零为甘蔗，`--values` 留空即可；若为多类编码可用 `--values 1` 指定。
   - 其他三省只有 `china` 子目录（CCOM + 中国甘蔗两源）；广西再加 `guangxi` 子目录（三源）。合并时要求至少 2 源同时支持。

小麦/清华 CCOM 的全量重建可用 `.github/workflows/build-crop-masks.yml`；该工作流已不再下载旧 EARice10，水稻掩膜由 `rice-zip` + `patch-rice` 生成。`action=all` 时会自动先生成 XJ 棉花 250 m 稳定掩膜，再在省 65 中用 XJ_COTTON10 替换 CCOM 棉花。

