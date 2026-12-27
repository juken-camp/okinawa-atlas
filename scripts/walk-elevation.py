"""地理院 標高タイル（基盤地図情報数値標高モデル）を歩行グラフの節点で標本化。
実行例 python scripts/walk-elevation.py /path/to/local-cache
PNG は標高値の符号化。海・欠測と標高0を区別。生のタイルは公開しない。
https://maps.gsi.go.jp/development/demtile.html
"""
import gzip, math, sys, time, urllib.request, urllib.error
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

cache=Path(sys.argv[1])
cache.mkdir(parents=True,exist_ok=True)
src=Path(sys.argv[2])
out=Path("public")
url='https://cyberjapandata.gsi.go.jp/xyz/dem_png/14/'
def decode(path):
    with Image.open(path) as src:
        assert src.size==(256,256)
        a=np.asarray(src.convert('RGB'),dtype=np.int32)
    v=(a[:,:,0]<<16)+(a[:,:,1]<<8)+a[:,:,2]
    v[v>2**23]-=2**24
    return np.where(v==2**23,np.nan,v/100)
def get(pair):
    global mode
    x,y=pair
    path=cache/f'{mode}{x}-{y}.png'
    endpoint=url.replace("dem_png",mode.rstrip("-") or "dem_png")
    if path.exists():
        try:return pair,decode(path)
        except Exception:pass
    for i in range(3):
        try:
            request=urllib.request.Request(f'{endpoint}{x}/{y}.png',headers={'User-Agent':'okinawa-map.jp / education, offline elevation lookup'})
            with urllib.request.urlopen(request,timeout=15) as resp:
                path.write_bytes(resp.read())
            return pair,decode(path)
        except urllib.error.HTTPError as e:
            if e.code in (404,410):break
            if e.code==429:time.sleep(30)
        except Exception:pass
        time.sleep(2**i)
    print('no tile',pair,flush=True)
    return pair,np.full((256,256),np.nan)

for area in range(4):
    with gzip.open(src/f'foot-{area}.bin') as f:
        n,m=np.frombuffer(f.read(8),'<u4')
        xy=np.frombuffer(f.read(8*n),'<i4').reshape(-1,2)*1e-6
    u=(xy[:,0]+180)/360*4194304-0.5
    v=2097152*(1-np.arcsinh(np.tan(np.radians(xy[:,1])))/np.pi)-0.5
    z=np.zeros(n)
    weight=np.zeros(n)
    groups=[]
    keys=set()
    for dx,dy in [(0,0),(0,1),(1,0),(1,1)]:
        x=u.astype(int)+dx
        y=v.astype(int)+dy
        w=(1-np.abs(x-u))*(1-np.abs(y-v))
        ix=(x>>8)*100000+(y>>8)
        ids=np.argsort(ix)
        kk,a,b=np.unique(ix[ids],return_index=True,return_counts=True)
        for k,j,l in zip(kk,a,b):
            pair=divmod(int(k),100000)
            keys.add(pair)
            ind=ids[j:j+l]
            groups.append((pair,ind,x[ind]%256,y[ind]%256,w[ind]))
    print('area',area,'nodes',n,'DEM tiles',len(keys),flush=True)
    mode=""
    dem={}
    with ThreadPoolExecutor(3) as pool:
        for i,(k,a) in enumerate(pool.map(get,sorted(keys))):
            dem[k]=a
            if i%100==99:print('got',i+1,flush=True)
    def sample(keys):
        for k,ind,x,y,w in groups:
            if k not in keys:continue
            h=dem[k][y,x]
            good=np.isfinite(h)
            z[ind]+=np.where(good,h*w,0)
            weight[ind]+=np.where(good,w,0)
    sample(keys)
    print('DEM 10B voids',int((weight<0.5).sum()),flush=True)
    for mode in ('dem5a_png-','dem5b_png-','dem5c_png-'):
        need={k for k,ind,x,y,w in groups if np.any((weight[ind]<0.5)&(w>0.05))}
        if not need:break
        with ThreadPoolExecutor(3) as pool:
            for k,a in pool.map(get,sorted(need)):
                dem[k]=np.where(np.isfinite(dem[k]),dem[k],a)
        z.fill(0)
        weight.fill(0)
        sample(keys)
        print(mode,area,'remaining voids',int((weight<0.5).sum()),flush=True)
    raw=np.where(weight>=0.5,np.rint(z/np.maximum(weight,0.01)*10),-32768).astype('<i2')
    print('coverage',area,(raw!=-32768).sum(),'/',n,'(10cm)',raw.max(),flush=True)
    (out/f'elevation-{area}.bin').write_bytes(gzip.compress(raw.tobytes(),mtime=0))
    del dem,groups
