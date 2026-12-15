"""Render every model in a glb side by side, to check shapes after make_models.py.

    /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/preview_models.py -- assets/models/rail.glb out.png
"""
import math, sys
import bpy

glb, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
palette = {'sideL': (0.55, 0.2, 0.45), 'sideR': (0.45, 0.2, 0.55), 'end_front': (0.95, 0.75, 0.1), 'end_rear': (0.6, 0.6, 0.6),
           'roof': (0.8, 0.82, 0.85), 'under': (0.15, 0.15, 0.17), 'wheel': (0.25, 0.25, 0.27), 'glass': (0.1, 0.15, 0.22),
           'body': (0.9, 0.9, 0.92), 'dark': (0.12, 0.12, 0.14), 'wing': (0.75, 0.78, 0.8), 'engine': (0.5, 0.55, 0.65),
           'tail': (0.85, 0.85, 0.9), 'prop': (0.2, 0.2, 0.2), 'metal': (0.3, 0.3, 0.32), 'sign': (0.9, 0.5, 0.1)}
for m in bpy.data.materials:
    c = palette.get(m.name, (0.7, 0.7, 0.7))
    m.diffuse_color = (*c, 1)
# lay the models out in rows, largest first
x = y = row_h = 0.0
for o in sorted(objs, key=lambda o: -o.dimensions.x):
    if x > 90: x, y, row_h = 0.0, y + row_h + 6, 0.0
    o.location = (x + o.dimensions.x / 2, y, 0)
    x += o.dimensions.x + 6
    row_h = max(row_h, o.dimensions.z)          # glTF +Y imported as Blender -Y? depth is fine for spacing
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.scene.collection.objects.link(cam)
cam.data.type = 'ORTHO'
cam.data.ortho_scale = max(x, y + row_h) + 10
cam.location = (cam.data.ortho_scale / 2 - 5, -60, 45)
cam.rotation_euler = (math.radians(60), 0, math.radians(-12))
bpy.context.scene.camera = cam
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'MATERIAL'
sc.display.shading.show_cavity = True
sc.render.resolution_x, sc.render.resolution_y = 1800, 1000
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print('rendered', len(objs), 'objects to', out)
