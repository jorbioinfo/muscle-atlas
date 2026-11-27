"""Inventory a .blend file headlessly.

Usage:
  blender --background --disable-autoexec <file.blend> \
          --python tools/inspect_blend.py -- <out.json>

Writes one JSON document describing every collection (full path, object
counts) and every object (type, collections, mesh stats, custom properties,
modifiers, shape keys, parent, transforms). Read-only: never saves the .blend.
"""
import json
import re
import sys
import time

import bpy
from mathutils import Vector

t0 = time.time()
out_path = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "inventory.json"


def jsonable(v):
    """Recursively convert an ID-property value into json-serialisable data."""
    if isinstance(v, (int, float, str, bool)) or v is None:
        return v
    if hasattr(v, "keys"):  # IDPropertyGroup and dict-likes
        return {k: jsonable(v[k]) for k in v.keys()}
    if hasattr(v, "to_list"):
        return jsonable(v.to_list())
    if isinstance(v, bytes):
        return v.decode("utf-8", "replace")
    try:
        return [jsonable(x) for x in v]
    except TypeError:
        return repr(v)


def props(idblock):
    if idblock is None:
        return {}
    return {k: jsonable(idblock[k]) for k in idblock.keys()}


# ---- collections ---------------------------------------------------------
coll_paths = {}  # collection name -> list of paths (a collection may be linked twice)


def walk(coll, prefix):
    path = f"{prefix}/{coll.name}" if prefix else coll.name
    coll_paths.setdefault(coll.name, []).append(path)
    for child in coll.children:
        walk(child, path)


scene = bpy.context.scene
for child in scene.collection.children:
    walk(child, "")

collections = []
for c in bpy.data.collections:
    types = {}
    for o in c.objects:
        types[o.type] = types.get(o.type, 0) + 1
    collections.append({
        "name": c.name,
        "paths": coll_paths.get(c.name, []),  # empty => not linked into the scene
        "children": [ch.name for ch in c.children],
        "direct_objects": len(c.objects),
        "recursive_objects": len(c.all_objects),
        "direct_types": types,
        "hide_viewport": c.hide_viewport,
        "hide_render": c.hide_render,
        "custom_props": props(c),
    })

# ---- objects -------------------------------------------------------------
def mat(m):
    return [[round(x, 6) for x in row] for row in m]


def world_bbox(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = [min(p[i] for p in pts) for i in range(3)]
    hi = [max(p[i] for p in pts) for i in range(3)]
    return [round(x, 5) for x in lo], [round(x, 5) for x in hi]


mesh_cache = {}  # mesh datablock name -> stats (left/right objects share one mesh)


def mesh_stats(me):
    if me.name not in mesh_cache:
        per_slot = {}
        for p in me.polygons:
            per_slot[p.material_index] = per_slot.get(p.material_index, 0) + p.loop_total - 2
        mesh_cache[me.name] = {
            "verts": len(me.vertices),
            "faces": len(me.polygons),
            "tris": sum(per_slot.values()),
            "tris_per_material_slot": {str(k): v for k, v in sorted(per_slot.items())},
        }
    return mesh_cache[me.name]


objects = []
for o in bpy.data.objects:
    rec = {
        "name": o.name,
        "type": o.type,
        "data_name": o.data.name if o.data else None,
        "data_users": o.data.users if o.data else None,
        "collections": [c.name for c in o.users_collection],
        "in_scene": o.name in scene.objects,
        "parent": o.parent.name if o.parent else None,
        "parent_type": o.parent_type if o.parent else None,
        "location": list(o.location),
        "rotation_euler": list(o.rotation_euler),
        "rotation_mode": o.rotation_mode,
        "scale": list(o.scale),
        "delta_location": list(o.delta_location),
        "delta_rotation_euler": list(o.delta_rotation_euler),
        "delta_scale": list(o.delta_scale),
        "matrix_world": mat(o.matrix_world),
        "matrix_parent_inverse": mat(o.matrix_parent_inverse),
        "world_determinant": round(o.matrix_world.determinant(), 6),
        "hide_viewport": o.hide_viewport,
        "hide_render": o.hide_render,
        "hide_get": o.hide_get() if o.name in scene.objects else None,
        "modifiers": [{"name": m.name, "type": m.type, "show_viewport": m.show_viewport}
                      for m in o.modifiers],
        "constraints": [c.type for c in o.constraints],
        "custom_props": props(o),
    }
    if o.type == "MESH":
        me = o.data
        lo, hi = world_bbox(o)
        rec.update(mesh_stats(me))
        rec.update({
            "world_bbox_min": lo,
            "world_bbox_max": hi,
            "materials": [m.name if m else None for m in me.materials],
            "shape_keys": [k.name for k in me.shape_keys.key_blocks] if me.shape_keys else [],
            "vertex_groups": len(o.vertex_groups),
            "mesh_custom_props": props(me),
            "dimensions": list(o.dimensions),
        })
    elif o.type == "FONT":
        try:
            rec["text_body"] = o.data.body
        except UnicodeDecodeError:  # some label bodies hold invalid UTF-8 bytes
            rec["text_body"] = None
            rec["text_body_error"] = "invalid utf-8"
    objects.append(rec)

type_counts = {}
for r in objects:
    type_counts[r["type"]] = type_counts.get(r["type"], 0) + 1

# ---- text datablocks (Z-Anatomy stores definitions here) -----------------
ID_PATTERN = re.compile(r"FMA\s*:?\s*\d+|TA2?\s*:?\s*\d+|A\d\d\.\d+\.\d+")
texts = []
for t in bpy.data.texts:
    body = t.as_string()
    texts.append({
        "name": t.name,
        "chars": len(body),
        "head": body[:160],
        "id_like_matches": ID_PATTERN.findall(body)[:5],
    })

us = scene.unit_settings
doc = {
    "blend_file": bpy.data.filepath,
    "blend_version_file": list(bpy.data.version),
    "blender_version": bpy.app.version_string,
    "scene": scene.name,
    "scenes": [s.name for s in bpy.data.scenes],
    "unit_system": us.system,
    "unit_scale_length": us.scale_length,
    "length_unit": us.length_unit,
    "frame_current": scene.frame_current,
    "counts": {
        "objects": len(bpy.data.objects),
        "collections": len(bpy.data.collections),
        "meshes": len(bpy.data.meshes),
        "materials": len(bpy.data.materials),
        "texts": [t.name for t in bpy.data.texts],
        "armatures": len(bpy.data.armatures),
        "actions": len(bpy.data.actions),
        "object_types": type_counts,
    },
    "top_level_collections": [c.name for c in scene.collection.children],
    "scene_root_objects": [o.name for o in scene.collection.objects],
    "collections": collections,
    "objects": objects,
    "texts": texts,
    "elapsed_s": round(time.time() - t0, 2),
}

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=1)
print(f"[inspect_blend] wrote {out_path}: {len(objects)} objects, "
      f"{len(collections)} collections in {doc['elapsed_s']}s")
