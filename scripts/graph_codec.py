"""Signed delta encoding shared by walk and one-way drive networks."""
import numpy as np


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


def pack_edges(b,xy,deg,dest):
    n=len(xy)
    for dim in range(2):
        b+=varints(np.diff(xy[:,dim],prepend=0))
    b+=deg.astype('u1').tobytes()
    b+=varints(dest-np.repeat(np.arange(n),deg))
