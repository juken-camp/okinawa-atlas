"""Compress pedestrian road graph without changing OSM connectivity or node order.
python scripts/walk-pack.py <intermediate directory from paths.py>
"""
import gzip, sys, struct, hashlib
from pathlib import Path
import numpy as np
src=Path(sys.argv[1])
def varints(arr):
    # signed ZigZag + unsigned LEB128
    data=bytearray()
    for v in arr.tolist():
        v=(v<<1)^(v>>31)
        while v>=128:
            data.append(128|(v&127))
            v>>=7
        data.append(v)
    return data
for area in range(4):
    raw=gzip.decompress((src/f'foot-{area}.bin').read_bytes())
    a=np.frombuffer(raw,'<i4')
    n,m=map(int,a[:2])
    xy=a[2:2+2*n].reshape(-1,2)
    deg=np.diff(a[2+2*n:3+3*n])
    assert min(deg)>=0 and max(deg)<256 and sum(map(int,deg))==m
    dest=a[3+3*n:]
    attrs=gzip.decompress((src/f'attributes-{area}.bin').read_bytes())
    assert len(attrs)==n+m
    b=bytearray(struct.pack('<4sII',b'WALK',n,m))
    for dim in range(2):
        b+=varints(np.diff(xy[:,dim],prepend=0))
    b+=deg.astype('u1').tobytes()
    b+=varints(dest-np.repeat(np.arange(n),deg))
    b+=attrs
    # Link the optional name and sidewalk records to this exact edge order.
    guide=gzip.decompress((src/f'walk-info-{area}.bin').read_bytes())
    assert struct.unpack_from('<4sII',guide)==(b'WCTX',n,m)
    assert len(guide)>12+3*m
    tagged=guide+hashlib.sha256(b).digest()
    Path(f'public/walk-info-{area}.bin').write_bytes(gzip.compress(tagged,compresslevel=9,mtime=0))
    packed=gzip.compress(b,compresslevel=9,mtime=0)
    Path(f'public/walk-{area}.bin').write_bytes(packed)
    print(area,n,m,len(packed))
