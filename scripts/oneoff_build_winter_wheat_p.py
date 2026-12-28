#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One-off: aggregate CN-Wheat10 2024 10 m WW_P (winter wheat planted area) to 250 m percent arrays."""
import json, math, os, subprocess, time, urllib.request
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.windows import Window

RES10 = 8.983152841195074e-05
N = 25
OUT_RES = RES10 * N
GX0 = 73.23066196142348
GY1 = 53.68556716719279
GW = 27951
GH = 16337
GX1 = GX0 + GW * OUT_RES
GY0 = GY1 - GH * OUT_RES

def log(*a): print(*a, flush=True)

def main():
    src_tif = '/tmp/CN-Wheat10_2024_WW_P.tif'
    f32 = '/tmp/wwp250_f32.tif'
    u8 = '/tmp/wwp250_u8.tif'
    with rasterio.open(src_tif) as ds:
        log('SRC', ds.width, ds.height, ds.res, ds.bounds, ds.nodata, ds.dtypes, ds.block_shapes)
        s = ds.read(1, out_shape=(1024, 1024))
        vals, cnt = np.unique(s, return_counts=True)
        order = np.argsort(-cnt)[:12]
        log('sample top values', [(int(vals[i]), int(cnt[i])) for i in order])
    vrt = '/tmp/wwp_src.vrt'
    subprocess.run(['gdal_translate', '-q', '-of', 'VRT', '-a_nodata', 'none', src_tif, vrt], check=True)
    cmd = [
        'gdalwarp', '-overwrite', '-r', 'average', '-ot', 'Float32',
        '-t_srs', 'EPSG:4326', '-te', str(GX0), str(GY0), str(GX1), str(GY1),
        '-ts', str(GW), str(GH), '-dstnodata', '-9999',
        '-co', 'COMPRESS=DEFLATE', '-co', 'TILED=YES', '-co', 'BIGTIFF=IF_SAFER',
        '-multi', '-wo', 'NUM_THREADS=ALL_CPUS', vrt, f32,
    ]
    log('RUN', ' '.join(cmd))
    t0 = time.time()
    subprocess.run(cmd, check=True)
    log('gdalwarp done', round(time.time() - t0, 1), 's', os.path.getsize(f32) / 1e6, 'MB')
    prof = {
        'driver': 'GTiff', 'width': GW, 'height': GH, 'count': 1, 'dtype': 'uint8',
        'crs': 'EPSG:4326', 'transform': from_origin(GX0, GY1, OUT_RES, OUT_RES),
        'nodata': 0, 'compress': 'deflate', 'tiled': True, 'blockxsize': 512, 'blockysize': 512,
        'BIGTIFF': 'IF_SAFER', 'predictor': 2,
    }
    t0 = time.time()
    with rasterio.open(f32) as src, rasterio.open(u8, 'w', **prof) as dst:
        for _, win in src.block_windows(1):
            a = src.read(1, window=win).astype('float32')
            a = np.where(a > -9000.0, (255.0 - a) / 254.0, 0.0)
            np.clip(a, 0.0, 1.0, out=a)
            dst.write(np.rint(a * 100.0).astype('uint8'), 1, window=win)
    log('u8 done', round(time.time() - t0, 1), 's', os.path.getsize(u8) / 1e6, 'MB')

    metap = 'data/pixel-growth/meta.json'
    if not os.path.exists(metap):
        os.makedirs(os.path.dirname(metap), exist_ok=True)
        data = urllib.request.urlopen('https://zyp101.github.io/nongqing-guancha-site/data/pixel-growth/meta.json', timeout=60).read()
        open(metap, 'wb').write(data)
        log('meta downloaded', len(data))
    meta = json.load(open(metap, encoding='utf-8'))
    provs = meta['provinces']
    outdir = '/tmp/wwp_prov'
    os.makedirs(outdir, exist_ok=True)
    summary = {}
    with rasterio.open(u8) as ds:
        for prov, info in sorted(provs.items()):
            x0, y0, x1, y1 = [float(v) for v in info['bbox']]
            W, H = int(info['width']), int(info['height'])
            c0f = (x0 - GX0) / OUT_RES
            r0f = (GY1 - y1) / OUT_RES
            c0 = int(round(c0f)); r0 = int(round(r0f))
            a = ds.read(1, window=Window(c0, r0, W, H))
            np.savez_compressed(os.path.join(outdir, f'{prov}.npz'), winter_wheat=a)
            summary[prov] = {'shape': [H, W], 'nonzero': int((a > 0).sum()), 'mean': round(float(a.mean()), 2), 'sum_pct': int(a.sum())}
            log('prov', prov, summary[prov])
    json.dump(summary, open('/tmp/wwp_prov/summary.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    subprocess.run(['tar', '-czf', '/tmp/wwp_prov.tar.gz', '-C', '/tmp', 'wwp_prov'], check=True)
    log('tar', round(os.path.getsize('/tmp/wwp_prov.tar.gz') / 1e6, 2), 'MB')

if __name__ == '__main__':
    main()