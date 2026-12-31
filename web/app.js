const $ = (id) => document.getElementById(id);
const url = URL.createObjectURL(
  new Blob([WORKER], { type: "text/javascript" }),
);
let worker, grid, plan, idx, k, img, output, src, items, matched;
const ctx = $("slice").getContext("2d");
function say(s) {
  $("status").textContent = s;
}
function busy(flag) {
  for (const id of [
    "build",
    "series",
    "back",
    "zip",
    "plan",
    "mode",
    "slider",
    "add",
    "remove",
    "undo",
  ])
    $(id).disabled = flag;
  $("bar").hidden = $("cancel").hidden = !flag;
  $("bar").value = 0;
}
function resetResult() {
  $("frame").hidden = $("exports").hidden = true;
  $("frame").removeAttribute("src");
  if (src) URL.revokeObjectURL(src);
  src = output = null;
}
function reset() {
  worker?.terminate();
  resetResult();
  busy(false);
  $("empty").hidden = false;
  for (const id of ["editor", "series", "info"]) $(id).hidden = true;
  $("plan").value = "";
  grid = img = plan = null;
  idx = -1;
}
function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const json = (obj) =>
  new Blob([JSON.stringify(obj)], { type: "application/json" });
function draw() {
  if (!img) return;
  ctx.putImageData(img, 0, 0);
  $("layer").textContent =
    "轴位 " +
    (k + 1) +
    " / " +
    grid.n +
    "　·　z " +
    (grid.origin[2] + k * grid.sp[2]).toFixed(2) +
    " mm";
  if ($("mode").value === "manual")
    plan.parts.forEach((p, i) => {
      ctx.fillStyle = i === idx ? "#ffb35b" : "#64ebda";
      for (const [x, y, z] of p.points)
        if (z === k) ctx.fillRect(x - 1, y - 1, 3, 3);
    });
}
function tags() {
  $("tags").replaceChildren();
  plan.parts.forEach((p, i) => {
    const b = document.createElement("button");
    b.textContent = p.name + " · " + p.points.length;
    b.onclick = () => {
      idx = i;
      tags();
    };
    if (idx === i) b.className = "on";
    $("tags").append(b);
  });
  draw();
}
function load() {
  busy(true);
  resetResult();
  $("editor").hidden = true;
  $("empty").hidden = false;
  const index = +$("series").value,
    r = items[index],
    g = r.grid;
  $("info").hidden = false;
  $("info").textContent =
    (matched && index === 0 ? "同网格优先 STANDARD　｜　" : "") +
    g.w +
    " × " +
    g.h +
    " × " +
    g.n +
    "　·　间距 " +
    g.sp.map((a) => a.toFixed(3)).join(" × ") +
    " mm　·　层厚 " +
    g.thickness +
    " mm　·　切换序列会清空当前标记，请先保存。";
  $("plan").value = "";
  img = null;
  worker.postMessage({ type: "load", index });
}
function receive({ data: d }) {
  if (d.type === "progress") {
    $("bar").value = d.f;
    say(d.label + " " + Math.round(100 * d.f) + "%");
    return;
  }
  if (d.type === "slice") {
    k = d.k;
    img = new ImageData(d.data, grid.w, grid.h);
    draw();
    return;
  }
  busy(false);
  if (d.type === "series") {
    items = d.items;
    matched = d.matched;
    $("series").replaceChildren(
      ...items.map(
        (r, i) =>
          new Option(r.number + " · " + r.kernel + " · " + r.grid.n + " 层", i),
      ),
    );
    $("series").hidden = false;
    load();
    if (d.issues.length)
      $("info").textContent +=
        "　已跳过 " + d.issues.length + " 个不支持的序列";
  } else if (d.type === "ready") {
    grid = d.grid;
    plan = { grid, parts: [] };
    idx = -1;
    tags();
    $("slice").width = grid.w;
    $("slice").height = grid.h;
    $("slider").max = grid.n - 1;
    $("slider").value = Math.floor(grid.n / 2);
    $("empty").hidden = true;
    $("editor").hidden = false;
    $("mode").value = "auto";
    $("mode").onchange();
    say("可开始重建");
  } else if (d.type === "error") say("未完成 · " + d.message);
  else if (d.type === "result") {
    output = d;
    src = URL.createObjectURL(d.html);
    $("frame").src = src;
    $("editor").hidden = true;
    $("frame").hidden = $("exports").hidden = false;
    const r = d.report;
    say(
      r.parts.length +
        " 组 · " +
        r.parts.reduce((s, p) => s + p.faces, 0).toLocaleString() +
        " 个三角面",
    );
    $("quality").textContent = r.ok
      ? "网格筛查通过 · 请复核分区"
      : "检测到几何风险 · 请查看报告";
  } else if (d.type === "zip") {
    save(d.blob, "models.zip");
    say("模型包已生成");
  }
}
$("file").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = "";
  reset();
  busy(true);
  worker = new Worker(url);
  worker.onmessage = receive;
  worker.onerror = (e) => {
    reset();
    say("计算中断，请检查浏览器支持和可用内存。" + e.message);
  };
  worker.postMessage({ type: "scan", file });
};
$("series").onchange = load;
$("cancel").onclick = () => {
  reset();
  say("已终止，请重新选择 CT");
};
$("slider").oninput = () =>
  worker.postMessage({ type: "slice", k: +$("slider").value });
