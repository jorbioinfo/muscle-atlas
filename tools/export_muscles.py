"""Export the Z-Anatomy muscles and bones to a single glb (Task 2, Step 1).

Usage (headless, never saves the .blend):
  blender --background --factory-startup --disable-autoexec \
          assets-src/extracted/Z-Anatomy/Startup.blend \
          --python-exit-code 1 --python tools/export_muscles.py -- \
          assets-src/raw.glb assets-src/export-manifest.json

What it does, all on in-memory copies:
  * selects the 509 meshes in `Bonus collection/Muscular system/Muscles` and
    the 277 solid meshes of `1: Skeletal system` (faces > 0, not .g/.j/.i);
  * evaluates each object through the depsgraph (applies SOLIDIFY, SUBSURF,
    MIRROR, BOOLEAN ...), ignoring hide_render;
  * bakes matrix_world (FONT .g parents, parent-inverse, delta_scale x=-1)
    into the vertices, plus a translation that puts the soles on z=0 and the
    feet centre on the origin; mirrored objects get their winding flipped so
    every exported node has an identity (positive) transform;
  * collapses materials to exactly `muscle`, `tendon` (faces on the source
    `Tendon` slot) and `bone`;
  * names nodes/meshes `m:<source name>` / `b:<source name>` and stores the
    same string in node extras {"src": ...};
  * exports Y-up glb (Blender +Z -> glTF +Y, Blender -Y (front) -> glTF +Z),
    no UVs, cameras, lights or animation;
  * writes a manifest with per-object world bboxes (glTF frame), triangle
    counts and signed volumes for tools/check-glb.mjs.
"""
import json
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix

t0 = time.time()
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_glb = argv[0] if len(argv) > 0 else "assets-src/raw.glb"
out_manifest = argv[1] if len(argv) > 1 else "assets-src/export-manifest.json"

EXPECTED_MUSCLES = 509
EXPECTED_BONES = 277
# Source naming defect (docs/asset-findings.md section 4): no suffix, but it is
# the left-side mirror of `Iliocostalis colli muscle.r`.
RENAME = {"Iliocostalis colli muscle": "Iliocostalis colli muscle.l"}

COLORS = {  # linear base colours, plain PBR
    "muscle": (0.45, 0.06, 0.05, 1.0),
    "tendon": (0.80, 0.76, 0.66, 1.0),
    "bone": (0.86, 0.82, 0.72, 1.0),
}


def find_collection(path):
    coll = bpy.context.scene.collection
    for part in path.split("/"):
        matches = [c for c in coll.children if c.name == part]
        if len(matches) != 1:
            raise SystemExit(f"collection path not found: {path} (at {part!r})")
        coll = matches[0]
    return coll


muscle_coll = find_collection("Bonus collection/Muscular system/Muscles")
bone_coll = find_collection("1: Skeletal system")

muscles = sorted((o for o in muscle_coll.objects if o.type == "MESH"), key=lambda o: o.name)
bones = sorted(
    (o for o in bone_coll.objects
     if o.type == "MESH" and len(o.data.polygons) > 0
     and not o.name.endswith((".g", ".j", ".i"))),
    key=lambda o: o.name,
)
print(f"selected muscles={len(muscles)} bones={len(bones)}")
if len(muscles) != EXPECTED_MUSCLES or len(bones) != EXPECTED_BONES:
    raise SystemExit("unexpected object counts")

materials = {}
for name, rgba in COLORS.items():
    clash = bpy.data.materials.get(name)
    if clash is not None:  # free the exact name for our material (in memory only)
        clash.name = f"__src_{name}"
    mat = bpy.data.materials.new(name)
    if mat.name != name:
        raise SystemExit(f"could not claim material name {name!r}")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.6 if name == "muscle" else 0.5
    mat.use_backface_culling = True  # winding is verified outward -> doubleSided: false
    materials[name] = mat

dg = bpy.context.evaluated_depsgraph_get()
to_gltf = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)  # Blender -> glTF (Y up)


