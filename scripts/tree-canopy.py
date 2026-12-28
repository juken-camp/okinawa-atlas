"""Pack two Poly Haven island trees for instanced use at walking range.

Inputs are the original CC0 glTF 1K downloads, island_tree_01 and
island_tree_02 under ASSETS with their .bin and textures/*.jpg files.
Run scripts/leaf-bake.py with Blender first, then:
  python scripts/tree-canopy.py ASSETS OUT
Requires NumPy, gltfpack (meshoptimizer, npm 1.3.0), ImageMagick.
No geolocation metadata. Species and individual tree positions are decorative.
"""
import copy
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np


def source_component(root, doc, attr):
    a = doc["accessors"][attr]
    v = doc["bufferViews"][a["bufferView"]]
    path = root / doc["buffers"][v["buffer"]]["uri"]
    dtype = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
    offset = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    step = np.dtype(dtype).itemsize
    return np.ndarray((a["count"], n), dtype=dtype, buffer=np.memmap(path, "u1", mode="r"),
                      offset=offset, strides=(v.get("byteStride", step*n), step))


def woody_parts(root, src, which, count, work):
    # Independent budgets: tiny branches may be simplified much further
    # than the bark and buttress roots next to the viewer.
    doc = copy.deepcopy(src)
    piece = doc["meshes"][0]["primitives"][which]
    piece.pop("material")
    doc["meshes"][0]["primitives"] = [piece]
    for key in ("materials","textures","samplers","images","extensionsUsed","extensionsRequired"):
        doc.pop(key, None)
    # Retain the UV attribute through simplification. Without a map
    # the optimizer drops it as unused.
    texture = root / src["images"][1]["uri"]
    (work / ("uv" + str(which) + ".jpg")).symlink_to(texture.resolve())
    doc["images"] = [{"uri": "uv" + str(which) + ".jpg"}]
    doc["textures"] = [{"source": 0}]
    doc["materials"] = [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}]
    piece["material"] = 0
    b = doc["buffers"][0]["uri"]
    if not (work/b).exists():
        (work / b).symlink_to((root / b).resolve())
    p = work / ("shape" + str(which))
    p.with_suffix(".gltf").write_text(json.dumps(doc))
    target = work / ("slim" + str(which) + ".gltf")
    ratio = 3*count/doc["accessors"][piece["indices"]]["count"]
    cmd = ["gltfpack", "-i", p.with_suffix(".gltf"), "-o", target, "-noq",
           "-si", str(ratio), "-sp", "-se", "0.015"]
    if which == 2:
        cmd.append("-sa")
    subprocess.run(cmd, check=True)
    slim = json.loads(target.read_text())
    output = slim["meshes"][0]["primitives"][0]
    data = lambda a: source_component(work, slim, a).copy()
    attrs = output["attributes"]
    uv = data(attrs["TEXCOORD_0"])
    texture = src["materials"][which]["pbrMetallicRoughness"]["baseColorTexture"]
    transform = texture.get("extensions", {}).get("KHR_texture_transform", {})
    uv *= transform.get("scale", (1, 1))
    uv += transform.get("offset", (0, 0))
    return data(attrs["POSITION"]),data(attrs["NORMAL"]),uv,data(output["indices"])


