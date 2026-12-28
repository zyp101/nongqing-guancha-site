from remotezip import RemoteZip
import numpy as np, rasterio, os
url = "https://figshare.com/ndownloader/files/70580223"
with RemoteZip(url) as z:
    names = z.namelist()
    c = "CCOM_2021_14.tif"
    print("members", len(names), "has", c in names, flush=True)
    info = z.getinfo(c)
    print("target", c, "size", info.file_size, "compress", info.compress_size, flush=True)
    z.extract(c, path="/tmp/ccom")
    p = os.path.join("/tmp/ccom", c)
    with rasterio.open(p) as ds:
        print("raster", ds.width, ds.height, ds.res, ds.dtypes, ds.nodata, flush=True)
        a = ds.read(1, out_shape=(min(2000, ds.height), min(2000, ds.width)))
        vals, cnt = np.unique(a, return_counts=True)
        print("values", list(zip(vals.tolist(), cnt.tolist())), flush=True)
