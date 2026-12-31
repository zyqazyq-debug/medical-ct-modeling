import { gzipSync, zlibSync, strToU8, zipSync } from "fflate";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { Mesh, Color, Vector3 } from "three";
const bytes = strToU8;
function base(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 24576)
    s += btoa(String.fromCharCode(...b.subarray(i, i + 24576)));
  return s;
}
function glb(meshes, rows) {
  const g = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    accessors: [],
    bufferViews: [],
    materials: [],
    buffers: [],
  };
  const arrays = [];
  let offset = 0;
  function add(a, scalar = false) {
    const buf = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const idx = arrays.length;
    arrays.push(buf);
    g.bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: buf.length,
    });
    offset += buf.length;
    const acc = {
      bufferView: idx,
      type: scalar ? "SCALAR" : "VEC3",
      componentType: scalar ? 5125 : 5126,
      count: scalar ? a.length : a.length / 3,
    };
    if (!scalar) {
      acc.min = [Infinity, Infinity, Infinity];
      acc.max = [-Infinity, -Infinity, -Infinity];
      for (let j = 0; j < a.length; j++) {
        acc.min[j % 3] = Math.min(acc.min[j % 3], a[j]);
        acc.max[j % 3] = Math.max(acc.max[j % 3], a[j]);
      }
    }
    g.accessors.push(acc);
    return idx;
  }
  function convert(v, unit) {
    const out = new Float32Array(v.length);
    for (let j = 0; j < v.length; j += 3) {
      out[j] = v[j] / unit;
      out[j + 1] = v[j + 2] / unit;
      out[j + 2] = -v[j + 1] / unit;
    }
    return add(out);
  }
  meshes.forEach(({ p, index, geo }, i) => {
    const row = rows[i];
    g.scenes[0].nodes.push(i);
    g.nodes.push({ mesh: i, name: row.name });
    g.materials.push({
      pbrMetallicRoughness: {
        baseColorFactor: [...new Color(row.color).toArray(), 1],
        metallicFactor: 0,
        roughnessFactor: 0.48,
      },
    });
    g.meshes.push({
      name: row.name,
      primitives: [
        {
          attributes: {
            POSITION: convert(p, 1000),
            NORMAL: convert(geo.attributes.normal.array, 1),
          },
          indices: add(index, true),
          material: i,
        },
      ],
    });
  });
  g.buffers.push({ byteLength: offset });
  const json = bytes(JSON.stringify(g)),
    n = Math.ceil(json.length / 4) * 4;
  const b = new Uint8Array(28 + n + offset);
  new Uint32Array(b.buffer, 0, 5).set([0x46546c67, 2, b.length, n, 0x4e4f534a]);
  b.fill(32, 20, 20 + n);
  b.set(json, 20);
  new Uint32Array(b.buffer, 20 + n, 2).set([offset, 0x004e4942]);
  let pos = 28 + n;
  for (const a of arrays) {
    b.set(a, pos);
    pos += a.length;
  }
  return b;
}
function shade({ geo, index, p }) {
  const normals = geo.attributes.normal.array,
    ao = new Uint8Array(p.length / 3);
  const x = new Vector3(),
    y = new Vector3(),
    n = new Vector3();
  for (let j = 0; j < index.length; j++) {
    const a = index[j],
      b = index[j % 3 === 2 ? j - 2 : j + 1];
    x.fromArray(p, 3 * a);
    y.fromArray(p, 3 * b);
    n.fromArray(normals, 3 * a);
    ao[a] = Math.min(
      145,
      ao[a] + Math.max(0, y.sub(x).normalize().dot(n) * 85),
    );
  }
  return ao;
}
export function output(series, v, labels, meshes, report, progress) {
  const {
    w,
    h,
    n,
    sp: [sx, sy, dz],
    origin: [x, y, z],
  } = series.grid;
  const rows = report.parts,
    model = glb(meshes, rows),
    bounds = meshes[0].geo.boundingBox.clone();
  const ao = new Uint8Array(rows.reduce((a, r) => a + r.vertices, 0));
  let start = 0;
  for (const m of meshes) {
    bounds.union(m.geo.boundingBox);
    ao.set(shade(m), start);
    start += m.p.length / 3;
  }
  const center = bounds.getCenter(new Vector3()).toArray(),
    span = Math.max(...bounds.getSize(new Vector3()).toArray()) * 1.14;
  const views = ["全景", "后侧", "侧面", "斜侧"].map((s, i) => [
    s,
    center,
    [
      [0.035, -1, 0.025],
      [-0.035, 1, 0.025],
      [1, 0, 0.02],
      [0.8, -1, 0.12],
    ][i],
    span,
    null,
  ]);
  const packed = (b) => base(gzipSync(b, { level: 1 }));
  const data = {
    rows,
    views,
    w,
    h,
    size: [w * sx, h * sy],
    plane: [x + ((w - 1) * sx) / 2, 0, -y - ((h - 1) * sy) / 2],
    z,
    dz,
    indices: [],
    slices: [],
    masks: [],
    mesh: packed(model),
    ambient: packed(ao),
    lamps: packed(new Uint8Array(4 * ao.length)),
  };
  const gray = new Uint8Array(w * h);
  for (let k = 0; k < n; k++) {
    if (k % 10 === 0) progress("打包骨窗与分割标签", k / n);
    const i = k * w * h;
    for (let j = 0; j < gray.length; j++)
      gray[j] = Math.min(255, Math.max(0, (v[i + j] + 300) * 0.1275));
    data.indices.push(k);
    data.slices.push(base(zlibSync(gray, { level: 1 })));
    data.masks.push(
      base(zlibSync(labels.subarray(i, i + w * h), { level: 1 })),
    );
  }
  const text = JSON.stringify(data).replaceAll("<", "\\u003c");
  const tokens = {
    TITLE: "CT · 三维分件",
    K: rows.length,
    N: n,
    W: w,
    H: h,
    DATA: text,
    NOTE: report.note,
  };
  const html = new Blob(
    [VIEWER.replace(/__([A-Z]+)__/g, (full, k) => tokens[k] ?? full)],
    { type: "text/html;charset=utf-8" },
  );
  return {
    html,
    model: new Blob([model], { type: "model/gltf-binary" }),
    archive() {
      const files = {
        "model.glb": model,
        "report.json": bytes(JSON.stringify(report, null, 2)),
        "parts.txt": bytes(
          "STL LPS mm / GLB Y-up m\n" +
            report.note +
            "\n" +
            rows.map((r) => r.file + "  " + r.name).join("\n"),
        ),
      };
      const exporter = new STLExporter();
      meshes.forEach((m, i) => {
        files[rows[i].file] = new Uint8Array(
          exporter.parse(new Mesh(m.geo), { binary: true }).buffer,
        );
      });
      return new Blob([zipSync(files, { level: 1 })], {
        type: "application/zip",
      });
    },
  };
}
