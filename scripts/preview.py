"""Check exported meshes and build a self-contained review page."""

import argparse, json, base64, zlib, gzip, html, hashlib
from pathlib import Path
import numpy as np, scipy.ndimage as nd, trimesh


def enc(b):
    return base64.b64encode(b).decode()


def pack(b):
    return enc(gzip.compress(b, compresslevel=2, mtime=0))


def build(folder, out, title, note):
    assets = Path(__file__).resolve().parents[1] / "assets"
    d = json.loads((out / "report.json").read_text(encoding="utf8"))
    grid = json.loads((folder / "grid.json").read_text())
    v = np.load(folder / "ct.npy", mmap_mode="r")
    key = grid.pop("key")
    if key != d["plan"]["key"] or key != hashlib.sha256(
        v.data
    ).hexdigest() + ":" + json.dumps(grid, sort_keys=True):
        raise ValueError("Mismatched source")
    labels = np.load(out / "labels.npy", mmap_mode="r")
    if labels.shape != v.shape:
        raise ValueError("Label grid")
    n, h, w = v.shape
    sx, sy, sz = d["spacing"]
    x, y, z = d["origin"]
    rows = d["parts"]
    glb = (out / "model.glb").read_bytes()
    scene = trimesh.load_scene(out / "model.glb", process=False)
    if len(scene.geometry) != len(rows):
        raise ValueError("GLB count")
    ambient = []
    for r, g in zip(rows, scene.geometry.values()):
        m = trimesh.load_mesh(out / r["file"])
        if (
            not m.is_volume
            or len(m.faces) != r["faces"]
            or len(g.vertices) != r["vertices"]
            or len(g.faces) != r["faces"]
        ):
            raise ValueError("Invalid round trip")
        p = g.vertices[:, [0, 2, 1]] * [1000, -1000, 1000]
        if not np.allclose([p.min(0), p.max(0)], m.bounds, atol=0.001, rtol=0):
            raise ValueError("Unit or axis mismatch")
        # Local cavity shading estimated per part, independent of other parts.
        loc = (p - d["origin"]) / d["spacing"]
        normal = g.vertex_normals[:, [0, 2, 1]] * [1, -1, 1]
        lo = np.maximum(0, np.floor(loc.min(0) - 12).astype(int))
        hi = np.ceil(loc.max(0) + 13).astype(int)
        crop = labels[tuple(slice(a, b) for a, b in zip(lo[::-1], hi[::-1]))]
        density = nd.gaussian_filter(
            (crop == r["id"]).astype("f"), 2 / np.array(d["spacing"][::-1])
        )
        samples = nd.map_coordinates(
            density, (loc - lo + normal * 2 / d["spacing"])[:, ::-1].T, order=1
        )
        ambient.append(np.clip((samples - 0.1) * 530, 0, 170).astype("B").tobytes())
        r["group"] = "axial"
    bounds = np.array([r["bounds"] for r in rows])
    low = bounds[:, 0].min(0)
    high = bounds[:, 1].max(0)
    center = ((low + high) / 2).tolist()
    views = [
        [name, center, direction, float(max(high - low) * 1.12), None]
        for name, direction in [
            ("全景", [0.035, -1, 0.025]),
            ("后侧", [-0.035, 1, 0.025]),
            ("侧面", [1, 0, 0.02]),
            ("斜侧", [0.8, -1, 0.12]),
        ]
    ]
    ao = b"".join(ambient)
    data = dict(
        rows=rows,
        views=views,
        w=w,
        h=h,
        size=[w * sx, h * sy],
        plane=[x + (w - 1) * sx / 2, 0, -y - (h - 1) * sy / 2],
        z=z,
        dz=sz,
        indices=list(range(n)),
        slices=[],
        masks=[],
        mesh=pack(glb),
        ambient=pack(ao),
        lamps=pack(bytes(len(ao) * 4)),
    )
    for layer, mask in zip(v, labels):
        gray = np.clip((layer + 300) * 0.1275, 0, 255).astype("B")
        data["slices"].append(enc(zlib.compress(gray.tobytes(), 3)))
        data["masks"].append(enc(zlib.compress(mask.tobytes(), 3)))
    t = (assets / "template.html").read_text(encoding="utf8")
    js = (assets / "viewer.min.js").read_text(encoding="utf8")
    license_text = "\n".join(
        f.read_text(encoding="utf8") for f in assets.glob("*-LICENSE")
    )
    t = t.replace("</head>", "<!--" + license_text + "--></head>")
    import re

    values = dict(
        TITLE=html.escape(title),
        NOTE=html.escape(note),
        N=n,
        W=w,
        H=h,
        K=len(rows),
        JS=js.replace("</script", "<\\/script"),
        DATA=json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace(
            "<", "\\u003c"
        ),
    )
    result = re.sub(r"__([A-Z]+)__", lambda m: str(values[m[1]]), t)
    (out / "index.html").write_text(result, encoding="utf8")
    print(
        "verified",
        len(rows),
        "groups",
        sum(r["faces"] for r in rows),
        "faces",
        n,
        "slices",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--title", default="CT · 三维分件复核")
    p.add_argument("--note", default="逐组核对分界。")
    a = p.parse_args()
    build(a.folder, a.out, a.title, a.note)
