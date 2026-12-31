import { build } from "esbuild";
import fs from "node:fs";
const read = (p) => fs.readFileSync(p, "utf8");
async function bundle(file, define) {
  const r = await build({
    entryPoints: [file],
    write: false,
    bundle: true,
    format: "iife",
    minify: true,
    define,
    platform: "browser",
    target: "es2021",
    legalComments: "inline",
  });
  return r.outputFiles[0].text;
}
const notice = (paths) =>
  "<!--\n" + paths.map(read).join("\n").replaceAll("--", "- -") + "\n-->";
const licenses = notice([
  "../assets/THREE-LICENSE",
  "../assets/fflate-LICENSE",
]);
const viewerSource = read("../assets/viewer.js").replace(
  "$('exportStl').onclick=exportParts;",
  "$('exportStl').onclick=exportParts; $('exportPng').onclick=()=>{renderer.render(scene,camera);renderer.domElement.toBlob(blob=>{if(blob)download(blob,'preview.png','image/png')})};",
);
const viewer = (
  await build({
    stdin: { contents: viewerSource, resolveDir: process.cwd() },
    bundle: true,
    minify: true,
    format: "iife",
    write: false,
  })
).outputFiles[0].text;
const tmpl = read("../assets/template.html")
  .replace(
    "导出全部 GLB</button>",
    '导出全部 GLB</button><button id="exportPng">保存视图 PNG</button>',
  )
  .replace("</head>", () => licenses + "</head>")
  .replace("__JS__", () => viewer.replaceAll("</script", "<\\/script"));
const worker = await bundle("worker.js", { VIEWER: JSON.stringify(tmpl) });
const app = await bundle("app.js", { WORKER: JSON.stringify(worker) });
const html = read("app.html")
  .replace(
    "</head>",
    () =>
      licenses +
      notice([
        "node_modules/dicom-parser/LICENSE",
        "node_modules/three-mesh-bvh/LICENSE",
      ]) +
      "</head>",
  )
  .replace("__APP__", () => app.replace(/<\/script/gi, "<\\/script"));
fs.mkdirSync("../docs", { recursive: true });
fs.writeFileSync("../docs/index.html", html);
