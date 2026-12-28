#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One-off: build 250 m stable rapeseed masks from CARM30 (Mendeley Data, 30 m, 2018-2022)."""
import json, math, os, subprocess, time, urllib.request
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.windows import Window

RES10 = 8.983152841195074e-05
N = 25
OUT_RES = RES10 * N
GX0 = 73.2300331407245
GY1 = 53.685477335664494
GW = int(math.ceil((136.0 - GX0) / OUT_RES))
GH = int(math.ceil((GY1 - 17.0) / OUT_RES))
GX1 = GX0 + GW * OUT_RES
GY0 = GY1 - GH * OUT_RES
YEARS = [2018, 2019, 2020, 2021, 2022]
URLS = {
    2018: 'https://data.mendeley.com/public-files/datasets/hxhkphgmtt/files/bcc2af85-fcfb-4979-bebf-c1ef9fbbe91b/file_downloaded',
    2019: 'https://data.mendeley.com/public-files/datasets/hxhkphgmtt/files/e90db4d1-b42b-4aa7-95d8-151e9e24749a/file_downloaded',
    2020: 'https://data.mendeley.com/public-files/datasets/hxhkphgmtt/files/5279356e-299d-4807-9e3d-8891bf120d72/file_downloaded',
    2021: 'https://data.mendeley.com/public-files/datasets/hxhkphgmtt/files/35cd2788-25a5-4a05-b9e3-7c0212f21e6d/file_downloaded',
    2022: 'https://data.mendeley.com/public-files/datasets/hxhkphgmtt/files/824aedd3-59ce-4272-9918-4ab1ed42da95/file_downloaded',
}

def log(*a): print(*a, flush=True)

def download(year, dst):
    url = URLS[year]
    last = None
    for attempt in range(1, 4):
        try:
            req = urllib.request.Request(url, headers={
                'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
                'Referer': 'https://data.mendeley.com/datasets/hxhkphgmtt/1',
                'Accept': 'application/octet-stream,*/*',
            })
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with op.open(req, timeout=120) as r, open(dst, 'wb') as w:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    w.write(b)
            log('downloaded', year, round(os.path.getsize(dst) / 1e6, 1), 'MB')
            return
        except Exception as e:
            last = e
            log('download attempt failed', year, attempt, repr(e))
            time.sleep(5)
    raise RuntimeError(f'download failed {year}: {last!r}')

