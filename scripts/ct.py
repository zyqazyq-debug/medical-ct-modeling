"""Local CT series selection, geometry validation and review images."""

import argparse, io, zipfile, json, hashlib
from pathlib import Path
import numpy as np
import pydicom
from PIL import Image
import scipy.ndimage as nd


def read(path, series):
    groups = {}
    with zipfile.ZipFile(path) as z:
        for f in z.infolist():
            if f.is_dir():
                continue
            with z.open(f) as stream:
                try:
                    h = pydicom.dcmread(stream, stop_before_pixels=True)
                except pydicom.errors.InvalidDicomError:
                    continue
            if h.get("Modality") != "CT" or not hasattr(h, "ImagePositionPatient"):
                continue
            groups.setdefault((str(h.SeriesNumber), h.SeriesInstanceUID), []).append(
                (h, f)
            )
        for (num, _), items in groups.items():
            print(num, len(items), items[0][0].get("ConvolutionKernel", ""))
        if series is None:
            return
        candidates = [v for (n, _), v in groups.items() if n == series]
        if len(candidates) != 1:
            raise ValueError("Select one unambiguous series")
        items = candidates[0]
        items.sort(key=lambda p: float(p[0].ImagePositionPatient[2]))
        first = items[0][0]
        pos = np.array([h.ImagePositionPatient for h, _ in items], float)
        if len(items) < 2:
            raise ValueError("Need a volume")
        dz = np.median(np.diff(pos[:, 2]))
        if dz <= 0 or not np.allclose(
            pos, pos[0] + np.arange(len(items))[:, None] * [0, 0, dz], atol=0.03, rtol=0
        ):
            raise ValueError("Irregular, tilted or missing slices")
        iop = np.array(first.ImageOrientationPatient, float)
        if not np.allclose(
            iop, [iop[0], 0, 0, 0, iop[4], 0], atol=1e-5
        ) or not np.allclose(abs(iop[[0, 4]]), 1):
            raise ValueError("Oblique series requires resampling")
        sp = np.array([*first.PixelSpacing[::-1], dz], float)
        if not np.all(sp > 0):
            raise ValueError("Invalid spacing")
        v = np.empty((len(items), first.Rows, first.Columns), np.float32)
        for k, (h, f) in enumerate(items):
            if (
                (h.Rows, h.Columns) != (first.Rows, first.Columns)
                or int(h.get("NumberOfFrames", 1)) != 1
                or not np.allclose(iop, h.ImageOrientationPatient)
                or not np.allclose(first.PixelSpacing, h.PixelSpacing)
                or h.get("FrameOfReferenceUID") != first.get("FrameOfReferenceUID")
            ):
                raise ValueError("Mixed geometry")
            a = pydicom.dcmread(io.BytesIO(z.read(f)))
            v[k] = a.pixel_array.astype("f") * float(a.RescaleSlope) + float(
                a.RescaleIntercept
            )
        org = pos[0].copy()
        for j in [0, 1]:
            if iop[4 * j] < 0:
                org[j] -= (v.shape[2 - j] - 1) * sp[j]
                v = np.flip(v, 2 - j)
        return np.ascontiguousarray(v), sp, org


def field(v, sp):
    return nd.gaussian_filter(v, 0.45 / sp[::-1])


def inspect(v, sp, org, out):
    meta = dict(spacing=sp.tolist(), origin=org.tolist(), shape=list(v.shape))
    meta["key"] = (
        hashlib.sha256(v.data).hexdigest() + ":" + json.dumps(meta, sort_keys=True)
    )
    (out / "grid.json").write_text(json.dumps(meta, indent=2))
    np.save(out / "ct.npy", v)
    a = field(v, sp)
    for axis in [1, 2]:
        im = Image.fromarray(np.clip((v.max(axis)[::-1] - 150) / 5, 0, 255).astype("B"))
        im.resize((im.width, round(im.height * sp[2] / sp[axis - 1]))).save(
            out / f"projection{axis}.png"
        )
    report = {}
    for t in [290, 470, 640, 820, 970]:
        lab, n = nd.label(a > t)
        count = np.bincount(lab.ravel())
        boxes = nd.find_objects(lab)
        report[t] = [
            [int(count[i]), *[[s.start, s.stop] for s in boxes[i - 1][::-1]]]
            for i in np.argsort(-count[1:])[:80] + 1
            if count[i] >= 10
        ]
        del lab
    (out / "components.json").write_text(json.dumps(report))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("zip")
    p.add_argument("--series")
    p.add_argument("--out", type=Path)
    args = p.parse_args()
    if args.series and not args.out:
        p.error("Provide --out")
    result = read(args.zip, args.series)
    if result:
        args.out.mkdir(parents=True, exist_ok=False)
        inspect(*result, args.out)
