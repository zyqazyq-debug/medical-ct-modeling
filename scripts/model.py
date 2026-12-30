"""Density-weighted multiseed segmentation and bounded surface smoothing."""

import argparse, json, hashlib
from pathlib import Path
import numpy as np, scipy.ndimage as nd, scipy.sparse as sparse
import trimesh
from skimage.measure import marching_cubes
from ct import field
from PIL import Image


def segment(a, sp, plan):
    parts = plan["parts"]
    if not 2 <= len(parts) <= 64:
        raise ValueError("Fine mode requires 2 to 64 reviewed groups")
    t = plan["threshold"]
    lab, _ = nd.label(a > t)
    count = np.bincount(lab.ravel())
    keep = count * sp.prod() >= plan["minimum_mm3"]
    keep[0] = False
    idx = np.flatnonzero(keep[lab])
    del lab
    xyz = np.array(np.unravel_index(idx, a.shape)[::-1], dtype="i")
    seed = np.zeros(len(idx), "B")
    for h in sorted({h for r in parts for h, _ in r.get("cores", [])}):
        if h < t:
            raise ValueError("Core below mask")
        lab, _ = nd.label(a > h)
        rank = np.argsort(-np.bincount(lab.ravel())[1:]) + 1
        cores = lab.ravel()[idx]
        del lab
        for k, r in enumerate(parts, 1):
            for height, i in r.get("cores", []):
                if height == h:
                    if i < 1:
                        raise ValueError("Invalid rank")
                    sel = cores == rank[i - 1]
                    if np.any(sel & (seed != 0) & (seed != k)):
                        raise ValueError("Conflicting core")
                    seed[sel] = k
    for k, r in enumerate(parts, 1):
        for box in r.get("boxes", []):
            lo, hi = np.array(box).reshape(3, 2).T
            sel = ((xyz >= lo[:, None]) & (xyz < hi[:, None])).all(0)
            if np.any(sel & (seed != 0) & (seed != k)):
                raise ValueError(f"Conflicting box {k}")
            seed[sel] = k
        if not (seed == k).any():
            raise ValueError(f"Empty seed {k}")
    # Six-neighbour geodesics, penalize low-density bridges.
    cost = 1 + 12 * np.exp(-np.maximum(a.ravel()[idx] - t, 0) / 150)
    edges = []
    for j, stride in enumerate([1, a.shape[2], a.shape[1] * a.shape[2]]):
        u = np.flatnonzero(xyz[j] < a.shape[2 - j] - 1)
        v = np.searchsorted(idx, idx[u] + stride)
        ok = (v < len(idx)) & (idx[v.clip(max=len(idx) - 1)] == idx[u] + stride)
        u, v = u[ok], v[ok]
        edges.append((u, v, sp[j] * (cost[u] + cost[v]) / 2))
    u, v, w = map(np.concatenate, zip(*edges))
    graph = sparse.csr_matrix((w, (u, v)), shape=(len(idx),) * 2)
    _, _, src = sparse.csgraph.dijkstra(
        graph,
        directed=False,
        indices=np.flatnonzero(seed),
        min_only=True,
        return_predecessors=True,
    )
    out = np.zeros(a.shape, "B")
    valid = src >= 0
    out.ravel()[idx[valid]] = seed[src[valid]]
    print("unassigned candidate voxels", int((~valid).sum()))
    return out


