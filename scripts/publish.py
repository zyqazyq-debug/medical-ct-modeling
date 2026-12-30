"""Publish verified local output. Never contacts a network service."""

import argparse, json, os, shutil, tempfile, zipfile
from pathlib import Path


def publish(root, page):
    read = lambda name: json.loads((root / name).read_text(encoding="utf8"))
    report = read("report.json")
    check = read("check.json")
    if (
        check["parts"] != len(report["parts"])
        or check["errors"]
        or not check["firstLastVerified"]
        or not check["visibilityVerified"]
        or read("intersections.json")
    ):
        raise ValueError("Incomplete verification")
    files = [root / r["file"] for r in report["parts"]]
    if min(
        (root / name).stat().st_mtime_ns
        for name in ["check.json", "intersections.json"]
    ) < max(p.stat().st_mtime_ns for p in files + [root / "report.json"]):
        raise ValueError("Stale geometry audit")
    if (root / "index.html").stat().st_mtime_ns > (
        root / "check.json"
    ).stat().st_mtime_ns:
        raise ValueError("Stale viewer check")
    with zipfile.ZipFile(
        root / "models.zip", "x", zipfile.ZIP_DEFLATED, compresslevel=3
    ) as z:
        for row, file in zip(report["parts"], files):
            z.write(file, file.name)
        for name in [
            "report.json",
            "model.glb",
            "check.json",
            "intersections.json",
            "preview.png",
        ]:
            z.write(root / name, name)
        z.writestr(
            "parts.txt",
            "STL LPS mm / GLB Y-up m\n"
            + "\n".join(r["file"] + "  " + r["name"] for r in report["parts"])
            + "\n影像派生分组，仅供可视化复核。接触区局部收缩，勿据此测量间隙。",
        )
    with zipfile.ZipFile(root / "models.zip") as z:
        if z.testzip():
            raise ValueError("Archive check failed")
    if page:
        if page.name != "index.html":
            raise ValueError("Use a designated index.html")
        page.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=page.parent, delete=False) as tmp:
            with (root / "index.html").open("rb") as source:
                shutil.copyfileobj(source, tmp)
        os.replace(tmp.name, page)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("root", type=Path)
    p.add_argument("--page", type=Path)
    a = p.parse_args()
    publish(a.root, a.page)
