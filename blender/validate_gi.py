"""Bake a neutral plane beside a red surface to verify RGB indirect transport."""
from array import array
import json
from pathlib import Path
import runpy

import bpy

pavilion = runpy.run_path(str(Path(__file__).with_name("pavilion.py")))
box, light, mat = (pavilion[key] for key in ("box", "light", "mat"))
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
mat("Neutral Receiver", "AFAFAF", .8)
mat("Scarlet Wall", "EA2918", .8)
receiver = box("Receiver", (0, -.035, 0), (3.5, .07, 3.5), "Neutral Receiver")
box("Red diffuse wall", (0, 1.30, -1.70), (3.5, 2.6, .1), "Scarlet Wall")
light("Wall illumination", (0, 1.65, 1.15), (0, 1.35, -1.7), 750, size=1.3)
scene = bpy.context.scene
scene.world.color = (0, 0, 0)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 96
pavilion["activate"](receiver)
image = bpy.data.images.new("Indirect RGB Validation", 48, 48, float_buffer=True)
nodes = receiver.active_material.node_tree.nodes
target = nodes.new("ShaderNodeTexImage")
target.image = image
nodes.active = target
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"}, margin=1)
pixels = array("f", [0]) * len(image.pixels)
image.pixels.foreach_get(pixels)
mean = [sum(pixels[i::4]) / (48 ** 2) for i in range(3)]
ratio = mean[0] / max(mean[1], .00001)
if mean[0] < .0004 or ratio < 1.6:
    raise RuntimeError(f"Unexpected indirect RGB data: {mean}, red/green {ratio}")
report = {"receiver": "neutral diffuse", "bounceSurface": "red diffuse", "samples": 96,
          "meanLinearRgb": mean, "redToGreen": ratio}
output = Path(__file__).resolve().parents[1] / "verification" / "albedo-neutral-bounce.json"
output.write_text(json.dumps(report, indent=2) + "\n")
print("Verified colored indirect transport:", report)
