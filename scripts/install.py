"""Windows x64 self-contained skill setup."""

import argparse, os, sys, subprocess, shutil, venv
from pathlib import Path

src = Path(__file__).resolve().parents[1]


def install(dst, env, offline):
    if sys.version_info[:2] != (3, 10) or sys.maxsize < 2**32:
        raise SystemExit("需要 64 位 Python 3.10")
    if dst.exists() and dst.resolve() != src and any(dst.iterdir()):
        raise SystemExit(f"已存在技能，保留原目录 {dst}。请在原目录更新后重新运行。")
    python = env / "Scripts/python.exe"
    if not python.exists():
        venv.create(env, with_pip=True)
    wheels = src / "wheels"
    sources = []
    if wheels.is_dir():
        sources.append(["--no-index", "--find-links", str(wheels)])
    if not offline:
        sources.extend(
            [
                ["--index-url", url]
                for url in [
                    "https://pypi.tuna.tsinghua.edu.cn/simple",
                    "https://mirrors.aliyun.com/pypi/simple/",
                    "https://pypi.org/simple",
                ]
            ]
        )
    for flags in sources:
        print("安装来源", flags[-1], flush=True)
        if not subprocess.call(
            [
                python,
                "-m",
                "pip",
                "--isolated",
                "install",
                "--disable-pip-version-check",
                "--timeout",
                "12",
                "--retries",
                "1",
                "--only-binary=:all:",
                "--require-hashes",
                *flags,
                "-r",
                src / "windows.lock",
            ]
        ):
            break
    else:
        raise SystemExit("依赖安装失败，请核对网络或使用离线依赖包。")
    subprocess.run([python, "-m", "pip", "check"], check=True)
    subprocess.run(
        [
            python,
            "-c",
            "import numpy, scipy, skimage.measure, pydicom, trimesh, PIL, playwright.sync_api",
        ],
        check=True,
    )
    if dst.resolve() != src:
        dst.mkdir(parents=True, exist_ok=True)
        for item in ["scripts", "assets", "agents"]:
            shutil.copytree(
                src / item, dst / item, ignore=shutil.ignore_patterns("__pycache__")
            )
        for item in [
            "README.md",
            "requirements.txt",
            "windows.lock",
            "Install.cmd",
            "Demo.cmd",
            "SKILL.md",
        ]:
            shutil.copy2(src / item, dst / item)
    print("已安装", dst, "\nPython", python)
    subprocess.run([python, dst / "scripts/demo.py", "--check"], check=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument(
        "--dest",
        type=Path,
        default=Path(os.getenv("CODEX_HOME", str(Path.home() / ".codex")))
        / "skills/medical-ct-modeling",
    )
    p.add_argument(
        "--env",
        type=Path,
        default=Path(os.environ["LOCALAPPDATA"]) / "MedicalCT/venv310",
    )
    p.add_argument("--offline", action="store_true")
    args = p.parse_args()
    install(args.dest.resolve(), args.env.resolve(), args.offline)
