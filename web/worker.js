import { scan, volume } from "./dicom.js";
import { segment } from "./segment.js";
import { surface, audit } from "./mesh.js";
import { output } from "./output.js";
let file, series, v, selected, result;
const progress = (label, f) => postMessage({ type: "progress", label, f });
const requireOk = (v, msg) => {
  if (!v) throw Error(msg);
};
function slice(k) {
  const { w, h, n } = selected.grid;
  k = Math.min(n - 1, Math.max(0, k));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const hu = v[k * w * h + i];
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = (hu + 300) * 0.1275;
    data[i * 4 + 3] = 255;
  }
  postMessage({ type: "slice", k, data }, [data.buffer]);
}
onmessage = async ({ data: d }) => {
  try {
    if (d.type === "scan") {
      file = d.file;
      const r = await scan(file, progress);
      series = r.series;
      postMessage({
        type: "series",
        items: series.map(({ grid, kernel, number }) => ({
          grid,
          kernel,
          number,
        })),
        matched: r.matched,
        issues: r.issues,
      });
    } else if (d.type === "load") {
      selected = series[d.index];
      v = result = null;
      v = await volume(file, selected, progress);
      postMessage({ type: "ready", grid: selected.grid });
      slice(Math.floor(selected.grid.n / 2));
    } else if (d.type === "slice") {
      slice(d.k);
    } else if (d.type === "zip") {
      postMessage({ type: "zip", blob: result.archive() });
    } else if (d.type === "build") {
      result = null;
      const { grid, number, kernel } = selected;
      const { plan, threshold, core, minimum } = d;
      requireOk(
        [threshold, core, minimum].every(Number.isFinite) &&
          threshold >= 100 &&
          threshold <= 2000 &&
          core > threshold &&
          minimum >= 1,
        "请检查阈值和体积设置",
      );
      if (plan) {
        const g = plan.grid;
        requireOk(
          g &&
            ["w", "h", "n"].every((k) => g[k] === grid[k]) &&
            ["sp", "origin"].every(
              (k) =>
                g[k]?.length === 3 &&
                grid[k].every((a, i) => Math.abs(a - g[k][i]) < 0.0001),
            ),
          "标记与当前 CT 网格不一致",
        );
      }
      progress("平滑与三维分区", 0.05);
      const { rows, points, labels, missing } = segment(v, grid, d);
      const shell = labels.slice();
      const { w, h } = grid;
      let trimmed = 0;
      for (const group of points)
        for (const i of group) {
          const a = labels[i];
          let contacts = 0;
          for (const d of [-1, 1, -w, w, -w * h, w * h])
            if (
              !(
                Math.abs(d) === 1 &&
                Math.floor(i / w) !== Math.floor((i + d) / w)
              ) &&
              !(
                Math.abs(d) === w &&
                Math.floor(i / (w * h)) !== Math.floor((i + d) / (w * h))
              ) &&
              labels[i + d] &&
              labels[i + d] !== a
            )
              contacts++;
          if (contacts >= 2) {
            shell[i] = 0;
            trimmed++;
          }
        }
      const meshes = points.map((p, i) => {
        progress(
          "提取并平滑表面 " + (i + 1) + " / " + rows.length,
          i / rows.length,
        );
        if (!p.some((t) => shell[t]))
          throw Error("分组过小，请修订标记或核心阈值");
        const mesh = surface(p, i + 1, shell, grid);
        Object.assign(rows[i], {
          file: String(i + 1).padStart(2, "0") + ".stl",
          vertices: mesh.p.length / 3,
          faces: mesh.index.length / 3,
          volume_mm3: mesh.volume,
          badEdges: mesh.bad,
          bounds: [
            mesh.geo.boundingBox.min.toArray(),
            mesh.geo.boundingBox.max.toArray(),
          ],
        });
        return mesh;
      });
      const hits = audit(meshes, progress);
      const ok = !hits.length && !meshes.some((m) => m.bad);
      const note =
        (plan ? "按本次标记分区。" : "自动候选分区，不代表解剖命名。") +
        (ok
          ? "网格边和非相邻面相交筛查通过。"
          : "存在异常边或相交风险，见报告。") +
        "接触面局部收缩并剔除多面接触体素，勿用于测量间隙。";
      const report = {
        engine: "browser-1",
        grid,
        number,
        kernel,
        threshold,
        core,
        minimum,
        mode: plan ? "points" : "auto",
        parts: rows,
        contactVoxelsRemoved: trimmed,
        unassignedVoxels: missing,
        intersectionPairs: hits,
        ok,
        note,
      };
      result = output(selected, v, labels, meshes, report, progress);
      postMessage({
        type: "result",
        report,
        model: result.model,
        html: result.html,
      });
    }
  } catch (e) {
    postMessage({ type: "error", message: e.message });
  }
};
