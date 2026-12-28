"""Render a 4x4 atlas of true leaf clusters from a CC0 island_tree glTF.
Use the Poly Haven glTF + textures listed in scripts/tree-canopy.py.
blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/leaf-bake.py -- /tmp/leaves
"""
import bpy
import json
import sys
import numpy as np
from pathlib import Path
from mathutils import Vector

B=bpy.ops
root=Path(sys.argv[sys.argv.index('--')+1]).resolve()


def raw_asset(name):
    asset=json.loads((root/(name+'.gltf')).read_text())
    primitive=asset['meshes'][0]['primitives'][1]
    def arr(i):
        a=asset['accessors'][i]
        v=asset['bufferViews'][a['bufferView']]
        source=root/asset['buffers'][v['buffer']]['uri']
        return np.memmap(source,{5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']],
            mode='r',offset=v.get('byteOffset',0)+a.get('byteOffset',0),
            shape=(a['count'],{'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']]))
    pos=arr(primitive['attributes']['POSITION'])
    uv=arr(primitive['attributes']['TEXCOORD_0'])
    faces=arr(primitive['indices']).reshape(-1,3)
    return pos,uv,faces


def cluster_atlas(name):
    B.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=10
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=1
    scene.cycles.transparent_max_bounces=10
    scene.render.film_transparent=True
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGBA"
    scene.render.resolution_x=scene.render.resolution_y=768
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform="Standard"
    scene.world=bpy.data.worlds.new("Sky vault")
    scene.world.use_nodes=True
    sky=scene.world.node_tree.nodes.get("Background")
    sky.inputs["Color"].default_value=(1.,.99,.95,1)
    sky.inputs["Strength"].default_value=3.15
    mat=bpy.data.materials.new("Foliage")
    mat.use_nodes=True
    nodes=mat.node_tree.nodes
    shader=nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value=.87
    for k,slot in [('diff','Base Color'),('alpha','Alpha')]:
        tex=nodes.new('ShaderNodeTexImage')
        tex.image=bpy.data.images.load(str(root/'textures'/(name+'_leaves_'+k+'_1k.jpg')))
        if k=='alpha':tex.image.colorspace_settings.name='Non-Color'
        mat.node_tree.links.new(tex.outputs[0],shader.inputs[slot])
    pos,uv,faces=raw_asset(name)
    # Locate compact neighbourhoods of different densities near the outer crown.
    # Keep the genuine branches' leaf curvature and texture coordinates.
    probe=pos[::23].copy()
    key=np.floor(probe/.29).astype(int)
    vals,count=np.unique((key[:,0]*64+key[:,1])*64+key[:,2],return_counts=True)
    ids=np.argsort(count)
    ids=ids[count[ids]>9]
    centre=pos.mean(axis=0)
    centres=pos[faces].mean(axis=1)
    rng=np.random.default_rng(37)
    for slot in range(16):
        fraction=(slot//4+.22+rng.random()*.70)/4
        f=vals[ids[min(int(fraction*len(ids)),len(ids)-1)]]
        cell=probe[((key[:,0]*64+key[:,1])*64+key[:,2])==f]
        m=cell.mean(axis=0)
        diameter=.328
        d=centres-m
        sel=np.sum(d*d,axis=1)<(.44*diameter)**2
        originals,indices=np.unique(faces[sel],return_inverse=True)
        patches=indices.reshape(-1,3)
        front=Vector(m-centre).normalized()
        q=front.to_track_quat('Z','Y').inverted()
        v=(pos[originals]-m)@np.asarray(q.to_matrix()).T/diameter
        v+=np.array([slot%4-1.5,1.5-slot//4,0])
        mesh=bpy.data.meshes.new('Leaf sample')
        mesh.from_pydata(v.tolist(),[],patches.tolist())
        mesh.update()
        layer=mesh.uv_layers.new(name='UV')
        uvs=uv[originals][indices.ravel()]
        uvs[:,1]=1-uvs[:,1]
        layer.data.foreach_set('uv',np.ascontiguousarray(uvs).ravel())
        mesh.materials.append(mat)
        ob=bpy.data.objects.new('Cluster',mesh)
        bpy.context.collection.objects.link(ob)
    B.object.camera_add(location=(0,0,20))
    camera=bpy.context.object
    scene.camera=camera
    camera.data.type='ORTHO'
    camera.data.ortho_scale=4
    scene.render.filepath=str(root/(name+'-clusters.png'))
    B.render.render(write_still=True)


if __name__=='__main__':
    for src in ("island_tree_01","island_tree_02"):
        cluster_atlas(src)