def mesh_arrays(me):
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
    me.loop_triangles.foreach_get("vertices", tri)
    tmat = np.empty(len(me.loop_triangles), dtype=np.int64)
    me.loop_triangles.foreach_get("material_index", tmat)
    return co.reshape(-1, 3), tri.reshape(-1, 3), tmat


def signed_volume(co, tri):
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6.0)


def outward_score(co, tri):
    """Area-weighted mean of dot(face normal, face centre - centroid), sign only."""
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    n = np.cross(b - a, c - a)
    d = (a + b + c) / 3.0 - co.mean(axis=0)
    return float(np.einsum("ij,ij->i", n, d).sum())


def degenerate_count(co, tri):
    """Triangles an exporter/welder may legitimately drop: coincident corners,
    (near) zero area, or a repeat of another triangle's vertex set."""
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    same = (a == b).all(axis=1) | (b == c).all(axis=1) | (a == c).all(axis=1)
    area2 = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    flat = area2 < 1e-12  # twice the area, m^2
    _, first = np.unique(np.sort(tri, axis=1), axis=0, return_index=True)
    dup = np.ones(len(tri), dtype=bool)
    dup[first] = False
    return int((same | flat | dup).sum())


# ---- pass 1: evaluated, world-baked copies -------------------------------
baked = []  # (src_obj, kind, export_name, mesh)
for kind, objs in (("m", muscles), ("b", bones)):
    for obj in objs:
        eo = obj.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(eo, preserve_all_data_layers=False, depsgraph=dg)
        mw = eo.matrix_world.copy()
        me.transform(mw)
        det = mw.to_3x3().determinant()
        if det < 0:
            me.flip_normals()  # mirrored: restore outward winding
        src_name = RENAME.get(obj.name, obj.name) if kind == "m" else obj.name
        baked.append({"obj": obj, "kind": kind, "name": f"{kind}:{src_name}",
                      "mesh": me, "det": det,
                      "modifiers": [m.type for m in obj.modifiers]})

# ground + feet centre from the baked geometry (Blender frame, Z up)
all_min = np.full(3, np.inf)
feet_min = np.full(3, np.inf)
feet_max = np.full(3, -np.inf)
for b in baked:
    co, _, _ = mesh_arrays(b["mesh"])
    b["bmin"], b["bmax"] = co.min(axis=0), co.max(axis=0)
    all_min = np.minimum(all_min, b["bmin"])
    if b["kind"] == "b" and b["bmax"][2] < 0.12:  # tarsals, metatarsals, phalanges of foot
        feet_min = np.minimum(feet_min, b["bmin"])
        feet_max = np.maximum(feet_max, b["bmax"])
feet_centre = (feet_min + feet_max) / 2.0
offset = np.array([-feet_centre[0], -feet_centre[1], -all_min[2]])
print(f"feet bbox {feet_min.round(4)} .. {feet_max.round(4)}; offset (Blender frame) {offset.round(5)}")
shift = Matrix.Translation(tuple(offset))

