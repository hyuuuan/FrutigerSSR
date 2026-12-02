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
    {"id": "gallery", "position": [-13.08, 1.64, 4.0], "target": [-17.3, 2.00, -5.35]},
    {"id": "suite", "position": [-1.99, 1.64, 9.1], "target": [.58, 2.06, 18.3]},
]
PROBES = [
    {"id": "lounge", "position": [-2, 1.75, 1.7], "min": [-7.5, 0, -7.75], "max": [7.5, 5.2, 7.0]},
    {"id": "window", "position": [4.15, 1.8, -2.4], "min": [-7.5, 0, -7.75], "max": [7.5, 5.2, 7.55]},
    {"id": "gallery", "position": [-16.25, 1.86, .1], "min": [-22.65, 0, -7.81], "max": [-7.39, 5.2, 7.49]},
    {"id": "suite", "position": [.1, 1.77, 14.25], "min": [-7.4, 0, 7.46], "max": [7.4, 5.2, 19.6]},
]
CALIBRATION = {"position": [0.92, 0.32, 0.8], "radius": 0.32}
ATLAS = {"floor": 768, "shell": 2048, "windows": 2048, "furnishings": 2048, "gallery": 1536,
         "galleryfloor": 768, "suite": 1536, "suitefloor": 768}
PADDED_ATLASES = {"shell", "windows", "furnishings"}
MEADOW_SHADES = ("4EAB20", "66C727", "83E735")
GRASS_SHADES = ("60BD28", "71D12C", "7DDA34")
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
    mat("Gallery Porcelain", "E3F6F3", .24, coat=.24)
    mat("Lagoon Lacquer", "137C94", .22, coat=.41)
    mat("Gallery Water", "0789B1", .31, emission=1.30)
    mat("Lamp Ice", "ACEEFD", .31, emission=3.0)
    mat("Lamp Lime", "D7F28B", .32, emission=2.4)
    mat("Suite Lacquer", "9DBD3A", .23, coat=.49)
    mat("Suite Inset", "CDE579", .20, coat=.46)
    mat("Suite Backdrop", "81AD26", .26, coat=.48)
    mat("Moss Boucle", "70942A", .87)
    mat("Moss Accent", "9EAF31", .81)
    mat("Pearl Pile", "ECECD4", .93)
    mat("Suite Bubble Relief", "D7EDB1", .15, .14, .60)
    for name, tint in (("Gallery Glazing", "BFF3F9"), ("Gallery Bubbles", "8AEADD"), ("Suite Clear Bubbles", "DCEBB7")):
        pane = mat(name, tint, .094, coat=.39)
        pane.inputs["Transmission Weight"].default_value = .92
        pane.inputs["IOR"].default_value = 1.16
    mat("Pearl Upholstery", "EEE8CB", .41, coat=.13)
    mat("Aqua Upholstery", "54A99C", .48, coat=.06)
    mat("Upholstery Seam", "C6C09F", .57)
    mat("Sea Glass", "54A99C", .32, coat=.32)
    mat("Pool Dark", "105A59", .39)
    mat("Aquarium Rim", "CBDB4E", .22, coat=.65)
    mat("Tank Water", "32BED1", .34, emission=.7)
    mat("Aquarium Sand", "BFB48D", .80)
    mat("Aquarium Stone", "57685E", .78)
    mat("Fish Gold", "F89929", .34, .06, .4)
    mat("Fish Pale", "F9D66B", .39, coat=.22, emission=.03)
    mat("Fish Fin", "ECA02C", .39, coat=.23)
    mat("Fish Iris", "6D4112", .34)
    mat("Fish Eye", "191309", .19)
    mat("Lamp Opal", "FFF4CD", .3, emission=2.2)
    mat("Ceramic", "E9E8CB", .38)
    mat("Cobalt Enamel", "2878C7", .23, coat=.45)
    mat("Pool Enamel", "4DDACF", .22, coat=.4)
    mat("Citrus Enamel", "E4CB45", .27, coat=.34)
    mat("Apricot Enamel", "F18E57", .29, coat=.38)
    mat("Paper", "F2E9D4", .88)
    mat("Audio Graphite", "243E49", .43)
    mat("Leaf Olive", "668745", .57)
    mat("Leaf Bright", "85A04A", .51)
    mat("Leaf Forest", "30653E", .53)
    mat("Leaf Sage", "669158", .53)
    mat("Leaf Canopy", "84A85F", .73)
    mat("Leaf Midrib", "859454", .56)
    mat("Branch", "61513A", .81)
    mat("Earth", "485131", .93)
    mat("Meadow", MEADOW_SHADES[-1], .92)
    for index, tint in enumerate(GRASS_SHADES):
        mat("Meadow Blade " + str(index), tint, .92)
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


