"""Generate the Aquarium Lounge and its browser asset pack with Blender 5."""
import json
import math
import os
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "public" / "lounge"
SOURCE = ROOT / "blender" / "aquarium-lounge.blend"
PROOFS = ROOT / "verification" / "cycles"
PACK.mkdir(parents=True, exist_ok=True)
PROOFS.mkdir(parents=True, exist_ok=True)
PI = math.pi
SUN = (10.5, 4.6, 2.0)
SUN_TARGET = (0, 0, -3.2)
HFOV = 75
VFOV = math.degrees(2 * math.atan(math.tan(math.radians(HFOV / 2)) * 9 / 16))
CAMERAS = [
    {"id": "entrance", "position": [-2.85, 1.64, 6.68], "target": [0.20, 2.03, -5.4]},
    {"id": "aquarium", "position": [-0.55, 1.57, 0.0], "target": [-1.30, 2.27, -7.0]},
    {"id": "window", "position": [-2.7, 1.65, 0.15], "target": [4.3, 1.66, -4.1]},
]
PROBES = [
    {"id": "lounge", "position": [-2, 1.75, 1.7], "min": [-7.5, 0, -7.75], "max": [7.5, 5.2, 7.0]},
    {"id": "window", "position": [4.15, 1.8, -2.4], "min": [-7.5, 0, -7.75], "max": [7.5, 5.2, 7.0]},
]
CALIBRATION = {"position": [0.92, 0.32, 0.8], "radius": 0.32}
ATLAS = {"floor": 768, "shell": 1536, "furnishings": 1024}
rng = random.Random(40387)
groups = {}
materials = {}
colliders = []


def xyz(v):
    return (v[0], -v[2], v[1])


