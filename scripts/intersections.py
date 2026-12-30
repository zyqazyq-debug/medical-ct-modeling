"""Optional independent check. Run under Blender in background."""

import json, sys, itertools
from pathlib import Path
from mathutils.bvhtree import BVHTree
import bpy

root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
trees = {}
hits = {}
for row in json.loads((root / "report.json").read_text(encoding="utf8"))["parts"]:
    name = row["file"]
    bpy.ops.wm.stl_import(filepath=str(root / name), use_facet_normal=False)
    mesh = bpy.context.object.data
    faces = [tuple(f.vertices) for f in mesh.polygons]
    tree = BVHTree.FromPolygons(
        [tuple(v.co) for v in mesh.vertices], faces, all_triangles=True
    )
    trees[name] = tree
    count = sum(
        1 for a, b in tree.overlap(tree) if a < b and set(faces[a]).isdisjoint(faces[b])
    )
    if count:
        hits[name] = count
for a, b in itertools.combinations(trees, 2):
    count = len(trees[a].overlap(trees[b]))
    if count:
        hits[a + " / " + b] = count
print(hits)
(root / "intersections.json").write_text(json.dumps(hits))
if hits:
    raise ValueError("Review mesh intersections")