def canopy(root, src, size):
    # Preserve the three-dimensional crown of the original CC0 model.
    # Each occupied volume receives two offset, angled clusters from Cycles.
    ids = src["meshes"][0]["primitives"][1]["attributes"]
    leaves = source_component(root, src, ids["POSITION"])
    rng = np.random.default_rng(37501)
    voxels, inv, counts = np.unique(np.floor(leaves / size), axis=0,
                                    return_inverse=True,return_counts=True)
    inv = inv.ravel()
    c = np.array([np.bincount(inv, weights=a) for a in leaves.T]).T/counts[:, None]
    centre = np.mean(c,axis=0)
    dense = np.percentile(counts, 80)
    pos, uv, normals, faces = [], [], [], []
    for m, count in zip(c, counts):
        if count < 12:
            continue
        key = rng.uniform(0,2*np.pi)
        density = min(1., np.sqrt(count / dense))
        diameter = size*(1.12+.55*density)*rng.uniform(.93,1.14)
        normal = m-centre
        normal[1] += .57
        normal /= np.linalg.norm(normal)
        for j in range(2):
            tile = int(rng.integers(4)) + 4*min(3,int(density*3.2+rng.random()))
            a = key + j*1.56
            axis = np.array([np.cos(a),0,np.sin(a)])
            lateral = np.array([-np.sin(a),0,np.cos(a)])
            rise = rng.uniform(.12, .85) * (-1 if j else 1)
            up = np.cos(rise)*np.array([0,1,0])+lateral*np.sin(rise)
            v = len(pos)
            for u,h in ((0.,0.),(0.,1.),(1.,1.),(1.,0.)):
                pos.append(m+((u-.5)*axis+(h-.49)*up)*diameter)
                q = normal+.61*((u-.5)*axis+(h-.5)*up)
                normals.append(q/np.linalg.norm(q))
                uv.append(((tile%4+.02+.96*u)/4, (tile//4+.98-.96*h)/4))
            faces.extend([v,v+1,v+2,v+2,v+3,v])
    return pos,normals,uv,faces


def pack(root, out, name, filename):
    src = json.loads((root / (name+".gltf")).read_text())
    buf = bytearray()
    doc = {"asset":{"version":"2.0","copyright":"Poly Haven CC0, "+name},
           "scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0,"name":name}],
           "meshes":[{"primitives":[]}],"materials":[],"textures":[],"images":[],
           "accessors":[],"bufferViews":[]}

    def attribute(values, width):
        a = np.array(values, dtype="<u2" if width == 1 else "<f4").reshape(-1,width)
        while len(buf)%4:
            buf.append(0)
        doc["bufferViews"].append({"buffer":0,"byteOffset":len(buf),"byteLength":a.nbytes})
        buf.extend(a.tobytes())
        doc["accessors"].append({"bufferView":len(doc["bufferViews"])-1,
            "componentType":5123 if width == 1 else 5126,"count":len(a),
            "type": "SCALAR" if width == 1 else "VEC"+str(width),
            "min":a.min(axis=0).tolist(),"max":a.max(axis=0).tolist()})
        return len(doc["accessors"])-1

    with TemporaryDirectory(dir=out) as tmp:
        work = Path(tmp)

        def texture(source, dimension, quality=78):
            i = len(doc["images"])
            target = work / (str(i)+".webp")
            subprocess.run(["convert",source,"-resize",str(dimension)+"x"+str(dimension),
                            "-quality",str(quality),target],check=True)
            doc["images"].append({"uri":target.name,"mimeType":"image/webp"})
            doc["textures"].append({"extensions":{"EXT_texture_webp":{"source":i}}})
            return {"index":i}

        maps = root / "textures"
        for i in [0,1,2]:
            if i == 1:
                parts = canopy(root,src,.285 if name.endswith("01") else .246)
                base = texture(root/(name+"-clusters.png"),768,84)
            else:
                parts = woody_parts(root,src,i,4450 if i==0 else 3160,work)
                base = texture(maps/(name+("_branches" if i==2 else "")+"_diff_1k.jpg"),
                               768 if i==0 else 256)
            pos,normal,uv,faces = parts
            print(name,i,len(pos),len(faces)//3,flush=True)
            if len(pos)>65535 or np.max(faces)>=len(pos):
                raise ValueError("index budget")
            mat = {"name":src["materials"][i]["name"],"doubleSided":True,
                   "pbrMetallicRoughness":{"baseColorTexture":base,"roughnessFactor":.87,"metallicFactor":0}}
            if i==0:
                mat["normalTexture"] = texture(maps/(name+"_nor_gl_1k.jpg"),512)
                mat["normalTexture"]["scale"] = .72
                arm=texture(maps/(name+"_arm_1k.jpg"),512)
                mat["occlusionTexture"]={**arm,"strength":.77}
                mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]=arm
            elif i==1:
                mat.update({"alphaMode":"MASK","alphaCutoff":.32})
            doc["materials"].append(mat)
            doc["meshes"][0]["primitives"].append({"attributes":{
                "POSITION":attribute(pos,3),"NORMAL":attribute(normal,3),
                "TEXCOORD_0":attribute(uv,2)},"indices":attribute(faces,1),"material":i})
        doc["buffers"]=[{"uri":"wood.bin","byteLength":len(buf)}]
        doc["extensionsUsed"]=doc["extensionsRequired"]=["EXT_texture_webp"]
        (work/"wood.bin").write_bytes(buf)
        (work/"wood.gltf").write_text(json.dumps(doc))
        result=out / filename
        subprocess.run(["gltfpack","-i",work/"wood.gltf","-o",result,"-km","-kn"],check=True)
        print(filename,result.stat().st_size,flush=True)


if __name__ == "__main__":
    root, out = (Path(x).resolve() for x in sys.argv[1:3])
    out.mkdir(exist_ok=True,parents=True)
    pack(root, out, "island_tree_01", "tree.glb")
    pack(root, out, "island_tree_02", "broad.glb")