def main():
    metap = 'data/pixel-growth/meta.json'
    if not os.path.exists(metap):
        os.makedirs(os.path.dirname(metap), exist_ok=True)
        data = urllib.request.urlopen('https://zyp101.github.io/nongqing-guancha-site/data/pixel-growth/meta.json', timeout=60).read()
        open(metap, 'wb').write(data)
    meta = json.load(open(metap, encoding='utf-8'))
    provs = meta['provinces']

    outdir_tif = '/tmp/carm_rapeseed_f32'
    os.makedirs(outdir_tif, exist_ok=True)
    acc = None
    yr_cnt = None
    n_ok = 0
    for year in YEARS:
        src = f'/tmp/RapeseedMap_{year}.tif'
        if not os.path.exists(src):
            t0 = time.time()
            download(year, src)
            log('download time', year, round(time.time() - t0, 1), 's')
        with rasterio.open(src) as ds:
            if year == YEARS[0]:
                log('SRC', ds.width, ds.height, ds.res, ds.bounds, ds.crs, ds.nodata, ds.dtypes, ds.block_shapes)
                try:
                    s = ds.read(1, out_shape=(1024, 1024))
                    vals, cnt = np.unique(s, return_counts=True)
                    order = np.argsort(-cnt)[:10]
                    log('sample values', [(int(vals[i]), int(cnt[i])) for i in order])
                except Exception as e:
                    log('sample err', repr(e))
            nodata = ds.nodata
        dst = os.path.join(outdir_tif, f'carm_{year}.tif')
        cmd = ['gdalwarp', '-overwrite', '-r', 'average', '-ot', 'Float32',
               '-t_srs', 'EPSG:4326', '-te', str(GX0), str(GY0), str(GX1), str(GY1),
               '-ts', str(GW), str(GH), '-dstnodata', '0',
               '-co', 'COMPRESS=DEFLATE', '-co', 'TILED=YES', '-co', 'BIGTIFF=IF_SAFER',
               '-multi', '-wo', 'NUM_THREADS=ALL_CPUS']
        if nodata is not None and not (0 <= float(nodata) <= 1):
            cmd += ['-srcnodata', str(nodata)]
        cmd += [src, dst]
        log('RUN', ' '.join(cmd))
        t0 = time.time()
        subprocess.run(cmd, check=True)
        log('gdalwarp done', year, round(time.time() - t0, 1), 's', os.path.getsize(dst) / 1e6, 'MB')
        with rasterio.open(dst) as ds:
            if acc is None:
                acc = np.zeros((GH, GW), dtype='float32')
                yr_cnt = np.zeros((GH, GW), dtype='uint8')
            for _, win in ds.block_windows(1):
                a = ds.read(1, window=win).astype('float32')
                a = np.where(np.isfinite(a), a, 0.0)
                np.clip(a, 0.0, 1.0, out=a)
                acc[win.row_off:win.row_off + win.height, win.col_off:win.col_off + win.width] += a
                yr_cnt[win.row_off:win.row_off + win.height, win.col_off:win.col_off + win.width] += (a >= 0.01).astype('uint8')
        n_ok += 1
        try:
            os.remove(src)
        except OSError:
            pass
        log('year accumulated', year, 'ok', n_ok)
    need = max(3, int(math.ceil(n_ok * 0.5)))
    mean_frac = acc / float(n_ok)
    stable = (yr_cnt >= need) & (mean_frac >= 0.01)
    u8 = np.where(stable, np.rint(np.clip(mean_frac, 0, 1) * 100.0), 0.0).astype('uint8')
    log('stable rule', 'years', n_ok, 'need', need, 'stable px', int((u8 > 0).sum()), 'max', int(u8.max()))
    u8path = '/tmp/carm_rapeseed_u8.tif'
    prof = {
        'driver': 'GTiff', 'width': GW, 'height': GH, 'count': 1, 'dtype': 'uint8',
        'crs': 'EPSG:4326', 'transform': from_origin(GX0, GY1, OUT_RES, OUT_RES),
        'nodata': 0, 'compress': 'deflate', 'tiled': True, 'blockxsize': 512, 'blockysize': 512,
        'BIGTIFF': 'IF_SAFER', 'predictor': 2,
    }
    with rasterio.open(u8path, 'w', **prof) as ds:
        ds.write(u8, 1)

    outdir = '/tmp/carm_rapeseed_prov'
    os.makedirs(outdir, exist_ok=True)
    summary = {}
    with rasterio.open(u8path) as ds:
        for prov, info in sorted(provs.items()):
            x0, y0, x1, y1 = [float(v) for v in info['bbox']]
            W, H = int(info['width']), int(info['height'])
            c0f = (x0 - GX0) / OUT_RES
            r0f = (GY1 - y1) / OUT_RES
            c0 = int(round(c0f)); r0 = int(round(r0f))
            a = ds.read(1, window=Window(c0, r0, W, H))
            np.savez_compressed(os.path.join(outdir, f'{prov}.npz'), rapeseed=a)
            summary[prov] = {'shape': [H, W], 'nonzero': int((a > 0).sum()), 'mean': round(float(a.mean()), 2), 'sum_pct': int(a.sum())}
            log('prov', prov, summary[prov])
    json.dump({'years': YEARS, 'need': need, 'rule': 'CARM30 2018-2022 30 m 0/1 annual maps aggregated to 250 m fraction; annual>=1% in >=3/5 years and 5-year mean>=1%', 'provinces': summary},
              open('/tmp/carm_rapeseed_prov/summary.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    subprocess.run(['tar', '-czf', '/tmp/carm_rapeseed_prov.tar.gz', '-C', '/tmp', 'carm_rapeseed_prov'], check=True)
    log('tar', round(os.path.getsize('/tmp/carm_rapeseed_prov.tar.gz') / 1e6, 2), 'MB')

if __name__ == '__main__':
    main()