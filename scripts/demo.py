"""Generate two synthetic ellipsoids and run the local workflow."""

import argparse, io, os, json, sys, zipfile, shutil, subprocess, tempfile
from pathlib import Path
import numpy as np
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, generate_uid

scripts = Path(__file__).resolve().parent


def make_zip(path):
    study, series, frame = [generate_uid() for _ in range(3)]
    z, y, x = np.indices((48, 96, 128))
    a = ((x - 36) / 16) ** 2 + ((y - 48) / 20) ** 2 + ((z - 24) / 19) ** 2
    b = ((x - 91) / 12) ** 2 + ((y - 49) / 16) ** 2 + ((z - 23) / 16) ** 2
    v = np.where(a < 1, 970, np.where(b < 1, 800, -900)).astype("<i2")
    with zipfile.ZipFile(path, "x", zipfile.ZIP_DEFLATED) as archive:
        for k in reversed(range(len(v))):
            m = FileMetaDataset()
            m.TransferSyntaxUID = ExplicitVRLittleEndian
            m.MediaStorageSOPClassUID = CTImageStorage
            m.MediaStorageSOPInstanceUID = generate_uid()
            d = FileDataset(None, {}, file_meta=m, preamble=bytes(128))
            d.SOPClassUID = CTImageStorage
            d.SOPInstanceUID = m.MediaStorageSOPInstanceUID
            d.StudyInstanceUID = study
            d.SeriesInstanceUID = series
            d.FrameOfReferenceUID = frame
            d.Modality = "CT"
            d.SeriesNumber = 1
            d.InstanceNumber = k + 1
            d.ImagePositionPatient = [-51.2, -38.4, 1.25 * k - 30]
            d.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
            d.PixelSpacing = [0.8, 0.8]
            d.SliceThickness = 1.25
            d.Rows, d.Columns = v[k].shape
            d.PhotometricInterpretation = "MONOCHROME2"
            d.SamplesPerPixel = 1
            d.BitsAllocated = d.BitsStored = 16
            d.HighBit = 15
            d.PixelRepresentation = 1
            d.RescaleIntercept = 0
            d.RescaleSlope = 1
            d.PixelData = v[k].tobytes()
            buf = io.BytesIO()
            d.save_as(buf, enforce_file_format=True)
            archive.writestr(f"{48-k:03}.dcm", buf.getvalue())


def run(*args):
    subprocess.run([sys.executable, scripts / args[0], *args[1:]], check=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--check", action="store_true")
    p.add_argument("--open", action="store_true")
    p.add_argument("--out", type=Path)
    args = p.parse_args()
    base = Path(os.getenv("ProgramFiles", "C:/Program Files"))
    blender = shutil.which("blender") or next(
        (
            str(f)
            for f in sorted(
                base.glob("Blender Foundation/Blender */blender.exe"), reverse=True
            )
        ),
        None,
    )
    chrome = shutil.which("chrome") or next(
        (
            str(f)
            for f in [
                Path(os.getenv(key, "")) / "Google/Chrome/Application/chrome.exe"
                for key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
            ]
            if f.is_file()
        ),
        None,
    )
    print("Blender:", blender or "未检测到", "Chrome:", chrome or "未检测到")
    if args.check:
        sys.exit(0)
    root = args.out or Path(tempfile.mkdtemp(prefix="CT-demo-"))
    root.mkdir(parents=True, exist_ok=True)
    archive = root / "synthetic.zip"
    work = root / "work"
    out = root / "out"
    make_zip(archive)
    run("ct.py", archive, "--series", "1", "--out", work)
    plan = dict(
        key=json.loads((work / "grid.json").read_text())["key"],
        threshold=290,
        minimum_mm3=10,
        parts=[
            dict(name="模拟体 A", color="#ebca98", cores=[[640, 1]]),
            dict(name="模拟体 B", color="#83caca", cores=[[640, 2]]),
        ],
    )
    (root / "plan.json").write_text(json.dumps(plan))
    run("model.py", work, root / "plan.json", out)
    run(
        "preview.py",
        work,
        out,
        "--title",
        "合成 CT · 双椭球",
        "--note",
        "仅作软件测试，不含真实病例。",
    )
    print(out / "index.html", flush=True)
    if blender:
        subprocess.run(
            [
                blender,
                "-b",
                "--factory-startup",
                "--python-exit-code",
                "1",
                "-P",
                scripts / "intersections.py",
                "--",
                out,
            ],
            check=True,
        )
    if chrome:
        run("check_page.py", out)
    if blender and chrome:
        run("publish.py", out)
    else:
        print("缺少完整验收环境，已输出预览、STL 和 GLB，未生成验收包。")
    if args.open:
        os.startfile(out / "index.html")
