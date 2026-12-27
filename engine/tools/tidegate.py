"""Rebuild the sample with Blender 5.0. Run in a fresh background process."""
import math
from pathlib import Path
import random
import bpy

# Work in game coordinates (+Y up, camera on +Z). Exporter converts back to glTF.
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(813)
materials = {}
meshes = {}
root = bpy.data.objects.new("Tidegate", None)
bpy.context.collection.objects.link(root)


def material(color):
    if color in materials:
        return materials[color]
    mat = bpy.data.materials.new(color)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)] + [1]
    shader.inputs["Roughness"].default_value = 0.82
    if color == "e9b684":
        # Inlaid sandstone. Keep this as an embedded RGBA texture to exercise the PNG path.
        image = bpy.data.images.new("inlay", width=64, height=64, alpha=True)
        image.file_format = "PNG"
        pixels = []
        for y in range(64):
            for x in range(64):
                edge = min(x, y, 63-x, 63-y)
                ring = abs(x-31.5) + abs(y-31.5)
                rgb = (0.61, 0.39, 0.30) if edge < 1 else (0.96, 0.81, 0.60)
                if edge == 3 or 18 <= ring <= 19:
                    rgb = (0.86, 0.66, 0.46)
                pixels.extend((*rgb, 1))
        image.pixels[:] = pixels
        image.pack()
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        mat.node_tree.links.new(tex.outputs[0], shader.inputs["Base Color"])
    materials[color] = mat
    return mat


def put(name, at, size=(1, 1, 1), color=None, kind=None, shape="cube", turn=0):
    mesh = None
    if color:
        key = (shape, color)
        if key not in meshes:
            if shape == "cube":
                bpy.ops.mesh.primitive_cube_add(size=1)
            elif shape == "gem":
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.5)
            elif shape == "spire":
                bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.5, radius2=0, depth=1)
            else:
                bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.5, depth=1)
            template = bpy.context.object
            mesh = template.data
            mesh.materials.append(material(color))
            if color == "e9b684":
                for loop in mesh.loops:
                    p = mesh.vertices[loop.vertex_index].co
                    mesh.uv_layers.active.data[loop.index].uv = (p.x + 0.5, p.y + 0.5)
            meshes[key] = mesh
            bpy.data.objects.remove(template, do_unlink=True)
        mesh = meshes[key]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    x, y, z = at
    obj.location = (x, -z, y)
    obj.scale = (size[0], size[2], size[1])
    obj.rotation_euler[2] = turn
    if kind:
        obj["kagura_kind"] = kind
    return obj


stone, trim, jade, dark, gold = "d6925e", "ffce83", "197675", "153046", "ff9b21"
put("Arrival", (0, 0.01, 5), kind="player_spawn")
put("Sea", (0, -1.6, 0), (260, 0.1, 260), "149aa6")
for i in range(150):
    put("Foam", (rng.uniform(-30, 30), -1.54, rng.uniform(-35, 10)),
        (rng.uniform(0.2, 2.5), 0.01, 0.08), "7bcfc4")
for i in range(38):
    a = 2 * math.pi * i / 38
    r = rng.uniform(24, 42)
    h = rng.uniform(7, 16)
    put("Cliffs", (r * math.cos(a), -2, r * math.sin(a)), (9, h, 8),
        rng.choice(["387281", "478a8e", "236277"]), shape="spire", turn=a)
# Separate collision hulls from the visible tiling, with a shallow step midway.
for z, height in [(4, 0), (-4, 0.2)]:
    put("Foundation", (0, height - 1.2, z), (8, 2.2, 8), dark)
    put("Floor", (0, height - 0.5, z), (8, 1, 8), kind="solid")
    for x in (-3, -1, 1, 3):
        for dz in (-3, -1, 1, 3):
            put("Flagstone", (x, height - 0.1, z+dz), (1.99, 0.2, 1.99), "e9b684")
    for sign in (-1, 1):
        put("Curb", (sign*3.92, height+0.06, z), (0.16, 0.12, 8), trim, "solid")
        for dz in (-2.8, 0.4, 3):
            x = sign * 3.68
            put("Bollard", (x, height+0.36, z+dz), (0.5, 0.8, 0.5), jade, "solid")
            put("Band", (x, height+0.78, z+dz), (0.55, 0.1, 0.55), gold)
            put("Lantern", (x, height+1.06, z+dz), (0.35, 0.5, 0.35), "ffe078", shape="gem")
for sign in (-1, 1):
    x = sign * 1.76
    put("Arch", (x, 1.9, -5.0), (0.82, 3.6, 0.95), jade, "solid")
    for h in (0.46, 3.44):
        put("Capital", (x, h, -5.0), (1.04, 0.27, 1.12), trim)
    put("Side", (sign*3.0, 1.25, -5.0), (1.95, 2.1, 0.54), stone, "solid")
    put("Pennant", (x, 2.47, -4.49), (0.43, 1.48, 0.07), "cc3822")
    put("Seal", (x, 2.19, -4.42), (0.27, 0.46, 0.12), gold, shape="gem")
    for i in range(5):
        x = sign * rng.uniform(6.2, 9)
        z = 5 - 3*i
        h = rng.uniform(2, 5)
        put("Column", (x, h/2 - 1.7, z), (1.1, h, 1.1), stone, shape="round")
        put("Cap", (x, h-1.7, z), (1.4, 0.3, 1.4), trim, shape="round")
put("Lintel", (0, 3.85, -5), (5.2, 0.45, 1.3), dark)
put("Crown", (0, 4.15, -5), (5.5, 0.17, 1.36), trim)
put("Sun", (0, 4.55, -5), (1.15, 1.15, 1.15), gold, shape="gem")
put("Shutter", (0, 1.84, -5), (2.72, 3.3, 0.33), "235368", "door")
put("Beyond", (0, 1.2, -6.45), (5, 2.4, 1.6), kind="exit")
for x, y, z in [(-2, 0.9, 3), (2, 0.9, 0.9), (0, 1.1, -2.6)]:
    put("Shard", (x, y, z), (0.75, 1.2, 0.75), gold, "pickup", "gem")
    put("Socket", (x, y-0.87, z), (0.95, 0.08, 0.95), dark, shape="round")
    put("Rim", (x, y-0.81, z), (0.7, 0.05, 0.7), gold, shape="round")
path = Path(__file__).resolve().parents[1] / "assets" / "tidegate.glb"
bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_extras=True,
                          export_yup=True, export_image_format="AUTO", export_animations=False)