# ---- pass 2: materials, objects, manifest --------------------------------
export_coll = bpy.data.collections.new("__export")
bpy.context.scene.collection.children.link(export_coll)
manifest_objs = []
for b in baked:
    me = b["mesh"]
    me.transform(shift)
    src_mats = [m.name if m else None for m in me.materials]
    if b["kind"] == "m":
        tendon_slots = {i for i, n in enumerate(src_mats) if n == "Tendon"}
        pmat = np.empty(len(me.polygons), dtype=np.int64)
        me.polygons.foreach_get("material_index", pmat)
        new = np.isin(pmat, list(tendon_slots)).astype(np.int64) if tendon_slots else np.zeros_like(pmat)
        me.materials.clear()
        me.materials.append(materials["muscle"])
        me.materials.append(materials["tendon"])
        me.polygons.foreach_set("material_index", new)
    else:
        me.materials.clear()
        me.materials.append(materials["bone"])
        me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), dtype=np.int64))
    for uv in list(me.uv_layers):
        me.uv_layers.remove(uv)
    me.update()
    me.name = b["name"]

    obj = bpy.data.objects.new(b["name"], me)
    if obj.name != b["name"]:
        raise SystemExit(f"name collision: wanted {b['name']!r}, got {obj.name!r}")
    obj["src"] = b["name"]
    export_coll.objects.link(obj)

    co, tri, tmat = mesh_arrays(me)
    g = co @ to_gltf.T
    # A few source meshes are wound inside-out on both sides (sheet-like
    # SOLIDIFY aponeurosis, air sinuses). Flip them when both the signed
    # volume and the centroid test agree, so front faces point outward.
    winding_fixed = signed_volume(g, tri) < 0 and outward_score(g, tri) < 0
    if winding_fixed:
        me.flip_normals()
        me.update()
        co, tri, tmat = mesh_arrays(me)
        g = co @ to_gltf.T
    manifest_objs.append({
        "name": b["name"],
        "source_object": b["obj"].name,
        "mirrored_in_source": bool(b["det"] < 0),
        "modifiers": b["modifiers"],
        "winding_fixed": bool(winding_fixed),
        "tris": int(len(tri)),
        "tris_tendon": int((tmat == 1).sum()) if b["kind"] == "m" else 0,
        # triangles with two coincident corners; gltf-transform weld drops them
        "tris_degenerate": int(degenerate_count(g, tri)),
        # bbox over vertices used by triangles (loose vertices are not exported)
        "bbox_min": g[np.unique(tri)].min(axis=0).round(6).tolist(),
        "bbox_max": g[np.unique(tri)].max(axis=0).round(6).tolist(),
        "signed_volume": signed_volume(g, tri),
        "outward_score": outward_score(g, tri),
    })

# ---- export ---------------------------------------------------------------
for o in bpy.context.view_layer.objects:
    o.select_set(False)
for o in export_coll.objects:
    o.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format="GLB",
    use_selection=True,
    use_visible=False,
    use_renderable=False,
    export_apply=False,          # modifiers already applied via the depsgraph
    export_yup=True,
    export_texcoords=False,
    export_normals=True,
    export_tangents=False,
    export_vertex_color="NONE",
    export_attributes=False,
    export_materials="EXPORT",
    export_cameras=False,
    export_lights=False,
    export_animations=False,
    export_skins=False,
    export_morph=False,
    export_extras=True,
    export_shared_accessors=False,
)



def strip_scene_extras(path):
    """export_extras also dumps the source scene's add-on settings (MeasureIt,
    stored views ...) into scenes[].extras; drop them, keep node extras."""
    import struct
    with open(path, "rb") as f:
        data = f.read()
    magic, version, _ = struct.unpack_from("<III", data, 0)
    json_len, json_type = struct.unpack_from("<II", data, 12)
    assert magic == 0x46546C67 and json_type == 0x4E4F534A
    doc = json.loads(data[20:20 + json_len])
    rest = data[20 + json_len:]
    for sc in doc.get("scenes", []):
        sc.pop("extras", None)
    doc.pop("extras", None)
    js = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    out = struct.pack("<II", len(js), 0x4E4F534A) + js + rest
    with open(path, "wb") as f:
        f.write(struct.pack("<III", magic, version, 12 + len(out)) + out)


strip_scene_extras(out_glb)

with open(out_manifest, "w") as f:
    json.dump({
        "source": bpy.data.filepath,
        "blender_version": bpy.app.version_string,
        "frame": "glTF: +Y up, metres, body faces +Z, anatomical left on +X",
        "blender_to_gltf": "(x, y, z) -> (x + ox, z + oz, -(y + oy)) with offset (ox, oy, oz)",
        "offset_blender_frame": offset.round(6).tolist(),
        "counts": {"m": len(muscles), "b": len(bones)},
        "tris_total": int(sum(o["tris"] for o in manifest_objs)),
        "objects": manifest_objs,
    }, f, indent=1, ensure_ascii=False)
print(f"wrote {out_glb} and {out_manifest} in {time.time() - t0:.1f}s; "
      f"tris={sum(o['tris'] for o in manifest_objs)}")
