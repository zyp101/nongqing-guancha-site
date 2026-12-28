import json, os, subprocess, urllib.request
import numpy as np
import rasterio
from rasterio.windows import Window

R10 = 8.983152841195074e-05
OUT = R10 * 25
meta = json.loads(urllib.request.urlopen('https://zyp101.github.io/nongqing-guancha-site/data/pixel-growth/meta.json', timeout=60).read().decode('utf-8'))
subprocess.run(['curl', '-sS', '-L', '--max-time', '900', '-o', '/tmp/w2024.rar', 'https://figshare.com/ndownloader/files/53955743'], check=True)
subprocess.run(['7z', 'e', '-y', '/tmp/w2024.rar', 'CN-Wheat10_2024/CN-Wheat10_2024_WW_P.tif', '-o/tmp'], check=True, stdout=subprocess.DEVNULL)
src = '/tmp/CN-Wheat10_2024_WW_P.tif'
with rasterio.open(src) as ds:
    print('SRC', ds.width, ds.height, ds.bounds, ds.nodata, ds.dtypes, ds.overviews(1), flush=True)
    tr = ds.transform
    for prov in ['34', '41', '42', '51', '53']:
        info = meta['provinces'][prov]
        b = info['bbox']; W, H = int(info['width']), int(info['height'])
        c0 = int(round((b[0] - tr.c) / tr.a)); r0 = int(round((tr.f - b[3]) / tr.a))
        vals = {}; n1 = 0; ntot = 0
        step = 64
        for ya in range(0, H, step):
            yb = min(H, ya + step)
            win = Window(c0, r0 + ya * 25, W * 25, (yb - ya) * 25)
            a = ds.read(1, window=win)
            u, c = np.unique(a, return_counts=True)
            for x, y in zip(u.tolist(), c.tolist()):
                vals[x] = vals.get(x, 0) + y
            ntot += a.size
        print('PROV', prov, 'vals', {k: round(v / ntot * 100, 4) for k, v in sorted(vals.items())}, flush=True)
        # exact fraction of 1 considering only 1 vs 255? report fraction of 1 across all pixels
        p1 = vals.get(1, 0) / ntot
        lat = b[3] - (np.arange(H) + 0.5) * OUT
        mu = (111.320 * np.cos(np.radians(lat)) * OUT) * (110.574 * OUT) * 1500.0 / 10000.0
        print('PROV', prov, 'p1_bbox', round(p1 * 100, 3), '% expected_area_wanmu', round(p1 * float(mu.sum()), 1), flush=True)