def bevel(obj, width, segments=3, smooth=False):
    mod = obj.modifiers.new("Radius", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = .35
    activate(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if smooth:
        obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    normal = obj.modifiers.new("Weighted surface normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True
    bpy.ops.object.modifier_apply(modifier=normal.name)
    return obj


def box(name, location, dimensions, label, width=0, group=None, *, smooth_bevel=False):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz(location))
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = xyz(dimensions)
    obj.scale.y = abs(obj.scale.y)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if width:
        bevel(obj, width, segments=8 if smooth_bevel else 3, smooth=smooth_bevel)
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


def radial_profile(name, cx, cy, segments, profile, label, group=None, *, reverse=False):
    verts = [(cx + r * math.cos(i * 2 * PI / segments), cy + r * math.sin(i * 2 * PI / segments), z)
             for r, z in profile for i in range(segments)]
    faces = []
    for j in range(len(profile) - 1):
        for i in range(segments):
            a = j * segments + i
            b = j * segments + (i + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    if reverse:
        faces = [tuple(reversed(face)) for face in faces]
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


def collider(name, position, size, yaw=0):
    entry = {"id": name, "position": position, "size": size}
    if yaw:
        entry["yaw"] = yaw
    colliders.append(entry)


def architecture():
    box("Floor Foundation", (0, -.23, -.12), (15.5, .45, 16), "Ivory Terrazzo", .14, "shell")
    oval_face("Reflective Lime Inlay", (-.35, .005, -.28), (6.32, 7.32), "Lime Terrazzo", "floor")
    box("Roof Slab", (0, 5.3, -.4), (15.3, .56, 16.2), "Warm Ceiling", .35, "shell")
    box("Aquarium Back Wall", (0, 2.55, -8.13), (15.5, 5.4, .55), "Shell Porcelain", .25, "shell")
    wall_opening("Gallery Portal", window, -7.51, (-8.13, 7.74), -2.06, 1.62, "shell", "Lagoon Lacquer")
    wall_opening("Suite Portal", portal, 7.68, (-7.55, 7.58), -2.80, 1.58, "shell", "Suite Lacquer")
    box("East Glazed Skirt", (7.24, .12, -.35), (.19, .24, 15.1), "Jade Glaze", .055, "windows")
    for a, b in ((-7.91, -3.68), (-.44, 7.48)):
        box("West Glazed Skirt", (-7.24, .12, (a + b) / 2), (.19, .24, b - a), "Jade Glaze", .055, "shell")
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
                          "Shell Porcelain", "windows", .44)
        pipe("Window Interior Bullnose " + str(i), [(x - .19, y, pz) for x, y, pz in outline],
             .075, "Shell Porcelain", "windows", True, resolution=6)
        pipe("Window Metal Gasket " + str(i), [(x - .084, y + .006, pz) for x, y, pz in outline],
             .020, "Brushed Alloy", "windows", True)
        box("Window Transom " + str(i), (7.41, 3.56, z), (.09, .036, 2.49), "Brushed Alloy", .01, "windows")
        box("Window Sill " + str(i), (7.37, .19, z), (.71, .23, 2.86),
            "Shell Porcelain", .075, "windows", smooth_bevel=True)
        if i < 4:
            box("Window Pier " + str(i), (7.41, 2.63, z + 1.435), (.62, 5.25, .52),
                "Shell Porcelain", .085, "windows", smooth_bevel=True)
    for z in (-7.8, 6.57):
        box("Window End Pier", (7.41, 2.66, z), (.64, 5.3, .53),
            "Shell Porcelain", .085, "windows", smooth_bevel=True)
    box("East End Wall", (7.43, 2.62, 7.14), (.61, 5.34, 1.2),
        "Shell Porcelain", .12, "windows", smooth_bevel=True)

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
    collider("east perimeter", (7.36, 2.6, -.32), (.30, 5.2, 15.7))
    collider("north perimeter", (0, 2.6, -7.68), (15, 5.2, .27))
    collider("foundation", (0, -.2, -.2), (15.25, .4, 15.6))


def arc_segment(name, cx, cz, angle_start, angle_end, yc, radius, width, height, label, group, squish=1):
    upholstered = label == "Pearl Upholstery"
    count = 32 if upholstered else 18
    profile_count = 40 if upholstered else 20
    quadrant = profile_count // 4
    profile = []
    for k in range(profile_count):
        p = math.tau * k / profile_count
        if upholstered:
            u = (k % quadrant) / quadrant
            p = (k // quadrant) * PI / 2 + math.atan2(u ** (1 / .52), (1 - u) ** (1 / .52))
        profile.append((math.copysign(abs(math.cos(p)) ** .52, math.cos(p)),
                        math.copysign(abs(math.sin(p)) ** .52, math.sin(p))))
    verts = []
    for i in range(count + 1):
        t = i / count
        end_rounding = .62 + .38 * min(1, math.sin(PI * t) * 6)
        if upholstered:
            t = (1 - math.cos(PI * t)) / 2
            cap = min(1, min(t, 1 - t) / .19)
            end_rounding = .68 + .32 * math.sqrt(cap * (2 - cap))
        a = math.radians(angle_start + (angle_end - angle_start) * t)
        for cp, sp in profile:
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


def sofa(name, cx, cz, radius, start, end, cushions, accent="Pearl Upholstery", group="furnishings"):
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


def table(name, x, z, radius=.62, *, group="furnishings"):
    g = group
    cylinder(name + " Foot", (x, .038, z), radius * .57, .065, "Brushed Alloy", g, .025)
    cylinder(name + " Stem", (x, .255, z), .063, .45, "Chrome", g)
    cylinder(name + " Porcelain Top", (x, .511, z), radius, .09, "Shell Porcelain", g, .036)
    cylinder(name + " Turquoise Inset", (x, .555, z), radius * .84, .012, "Sea Glass", g, .005)
    collider(name, (x, .28, z), (radius * 1.8, .56, radius * 1.8))


def surface_tint(obj, values):
    colors = obj.data.color_attributes.new(name="SurfaceTint", type="FLOAT_COLOR", domain="POINT")
    colors.data.foreach_set("color", [channel for rgb in values for channel in (*rgb, 1)])
    obj.data.color_attributes.active_color = colors
    tree = obj.data.materials[0].node_tree
    if "Surface Tint" not in tree.nodes:
        shader = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
        tint = tree.nodes.new("ShaderNodeVertexColor")
        tint.name = "Surface Tint"
        tint.layer_name = colors.name
        multiply = tree.nodes.new("ShaderNodeMixRGB")
        multiply.blend_type = "MULTIPLY"
        multiply.inputs[0].default_value = 1
        multiply.inputs[1].default_value = obj.data.materials[0].diffuse_color
        tree.links.new(tint.outputs["Color"], multiply.inputs[2])
        tree.links.new(multiply.outputs[0], shader.inputs["Base Color"])


def leaf(name, start, tip, width, label, group=None, *, translucent=False):
    a, b = Vector(start), Vector(tip)
    length = b - a
    side = length.cross(Vector((0, 1, 0))).normalized()
    if side.length < .00001:
        side = Vector((1, 0, 0))
    up = side.cross(length).normalized()
    bend = rng.uniform(-.32, .32)
    phase = rng.uniform(0, math.tau)
    rows, columns = 13, 8
    vertices, faces, spine = [tuple(a)], [], [tuple(a)]
    tint = [(.69, .82, .53)]
    for i in range(1, rows):
        t = i / rows
        curve = math.sin(PI * t)
        ridge = a.lerp(b, t) + up * width * curve * .66 + side * width * math.sin(t * 5) * .16
        spine.append(tuple(ridge + up * width * .015))
        profile = width * curve ** .77 * (1.17 - .37 * t)
        for j in range(columns + 1):
            u = 2 * j / columns - 1
            edge = 1 + math.sin(t * 23 + phase) * .09 * u*u
            fold = (-.23 * u*u + bend * u * (t - .32)) * profile
            vertices.append(tuple(ridge + side * profile * u * edge + up * fold))
            rib = math.exp(-abs(u) * 19) * .22
            veins = .043 * math.cos(PI * (t * 12 - abs(u) * .84)) ** 8
            brightness = .76 + .17 * t + rib + veins + .034 * math.sin(phase + i * 2.2 + j)
            tint.append((brightness * .89, brightness, brightness * (.79 if translucent else .72)))
    last = len(vertices)
    stride = columns + 1
    vertices.append(tuple(b))
    tint.append((.81, .94, .65))
    faces.extend((0, j + 2, j + 1) for j in range(columns))
    for i in range(rows - 2):
        for j in range(columns):
            k = 1 + i * stride + j
            faces.append((k, k + 1, k + stride + 1, k + stride))
    faces.extend((last - stride + j, last - stride + j + 1, last) for j in range(columns))
    obj = mesh(name, vertices, faces, label, group, True)
    surface_tint(obj, tint)
    if group and width > .125:
        pipe(name + " Midrib", spine[:-3], width * .014, "Leaf Midrib", group, resolution=1)
    return obj


def plant(name, x, y, z, scale, pot=True, group="furnishings"):
    if pot:
        pot_radius = .18 * scale
        stem_base = y + .25 * scale
        for suffix, radius, depth, pos, material in [
            ("Vase", pot_radius, .27 * scale, y + .136 * scale, "Ceramic"),
            ("Soil", pot_radius * .86, .015 * scale, stem_base + .018, "Earth"),
        ]:
            cylinder(name + " " + suffix, (x, pos, z), radius, depth, material, group, min(.036, .025 * scale), 32)
    else:
        stem_base = y
    stem = Vector((x, stem_base, z))
    for level in range(4):
        heading = level * math.tau / 4 + rng.uniform(-.34, .34)
        radial = Vector((math.cos(heading), 0, math.sin(heading)))
        height = rng.uniform(.52, .77) * scale
        nodes = [stem + radial * (.12 * scale * t*t) + Vector((0, height * t, 0))
                 for t in (0, .24, .50, .76, 1)]
        pipe(name + " Stem", [tuple(node) for node in nodes], .0095 * scale, "Branch", group, resolution=2)
        for i, center in enumerate(nodes[1:]):
            angle = heading + (-.66 if i % 2 else .66) + rng.uniform(-.27, .23)
            direction = Vector((math.cos(angle), 0, math.sin(angle)))
            reach = rng.uniform(.24, .44) * scale * (1 - .115 * i)
            start = center + direction * (.065 * scale) + Vector((0, .032 * scale, 0))
            tip = start + direction * reach + Vector((0, reach * (-.21 if i < 2 else .24), 0))
            pipe(name + " Petiole", [tuple(center), tuple(start)], .0058 * scale, "Branch", group, resolution=1)
            leaf(name + " Leaf", start, tip, reach * rng.uniform(.28, .37),
                 rng.choice(("Leaf Olive", "Leaf Bright", "Leaf Forest", "Leaf Sage")), group)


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

    z = -5.90
    box("West Built-in Plinth", (-6.78, .17, z), (1.13, .33, 3.3),
        "Shell Porcelain", .15, "furnishings", smooth_bevel=True)
    box("West Built-in Cushion", (-6.77, .39, z), (1.07, .25, 3.25),
        "Aqua Upholstery", .12, "furnishings", smooth_bevel=True)
    collider("wall bench", (-6.78, .27, z), (1.12, .54, 3.25))


def book_stack(name, x, y, z, covers, group):
    for i, cover in enumerate(covers):
        width, length = .31 - i * .029, .23 - i * .015
        x += .021 * i
        z -= .014 * i
        box(name + " Pages", (x, y + .026, z + .006), (width - .018, .038, length - .022),
            "Paper", .005, group)
        box(name + " Spine", (x, y + .026, z - length / 2 + .014), (width, .052, .027),
            cover, .007, group)
        for offset in (.004, .048):
            box(name + " Cover", (x, y + offset, z), (width, .008, length), cover, .003, group)
        y += .052


def globe_lamp(name, x, y, z, shade, group, scale=1):
    cylinder(name + " Foot", (x, y + .034 * scale, z), .21 * scale, .068 * scale,
             shade, group, .018 * scale, 32)
    cylinder(name + " Stem", (x, y + .18 * scale, z), .041 * scale, .28 * scale,
             "Chrome", group, .01 * scale, 24)
    ellipsoid(name + " Diffuser", (x, y + .39 * scale, z),
              (.20 * scale, .16 * scale, .20 * scale), "Lamp Opal", group, segments=28, rings=16)
    ellipsoid(name + " Lacquer Cap", (x, y + .46 * scale, z),
              (.23 * scale, .12 * scale, .23 * scale), shade, group, segments=32, rings=16)


def tea_cup(name, x, y, z, glaze, group):
    cylinder(name + " Saucer", (x, y + .014, z), .105, .028, "Ceramic", group, .010, 24)
    cylinder(name + " Cup", (x, y + .071, z), .067, .095, glaze, group, .018, 24)
    cylinder(name + " Tea", (x, y + .118, z), .048, .006, "Aquarium Sand", group, .002, 24)
    pipe(name + " Handle", [(x + .070 + .029 * math.cos(math.tau * i / 16),
                              y + .072 + .028 * math.sin(math.tau * i / 16), z) for i in range(16)],
         .009, glaze, group, closed=True, resolution=1)


def lounge_details():
    group = "furnishings"
    x, z = 3.37, -7.19
    box("Lounge Stereo Credenza", (x, .48, z), (3.15, .84, .79),
        "Shell Porcelain", .15, group, smooth_bevel=True)
    box("Lounge Credenza Recessed Foot", (x, .055, z), (2.76, .11, .61), "Jade Glaze", .04, group)
    collider("Lounge Stereo Credenza", (x, .45, z), (3.13, .90, .79))
    for dx in (-1.0, 0, 1.0):
        box("Lounge Credenza Door", (x + dx, .51, z + .392), (.955, .53, .074),
            "Sea Glass", .034, group, smooth_bevel=True)
        box("Lounge Credenza Pull", (x + dx, .67, z + .439), (.22, .031, .047), "Chrome", .012, group)

    stereo_z = z + .025
    box("Lounge Stereo Receiver", (x, 1.005, stereo_z), (1.10, .21, .52), "Brushed Alloy", .056, group)
    box("Lounge Stereo Receiver Face", (x, 1.01, stereo_z + .258), (.95, .15, .026), "Audio Graphite", .020, group)
    box("Lounge Stereo Tuner Display", (x - .15, 1.023, stereo_z + .274), (.39, .055, .014), "Pool Enamel", .007, group)
    for dx in (.23, .39):
        ellipsoid("Lounge Stereo Dial", (x + dx, 1.017, stereo_z + .286), (.048, .048, .022),
                  "Chrome", group, segments=20, rings=12)
    for dx in (-.85, .85):
        box("Lounge Stereo Speaker", (x + dx, 1.18, stereo_z), (.39, .56, .43), "Shell Porcelain", .070, group)
        for y, size in ((1.10, .112), (1.32, .071)):
            ellipsoid("Lounge Speaker Cone", (x + dx, y, stereo_z + .211), (size, size, .024),
                      "Audio Graphite", group, segments=24, rings=12)
            ellipsoid("Lounge Speaker Dust Cap", (x + dx, y, stereo_z + .23), (size * .39, size * .39, .019),
                      "Brushed Alloy", group, segments=20, rings=10)
    globe_lamp("Lounge Aqua Lamp", 4.67, .90, z, "Pool Enamel", group, .73)
    book_stack("Lounge Photography Books", 2.09, .90, z, ("Cobalt Enamel", "Citrus Enamel"), group)

    for px, py, radius, glaze in ((2.27, 2.04, .34, "Pool Enamel"), (2.96, 2.45, .52, "Sea Glass"),
                                    (3.88, 2.77, .66, "Cobalt Enamel"), (4.72, 3.22, .28, "Citrus Enamel"),
                                    (4.36, 3.75, .17, "Pool Enamel")):
        ellipsoid("Lounge Wall Bubble Relief", (px, py, -7.835), (radius, radius, .135),
                  glaze, group, segments=32, rings=18)

    book_stack("Lounge Coffee Table Magazines", -2.79, .562, .43, ("Cobalt Enamel", "Apricot Enamel"), group)
    tea_cup("Lounge Coffee Cup", -3.03, .562, .67, "Ceramic", group)
    tea_cup("Lounge Window Espresso", 3.78, .562, -2.59, "Citrus Enamel", group)
    ellipsoid("Lounge Window Pin Dish", (3.65, .586, -2.20), (.145, .031, .098), "Pool Enamel", group)
    for z, glaze in ((-6.73, "Pearl Upholstery"), (-5.98, "Moss Accent"), (-5.19, "Pearl Upholstery")):
        pillow = box("Lounge Window Bench Pillow", (-6.93, .76, z), (.26, .50, .53), glaze, .114, group)
        pillow.rotation_euler[1] = .23


def gallery_details():
    group = "gallery"
    box("Gallery Bench Recessed Plinth", (-18.60, .18, 3.30), (.67, .36, 2.22), "Lagoon Lacquer", .11, group)
    box("Gallery Viewing Bench Shell", (-18.57, .37, 3.30), (1.03, .19, 2.68), "Gallery Porcelain", .09, group)
    box("Gallery Viewing Bench Cushion", (-18.57, .50, 3.30), (.97, .22, 2.61), "Aqua Upholstery", .105, group)
    collider("Gallery Tank Viewing Bench", (-18.57, .30, 3.30), (1.03, .60, 2.68))

    x, z = -17.16, .81
    cylinder("Gallery Nautilus Exhibit Plinth", (x, .42, z), .63, .83, "Gallery Porcelain", group, .09, 48)
    cylinder("Gallery Nautilus Plinth Band", (x, .10, z), .629, .07, "Lagoon Lacquer", group, .024, 48)
    collider("Gallery Nautilus Exhibit", (x, .66, z), (1.10, 1.32, 1.10))
    for offset, tilt, glaze in ((-.11, -.24, "Cobalt Enamel"), (.06, .13, "Pool Enamel"), (.20, .32, "Sea Glass")):
        spiral = []
        for i in range(65):
            t = i / 64
            a = math.tau * 1.45 * t - 1.2
            r = .052 + .50 * t
            dx = r * math.cos(a)
            spiral.append((x + dx, 1.26 + r * math.sin(a), z + offset + dx * tilt))
        pipe("Gallery Nautilus Ceramic Spiral", spiral, .062, glaze, group)
    for dx, dz, r in ((-.35, .29, .094), (.25, .22, .12), (.38, -.16, .063)):
        ellipsoid("Gallery Glazed Exhibit Pebble", (x + dx, .833 + r * .54, z + dz),
                  (r, r * .58, r * .82), "Pool Enamel", group, segments=20, rings=12)

    for x, y, radius in ((-10.42, 2.86, .43), (-9.43, 3.34, .56), (-10.04, 3.94, .29)):
        ellipsoid("Gallery Wall Porthole Enamel", (x, y, -7.733), (radius, radius, .072),
                  "Lagoon Lacquer", group, segments=32, rings=16)
        ellipsoid("Gallery Wall Porthole Opal", (x, y, -7.674), (radius * .78, radius * .78, .059),
                  "Pool Enamel", group, segments=32, rings=16)
    book_stack("Gallery Field Guides", -12.38, .562, -4.03, ("Lagoon Lacquer", "Citrus Enamel"), group)
    tea_cup("Gallery Coffee Cup", -12.59, .562, -3.80, "Ceramic", group)
    plant("Gallery Fern Planter", -21.59, .005, 5.82, 1.63, group=group)
    collider("Gallery Fern Planter", (-21.59, .22, 5.82), (.56, .44, .56))


def suite_details():
    group = "suite"
    x, z = .82, 15.19
    cylinder("Suite Low Table Foot", (x, .061, z), .38, .11, "Suite Lacquer", group, .035, 48)
    cylinder("Suite Low Table Pedestal", (x, .26, z), .22, .35, "Shell Porcelain", group, .05, 48)
    cylinder("Suite Low Table Top", (x, .447, z), .79, .127, "Shell Porcelain", group, .046, 64)
    collider("Suite Low Table", (x, .255, z), (1.45, .51, 1.45))
    cylinder("Suite Tea Tray", (x + .27, .522, z + .04), .36, .026, "Suite Inset", group, .011, 48)
    for dx, dz, glaze in ((.47, .09, "Ceramic"), (.16, .22, "Citrus Enamel")):
        tea_cup("Suite Tea Service", x + dx, .535, z + dz, glaze, group)
    px, pz = x + .23, z - .10
    ellipsoid("Suite Ceramic Teapot", (px, .65, pz), (.139, .116, .124), "Ceramic", group)
    ellipsoid("Suite Teapot Lid", (px, .751, pz), (.095, .029, .093), "Suite Lacquer", group)
    ellipsoid("Suite Teapot Knob", (px, .788, pz), (.028, .023, .028), "Chrome", group, segments=20, rings=10)
    pipe("Suite Teapot Spout", [(px - .092, .63, pz), (px - .159, .658, pz), (px - .198, .714, pz)],
         .031, "Ceramic", group)
    pipe("Suite Teapot Handle", [(px + .115 + .065 * math.cos(math.tau * i / 24),
                                  .65 + .065 * math.sin(math.tau * i / 24), pz) for i in range(24)],
         .013, "Suite Lacquer", group, closed=True)
    book_stack("Suite Design Journals", .38, .5105, 15.27, ("Sea Glass", "Apricot Enamel"), group)

    globe_lamp("Suite Citron Lamp", -4.71, 1.055, 16.27, "Citrus Enamel", group, .81)
    book_stack("Suite Cabinet Books", -5.65, 1.055, 16.05, ("Sea Glass", "Citrus Enamel", "Shell Porcelain"), group)
    for z, glaze in ((12.79, "Suite Inset"), (13.99, "Aqua Upholstery")):
        cylinder("Suite Window Stool Foot", (5.61, .089, z), .31, .164, "Brushed Alloy", group, .038, 40)
        cylinder("Suite Window Stool Body", (5.61, .287, z), .365, .42, "Shell Porcelain", group, .095, 40)
        cylinder("Suite Window Stool Cushion", (5.61, .502, z), .343, .13, glaze, group, .047, 40)
        collider("Suite Window Stool", (5.61, .28, z), (.66, .56, .66))
    table("Suite Window Side Table", 6.44, 13.37, .40, group=group)
    cylinder("Suite Citrus Dish", (6.44, .585, 13.37), .197, .047, "Ceramic", group, .018, 32)
    for dx, dz, r in ((-.078, .038, .055), (.056, -.024, .060), (.057, .069, .048)):
        ellipsoid("Suite Citrus Fruit", (6.44 + dx, .606 + r * .83, 13.37 + dz),
                  (r, r * .82, r * .91), "Apricot Enamel", group, segments=20, rings=12)

    for x, y, radius, glaze in ((-6.25, 1.62, .34, "Suite Inset"), (-5.95, 2.45, .58, "Citrus Enamel"),
                                (-6.46, 3.43, .40, "Suite Inset"), (-5.71, 3.82, .22, "Pool Enamel")):
        ellipsoid("Suite Wall Bubble Relief", (x, y, 19.297), (radius, radius, .106),
                  glaze, group, segments=32, rings=18)


def lit_ring(name, center, radii, tilt, shell_label, group):
    x, y, z = center
    rx, rz = radii
    coords = []
    for i in range(128):
        a = math.tau * i / 128
        coords.append((x + rx * math.cos(a), y + tilt * math.sin(a), z + rz * math.sin(a)))
    pipe(name + " enamel", coords, .046, shell_label, group, closed=True)
    pipe(name + " diffuser", [(x, y - .035, z) for x, y, z in coords],
         .023, "Lamp Opal", group, closed=True)
    for i in (10, 52, 93):
        x, y, z = coords[i]
        pipe(name + " suspension", [(x, y + .05, z), (x, 5.13, z)],
             .007, "Brushed Alloy", group, resolution=1)


def rounded_path(cx, y, cz, width, length, radius):
    coords = []
    for i, (x, z) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for j in range(20):
            a = math.radians(i * 90 + j * 90 / 19)
            coords.append((cx + x * (width / 2 - radius) + radius * math.cos(a),
                           y, cz + z * (length / 2 - radius) + radius * math.sin(a)))
    return coords


def floor_outline(name, points, label, group):
    mesh(name, points, [tuple(reversed(range(len(points))))], label, group)


def wall_opening(name, place, depth, limits, center, width, group, trim):
    low, high = limits
    outline = shutter(name + " Crown", place, center, depth, width, 2.41, .95, .014, 5.13,
                      "Shell Porcelain", group, .50)
    pipe(name + " Porcelain Bullnose", outline, .15, "Shell Porcelain", group)
    pipe(name + " Color Inlay", [(x, y + .014, z) for x, y, z in outline], .094, trim, group)
    for i, (a, b) in enumerate(((low, center - width), (center + width, high))):
        span = b - a
        dimensions = (.53, 5.20, span) if place is window else (span, 5.20, .53)
        position = place((a + b) / 2, 2.58, depth)
        box(name + " Pier " + str(i), position, dimensions, "Shell Porcelain", .06, group)
        collider(name + " wall " + str(i), position, dimensions)


def aquarium_gallery():
    group = "gallery"
    center = (-15.15, -.18)
    x, z = center
    box("Gallery Foundation", (x, -.24, z), (15.6, .45, 16.08), "Shell Porcelain", .10, group)
    floor_outline("Gallery Polished Lagoon", rounded_path(x, .005, z, 15.33, 15.92, .72),
                  "Gallery Porcelain", "galleryfloor")
    box("Gallery Ceiling", (x, 5.36, z), (15.5, .50, 16.08), "Gallery Porcelain", .28, group)
    for label, position, size in (
        ("Gallery Back Wall", (x, 2.62, -8.02), (15.5, 5.38, .54)),
        ("Gallery Return Wall", (x, 2.63, 7.63), (15.5, 5.3, .48)),
        ("Gallery Aquarium Wall", (-22.82, 2.63, z), (.53, 5.35, 15.88)),
    ):
        box(label, position, size, "Gallery Porcelain", .19, group)
        collider(label, position, size)
    collider("Gallery floor", (x, -.21, z), (15.25, .42, 16))
    ceiling_cove = rounded_path(x, 4.98, z, 14.60, 14.87, 1.36)
    pipe("Gallery Ceiling Cove", ceiling_cove, .20, "Shell Porcelain", group, closed=True, resolution=4)
    pipe("Gallery Ceiling Cove Glow", [(x, y - .13, z) for x, y, z in ceiling_cove],
         .035, "Lamp Ice", group, closed=True)

    gallery_tank("Gallery Panorama", (-21.12, 2.42, .26), (2.65, 4.25, 9.30), "Gallery")
    gallery_tank("Gallery Alcove", (-13.50, 2.64, -7.33), (4.42, 3.77, 1.15), "Alcove")
    gallery_tank("Gallery Cove", (-20.27, 2.02, -5.75), (2.28, 3.05, 1.51), "Cove")
    for i, (position, radii, tilt) in enumerate((
        ((-14.25, 4.34, 1.75), (2.50, 1.33), .34),
        ((-16.10, 3.80, -.82), (1.76, 1.08), -.20),
        ((-11.85, 4.06, -3.16), (1.32, .91), .26),
        ((-19.08, 4.53, -2.5), (1.23, .65), .17),
    )):
        lit_ring("Gallery Halo " + str(i), position, radii, tilt, "Lagoon Lacquer", group)

    sofa("Gallery Pearl Sectional", -12.3, -4.55, 1.58, 177, 332, 5, group=group)
    table("Gallery Coffee Table", -12.64, -4.07, .62, group=group)
    plant("Gallery Window Palm", -9.33, .005, -6.85, 1.93, group=group)
    plant("Gallery Entry Plant", -10.5, .005, 3.08, 1.29, group=group)
    plant("Gallery Table Plant", -12.69, .564, -4.07, .42, group=group)
    collider("Gallery Window Palm", (-9.33, .28, -6.85), (.66, .58, .66))
    for x, y, z, radius in [(-11.24, 2.91, -5.43, .37), (-14.20, 3.19, -3.38, .26),
                            (-13.33, 2.12, -6.33, .16), (-11.29, 3.53, -5.49, .17)]:
        ellipsoid("Gallery Suspended Bubble", (x, y, z), (radius, radius, radius), "Gallery Bubbles", group,
                  segments=34, rings=18)
    gallery_staircase()
    light("Gallery Aquatic Bounce", (-20.0, 3.98, .26), (-13.4, 1.02, -2.1), 575, size=6.0, tint="74E6FF")
    light("Gallery Ceiling Fill", (-14.45, 4.82, 4.78), (-17.0, .7, -3.2), 555, size=6.5, tint="C8F7FF")
    light("Gallery Alcove Spill", (-13.15, 3.80, -6.84), (-12.69, .55, -3.3), 320, size=3.0, tint="4CDAFF")
    light("Gallery Landing Light", (-18.10, 4.64, -5.18), (-19.4, 0, -4.55), 440, size=2.6, tint="DBFCFC")


def gallery_tank(name, center, size, style):
    x, y, z = center
    w, h, d = size
    group = "gallery"
    wax = style == "Gallery"
    reservoir_center = (x - .48, y, z) if wax else (x, y, z)
    reservoir_size = (w - .91, h, d) if wax else (w, h, d)
    box(name + " Reservoir", reservoir_center, reservoir_size, "Lagoon Lacquer", .43, group)
    front = x + w / 2 if wax else z + d / 2
    # Backlit glass and the curved ceramic plinth project from the wall. Plant batches
    # are separate so their silhouettes remain visible through the acrylic.
    if wax:
        box(name + " Stage Back", (front - .64, y, z), (.20, h * .90, d * .96), "Gallery Water", .092)
        box(name + " Stage Canopy", (front - .25, y + h * .47, z), (.96, .22, d * .98), "Lagoon Lacquer", .10, group)
        box(name + " Stage Base", (front - .20, .41, z), (1.15, .31, d * .99), "Shell Porcelain", .14, group)
        box(name + " Glazing", (front + .38, y, z), (.08, h * .91, d * .96), "Gallery Glazing", .039)
        for i in range(1, 5):
            box(name + " Mullion", (front + .41, y, z - d * .48 + i * d * .192),
                (.069, h * .91, .061), "Shell Porcelain", .018, group)
        collider(name, (front, y, z), (1.39, h, d))
    else:
        box(name + " Lit Back", (x, y, front + .045), (w * .83, h * .83, .16), "Gallery Water", .075)
        box(name + " Glazing", (x, y, front + .43), (w * .84, h * .83, .07), "Gallery Glazing", .029)
        box(name + " Plinth", (x, y - h * .43, front + .15), (w * .88, .26, .65), "Gallery Porcelain", .10, group)
        collider(name, (x, y, z + .38), (w, h, d + .51))
    gallery_planting(name, center, size, style)


def gallery_planting(name, center, size, style):
    x, y, z = center
    w, h, d = size
    panorama = style == "Gallery"
    front = x + w / 2 if panorama else z + d / 2
    if panorama:
        beds = [(front - .14, .56, z + i * .70) for i in range(-6, 7)]
    else:
        beds = [(x + i * w * .136, y - h * .368, front + .255) for i in range(-2, 3)]
    colors = ("Leaf Forest", "Leaf Sage", "Leaf Bright", "Leaf Olive")
    for i, (px, py, pz) in enumerate(beds):
        px += rng.uniform(-.075, .075)
        pz += rng.uniform(-.085, .085)
        size = rng.uniform(.15, .26)
        stone = ellipsoid(name + " River Stones", (px, py + .052, pz),
                          (size * 1.16, size * .49, size), "Aquarium Stone", segments=15, rings=9)
        for vertex in stone.data.vertices:
            vertex.co *= rng.uniform(.90, 1.15)
        density = 5 + i % 3
        for index in range(density):
            drift = rng.uniform(-.26, .26)
            height = h * rng.uniform(.25, .79) * (1.03 if panorama else .93)
            stalk = Vector((px + rng.uniform(-.10, .10), py, pz + rng.uniform(-.19, .19)))
            reach = Vector((drift * (.35 if panorama else 1), height, drift * (1 if panorama else .38)))
            spine = [stalk + reach * t for t in (0, .21, .43, .64, .83, 1)]
            spine[2] += Vector((.036, 0, -.050))
            spine[3] += Vector((-.031, 0, .062))
            pipe(name + " Kelp Stalk", [tuple(point) for point in spine],
                 .011 if i % 2 else .009, "Leaf Midrib", resolution=1)
            for tier, base in enumerate(spine[1:]):
                bend = (-1 if (tier + index) % 2 else 1) * rng.uniform(.11, .29) * (1.04 - tier * .083)
                width = rng.uniform(.044, .10) * (1.09 - tier * .06)
                length = min(.87, height * rng.uniform(.24, .38)) * (1.09 - tier * .085)
                lateral = (bend * .30, bend) if panorama else (bend, -.065 if tier % 2 else .042)
                tip = tuple(base + Vector((lateral[0], length, lateral[1])))
                leaf(name + " Kelp Frond", tuple(base), tip, width,
                     colors[(i + index + tier) % len(colors)], translucent=True)


def gallery_staircase():
    x, z = -18.90, -5.10
    group = "gallery"
    start = 53
    count = 13
    for i in range(count):
        angle = start - i * 10
        top = (.133 * (i + 1))
        arc_segment("Gallery Floating Tread " + str(i), x, z, angle - 5, angle + 5,
                    top * .5, 1.55, 1.36, top, "Shell Porcelain", group)
        a = math.radians(angle)
        collider("Gallery Tread " + str(i), (x + 1.55 * math.cos(a), top / 2, z + 1.55 * math.sin(a)),
                 (1.42, top, .37), yaw=-a)
    landing_angle = math.radians(start - (count - 1) * 10)
    end = (x + 1.55 * math.cos(landing_angle), .133 * count, z + 1.55 * math.sin(landing_angle))
    box("Gallery Mezzanine", (end[0] - .62, end[1] - .095, end[2] - .49),
        (2.15, .19, 1.15), "Gallery Porcelain", .10, group)
    collider("Gallery Mezzanine", (end[0] - .62, end[1] - .10, end[2] - .49), (2.15, .20, 1.16))
    rail = []
    for i in range(30):
        t = i / 29
        a = math.radians(start - 120 * t)
        rail.append((x + 2.24 * math.cos(a), .95 + 1.73 * t, z + 2.24 * math.sin(a)))
    pipe("Gallery Stair Handrail", rail, .033, "Brushed Alloy", group)
    for i, (x, y, z) in enumerate(rail[::5]):
        pipe("Gallery Stair Rail Post", [(x, y - .86, z), (x, y, z)], .015, "Brushed Alloy", group, resolution=2)


def suite_feature_and_rug():
    box("Suite Feature Wall Lacquer", (.72, 2.54, 19.25), (10.86, 4.88, .14),
        "Suite Backdrop", .063, "suite")
    randomizer = random.Random(67298)
    vertices = []
    faces = []
    for row in range(65):
        for column in range(150):
            x = .46 + (column - 74.5) * .062 + randomizer.uniform(-.025, .025)
            z = 15.26 + (row - 32) * .062 + randomizer.uniform(-.027, .027)
            if ((x - .46) / 4.62) ** 2 + ((z - 15.26) / 2.02) ** 2 > 1:
                continue
            width = randomizer.uniform(.015, .031)
            height = randomizer.uniform(.010, .041)
            i = len(vertices)
            vertices.extend([(x - width, .019, z), (x, .019 + height, z + width * .33),
                             (x + width, .019, z), (x, .019, z - width)])
            faces.extend(((i, i + 1, i + 2), (i + 1, i, i + 3), (i + 2, i + 1, i + 3)))
    mesh("Suite Tufted Pearl Rug Pile", vertices, faces, "Pearl Pile", smooth=True)


def bubble_suite():
    group = "suite"
    box("Suite Foundation", (0, -.23, 13.56), (15.35, .45, 12.40), "Shell Porcelain", .13, group)
    floor_outline("Suite Lime Gloss Floor", rounded_path(0, .005, 13.56, 15.16, 12.24, 1.43),
                  "Suite Lacquer", "suitefloor")
    box("Suite Ceiling", (0, 5.27, 13.52), (15.35, .49, 12.38), "Warm Ceiling", .24, group)
    for label, position, size in (
        ("Suite Far Wall", (0, 2.6, 19.58), (15.38, 5.3, .48)),
        ("Suite West Wall", (-7.45, 2.6, 13.55), (.52, 5.3, 12.33)),
    ):
        box(label, position, size, "Shell Porcelain", .16, group)
        collider(label, position, size)
    collider("Suite East Wall", (7.40, 2.6, 13.55), (.42, 5.2, 12.4))
    collider("Suite floor", (0, -.20, 13.55), (15.0, .40, 12.35))
    for i, z in enumerate((9.33, 12.34, 15.35, 18.36)):
        outline = shutter("Suite Window Head " + str(i), window, z, 7.41, 1.28, 3.79, .74, .18, 5.18,
                          "Shell Porcelain", group, .51)
        pipe("Suite Porcelain Window Rim", [(x - .18, y, z) for x, y, z in outline],
             .082, "Shell Porcelain", group, closed=True)
        box("Suite Window Sill", (7.29, .13, z), (.64, .26, 2.92), "Shell Porcelain", .09, group)
        box("Suite Window Pier", (7.41, 2.61, z - 1.51), (.62, 5.2, .42), "Shell Porcelain", .12, group)
    box("Suite Window End", (7.41, 2.61, 19.63), (.62, 5.2, .46), "Shell Porcelain", .09, group)

    center_x, center_y = .65, 2.56
    wall_z = 19.18
    radial_profile("Suite Gilded Capsule Frame", center_x, center_y, 144,
                   [(2.68, wall_z + .11), (2.60, wall_z - .05), (2.36, wall_z - .24), (2.18, wall_z - .27),
                    (2.03, wall_z - .19), (1.88, wall_z - .10)], "Shell Porcelain", group, reverse=True)
    radial_profile("Suite Pistachio Casing", center_x, center_y, 144,
                   [(2.06, wall_z - .20), (1.99, wall_z - .25), (1.86, wall_z - .31), (1.76, wall_z - .27),
                    (1.67, wall_z - .17)], "Suite Lacquer", group, reverse=True)
    radial_profile("Suite Recessed Halo", center_x, center_y, 144,
                   [(1.74, wall_z - .16), (1.69, wall_z - .17), (1.65, wall_z - .13)],
                   "Lamp Lime", group, reverse=True)
    radial_profile("Suite Opal Wall Disc", center_x, center_y, 144,
                   [(1.665, wall_z - .11), (1.29, wall_z - .135), (.63, wall_z - .168), (.001, wall_z - .184)],
                   "Suite Inset", group, reverse=True)
    box("Suite Capsule Plinth", (center_x, .24, 17.62), (6.63, .43, 2.13), "Shell Porcelain", .21, group)
    collider("Suite Capsule Plinth", (center_x, .30, 17.62), (6.59, .62, 2.02))
    for i, dx in enumerate((-2.37, -1.18, 0, 1.18, 2.37)):
        box("Suite Boucle Seat " + str(i), (center_x + dx, .56, 17.54),
            (1.17, .33, 1.73), "Moss Boucle", .161, group)
        cushion = ellipsoid("Suite Back Cushion " + str(i), (center_x + dx, .95, 18.22),
                            (.54, .54, .27), "Moss Boucle", group, segments=42, rings=26)
        cushion.rotation_euler[1] = rng.uniform(-.12, .12)
    for i, dx in enumerate((-1.68, -.59, 1.46)):
        pillow = box("Suite Tufted Pillow " + str(i), (center_x + dx, .91, 17.78),
                     (.78, .68, .29), "Moss Accent", .136, group)
        pillow.rotation_euler[0] = rng.uniform(-.40, -.20)
        pillow.rotation_euler[1] = rng.uniform(-.26, .19)

    oval_face("Suite Pearl Pile Rug", (.46, .019, 15.26), (4.7, 2.06), "Pearl Pile", group, segments=160)
    suite_feature_and_rug()
    for angle, size, dx, dy in (
        (.18, .24, -3.18, 0), (.39, .15, -2.85, .058), (.78, .13, -1.89, 0),
        (1.1, .22, -.32, .10), (1.4, .18, .88, -.06), (1.95, .30, 1.94, .09),
        (2.4, .235, 2.62, 0), (2.51, .14, 3.08, 0), (2.83, .19, 3.33, .04),
        (3.4, .23, 3.25, -.01), (3.8, .17, 2.81, .06), (4.2, .15, -2.74, -.07),
    ):
        x = center_x + dx
        y = 2.47 + math.sin(angle * 2.06) * 1.21 + dy
        pipe("Suite Acrylic Bubble Relief", [(x + size * math.cos(j * math.tau / 64),
                                                 y + size * math.sin(j * math.tau / 64), wall_z - .33)
                                                for j in range(64)],
             .023 if size > .2 else .014, "Suite Bubble Relief", group, closed=True, resolution=3)

    for i in range(14):
        a = i * 2.39996
        y = 2.96 + i * .097
        r = rng.uniform(.055, .196)
        x = center_x + math.cos(a) * .39
        z = 16.70 + math.sin(a) * .37
        ellipsoid("Suite Pendant Bubble " + str(i), (x, y, z), (r, r, r), "Suite Clear Bubbles", group,
                  segments=30, rings=18)
        pipe("Suite Bubble Wire", [(x, y + r, z), (x, 5.04, z)], .0035, "Brushed Alloy", group, resolution=1)
    for i, (x, z, r) in enumerate(((-2.35, 14.5, .15), (-.84, 15.0, .18), (2.73, 14.92, .20), (4.42, 16.2, .32))):
        ellipsoid("Suite Lime Ornament " + str(i), (x, r * .76 + .028, z),
                  (r, r * .78, r), "Suite Lacquer", group, segments=28, rings=16)
    box("Suite Shelf Plinth", (-5.18, .53, 16.22), (1.73, 1.05, 1.30), "Shell Porcelain", .15, group)
    box("Suite Cabinet Glass", (-5.18, .57, 15.55), (1.43, .71, .071), "Suite Inset", .031, group)
    collider("Suite Shelf Plinth", (-5.18, .53, 16.22), (1.73, 1.05, 1.30))
    plant("Suite Shelf Plant", -5.31, 1.063, 16.22, .48, group=group)
    plant("Suite Window Broadleaf", 5.56, .014, 17.49, 1.53, group=group)
    collider("Suite Window Planter", (5.56, .245, 17.49), (.55, .49, .55))

    ceiling_cove = rounded_path(0, 4.94, 13.56, 14.49, 11.47, 1.50)
    pipe("Suite Ceiling Cove", ceiling_cove, .19, "Shell Porcelain", group, closed=True)
    pipe("Suite Ceiling Glow", [(x, y - .13, z) for x, y, z in ceiling_cove],
         .034, "Lamp Lime", group, closed=True)
    light("Suite Bounce", (5.5, 4.38, 13.84), (-2.61, 0, 16.74), 590, size=6.1, tint="EFFAD7")
    light("Suite Front Softbox", (-2.75, 4.67, 10.16), (.6, 1.03, 17.65), 550, size=4.4, tint="FFF4D5")
    light("Suite Halo Fill", (.65, 3.59, 17.07), (.65, .87, 18.07), 235, size=2.7, tint="DCFF9D")


def aquarium():
    cx, cy = -1.19, 2.38
    wall = bpy.data.objects["Aquarium Back Wall"]
    bpy.ops.mesh.primitive_cylinder_add(vertices=144, radius=1.715, depth=1.45,
                                       location=xyz((cx, cy, -8.07)), rotation=(PI / 2, 0, 0))
    bore = bpy.context.object
    activate(wall)
    opening = wall.modifiers.new("Cylindrical tank aperture", "BOOLEAN")
    opening.operation = "DIFFERENCE"
    opening.object = bore
    bpy.ops.object.modifier_apply(modifier=opening.name)
    bpy.data.objects.remove(bore, do_unlink=True)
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
    for i in range(55):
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
    body = ellipsoid("Goldfish Body", (-.033, .012, 0), (.290, .149, .110), "Fish Gold", segments=60, rings=36)
    tint = []
    for vertex in body.data.vertices:
        v = vertex.co
        flank = math.sqrt(max(0, 1 - v.x*v.x))
        vertex.co.z *= 1.02 - v.x * .16
        vertex.co.y *= 1.02 - v.x * .21
        belly = max(0, -v.z) ** .7
        gold = .75 + math.cos(v.x * 8) * .14 + flank * .08
        tint.append((.90 + .08 * flank, gold * (.68 + .29 * belly), .46 + .48 * belly))
    surface_tint(body, tint)
    parts = [body]
    for side in (-1, 1):
        parts.extend([
            ellipsoid("Goldfish Iris", (-.230, .047, .078 * side), (.035, .032, .018), "Fish Iris", segments=24),
            ellipsoid("Goldfish Pupil", (-.239, .050, .091 * side), (.018, .018, .014), "Fish Eye", segments=24),
        ])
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
    root.rotation_euler[2] = .24 if index % 2 else -.31


def fin(name, outline, label="Fish Fin"):
    center = tuple(sum(p[axis] for p in outline) / len(outline) + (.024 if axis == 2 else 0)
                   for axis in range(3))
    verts = [*outline, center]
    count = len(outline)
    faces = [(count, i, (i + 1) % count) for i in range(count)]
    return mesh(name, verts, faces, label, smooth=True)


def terrain():
    count = 102
    spacing = 2.55 * 67 / (count - 1)
    verts = []
    faces = []
    for zi in range(count):
        z = -84 + zi * spacing
        for xi in range(count):
            x = -74 + xi * spacing
            distance = max(0, abs(x) - 6, abs(z) - 6)
            weight = min(1, distance / 18)
            y = -.24 + weight * (1.18 + 1.08 * math.sin(x * .16 + z * .05) +
                                         .92 * math.cos(z * .21 - x * .07) +
                                         .33 * math.sin(z * .44 + x * .29))
            if -24.5 < x < 8.1 and -9.2 < z < 8.2 or -8.25 < x < 8.15 and 7.3 < z < 20.3:
                y = -.60
            verts.append((x, y, z))
    for zi in range(count - 1):
        for xi in range(count - 1):
            a = zi * count + xi
            faces.append((a, a + count, a + count + 1, a + 1))
    lawn = mesh("Rolling Meadow", verts, faces, "Meadow", smooth=True)
    shades = [linear(shade) for shade in MEADOW_SHADES]
    base = shades[-1]
    colors = []
    for x, _, z in verts:
        wave = math.sin(x * .28 + math.sin(z * .19) * 1.7) * math.cos(z * .22)
        position = 1 + .97 * wave
        low = int(position)
        blend = position - low
        # glTF keeps vertex colors in [0, 1]. The manifest restores the base tint.
        colors.append(tuple((shades[low][j] * (1 - blend) + shades[low + 1][j] * blend) / base[j]
                            for j in range(3)))
    surface_tint(lawn, colors)
    for x, z, height in [(16,-19,5.8), (19, 4.1, 4.4), (21, -21, 6.4), (19, 13, 5.9), (27, -11, 5.2),
                         (30, 7, 6.2), (37, -28, 6.3), (35, 16, 6.5), (44, -22, 7.5), (46, 5, 5.5),
                         (51, 16, 7.2), (25, 24, 5.7), (15, -29, 5.2), (31, -39, 6.7), (39, 41, 7.3)]:
        tree(x, z, height)
    meadow_grass()


def tree(x, z, height):
    root, up = Vector((x, -.05, z)), Vector((0, 1, 0))
    bend = Vector((rng.uniform(-.12, .16), 0, rng.uniform(-.10, .12))) * height
    trunk = [root + up * height * t + bend * t*t for t in (0, .26, .46, .67, .89)]
    pipe("Meadow Trunk", [tuple(v) for v in trunk], height * .017, "Branch", resolution=2)
    vertices, faces, colors = [], [], []
    greens = ((.36, .44, .25), (.52, .63, .32), (.62, .73, .38), (.75, .84, .47), (.88, .94, .57))
    for i in range(13):
        t = .34 + .54 * i / 12
        angle = i * 2.39996 + rng.uniform(-.23, .23)
        radial = Vector((math.cos(angle), 0, math.sin(angle)))
        tangent = radial.cross(up)
        base = root + up * height * t + bend * t*t
        end = base + radial * (height * (.33 - .19 * i / 12) * rng.uniform(.72, 1.13)) + up * height * .15
        mid = base.lerp(end, .46) - up * height * .025
        pipe("Meadow Bough", [tuple(base), tuple(mid), tuple(end)], height * (.007 - .004 * t), "Branch", resolution=1)
        for j in range(5):
            joint = mid.lerp(end, (j + 1) / 6)
            twig = joint + tangent * (height * rng.uniform(.056, .147) * (-1 if j % 2 else 1)) + up * height * .032
            pipe("Meadow Bough Twig", [tuple(joint), tuple(twig)], height * .0014, "Branch", resolution=0)
            for _ in range(27):
                h = rng.uniform(0, math.tau)
                direction = Vector((math.cos(h), rng.uniform(-.62, .62), math.sin(h))).normalized()
                side = direction.cross(up).normalized()
                vertical = rng.uniform(-.079, .108)
                center = twig + height * (radial * rng.uniform(-.108, .123) + tangent * rng.uniform(-.11, .11) + up * vertical)
                scale = height * rng.uniform(.014, .027)
                start = len(vertices)
                vertices.extend([tuple(center - direction * scale), tuple(center - side * scale * .45),
                                 tuple(center + direction * scale * 1.18), tuple(center + side * scale * .45),
                                 tuple(center + up * scale * .16)])
                faces.extend((start + k, start + (k + 1) % 4, start + 4) for k in range(4))
                colors.extend([greens[min(4, rng.randrange(4) + int(vertical > .04))]] * 5)
    crown = mesh("Meadow Crown Foliage", vertices, faces, "Leaf Canopy", smooth=True)
    surface_tint(crown, colors)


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
            tall = rng.uniform(.10, .32) * (1 if band == 0 else 1.4)
            a = rng.uniform(0, PI * 2)
            dx = math.cos(a) * .018
            dz = math.sin(a) * .018
            bend_x = -dz * (2.5 + tall * 7)
            bend_z = dx * (2.5 + tall * 7)
            first = len(vertices)
            vertices.extend([(x - dx, y - .10, z - dz), (x + dx, y - .10, z + dz),
                             (x + bend_x * .3 + dx * .55, y + tall * .64, z + bend_z * .3 + dz * .55),
                             (x + bend_x * .3 - dx * .55, y + tall * .64, z + bend_z * .3 - dz * .55),
                             (x + bend_x, y + tall, z + bend_z)])
            faces.extend([(first, first+1, first+2, first+3), (first+3, first+2, first+4)])
        mesh("Meadow Grass " + str(band), vertices, faces, "Meadow Blade " + str(band), smooth=True)


def batch_named(prefixes, name):
    objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.name.startswith(prefixes)]
    if not objects:
        return
    bpy.ops.object.select_all(action="DESELECT")
    preserve_tints(objects)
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


def preserve_tints(objects):
    if not any(obj.data.color_attributes.get("SurfaceTint") is not None for obj in objects):
        return
    for obj in objects:
        attributes = obj.data.color_attributes
        color = attributes.get("SurfaceTint")
        if color is None:
            color = attributes.new(name="SurfaceTint", type="FLOAT_COLOR", domain="POINT")
            color.data.foreach_set("color", [1.0] * (4 * len(color.data)))
        attributes.active_color = color


def create_atlas(group):
    objects = groups[group]
    preserve_tints(objects)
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
    if group in PADDED_ATLASES:
        bpy.ops.uv.smart_project(angle_limit=math.radians(65), margin_method="FRACTION",
                                 island_margin=7 / ATLAS[group], area_weight=.13)
    else:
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
    aquarium_gallery()
    bubble_suite()
    terrain()
    lounge_details()
    gallery_details()
    suite_details()
    batch_named(("Meadow Crown", "Meadow Trunk", "Meadow Bough"), "Landscape Trees")
    batch_named(("Aquarium Gravel", "Aquatic Leaf"), "Aquarium Planting")
    for feature in ("Panorama", "Alcove", "Cove"):
        batch_named(("Gallery " + feature + " Kelp", "Gallery " + feature + " River Stones"),
                    "Gallery " + feature + " Planting")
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
        padding = {"margin": 7, "margin_type": "EXTEND"} if group in PADDED_ATLASES else {"margin": 12}
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"}, uv_layer="Lightmap", **padding)
        first = array("f", [0]) * len(image.pixels)
        image.pixels.foreach_get(first)
        sun.hide_render = True
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT"}, uv_layer="Lightmap", **padding)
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
        "reflectionEnvironment": "radiance.exr",
        "cameras": [dict(shot, fov=VFOV) for shot in CAMERAS], "spawn": "entrance",
        "sun": {"position": SUN, "target": SUN_TARGET, "intensity": 2.15, "color": "#fff2cf"},
        "baked": [{"object": "Baked " + group.capitalize(), "map": "gi-" + group + ".exr"} for group in ATLAS],
        "reflector": {"object": floor, "position": [0, .005, 0],
                      "additionalSurfaces": ["Baked Galleryfloor", "Baked Suitefloor"]},
        "probes": [dict(p, map="probe-" + p["id"] + ".exr") for p in PROBES],
        "colliders": json.loads(scene["asset_colliders"]),
        "sphere": dict(CALIBRATION, object="Calibration Sphere"),
        "materials": {m.name: list(m.diffuse_color)[:3] for m in bpy.data.materials if m.use_nodes},
    }
    (PACK / "scene.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("Exported manifest and GLB", flush=True)


def panorama(name, position, width, height, *, world_only=False):
    scene = bpy.context.scene
    # Three samples +X at the center of the equirectangular texture.
    cam = camera("Temporary Probe", position, (position[0] + 1, position[1], position[2]))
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
    scene.cycles.samples = int(os.environ.get("FRUTIGER_PROBE_SAMPLES", "24"))
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "16"
    scene.render.filepath = str(PACK / name)
    bpy.ops.render.render(write_still=True)
    for obj, hide in old:
        obj.hide_render = hide
    bpy.data.objects.remove(cam, do_unlink=True)


def capture_environments():
    world = bpy.context.scene.world.node_tree
    blend = next(node for node in world.nodes if node.type == "MIX_SHADER")
    factor = blend.inputs[0]
    camera_ray = factor.links[0].from_socket
    panorama("sky.exr", (0, 10, 0), 1024, 512, world_only=True)
    # Reflected rays use the lighting sky from the World shader.
    previous_factor = factor.default_value
    world.links.remove(factor.links[0])
    factor.default_value = 0
    try:
        panorama("radiance.exr", (0, 10, 0), 512, 256, world_only=True)
        for probe in PROBES:
            panorama("probe-" + probe["id"] + ".exr", probe["position"], 512, 256)
    finally:
        factor.default_value = previous_factor
        world.links.new(camera_ray, factor)


def reference():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    capture_environments()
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