def linear(hex_value):
    value = int(hex_value.strip("#"), 16)
    srgb = [(value >> shift & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c < .04045 else ((c + .055) / 1.055) ** 2.4 for c in srgb)


def mat(label, tint, rough=.5, metal=0, coat=0, emission=0):
    material = bpy.data.materials.new(label)
    material.diffuse_color = (*linear(tint), 1)
    material.use_nodes = True
    node = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    node.inputs["Base Color"].default_value = material.diffuse_color
    node.inputs["Roughness"].default_value = rough
    node.inputs["Metallic"].default_value = metal
    node.inputs["Coat Weight"].default_value = coat
    node.inputs["Coat Roughness"].default_value = min(.24, rough)
    if emission:
        node.inputs["Emission Color"].default_value = material.diffuse_color
        node.inputs["Emission Strength"].default_value = emission
    materials[label] = material
    return node


def palette():
    mat("Shell Porcelain", "F4F2DC", .31, coat=.2)
    mat("Window Recess", "CDD4A9", .45)
    mat("Warm Ceiling", "F3EDD3", .45)
    mat("Lime Terrazzo", "84A522", .24, coat=.44)
    mat("Ivory Terrazzo", "E7EBD3", .29, coat=.22)
    mat("Jade Glaze", "487529", .25, coat=.51)
    mat("Pistachio Trim", "ADC247", .29, coat=.35)
    mat("Chrome", "D4E1E3", .19, .97)
    mat("Brushed Alloy", "A8BFB2", .31, .76)
    mat("Pearl Upholstery", "EEE8CB", .41, coat=.13)
    mat("Upholstery Seam", "C6C09F", .57)
    mat("Sea Glass", "54A99C", .32, coat=.32)
    mat("Pool Dark", "105A59", .39)
    mat("Aquarium Rim", "CBDB4E", .22, coat=.65)
    mat("Tank Water", "32BED1", .34, emission=.7)
    mat("Aquarium Sand", "D5CE8B", .77)
    mat("Fish Gold", "F3A324", .28, .06, .4, .03)
    mat("Fish Pale", "F9D66B", .39, coat=.22, emission=.03)
    mat("Fish Fin", "ECA02C", .39, coat=.23)
    mat("Fish Iris", "6D4112", .34)
    mat("Fish Eye", "191309", .19)
    mat("Lamp Opal", "FFF4CD", .3, emission=2.2)
    mat("Ceramic", "E9E8CB", .38)
    mat("Leaf Olive", "668745", .57)
    mat("Leaf Bright", "85A04A", .51)
    mat("Leaf Forest", "30653E", .53)
    mat("Leaf Sage", "739467", .57)
    mat("Branch", "61513A", .81)
    mat("Earth", "485131", .93)
    mat("Meadow", "7EA648", .92)
    for index, tint in enumerate(["789E45", "84AA4D", "90B354", "689744", "9CB758"]):
        mat("Meadow " + str(index), tint, .92)
    glass = mat("Glass Aquatic", "D5F7DF", .072, coat=.18)
    glass.inputs["Transmission Weight"].default_value = 1
    glass.inputs["IOR"].default_value = 1.34


def register(obj, label, group=None):
    obj.data.materials.append(materials[label])
    if group:
        groups.setdefault(group, []).append(obj)
    return obj


def mesh(name, verts, faces, label, group=None, smooth=False):
    data = bpy.data.meshes.new(name + " Mesh")
    data.from_pydata([xyz(v) for v in verts], [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    for face in data.polygons:
        face.use_smooth = smooth
    return register(obj, label, group)


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def bevel(obj, width, segments=3):
    mod = obj.modifiers.new("Radius", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = .35
    activate(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    normal = obj.modifiers.new("Weighted surface normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True
    bpy.ops.object.modifier_apply(modifier=normal.name)
    return obj


def box(name, location, dimensions, label, width=0, group=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz(location))
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = xyz(dimensions)
    obj.scale.y = abs(obj.scale.y)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if width:
        bevel(obj, width)
    return register(obj, label, group)


def ellipsoid(name, location, scale, label, group=None, segments=28, rings=14):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=xyz(location))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (scale[0], scale[2], scale[1])
    for face in obj.data.polygons:
        face.use_smooth = True
    return register(obj, label, group)


def cylinder(name, location, radius, depth, label, group=None, width=.02, segments=64):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth, location=xyz(location))
    obj = bpy.context.object
    obj.name = name
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    if width:
        bevel(obj, width, 3)
    return register(obj, label, group)


def pipe(name, coords, thickness, label, group=None, closed=False, resolution=3):
    data = bpy.data.curves.new(name + " Curve", "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = thickness
    data.bevel_resolution = resolution
    data.use_fill_caps = True
    spline = data.splines.new("POLY")
    spline.points.add(len(coords) - 1)
    for point, coord in zip(spline.points, coords):
        point.co = (*xyz(coord), 1)
    spline.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    activate(obj)
    bpy.ops.object.convert(target="MESH")
    return register(bpy.context.object, label, group)


def oval_face(name, center, radii, label, group=None, segments=128):
    cx, y, cz = center
    rx, rz = radii
    verts = [(cx + rx * math.cos(2 * PI * i / segments), y, cz - rz * math.sin(2 * PI * i / segments)) for i in range(segments)]
    return mesh(name, verts, [tuple(range(segments))], label, group)


def radial_profile(name, cx, cy, segments, profile, label, group=None):
    verts = [(cx + r * math.cos(i * 2 * PI / segments), cy + r * math.sin(i * 2 * PI / segments), z)
             for r, z in profile for i in range(segments)]
    faces = []
    for j in range(len(profile) - 1):
        for i in range(segments):
            a = j * segments + i
            b = j * segments + (i + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    return mesh(name, verts, faces, label, group, True)


def window(u, y, depth):
    return (depth, y, u)


def portal(u, y, depth):
    return (u, y, depth)


def shutter(name, place, center, depth, half_width, spring, rise, bottom, ceiling, label, group, thickness=.18):
    counts = 36
    span = [(-half_width + .00001, spring)]
    span += [(half_width * math.cos(PI - PI * i / counts), spring + rise * math.sin(PI - PI * i / counts)) for i in range(1, counts)]
    span += [(half_width - .00001, spring)]
    coords = [place(center - half_width, bottom, depth), place(center - half_width, spring, depth)]
    coords += [place(center + u, y, depth) for u, y in span[1:-1]]
    coords += [place(center + half_width, spring, depth), place(center + half_width, bottom, depth)]
    v = []
    for layer in (-thickness / 2, thickness / 2):
        for u, y in span:
            v += [place(center + u, y, depth + layer), place(center + u, ceiling, depth + layer)]
    band = len(span) * 2
    faces = []
    for i in range(len(span) - 1):
        j = 2 * i
        faces.extend([(j, j + 1, j + 3, j + 2), (band + j + 2, band + j + 3, band + j + 1, band + j),
                      (j + 2, band + j + 2, band + j, j), (j + 1, band + j + 1, band + j + 3, j + 3)])
    if place is window:
        faces = [tuple(reversed(face)) for face in faces]
    mesh(name, v, faces, label, group)
    return coords


def collider(name, position, size):
    colliders.append({"id": name, "position": position, "size": size})


def architecture():
    box("Floor Foundation", (0, -.23, -.12), (15.5, .45, 16), "Ivory Terrazzo", .14, "shell")
    oval_face("Reflective Lime Inlay", (-.35, .005, -.28), (6.32, 7.32), "Lime Terrazzo", "floor")
    box("Roof Slab", (0, 5.3, -.4), (15.3, .56, 16.2), "Warm Ceiling", .35, "shell")
    box("Aquarium Back Wall", (0, 2.55, -8.13), (15.5, 5.4, .55), "Shell Porcelain", .25, "shell")
    box("West Wall", (-7.54, 2.6, -.2), (.55, 5.3, 16), "Shell Porcelain", .15, "shell")
    box("South Wall", (0, 2.6, 7.69), (15.4, 5.3, .4), "Shell Porcelain", .18, "shell")
    for x in (-7.24, 7.24):
        box("Glazed Skirt", (x, .12, -.35), (.19, .24, 15.1), "Jade Glaze", .055, "shell")
    box("Back Skirt", (0, .11, -7.82), (14.8, .22, .14), "Jade Glaze", .045, "shell")

    # The tall split arch reads as part of the shell as the opening camera moves.
    arch = shutter("Entry Arch Crown", portal, 0, 2.82, 4.67, 1.67, 2.11, .02, 5.22,
                   "Shell Porcelain", "shell", .48)
    for x in (-6.13, 6.13):
        box("Entry Arch Pier", (x, 2.68, 2.82), (2.92, 5.35, .49), "Shell Porcelain", .20, "shell")
    pipe("Entry Arch Enamel Edge", arch, .085, "Jade Glaze", "shell")
    pipe("Entry Arch Rounded Edge", [(x, y, z + .26) for x, y, z in arch], .145, "Shell Porcelain", "shell")
    pipe("Entry Arch Inlay", [(x * 1.025, y * 1.02 + .055, z + .275) for x, y, z in arch], .035, "Pistachio Trim", "shell")
    for x in (-6.12, 6.12):
        collider("entry pier " + str(x), (x, 2.55, 2.82), (2.9, 5.1, .48))

    for i, z in enumerate((-6.35, -3.48, -.61, 2.26, 5.13)):
        outline = shutter("East Arch Head " + str(i), window, z, 7.39, 1.245, 3.54, .96, .27, 5.34,
                          "Shell Porcelain", "shell", .44)
        pipe("Window Interior Bullnose " + str(i), [(x - .19, y, pz) for x, y, pz in outline],
             .075, "Shell Porcelain", "shell", True)
        pipe("Window Metal Gasket " + str(i), [(x - .084, y + .006, pz) for x, y, pz in outline],
             .020, "Brushed Alloy", "shell", True)
        box("Window Transom " + str(i), (7.41, 3.56, z), (.09, .036, 2.49), "Brushed Alloy", .01, "shell")
        box("Window Sill " + str(i), (7.37, .19, z), (.71, .23, 2.86), "Shell Porcelain", .075, "shell")
        if i < 4:
            box("Window Pier " + str(i), (7.41, 2.63, z + 1.435), (.62, 5.25, .40), "Shell Porcelain", .12, "shell")
    for z in (-7.8, 6.57):
        box("Window End Pier", (7.41, 2.66, z), (.64, 5.3, .47), "Shell Porcelain", .12, "shell")
    box("East End Wall", (7.43, 2.62, 7.14), (.61, 5.34, 1.2), "Shell Porcelain", .12, "shell")

    # Recessed soffit lighting and curved architectural details.
    for x in (-6.1, 5.95):
        pipe("Ceiling Cove Light", [(x, 4.993, -7.0), (x, 4.993, 3.95)], .032, "Lamp Opal", "shell")
        box("Ceiling Wing", (x, 4.99, -1.4), (.40, .17, 11.5), "Shell Porcelain", .081, "shell")
    for z in (-6.69, -3.4, .48, 3.0):
        cylinder("Ceiling Recess Trim", (0.4, 4.99, z), .14, .035, "Brushed Alloy", "shell", .01, 32)
        cylinder("Ceiling Recess Light", (0.4, 4.963, z), .094, .024, "Lamp Opal", "shell", .01, 24)
    for x, y, z in [(2.56, 3.6, -5.21), (3.28, 4.04, -5.5)]:
        pipe("Pendant Suspension", [(x, 5, z), (x, y, z)], .012, "Brushed Alloy", "furnishings")
        ellipsoid("Turquoise Pendant", (x, y, z), (.31, .245, .31), "Sea Glass", "furnishings")
        cylinder("Pendant Opal Lens", (x, y - .206, z), .16, .061, "Lamp Opal", "furnishings", .022)
    for x in (-7.36, 7.36):
        collider("perimeter " + str(x), (x, 2.6, -.32), (.30, 5.2, 15.7))
    for z in (-7.68, 7.49):
        collider("perimeter " + str(z), (0, 2.6, z), (15, 5.2, .27))
    collider("foundation", (0, -.2, -.2), (15.25, .4, 15.6))


def arc_segment(name, cx, cz, angle_start, angle_end, yc, radius, width, height, label, group, squish=1):
    count = 18
    profile_count = 20
    verts = []
    for i in range(count + 1):
        t = i / count
        a = math.radians(angle_start + (angle_end - angle_start) * t)
        end_rounding = .62 + .38 * min(1, math.sin(PI * t) * 6)
        for k in range(profile_count):
            p = 2 * PI * k / profile_count
            sp = math.copysign(abs(math.sin(p)) ** .52, math.sin(p))
            cp = math.copysign(abs(math.cos(p)) ** .52, math.cos(p))
            r = radius + width * cp * end_rounding / 2
            verts.append((cx + r * math.cos(a), yc + height * sp * end_rounding / 2, cz + r * math.sin(a) * squish))
    faces = []
    for i in range(count):
        for j in range(profile_count):
            a = i * profile_count + j
            b = i * profile_count + (j + 1) % profile_count
            faces.append((a, b, b + profile_count, a + profile_count))
    faces.extend([tuple(range(profile_count - 1, -1, -1)), tuple(range(count * profile_count, (count + 1) * profile_count))])
    return mesh(name, verts, faces, label, group, True)


def sofa(name, cx, cz, radius, start, end, cushions, accent="Pearl Upholstery"):
    group = "furnishings"
    arc_segment(name + " Floating Plinth", cx, cz, start, end, .235, radius, .99, .39, "Shell Porcelain", group)
    arc_segment(name + " Paired Recess", cx, cz, start + 2, end - 2, .11, radius, .81, .14, "Jade Glaze", group)
    spacing = (end - start) / cushions
    for i in range(cushions):
        a = start + i * spacing
        b = a + spacing
        arc_segment(name + " Seat " + str(i), cx, cz, a + .4, b - .4, .455, radius - .12, .92, .26, accent, group)
        arc_segment(name + " Back " + str(i), cx, cz, a + .25, b - .25, .73, radius + .36, .38, .75, accent, group)
        middle = math.radians((a + b) / 2)
        collider(name + " section " + str(i), (cx + radius * math.cos(middle), .36, cz + radius * math.sin(middle)), (.79, .72, .80))
    for angle in (start + 2, end - 2):
        a = math.radians(angle)
        ellipsoid(name + " End Cushion", (cx + radius * math.cos(a), .61, cz + radius * math.sin(a)), (.30, .39, .32), accent, group)


def table(name, x, z, radius=.62):
    g = "furnishings"
    cylinder(name + " Foot", (x, .038, z), radius * .57, .065, "Brushed Alloy", g, .025)
    cylinder(name + " Stem", (x, .255, z), .063, .45, "Chrome", g)
    cylinder(name + " Porcelain Top", (x, .511, z), radius, .09, "Shell Porcelain", g, .036)
    cylinder(name + " Turquoise Inset", (x, .555, z), radius * .84, .012, "Sea Glass", g, .005)
    collider(name, (x, .28, z), (radius * 1.8, .56, radius * 1.8))


def leaf(name, start, tip, width, label, group=None):
    a, b = Vector(start), Vector(tip)
    direction = b - a
    side = direction.cross(Vector((0, 1, 0))).normalized() * width
    if side.length < .00001:
        side = Vector((width, 0, 0))
    verts = [tuple(a)]
    for t, w in ((.19, .62), (.43, 1), (.69, .84), (.86, .44)):
        ridge = a.lerp(b, t) + Vector((0, math.sin(t * PI) * width * .42, 0))
        verts.extend([tuple(ridge - side * w), tuple(ridge), tuple(ridge + side * w)])
    verts.append(tuple(b))
    faces = [(0, 1, 2), (0, 2, 3)]
    for i in range(3):
        j = 1 + i * 3
        faces.extend([(j, j + 3, j + 4, j + 1), (j + 1, j + 4, j + 5, j + 2)])
    faces.extend([(10, 13, 11), (11, 13, 12)])
    obj = mesh(name, verts, faces, label, group, True)
    # Foliage is double sided in the browser. The folded geometry catches distinct highlights.
    return obj


def plant(name, x, y, z, scale, pot=True):
    if pot:
        pot_radius = .18 * scale
        stem_base = y + .25 * scale
        for suffix, radius, depth, pos, material in [
            ("Vase", pot_radius, .27 * scale, y + .136 * scale, "Ceramic"),
            ("Soil", pot_radius * .86, .015 * scale, stem_base + .018, "Earth"),
        ]:
            cylinder(name + " " + suffix, (x, pos, z), radius, depth, material, "furnishings", min(.036, .025 * scale), 32)
    else:
        stem_base = y
    for i in range(19):
        t = i * 2.39996 + rng.uniform(-.3, .3)
        spread = rng.uniform(.12, .42) * scale * (1 - .42 * (i / 19))
        height = (.12 + i * .029 + rng.uniform(0, .14)) * scale
        start = (x + math.cos(t) * spread * .32, stem_base + height * .49, z + math.sin(t) * spread * .32)
        tip = (x + math.cos(t) * spread, stem_base + height, z + math.sin(t) * spread)
        pipe(name + " Stem", [(x, stem_base, z), start], .012 * scale, "Branch", "furnishings", resolution=1)
        leaf(name + " Folded Leaf", start, tip, rng.uniform(.07, .135) * scale,
             rng.choice(("Leaf Olive", "Leaf Bright", "Leaf Forest", "Leaf Sage")), "furnishings")


def furnishings():
    sofa("Pearl Sectional", -3.28, .78, 1.73, 72, 221, 5)
    sofa("Window Sectional", 3.64, -2.27, 1.47, -50, 94, 4)
    table("Main Coffee Table", -3.04, .40, .62)
    table("Window Coffee Table", 3.61, -2.48, .55)
    plant("Coffee Table Fern", -3.12, .563, .36, .55)
    plant("Coffee Table Plant", 3.54, .563, -2.42, .48)
    plant("Window Bird of Paradise", 5.92, 0, -5.8, 2.50)
    plant("West Rubber Plant", -5.95, 0, -.95, 2.2)
    plant("Rear Broadleaf", -4.38, .02, -6.07, 1.65)
    collider("large window planter", (5.92, .33, -5.8), (.84, .66, .84))
    collider("west planter", (-5.95, .27, -.95), (.73, .54, .73))

    z = -4.0
    box("West Built-in Plinth", (-6.78, .17, z), (1.13, .33, 3.3), "Shell Porcelain", .15, "furnishings")
    box("West Built-in Cushion", (-6.77, .39, z), (1.07, .25, 3.25), "Sea Glass", .12, "furnishings")
    collider("wall bench", (-6.78, .27, z), (1.12, .54, 3.25))


def aquarium():
    cx, cy = -1.19, 2.38
    radial_profile("Aquarium Porcelain Surround", cx, cy, 128,
                   [(2.49, -7.86), (2.49, -7.72), (2.45, -7.50), (2.38, -7.39), (2.29, -7.37),
                    (2.20, -7.40), (2.14, -7.50), (2.10, -7.68)], "Shell Porcelain", "shell")
    radial_profile("Aquarium Jade Surround", cx, cy, 128,
                   [(2.36, -7.39), (2.30, -7.29), (2.24, -7.25), (2.16, -7.27), (2.10, -7.36),
                    (2.02, -7.44), (1.96, -7.43), (1.87, -7.33), (1.81, -7.30), (1.78, -7.38)],
                   "Jade Glaze", "shell")
    radial_profile("Aquarium Sculpted Lip", cx, cy, 128,
                   [(1.91, -7.40), (1.86, -7.31), (1.81, -7.27), (1.76, -7.29), (1.73, -7.37),
                    (1.73, -7.52)], "Aquarium Rim", "shell")
    radial_profile("Aquarium Inner Gasket", cx, cy, 128,
                   [(1.755, -7.37), (1.733, -7.365), (1.718, -7.39), (1.712, -7.44)], "Brushed Alloy", "shell")
    radial_profile("Aquarium Light Ring", cx, cy, 128,
                   [(1.73, -7.52), (1.70, -7.49), (1.67, -7.51), (1.66, -7.55)], "Tank Water")
    radial_profile("Tank Background", cx, cy, 128,
                   [(1.727, -7.50), (1.70, -7.70), (1.54, -7.96), (1.16, -8.10), (.55, -8.14), (.001, -8.145)],
                   "Tank Water")
    radial_profile("Aquarium Glass", cx, cy, 128,
                   [(1.73, -7.422), (1.42, -7.352), (1.0, -7.311), (.52, -7.292), (.001, -7.285)],
                   "Glass Aquatic")
    box("Aquarium Floating Ledge", (cx, .28, -7.55), (4.45, .31, .64), "Shell Porcelain", .14, "shell")
    for i in range(25):
        x = cx + rng.uniform(-1.3, 1.30)
        y = cy - math.sqrt(1.60 ** 2 - (x - cx) ** 2) + rng.uniform(.00, .12)
        z = rng.uniform(-7.94, -7.59)
        size = rng.uniform(.049, .17)
        ellipsoid("Aquarium Gravel", (x, y, z), (size, size * .48, size * .85),
                  rng.choice(("Aquarium Sand", "Pool Dark", "Sea Glass")), segments=12, rings=8)
    for i in range(8):
        x = cx + rng.uniform(-1.27, 1.27)
        y = cy - math.sqrt(1.62 ** 2 - (x - cx) ** 2)
        z = rng.uniform(-7.96, -7.71)
        for j in range(4):
            leaf("Aquatic Leaf", (x, y, z),
                 (x + rng.uniform(-.23, .23), y + rng.uniform(.18, .7), z + rng.uniform(-.09, .10)),
                 rng.uniform(.022, .075), rng.choice(("Leaf Forest", "Sea Glass", "Leaf Bright")))
    for i, (x, y, z, size) in enumerate([(-1.15, 2.72, -7.53, 1.24), (-.62, 1.93, -7.72, .69), (-1.90, 2.02, -7.68, .52)]):
        fish(i, (x, y, z), size)
    collider("aquarium ledge", (cx, .48, -7.48), (4.5, .96, .43))


def fish(index, pos, size):
    root = bpy.data.objects.new("Goldfish " + str(index), None)
    root.location = xyz(pos)
    root.scale = (size, size, size)
    bpy.context.collection.objects.link(root)
    parts = [
        ellipsoid("Goldfish Body", (-.033, .012, 0), (.290, .149, .110), "Fish Gold"),
        ellipsoid("Goldfish Cheek", (-.206, .006, .018), (.102, .105, .085), "Fish Pale", segments=20, rings=12),
        ellipsoid("Goldfish Eye Iris", (-.224, .048, .098), (.043, .042, .022), "Fish Iris", segments=16),
        ellipsoid("Goldfish Eye Pupil", (-.238, .054, .111), (.021, .024, .016), "Fish Eye", segments=16),
    ]
    tail = bpy.data.objects.new("Fish Tail Pivot " + str(index), None)
    bpy.context.collection.objects.link(tail)
    tail.parent = root
    tail.location = xyz((.19, 0, 0))
    fin("Upper caudal fin", [
        (0, 0, 0), (.117, .036, -.014), (.26, .145, .022), (.403, .239, -.038), (.395, .175, -.008),
        (.342, .100, .027), (.239, .030, .014), (.104, -.035, 0),
    ]).parent = tail
    fin("Lower caudal fin", [
        (0, 0, 0), (.119, -.06, .017), (.207, -.155, .04), (.371, -.203, -.028), (.342, -.121, -.018),
        (.261, -.043, .032), (.123, .019, .025),
    ]).parent = tail
    parts.append(fin("Goldfish Dorsal Fin", [
        (-.143, .107, 0), (-.08, .208, -.009), (-.027, .251, -.008), (.074, .206, -.014),
        (.143, .153, .001), (.199, .075, .002),
    ], "Fish Pale"))
    parts.append(fin("Goldfish Pectoral Fin", [
        (-.18, -.017, .075), (-.076, -.058, .128), (.088, -.138, .148),
        (.041, -.153, .160), (-.04, -.136, .105), (-.115, -.079, .078),
    ]))
    for part in parts:
        part.parent = root
    root.rotation_euler[2] = .11 if index % 2 else -.14


def fin(name, outline, label="Fish Fin"):
    center = tuple(sum(p[axis] for p in outline) / len(outline) + (.024 if axis == 2 else 0)
                   for axis in range(3))
    verts = [*outline, center]
    count = len(outline)
    faces = [(count, i, (i + 1) % count) for i in range(count)]
    return mesh(name, verts, faces, label, smooth=True)


def terrain():
    count = 68
    verts = []
    faces = []
    for zi in range(count):
        z = -84 + zi * 2.55
        for xi in range(count):
            x = -74 + xi * 2.55
            distance = max(0, abs(x) - 6, abs(z) - 6)
            weight = min(1, distance / 18)
            y = -.24 + weight * (1.18 + 1.08 * math.sin(x * .16 + z * .05) +
                                         .92 * math.cos(z * .21 - x * .07) +
                                         .33 * math.sin(z * .44 + x * .29))
            if -8 < x < 8 and -8.7 < z < 8:
                y = -.44
            verts.append((x, y, z))
    for zi in range(count - 1):
        for xi in range(count - 1):
            a = zi * count + xi
            faces.append((a, a + count, a + count + 1, a + 1))
    lawn = mesh("Rolling Meadow", verts, faces, "Meadow", smooth=True)
    colors = ("789E45", "84AA4D", "90B354", "689744", "9CB758")
    attribute = lawn.data.color_attributes.new(name="MeadowTint", type="FLOAT_COLOR", domain="POINT")
    for i, (x, y, z) in enumerate(verts):
        c = linear(colors[round(2 + 1.8 * math.sin(x * .37 + math.sin(z * .25) * 2.1) * math.cos(z * .31))])
        tint = linear("7EA648")
        attribute.data[i].color = (*(c[j] / tint[j] for j in range(3)), 1)
    lawn.data.color_attributes.active_color = attribute
    meadow = materials["Meadow"]
    nodes = meadow.node_tree.nodes
    base = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    vertex = nodes.new("ShaderNodeVertexColor")
    vertex.layer_name = attribute.name
    mix = nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1
    mix.inputs[1].default_value = meadow.diffuse_color
    meadow.node_tree.links.new(vertex.outputs["Color"], mix.inputs[2])
    meadow.node_tree.links.new(mix.outputs[0], base.inputs["Base Color"])
    # glTF exports the vertex colors and recovers the material tint from the manifest.
    for x, z, height in [(16,-19,5.8), (19, 4.1, 4.4), (21, -21, 6.4), (19, 13, 5.9), (27, -11, 5.2),
                         (30, 7, 6.2), (37, -28, 6.3), (35, 16, 6.5), (44, -22, 7.5), (46, 5, 5.5),
                         (51, 16, 7.2), (25, 24, 5.7), (15, -29, 5.2), (31, -39, 6.7), (39, 41, 7.3)]:
        tree(x, z, height)
    meadow_grass()


def tree(x, z, height):
    pipe("Meadow Trunk", [(x,.1,z),(x-.12,height*.33,z),(x+.08,height*.61,z-.08),(x+.3,height*.88,z)],
         height*.022, "Branch", resolution=2)
    canopy_blades = {label: ([], []) for label in ("Leaf Olive", "Leaf Bright", "Leaf Forest", "Leaf Sage")}
    for i in range(10):
        a = i * 2.39996
        r = rng.uniform(.11,.31) * height
        h = height * (.44 + .049 * i)
        p = (x + math.cos(a) * r, h + .36, z + math.sin(a) * r)
        pipe("Meadow Bough", [(x, h*.73,z),p], height*.0085, "Branch", resolution=1)
        for j in range(7):
            offset = [rng.uniform(-.18,.18)*height for _ in range(3)]
            size = rng.uniform(.054,.104)*height
            canopy = ellipsoid("Meadow Crown", (p[0]+offset[0],p[1]+offset[1],p[2]+offset[2]),
                               (size, size*.82, size), rng.choice(("Leaf Olive", "Leaf Bright", "Leaf Forest", "Leaf Sage")),
                               segments=12, rings=8)
            for v in canopy.data.vertices:
                v.co *= rng.uniform(.78, 1.22)
            clump = tuple(p[k] + offset[k] for k in range(3))
            verts, faces = canopy_blades[canopy.data.materials[0].name]
            for _ in range(17):
                phi = rng.uniform(0, PI * 2)
                y = rng.uniform(-1, 1)
                horizontal = math.sqrt(1 - y * y)
                direction = Vector((horizontal * math.cos(phi), y, horizontal * math.sin(phi)))
                center = Vector(clump) + direction * size * rng.uniform(.70, 1.36)
                lay = Vector((-math.sin(phi), rng.uniform(-.5, .5), math.cos(phi))).normalized()
                blade = rng.uniform(.09, .21)
                a = len(verts)
                verts.extend([tuple(center - direction * blade), tuple(center - lay * blade * .49),
                              tuple(center + direction * blade * 1.3), tuple(center + lay * blade * .54)])
                faces.append((a, a+1, a+2, a+3))
    for label, (verts, faces) in canopy_blades.items():
        mesh("Meadow Crown Foliage", verts, faces, label, smooth=True)


def meadow_grass():
    for band, count in enumerate((4300, 4000, 3900)):
        vertices = []
        faces = []
        for i in range(count):
            x = rng.uniform(7.9 + band * 8, 16.4 + band * 10)
            z = rng.uniform(-19, 15)
            distance = max(0, abs(x) - 6, abs(z) - 6)
            weight = min(1, distance / 18)
            y = -.24 + weight * (1.18 + 1.08 * math.sin(x * .16 + z * .05) +
                                 .92 * math.cos(z * .21 - x * .07) + .33 * math.sin(z * .44 + x * .29))
            tall = rng.uniform(.13, .43) * (1 if band == 0 else 1.6)
            a = rng.uniform(0, PI * 2)
            dx = math.cos(a) * .037
            dz = math.sin(a) * .037
            first = len(vertices)
            vertices.extend([(x-dx,y-.10,z-dz),(x+dx,y-.10,z+dz),
                             (x+dx*1.3,y+tall*.49,z+dz*.5),(x+dx*3.8,y+tall,z+dz*1.4)])
            faces.extend([(first,first+1,first+2),(first,first+2,first+3)])
        mesh("Meadow Grass " + str(band), vertices, faces, "Meadow " + str(1 + band), smooth=True)


def batch_named(prefixes, name):
    objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.name.startswith(prefixes)]
    if not objects:
        return
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = name


def light(name, position, target, energy, kind="AREA", size=5, tint="FFFFFF"):
    light_data = bpy.data.lights.new(name, kind)
    light_data.energy = energy
    light_data.color = linear(tint)
    if kind == "SUN":
        light_data.angle = math.radians(2.3)
    else:
        light_data.shape = "DISK"
        light_data.size = size
    obj = bpy.data.objects.new(name, light_data)
    bpy.context.collection.objects.link(obj)
    obj.location = xyz(position)
    obj.rotation_euler = (Vector(xyz(target)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


def camera(name, position, target=None):
    data = bpy.data.cameras.new(name)
    data.lens_unit = "FOV"
    data.angle = math.radians(HFOV)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = xyz(position)
    if target:
        obj.rotation_euler = (Vector(xyz(target)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = obj
    return obj


def set_world():
    world = bpy.data.worlds.new("Blue Daylight")
    world.use_nodes = True
    nodes = world.node_tree.nodes
    background = next(n for n in nodes if n.type == "BACKGROUND")
    bg = nodes.new("ShaderNodeTexSky")
    bg.sky_type = "MULTIPLE_SCATTERING"
    bg.sun_disc = False
    direction = Vector(xyz(SUN)) - Vector(xyz(SUN_TARGET))
    bg.sun_elevation = math.atan2(direction.z, math.hypot(direction.x, direction.y))
    bg.sun_rotation = math.atan2(direction.y, direction.x)
    world.node_tree.links.new(bg.outputs["Color"], background.inputs["Color"])
    background.inputs["Strength"].default_value = .58

    # A directional, softly clouded blue dome remains visible behind the real sky illumination.
    coord = nodes.new("ShaderNodeTexCoord")
    separate = nodes.new("ShaderNodeSeparateXYZ")
    world.node_tree.links.new(coord.outputs["Normal"], separate.inputs[0])
    gradient = nodes.new("ShaderNodeMapRange")
    gradient.inputs["From Min"].default_value = -.12
    gradient.inputs["From Max"].default_value = .45
    world.node_tree.links.new(separate.outputs["Z"], gradient.inputs[0])
    tint = nodes.new("ShaderNodeMixRGB")
    tint.inputs[1].default_value = (*linear("9FCCE9"), 1)
    tint.inputs[2].default_value = (*linear("227BCC"), 1)
    world.node_tree.links.new(gradient.outputs[0], tint.inputs[0])
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 5.4
    noise.inputs["Detail"].default_value = 4.2
    noise.inputs["Roughness"].default_value = .57
    world.node_tree.links.new(coord.outputs["Normal"], noise.inputs["Vector"])
    white = nodes.new("ShaderNodeValToRGB")
    white.color_ramp.elements[0].position = .54
    white.color_ramp.elements[1].position = .72
    world.node_tree.links.new(noise.outputs["Fac"], white.inputs[0])
    clouds = nodes.new("ShaderNodeMixRGB")
    world.node_tree.links.new(white.outputs["Color"], clouds.inputs[0])
    world.node_tree.links.new(tint.outputs[0], clouds.inputs[1])
    clouds.inputs[2].default_value = (1.48, 1.56, 1.73, 1)
    sky_dome = nodes.new("ShaderNodeBackground")
    sky_dome.inputs["Strength"].default_value = 1.42
    world.node_tree.links.new(clouds.outputs[0], sky_dome.inputs[0])
    path = nodes.new("ShaderNodeLightPath")
    mix = nodes.new("ShaderNodeMixShader")
    output = next(n for n in nodes if n.type == "OUTPUT_WORLD")
    world.node_tree.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
    world.node_tree.links.new(background.outputs[0], mix.inputs[1])
    world.node_tree.links.new(sky_dome.outputs[0], mix.inputs[2])
    world.node_tree.links.new(mix.outputs[0], output.inputs["Surface"])
    bpy.context.scene.world = world


def create_atlas(group):
    objects = groups[group]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    active = objects[0]
    bpy.context.view_layer.objects.active = active
    bpy.ops.object.join()
    active.name = "Baked " + group.capitalize()
    if not active.data.uv_layers:
        active.data.uv_layers.new(name="UVMap")
    active.data.uv_layers.new(name="Lightmap", do_init=False)
    active.data.uv_layers.active_index = 1
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(65), island_margin=.014, area_weight=.13)
    bpy.ops.object.mode_set(mode="OBJECT")
    active.data.uv_layers.active_index = 0
    active.data.uv_layers[0].active_render = True


def build():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    palette()
    architecture()
    furnishings()
    aquarium()
    terrain()
    batch_named(("Meadow Crown", "Meadow Trunk", "Meadow Bough"), "Landscape Trees")
    batch_named(("Aquarium Gravel", "Aquatic Leaf"), "Aquarium Planting")
    ellipsoid("Calibration Sphere", CALIBRATION["position"], (.32, .32, .32), "Chrome", segments=48, rings=24)
    for name in ATLAS:
        create_atlas(name)
    set_world()
    light("Sun", SUN, SUN_TARGET, 2.15, "SUN", tint="FFF2CF")
    light("Bounced Window Light", (5.9, 3.3, -1.6), (-3, 1.0, -2.2), 425, size=5, tint="C6E6F9")
    light("Aquarium Fill", (-1.19, 2.9, -7.21), (-1.1, 1.8, -7.8), 22, size=1.5, tint="62DBFC")
    for shot in CAMERAS:
        camera("Camera " + shot["id"], shot["position"], shot["target"])
    bpy.context.scene.camera = bpy.data.objects["Camera entrance"]
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene["asset_colliders"] = json.dumps(colliders)
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE), compress=True)
    print("Built editable scene", SOURCE, flush=True)


def bake():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    from array import array
    import numpy as np

    scene.cycles.samples = int(os.environ.get("FRUTIGER_BAKE_SAMPLES", "52"))
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.render.bake.use_clear = True
    scene.render.bake.margin = 12
    bpy.data.objects["Calibration Sphere"].hide_render = True
    denoiser = create_lightmap_denoiser(scene.camera)
    sun = bpy.data.objects["Sun"]
    for group, size in ATLAS.items():
        obj = bpy.data.objects["Baked " + group.capitalize()]
        activate(obj)
        image = bpy.data.images.new("Staging " + group, size, size, alpha=False, float_buffer=True)
        image.colorspace_settings.name = "Linear Rec.709"
        assignments = []
        for material in obj.data.materials:
            if not material or any(material == entry[0] for entry in assignments):
                continue
            nodes = material.node_tree.nodes
            old = nodes.active
            node = nodes.new("ShaderNodeTexImage")
            node.image = image
            nodes.active = node
            assignments.append((material, old, node))
        print("Baking", group, size, flush=True)
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"}, uv_layer="Lightmap", margin=12)
        first = array("f", [0]) * len(image.pixels)
        image.pixels.foreach_get(first)
        sun.hide_render = True
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT"}, uv_layer="Lightmap", margin=12)
        sun.hide_render = False
        second = array("f", [0]) * len(image.pixels)
        image.pixels.foreach_get(second)
        combined = np.frombuffer(first, dtype=np.float32) + np.frombuffer(second, dtype=np.float32)
        combined[3::4] = 1.0
        image.pixels.foreach_set(combined)
        image.update()
        denoise_lightmap(denoiser, image, PACK / ("gi-" + group + ".exr"))
        print("Lightmap peak", group, float(combined[0::4].max()), flush=True)
        for material, old, node in assignments:
            nodes = material.node_tree.nodes
            nodes.remove(node)
            nodes.active = old
        bpy.data.images.remove(image)
    bpy.data.objects["Calibration Sphere"].hide_render = False
    bpy.data.scenes.remove(denoiser)


def create_lightmap_denoiser(camera_object):
    scene = bpy.data.scenes.new("Lightmap denoising")
    scene.collection.objects.link(camera_object)
    scene.camera = camera_object
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_percentage = 100
    settings = scene.render.image_settings
    settings.file_format = "OPEN_EXR"
    settings.color_mode = "RGB"
    settings.color_depth = "16"
    settings.exr_codec = "ZIP"

    tree = bpy.data.node_groups.new("HDR lightmap denoise", "CompositorNodeTree")
    scene.compositing_node_group = tree
    inputs = tree.nodes.new("CompositorNodeImage")
    inputs.name = "Atlas"
    denoise = tree.nodes.new("CompositorNodeDenoise")
    denoise.inputs["HDR"].default_value = True
    output = tree.nodes.new("NodeGroupOutput")
    socket = tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    tree.links.new(inputs.outputs["Image"], denoise.inputs["Image"])
    tree.links.new(denoise.outputs["Image"], output.inputs[socket.identifier])
    return scene


def denoise_lightmap(scene, image, output):
    scene.compositing_node_group.nodes["Atlas"].image = image
    scene.render.resolution_x, scene.render.resolution_y = image.size[:]
    temporary = output.with_name(output.stem + "-staging.exr")
    scene.render.filepath = str(temporary)
    bpy.ops.render.render(scene=scene.name, write_still=True)
    temporary.replace(output)
    scene.compositing_node_group.nodes["Atlas"].image = None


def export():
    scene = bpy.context.scene
    bpy.ops.export_scene.gltf(filepath=str(PACK / "lounge.glb"), export_format="GLB",
                             export_cameras=False, export_lights=False, export_yup=True,
                             export_materials="EXPORT", export_texcoords=True, export_normals=True,
                             export_animations=False, export_extras=False, export_vertex_color="ACTIVE")
    floor = "Baked Floor"
    manifest = {
        "version": 1, "model": "lounge.glb", "environment": "sky.exr",
        "cameras": [dict(shot, fov=VFOV) for shot in CAMERAS], "spawn": "entrance",
        "sun": {"position": SUN, "target": SUN_TARGET, "intensity": 2.15, "color": "#fff2cf"},
        "baked": [{"object": "Baked " + group.capitalize(), "map": "gi-" + group + ".exr"} for group in ATLAS],
        "reflector": {"object": floor, "position": [0, .005, 0]},
        "probes": [dict(p, map="probe-" + p["id"] + ".exr") for p in PROBES],
        "colliders": json.loads(scene["asset_colliders"]),
        "sphere": dict(CALIBRATION, object="Calibration Sphere"),
        "materials": {m.name: list(m.diffuse_color)[:3] for m in bpy.data.materials if m.use_nodes},
    }
    (PACK / "scene.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("Exported manifest and GLB", flush=True)


def panorama(name, position, width, height, *, world_only=False):
    scene = bpy.context.scene
    cam = camera("Temporary Probe", position, (position[0]-1, position[1], position[2]))
    # Cycles longitude zero and Three equirectangular +X have a half-turn offset.
    cam.data.type = "PANO"
    cam.data.panorama_type = "EQUIRECTANGULAR"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    old = []
    for obj in scene.objects:
        if obj.name == "Calibration Sphere" or (world_only and obj.type == "MESH"):
            old.append((obj, obj.hide_render))
            obj.hide_render = True
    scene.cycles.samples = int(os.environ.get("FRUTIGER_PROBE_SAMPLES", "10"))
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "16"
    scene.render.filepath = str(PACK / name)
    bpy.ops.render.render(write_still=True)
    for obj, hide in old:
        obj.hide_render = hide
    bpy.data.objects.remove(cam, do_unlink=True)


def reference():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    panorama("sky.exr", (0, 10, 0), 1024, 512, world_only=True)
    for probe in PROBES:
        panorama("probe-" + probe["id"] + ".exr", probe["position"], 512, 256)
    scene.cycles.samples = int(os.environ.get("FRUTIGER_REFERENCE_SAMPLES", "28"))
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_depth = "8"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = int(os.environ.get("FRUTIGER_REFERENCE_SCALE", "100"))
    for shot in CAMERAS:
        scene.camera = bpy.data.objects["Camera " + shot["id"]]
        scene.render.filepath = str(PROOFS / (shot["id"] + ".png"))
        print("Rendering", shot["id"], flush=True)
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    stage = sys.argv[sys.argv.index("--") + 1]
    if stage in {"all", "build"}:
        build()
    else:
        bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
    if stage in {"all", "export"}:
        export()
    if stage in {"all", "bake"}:
        bake()
    if stage in {"all", "reference"}:
        reference()
