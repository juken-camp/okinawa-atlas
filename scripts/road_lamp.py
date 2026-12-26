"""Original unbranded road luminaire in metres, arm pointing into +X.
Run blender -b -t 2 -P scripts/road_lamp.py [-- /output/folder].
The formed metalwork and the lens are each a single instanced draw.
"""
import bpy
import sys
from math import pi, sin, cos
from pathlib import Path

ops=bpy.ops
ops.object.select_all(action="SELECT")
ops.object.delete(use_global=False)
out = (Path(sys.argv[sys.argv.index("--")+1]) if "--" in sys.argv
       else Path(__file__).resolve().parents[1]/"public"/"street")
out.mkdir(exist_ok=True, parents=True)


def metal(name, rough, metallic):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    s=m.node_tree.nodes.get("Principled BSDF")
    s.inputs["Metallic"].default_value=metallic
    s.inputs["Roughness"].default_value=rough
    s.inputs["Base Color"].default_value=(1,1,1,1)
    return m


galvanized=metal("Zinc",.42,.51)
lamp=metal("LED panel",.26,.03)


def coat(ob, color, mat=galvanized):
    data=ob.data
    data.materials.append(mat)
    att=data.color_attributes.new(name="Tint",type="BYTE_COLOR",domain="CORNER")
    for point in att.data:
        point.color_srgb=(*[((color>>b)&255)/255 for b in (16,8,0)],1)
    data.color_attributes.active_color=att


def box(center,size,tint,bevel=0,mat=galvanized):
    ops.mesh.primitive_cube_add(size=1,location=center)
    o=bpy.context.object
    o.dimensions=size
    ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        m=o.modifiers.new("Die cast radii","BEVEL")
        m.segments=2
        m.width=bevel
        ops.object.modifier_apply(modifier=m.name)
        n=o.modifiers.new("Hard surface normals","WEIGHTED_NORMAL")
        ops.object.modifier_apply(modifier=n.name)
    coat(o,tint,mat)


def revolution(rings,n,color):
    verts=[]
    faces=[]
    for i,(x,h,r,a) in enumerate(rings):
        for k in range(n):
            phi=2*pi*k/n
            verts.append((x+r*cos(a)*cos(phi),r*sin(phi),h-r*sin(a)*cos(phi)))
            if i:
                u=(i-1)*n+k
                v=(i-1)*n+(k+1)%n
                faces.append([u,v,v+n,u+n])
    mesh=bpy.data.meshes.new('Swaged pole')
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth=True
    ob=bpy.data.objects.new('Swaged pole',mesh)
    bpy.context.collection.objects.link(ob)
    coat(ob,color)


# Slightly tapered spun pole, slip joints and a rolled elbow. The base
# axis is straight, so its shadow stays in contact on sloping roads.
profile=[(0,0,.132,0),(0,1.08,.12,0),(0,1.16,.101,0),(0,5.85,.071,0),(0,6.5,.058,0)]
for k in range(1,10):
    a=k*pi/20
    profile.append((.96*(1-cos(a)),6.5+.96*sin(a),.058-.0016*k,a))
profile.append((1.64,7.575,.041,pi*.46))
revolution(profile,12,0xA7B0B5)
revolution([(0,.01,.185,0),(0,.13,.183,0),(0,.194,.138,0)],12,0x545B61)
for i,h in enumerate((.38,1.10,5.81)):
    r=(.135,.128,.078)[i]
    revolution([(0,h,r,0),(0,h+.038,r,0)],12,0x697379)
box((0,.116,.80),(.105,.023,.357),0x616B70,.008)
box((0,.13,.80),(.087,.013,.33),0x9CA7A9)
for k in (-1,1):
    box((0,k*.105,1.24),(.069,.011,.124),0x506E8F)
    box((0,k*.111,1.23),(.059,.003,.032),0xDBDDBD)
box((1.81,0,7.59),(.88,.322,.125),0x768187,.059)
box((1.885,0,7.559),(.774,.367,.075),0xA4ADB2,.034)
box((1.899,0,7.519),(.66,.309,.026),0x38444C,.01)
for i in (-1,1):
    box((1.939,.066*i,7.499),(.545,.11,.023),0xFAF6E9,.01,lamp)
for i in range(8):
    box((1.59+.067*i,0,7.654),(.026,.26,.026),0x606D75)
ops.object.select_all(action="SELECT")
ops.object.join()
ops.object.transform_apply(location=True,rotation=True,scale=True)
bpy.context.object.name="LED"
ops.export_scene.gltf(filepath=str(out/"road-lamp.glb"),export_format="GLB",export_yup=True,
                     export_vertex_color="ACTIVE",export_all_vertex_colors=False)