$("mode").onchange = () => {
  $("manual").hidden = $("mode").value === "auto";
  $("auto").hidden = !$("manual").hidden;
  draw();
};
$("add").onclick = () => {
  if (plan.parts.length >= 64) return;
  idx = plan.parts.length;
  plan.parts.push({
    name: $("name").value.trim() || "分件 " + (idx + 1),
    points: [],
  });
  $("name").value = "";
  tags();
};
$("undo").onclick = () => {
  plan.parts[idx]?.points.pop();
  tags();
};
$("remove").onclick = () => {
  if (idx >= 0) plan.parts.splice(idx, 1);
  idx = plan.parts.length - 1;
  tags();
};
$("slice").onclick = (e) => {
  if ($("mode").value !== "manual" || !img || $("build").disabled) return;
  if (idx < 0) $("add").click();
  const r = e.target.getBoundingClientRect();
  plan.parts[idx].points.push([
    Math.floor(((e.clientX - r.left) * grid.w) / r.width),
    Math.floor(((e.clientY - r.top) * grid.h) / r.height),
    k,
  ]);
  tags();
};
$("plan").onchange = async (e) => {
  const f = e.target.files[0],
    prev = grid;
  e.target.value = "";
  if (!f) return;
  try {
    if (f.size > 32000000) throw Error();
    const t = JSON.parse(await f.text());
    if (prev !== grid || $("build").disabled) return;
    if (
      !t.grid ||
      !Array.isArray(t.parts) ||
      !t.parts.length ||
      t.parts.length > 64 ||
      t.parts.some(
        (p) =>
          typeof p.name !== "string" ||
          !Array.isArray(p.points) ||
          p.points.some(
            (a) =>
              !Array.isArray(a) || a.length !== 3 || !a.every(Number.isInteger),
          ),
      )
    )
      throw Error();
    if (
      ["w", "h", "n"].some((key) => t.grid[key] !== grid[key]) ||
      ["sp", "origin"].some((key) =>
        grid[key].some((v, i) => !(Math.abs(t.grid[key][i] - v) < 0.0001)),
      )
    )
      throw Error();
    plan = t;
    idx = 0;
    tags();
    say("已加载 " + plan.parts.length + " 组标记，请确认来自同一检查");
  } catch {
    say("标记格式或网格不匹配");
  }
};
$("save").onclick = () => save(json(plan), "points.json");
$("build").onclick = () => {
  busy(true);
  worker.postMessage({
    type: "build",
    threshold: +$("low").value,
    minimum: +$("min").value,
    core: +$("high").value,
    plan: $("mode").value === "manual" ? plan : null,
  });
};
$("back").onclick = () => {
  resetResult();
  $("editor").hidden = false;
  say("可调整分区");
};
$("html").onclick = () => save(output.html, "index.html");
$("report").onclick = () => save(json(output.report), "report.json");
$("glb").onclick = () => save(output.model, "model.glb");
$("zip").onclick = () => {
  busy(true);
  say("压缩分件模型");
  worker.postMessage({ type: "zip" });
};
