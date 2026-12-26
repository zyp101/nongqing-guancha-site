# 农情观察平台 · 公开站点仓库

本仓库只包含平台构建产物 `public/`、必须公开的展示数据，以及极简部署/定时刷新工作流。

- 线上站点：https://zyp101.github.io/nongqing-guancha-site/（帽子云国内加速：https://nongqing-guancha.maozi.run/）
- 源码、算法、数据采集与刷新脚本保存在私有仓库 `zyp101/nongqing-guancha-site-src`。
- 公开仓库由私有仓库的发布工作流自动更新，请勿在此直接提交源码或工作流。
- 定时任务：每日灾害轻量（11:20）/ 农业气象气候轻量（09:40）刷新；每月 4/14/24 日 08:50（北京时间）自动刷新长势像元；不再自动历史回算。数据刷新只提交 `main`，由 `deploy-static-site.yml` 发布到 GitHub Pages（gh-pages）；帽子云从 `main/public` 自动构建国内加速入口；`deploy-pages.yml` 每小时巡检一次 GitHub Pages。
- 定时工作流通过只读部署密钥临时检出私有源码运行，计算源码不会写入公开仓库；长势完整像元历史默认保留最近 18 期（超期自动裁剪最旧期）。