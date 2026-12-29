"""Offline relief detailing for street furniture. Blender 4.3 / Cycles.

blender -b --factory-startup -t 2 --python-exit-code 1 \
  -P scripts/refreshments.py -- BENCH_TEXTURES public/street/refreshments.webp

The four bays contain three original unbranded product displays and a
double-slot mail plate, wood and vent. These are moving-camera material
inputs for 3D cabinets, not images of streets. Wood from Kirill Sannikov's
Painted Wooden Bench, Poly Haven CC0. Use the 1K glTF texture folder.
"""
from pathlib import Path
from hashlib import sha256
from math import radians, tau, sin, cos
from random import Random
import os
import sys

import bpy

ops = bpy.ops
ops.wm.read_factory_settings(use_empty=True)
root, target = (Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1:])
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = int(os.getenv("SAMPLES", "34"))
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 2
scene.cycles.seed = 3
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x, scene.render.resolution_y = 2048, 1024
scene.render.resolution_percentage = 75
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.quality = 81
scene.world = bpy.data.worlds.new("Shop canopy")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (.91, .95, 1, 1)
bg.inputs["Strength"].default_value = 1.08

ops.object.light_add(type="AREA", location=(1.35, -2.4, 2.9))
lamp = bpy.context.object
lamp.data.shape = "RECTANGLE"
lamp.data.size, lamp.data.size_y = 3.4, 1.35
lamp.data.energy = 43
lamp.rotation_euler = (radians(53), -.08, .08)
ops.object.camera_add(location=(2, -5, 1), rotation=(radians(90), 0, 0))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 4
fonts = [bpy.data.fonts.load(s) for s in (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")]
rng = Random(434)
materials = {}
batches = {}


def linear(color):
    def srgb(c):
        f = c / 255
        return f / 12.92 if f < .04045 else ((f + .055) / 1.055) ** 2.4
    return tuple(srgb((color >> i) & 255) for i in (16, 8, 0)) + (1,)


def mat(col, gloss=.36, metal=0., lamp=0.):
    if not isinstance(col, int):
        return col
    key = (col, gloss, metal, lamp)
    if key in materials:
        return materials[key]
    m = bpy.data.materials.new("%06X" % col)
    m.use_nodes = True
    inputs = m.node_tree.nodes["Principled BSDF"].inputs
    inputs["Base Color"].default_value = linear(col)
    inputs["Metallic"].default_value = metal
    inputs["Roughness"].default_value = gloss
    inputs["Emission Color"].default_value = linear(col)
    inputs["Emission Strength"].default_value = lamp
    materials[key] = m
    return m


def face(color, points):
    verts, polys = batches.setdefault(mat(color), ([], []))
    polys.append(list(range(len(verts), len(verts) + len(points))))
    verts.extend(points)


# Front normal -Y. 'out' increases towards the observer.
def box(x, z, width, ht, out, color, depth=.006):
    x0, x1, z0, z1 = x-width*.5, x+width*.5, z-ht*.5, z+ht*.5
    a = [(x0, -out, z0), (x1, -out, z0), (x1, -out, z1), (x0, -out, z1)]
    b = [(u, v+depth, w) for u,v,w in a]
    face(color, a)
    for i in range(4):
        face(color, (a[i], a[i-1], b[i-1], b[i]))


def label(x, z, out, body, size, ink, jp=False):
    c = bpy.data.curves.new("Printed label", "FONT")
    c.align_x = c.align_y = "CENTER"
    c.size = size * (1.72 if jp else 1)
    c.resolution_u = 2
    c.font = fonts[int(jp)]
    c.body = body
    c.materials.append(mat(ink))
    ob = bpy.data.objects.new("Print", c)
    scene.collection.objects.link(ob)
    ob.rotation_euler.x = radians(90)
    ob.location = (x, -out, z)


def button(x, z, radii, out, color, steps=20):
    rx, rz = radii
    face(color, [(x+rx*cos(tau*i/steps), -out, z+rz*sin(tau*i/steps))
                 for i in range(steps)])


def lathe(x, rings):
    top = None
    for z, r, col in rings:
        rim = [(x+r*cos(tau*i/20), -.049+r*sin(tau*i/20), z)
               for i in range(20)]
        if top:
            for i in range(20):
                face(col, (top[i-1], top[i], rim[i], rim[i-1]))
        top = rim
    face(silver, top)


silver = mat(0xa3adb4, .25, .58)
steel = mat(0x556365, .28, .54)
white = 0xf8f7e9
black = 0x15212c
led = mat(0xd0f9ff, .38, 0, 1.1)
colors = [0xdc3a32,0xab0e23,0x412318,0xf99b18,0x163b8b,0xa8d6ec,
          0x008045,0xd8b847,0x4084bc,0x008888,0x61812d,0xf5e790]
names = ["SEA","UP","ICE","SUN","BLUE","水","茶","涼","AIR","TEA","葉","LIME"]


def tin(x, z, pet, index):
    ink = mat(colors[index], .22, .12 if pet else .35)
    paper = mat(0xf8fde9 if index in [0,1,2,4,6,8,9,10] else 0x173b54)
    r = rng.uniform(.029, .035)
    size = rng.uniform(.177, .2) if pet else rng.uniform(.115, .162)
    glass = mat([0xbce4e5,0xc2c3b8,0xb0d2e8,0x976128][index%4], .18, .21)
    lid = mat(rng.choice([0xeeeeed,0x2166ae,0xfad351,0xe85622]), .34)
    body = glass if pet else silver
    top = size*.66
    rings = [(0, r*.8, silver),(.006, r*.95, body),(.021, r, body),
             (.025, r, paper),(.034, r*.995, ink),(.038, r, ink),
             (.041, r, paper),(top, r, ink)]
    if pet:
        rings.extend([(top+.008, r, paper),(size-.043,r,glass),
                      (size-.024, .014, glass),(size-.019,.014,glass),
                      (size-.017,.016,lid),(size,.016,lid)])
    else:
        rings.extend([(size-.012,r,ink),(size-.006, r*.86, ink),
                      (size-.005,r*.9,silver),(size,r*.9,silver)])
    lathe(x, [(z+v,r,c) for v,r,c in rings])
    label(x,z+.56*top+.016,.05+r,names[index],.025 if index in [5,6,7,10] else .0165,paper,
          index in [5,6,7,10])
    button(x,z+.046,(.005,.005),.051+r,paper,8)


def store(j):
    x=j+.5
    paint = [0xe1dcca,0xb51a22,0x1d437b][j]
    contrast = [0x075c85,white,white][j]
    box(x,1,1.006,2.002,0,paint)
    box(x,1.385,.919,1.106,.009,steel)
    box(x,1.39,.893,1.07,.012,0xc1d1d2)
    for row in range(3):
        z=1.605-.347*row
        count=11-(row+j)%2
        for a in range(count):
            px=x+.855*((a+.5)/count-.5)
            tin(px,z+.075,row==2 or (row==0 and j!=1),((a//2)*3+row+j)%12)
        box(x,z+.067,.889,.014,.092,silver,.078)
        box(x,z+.045,.888,.026,.097,white)
        box(x,z+.028,.887,.016,.098,0x066293 if row<2 or j==2 else 0xb83229)
        box(x,z,.886,.043,.1,0xd8e1df)
        box(x,z-.027,.89,.008,.102,steel)
        box(x,z+.29,.881,.006,.06,led)
        for a in range(count):
            px=x+.855*((a+.5)/count-.5)
            button(px,z,(.028,.014),.104,steel)
            button(px,z+.002,(.023,.011),.106,0x132127)
            button(px-.006,z+.004,(.006,.0025),.108,led,10)
            label(px,z+.045,.101,str(rng.choice([100,120,130,150,160])),.018,black)
    # Vertical payment and return strip, paper notes and a deep tray.
    box(x+.263,.672,.088,.19,.012,0x273744)
    box(x+.263,.669,.069,.129,.016,0xced0bb)
    box(x+.263,.698,.073,.036,.018,0x0f1922)
    box(x+.263,.681,.068,.005,.02,0xaddc84)
    for n in range(4):
        box(x+.263,.625+.01*n,.059,.003,.02,steel)
    for radius,col,d in [(.066,steel,.02),(.057,black,.022),(.047,silver,.024)]:
        button(x+.372,.696,(radius,radius),d,col)
    box(x+.373,.696,.01,.05,.026,black)
    box(x+.371,.58,.118,.052,.022,black)
    label(x+.371,.581,.023,"1000",.032,led)
    box(x+.376,.35,.105,.1,.021,steel)
    button(x+.376,.35,(.044,.045),.023,black)
    box(x+.376,.357,.074,.025,.026,silver)
    box(x-.086,.347,.632,.25,.015,black)
    box(x-.086,.352,.612,.20,.018,steel)
    box(x-.086,.296,.595,.045,.022,0x1e2529)
    box(x-.086,.396,.587,.048,.023,0x444f51)
    label(x-.086,.35,.032,"取 出 口",.04,0xe8eeed,True)
    for sign in (-1,1):
        box(x-.086+sign*.24,.35,.045,.008,.024,silver)
    box(x+.244,.508,.129,.057,.018,white)
    for n in range(4):
        box(x+.243,.489+.012*n,.111,.004,.021,0x254068 if n<3 else 0xd12d16)
    if j==0:
        box(x-.089,.651,.44,.162,.018,0x0273a2)
        label(x-.089,.659,.022,"販売中",.09,white,True)
        label(x-.089,.592,.022,"COLD  DRINKS",.027,led)
    else:
        label(x-.087,.657,.02,["","COFFEE","ISLAND"][j],.1,contrast)
        label(x-.087,.59,.02,["","FRESH BREW","WATER"][j],.042,contrast)
    for m in range(71):
        box(x-.294+m*.0084,.061,.0044,.04,.008,steel)
    for m in range(3):
        box(x-.255+m*.16,.158,.155,.058,.016,white)
        box(x-.255+m*.16,.137,.145,.008,.019,colors[m*3+3])
        label(x-.255+m*.16,.163,.021,"OKINAWA",.021,black)


for slot in range(3):
    store(slot)
x=3.5
box(x,1.5,1.035,1.02,0,0xbd2117)
box(x,1.654,.952,.492,.02,steel)
for n in [-1,1]:
    u=x+n*.236
    box(u,1.655,.45,.46,.029,silver)
    box(u,1.804,.36,.088,.038,0x14191f)
    box(u,1.808,.348,.036,.046,0x545c63)
    box(u,1.849,.379,.019,.06,white,.023)
    box(u,1.574,.407,.22,.035,0xe1e3dd)
    label(u,1.687,.042,"手紙・はがき" if n==-1 else "その他の郵便物",.037,0x243452,True)
    for i in range(6):
        box(u,1.606-i*.023,.32-(i%3)*.059,.005,.043,0x3c4552)
    box(u,1.624,.329,.008,.044,0x4074a6)
label(x,1.343,.015,"郵　便",.063,white,True)
label(x,1.251,.015,"〒",.104,white,True)
label(x,1.154,.016,"P O S T",.062,white)
for n in range(34):
    button(x+rng.uniform(-.448,.448),1.925+rng.uniform(0,.036),(.004,.004),.011,0x783d29)
for m in range(33):
    box(x-.435+m*.027,.718,.018,.235,.029,steel)
    box(x-.435+m*.027,.751,.011,.146,.037,black)
box(x,.73,1,.55,.009,0xaaa99f)
box(x,.974,.992,.029,.019,black)

for i,(material,(verts,polys)) in enumerate(batches.items()):
    mesh=bpy.data.meshes.new("Cabinet trim %d"%i)
    mesh.from_pydata(verts,[],polys)
    mesh.materials.append(material)
    mesh.update()
    obj=bpy.data.objects.new("Display",mesh)
    scene.collection.objects.link(obj)

# Reuse the existing wood material on a lit plank, with pores and wear.
wood=mat(0x52231d)
tree=wood.node_tree
shader=tree.nodes["Principled BSDF"]
uv=tree.nodes.new("ShaderNodeTexCoord")
uvmap=tree.nodes.new("ShaderNodeMapping")
uvmap.inputs["Scale"].default_value=(.48,.134,1.)
uvmap.inputs["Location"].default_value=(.011,.819,0.)
tree.links.new(uv.outputs["UV"],uvmap.inputs["Vector"])
for layer,check in [
    ("diff","9bc533313091ee71eaca5fa6334b71d27935d9d75311f64df6a53c28a67c435c"),
    ("nor_gl","a0f53740d77fc61aac01de0b7e1ae6109445d1756839f739ae31fdf10c9911f2")]:
    path=root/("painted_wooden_bench_"+layer+"_1k.jpg")
    if sha256(path.read_bytes()).hexdigest()!=check:
        raise ValueError("unexpected wood texture")
    tex=tree.nodes.new("ShaderNodeTexImage")
    tex.image=bpy.data.images.load(str(path))
    tree.links.new(uvmap.outputs[0],tex.inputs[0])
    if layer=="diff":
        tree.links.new(tex.outputs[0],shader.inputs["Base Color"])
    else:
        tex.image.colorspace_settings.name="Non-Color"
        normal=tree.nodes.new("ShaderNodeNormalMap")
        normal.inputs["Strength"].default_value=1.18
        tree.links.new(tex.outputs[0],normal.inputs["Color"])
        tree.links.new(normal.outputs["Normal"],shader.inputs["Normal"])
ops.mesh.primitive_plane_add(size=1,location=(3.5,-.011,.253), rotation=(radians(90),0,0))
obj=bpy.context.object
obj.scale.y=.52
obj.data.materials.append(wood)
scene.render.filepath=str(target)
ops.render.render(write_still=True)
