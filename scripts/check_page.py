"""Exercise the generated offline page with installed Chrome."""

from pathlib import Path
from playwright.sync_api import sync_playwright
import json, sys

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
