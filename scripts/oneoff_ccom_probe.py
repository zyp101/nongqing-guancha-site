from remotezip import RemoteZip
import numpy as np, rasterio, os, glob
url='https://figshare.com/ndownloader/files/70580223'
with RemoteZip(url) as z:
    names=z.namelist()
    print('members', len(names), names[:8], flush=True)
    cand=[n for n in names if n.endswith('_7.tif') or n.endswith('/7.tif') or ('Hunan' in n)]
    print('Hunan cand', cand[:5], flush=True)
    if not cand:
        cand=[n for n in names if n.endswith('.tif')][:2]
    for c in cand[:1]:
        info=z.getinfo(c); print('target',c,'size',info.file_size,'compress',info.compress_size, flush=True)
        z.extract(c,path='/tmp/ccom')
        p=os.path.join('/tmp/ccom',c)
        with rasterio.open(p) as ds:
            print('raster', ds.width, ds.height, ds.res, ds.dtypes, ds.nodata, flush=True)
            a=ds.read(1, out_shape=(min(2000,ds.height), min(2000,ds.width)))
            vals,cnt=np.unique(a,return_counts=True)
            print('values', list(zip(vals.tolist(),cnt.tolist()))[:40], flush=True)
