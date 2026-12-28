"""A small original Okinawan pierced concrete screen module in scene metres.
blender -b --factory-startup --python-exit-code 1 -P scripts/hana.py
Openings, recessed bevel, and depth are actual geometry in both passes.
"""

import bpy
import bmesh
import json
from math import sin, cos, tau
from pathlib import Path


# Blender Z up, +X along the screen. Millimetre coordinates ensure that
# the two returned sides of an aperture share all border vertices.
def build(proxy):
    mesh = bmesh.new()
    steps = 16 if proxy else 24
    rings = []
    profiles = (
        [
            ("edge", -0.062, 0),
            ("petal", -0.062, 0.002),
            ("petal", 0.062, 0.002),
            ("edge", 0.062, 0),
        ]
        if proxy
        else [
            ("edge", -0.062, 0),
            ("petal", -0.062, 0.006),
            ("petal", -0.054, 0),
            ("petal", 0.054, 0),
            ("petal", 0.062, 0.006),
            ("edge", 0.062, 0),
        ]
    )
    for profile, y, lip in profiles:
        loop = []
        for i in range(steps):
            a = i * tau / steps
            dx, dz = cos(a), sin(a)
            r = (
                0.198 / max(abs(dx), abs(dz))
                if profile == "edge"
                else 0.125 + 0.04 * cos(4 * a) + lip
            )
            loop.append(mesh.verts.new((round(dx * r, 3), y, round(dz * r, 3))))
        rings.append(loop)

    for k, loop in enumerate(rings):
        other = rings[(k + 1) % len(rings)]
        if proxy and k != 1:
            for i in range(2, steps, 4):
                j = (i + 4) % steps
                arc = [(i + k2) % steps for k2 in range(5)]
                if k == 0:
                    points = [loop[i], loop[j]] + [other[q] for q in reversed(arc)]
                elif k == 2:
                    points = [loop[q] for q in arc] + [other[j], other[i]]
                else:
                    points = [loop[i], loop[j], other[j], other[i]]
                mesh.faces.new(points)
            continue
        for i, vertex in enumerate(loop):
            nxt = (i + 1) % steps
            mesh.faces.new([vertex, loop[nxt], other[nxt], other[i]])

    if proxy:
        bmesh.ops.delete(
            mesh, geom=[v for v in mesh.verts if not v.link_faces], context="VERTS"
        )
    bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
    bmesh.ops.dissolve_degenerate(mesh, dist=0.00001, edges=list(mesh.edges))
    # The four sides of the square have no need for subdivisions in depth.
    # Dissolve those interior edges while retaining the openwork profile.
    outer = set(rings[0] + rings[-1])
    straight = [
        e
        for e in mesh.edges
        if all(v in outer for v in e.verts)
        and abs(e.verts[0].co.y - e.verts[1].co.y) > 0.1
        and e.calc_face_angle() < 0.001
    ]
    bmesh.ops.dissolve_edges(mesh, edges=straight, use_verts=proxy)
    bmesh.ops.triangulate(
        mesh, faces=list(mesh.faces), quad_method="SHORT_EDGE", ngon_method="BEAUTY"
    )
    mesh.verts.index_update()
    mesh.faces.index_update()
    mesh.normal_update()
    assert all(e.is_manifold and e.is_contiguous for e in mesh.edges)
    assert mesh.calc_volume(signed=True) > 0.008
    xyz = [
        [round(x * 1000), round(z * 1000), round(-y * 1000)]
        for x, y, z in [v.co for v in mesh.verts]
    ]
    tri = [[v.index for v in f.verts] for f in mesh.faces]
    assert all(len(t) == 3 for t in tri)
    assert len(xyz) == len(set(tuple(p) for p in xyz))
    print(
        "Pierced block:",
        len(xyz),
        "vertices,",
        len(tri),
        "triangles",
        round(mesh.calc_volume(), 4),
        "m^3",
    )
    mesh.free()
    return [xyz, tri]


near = build(False)
far = build(True)
assert len(far[1]) < len(near[1]) / 2
Path("drive/hana.json").write_text(json.dumps(near + far, separators=(",", ":")) + "\n")
