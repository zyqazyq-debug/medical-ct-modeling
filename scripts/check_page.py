"""Exercise the generated offline page with installed Chrome."""

from pathlib import Path
from playwright.sync_api import sync_playwright
import json, sys, zipfile, io
import numpy as np
import trimesh

root = Path(sys.argv[1]).resolve()
report = json.loads((root / "report.json").read_text(encoding="utf8"))
n = len(report["parts"])
layers = report["shape"][0]
with sync_playwright() as p:
    browser = p.chromium.launch(
        headless=True,
        channel="chrome",
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    )
    page = browser.new_page(viewport={"width": 1360, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((root / "index.html").as_uri(), wait_until="load", timeout=60000)
    page.wait_for_function(
        "window.__caseStatus?.rendered || window.__caseError", timeout=60000
    )
    assert not page.evaluate("window.__caseError || null"), errors
    status = page.evaluate("window.__caseStatus")
    assert status["parts"] == n and status["faces"] == sum(
        r["faces"] for r in report["parts"]
    )
    page.screenshot(path=str(root / "preview.png"))
    page.locator("#bones input").first.uncheck()
    assert page.evaluate("window.__caseStatus.visible.length") == n - 1

    def click(name):
        page.get_by_role("button", name=name, exact=True).click()

    with page.expect_download(timeout=60000) as event:
        click("导出全部 GLB")
    assert event.value.path().read_bytes() == (root / "model.glb").read_bytes()
    with page.expect_download(timeout=60000) as event:
        click("导出可见 STL")
    with zipfile.ZipFile(event.value.path()) as archive:
        included = report["parts"][1:]
        assert set(archive.namelist()) == {"parts.txt", *(r["file"] for r in included)}
        for r in included:
            mesh = trimesh.load_mesh(
                io.BytesIO(archive.read(r["file"])), file_type="stl"
            )
            assert len(mesh.faces) == r["faces"]
            assert np.allclose(mesh.bounds, r["bounds"], atol=0.001, rtol=0)
    status.update(glbExact=True, exportedParts=len(included))
    click("侧面")
    click("切片")
    slider = page.get_by_role("slider", name="CT 轴位层面")
    for key, k in [("End", layers), ("Home", 1)]:
        slider.press(key)
        assert f"{k} / {layers}" in page.locator("#layer").inner_text()
    page.locator("#overlay").uncheck()
    page.locator("#overlay").check()
    click("恢复全景")
    click("分件")
    assert page.evaluate("window.__caseStatus.visible.length") == n
    assert not errors, errors
    status.update(firstLastVerified=True, visibilityVerified=True, errors=errors)
    (root / "check.json").write_text(json.dumps(status))
    print(status)
    browser.close()