def surface(mask, sp, org, other):
    # Retain marrow spaces. Separate contact surfaces locally.
    void, _ = nd.label(~mask)
    small = np.bincount(void.ravel()) < max(1, int(15 / sp.prod()))
    small[0] = False
    filled = mask | (small[void] & ~other[3:-3, 3:-3, 3:-3])
    del void
    scalar = nd.gaussian_filter(np.pad(filled.astype("f"), 3), 0.42 / sp[::-1])
    scalar -= 0.38 * nd.gaussian_filter(
        nd.binary_dilation(other).astype("f"), 0.65 / sp[::-1]
    )
    p, f, _, _ = marching_cubes(scalar, 0.5, allow_degenerate=False)
    p = (p[:, ::-1] - 3) * sp + org
    mesh = trimesh.Trimesh(p, f, process=False)
    if mesh.volume < 0:
        mesh.invert()
    start = mesh.vertices.copy()
    trimesh.smoothing.filter_taubin(mesh, lamb=0.48, nu=0.49, iterations=12)
    delta = mesh.vertices - start
    mesh.vertices = start + delta / np.maximum(
        1, np.linalg.norm(delta, axis=1, keepdims=True) / 0.45
    )
    if not mesh.is_volume or not np.isfinite(mesh.vertices).all():
        raise ValueError("Invalid surface")
    return mesh, float(np.linalg.norm(mesh.vertices - start, axis=1).max())


def run(folder, plan, out):
    grid = json.loads((folder / "grid.json").read_text())
    key = grid.pop("key")
    sp = np.array(grid["spacing"])
    org = np.array(grid["origin"])
    v = np.load(folder / "ct.npy", mmap_mode="r")
    if key != plan["key"] or key != hashlib.sha256(
        v.data
    ).hexdigest() + ":" + json.dumps(grid, sort_keys=True):
        raise ValueError("Wrong case or stale grid")
    out.mkdir(parents=True, exist_ok=False)
    labels = segment(field(v, sp), sp, plan)
    np.save(out / "labels.npy", labels)
    scene = trimesh.Scene()
    rows = []
    images = []
    for k, (r, sl) in enumerate(
        zip(plan["parts"], nd.find_objects(labels, max_label=len(plan["parts"]))), 1
    ):
        if sl is None:
            raise ValueError(f"Empty group {k}")
        offset = np.array([s.start for s in sl[::-1]])
        mask = labels[sl] == k
        region = tuple(
            slice(max(0, s.start - 3), min(n, s.stop + 3))
            for s, n in zip(sl, labels.shape)
        )
        local = np.pad(
            labels[region],
            [
                (max(0, 3 - s.start), max(0, s.stop + 3 - n))
                for s, n in zip(sl, labels.shape)
            ],
        )
        mesh, shift = surface(mask, sp, org + offset * sp, (local != 0) & (local != k))
        file = f"{k:02d}.stl"
        mesh.export(out / file)
        row = dict(
            id=k,
            name=r["name"],
            file=file,
            color=r["color"],
            faces=len(mesh.faces),
            vertices=len(mesh.vertices),
            max_shift_mm=shift,
            volume_mm3=mesh.volume,
            watertight=mesh.is_watertight,
            winding=mesh.is_winding_consistent,
            bounds=mesh.bounds.tolist(),
            shells=int(mesh.body_count),
        )
        print(
            k, row["name"], row["faces"], row["shells"], [(s.start, s.stop) for s in sl]
        )
        rows.append(row)
        mesh.vertices = mesh.vertices[:, [0, 2, 1]] * [1, 1, -1] / 1000
        mesh.visual.face_colors = [*bytes.fromhex(r["color"][1:]), 255]
        scene.add_geometry(mesh, geom_name=f"part{k:02d}", node_name=r["name"])
        images.append(np.hstack([mask.max(i)[::-1] for i in [1, 2]]))
        im = Image.fromarray(images[-1].astype("B") * 255)
        im.resize((im.width, round(im.height * sp[2] / sp[0]))).save(
            out / f"{k:02d}.png"
        )
    scene.export(out / "model.glb", include_normals=True)
    (out / "report.json").write_text(
        json.dumps(dict(**grid, parts=rows, plan=plan), ensure_ascii=False, indent=2),
        encoding="utf8",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for name in ["folder", "plan", "out"]:
        p.add_argument(name, type=Path)
    a = p.parse_args()
    run(a.folder, json.loads(a.plan.read_text(encoding="utf-8-sig")), a.out)
