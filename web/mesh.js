import * as T from "three";
import { triTable } from "three/examples/jsm/objects/MarchingCubes.js";
import { MeshBVH } from "three-mesh-bvh";
const ends = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];
const corners = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];
function smooth(p, index, limits) {
  const start = p.slice(),
    sum = new Float32Array(p.length),
    degree = new Uint32Array(p.length / 3);
  for (const k of index) degree[k]++;
  for (let pass = 0; pass < 12; pass++) {
    sum.fill(0);
    for (let j = 0; j < index.length; j += 3) {
      for (let c = 0; c < 3; c++) {
        const a = index[j + c] * 3,
          b = index[j + ((c + 1) % 3)] * 3;
        for (let i = 0; i < 3; i++) sum[a + i] += p[b + i];
      }
    }
    const step = pass % 2 ? -0.49 : 0.48;
    for (let i = 0; i < p.length; i++)
      p[i] += step * (sum[i] / degree[Math.floor(i / 3)] - p[i]);
  }
  for (let i = 0; i < p.length; i += 3) {
    const r = Math.max(
      1,
      Math.hypot(
        p[i] - start[i],
        p[i + 1] - start[i + 1],
        p[i + 2] - start[i + 2],
      ) / limits[i / 3],
    );
    for (let j = i; j < i + 3; j++) p[j] = start[j] + (p[j] - start[j]) / r;
  }
}
export function surface(indices, id, labels, { w, h, sp, origin }) {
  const W = w + 2,
    M = W * (h + 2),
    cells = new Set(),
    edges = new Map(),
    verts = [],
    faces = [],
    limits = [];
  const offsets = corners.map(([x, y, z]) => x + y * W + z * M);
  for (const i of indices) {
    const x = i % w,
      y = Math.floor(i / w) % h,
      z = Math.floor(i / (w * h)),
      p = x + 1 + (y + 1) * W + (z + 1) * M;
    for (const o of offsets) cells.add(p - o);
  }
  const values = new Uint8Array(8);
  for (const c of cells) {
    const x = (c % W) - 1,
      y = (Math.floor(c / W) % (h + 2)) - 1,
      z = Math.floor(c / M) - 1;
    let mask = 0;
    for (let j = 0; j < 8; j++) {
      const a = x + corners[j][0],
        b = y + corners[j][1],
        d = z + corners[j][2];
      values[j] =
        a < 0 || a >= w || b < 0 || b >= h
          ? 0
          : labels[a + w * (b + h * d)] || 0;
      if (values[j] === id) mask |= 1 << j;
    }
    for (let t = mask * 16; triTable[t] !== -1; t++) {
      const [a, b] = ends[triTable[t]],
        key =
          3 * (c + Math.min(offsets[a], offsets[b])) +
          (Math.abs(offsets[a] - offsets[b]) === 1
            ? 0
            : Math.abs(offsets[a] - offsets[b]) === W
              ? 1
              : 2);
      let k = edges.get(key);
      if (k === undefined) {
        k = verts.length / 3;
        edges.set(key, k);
        const pt = corners[values[a] === id ? a : b];
        const at = x + pt[0] + w * (y + pt[1] + h * (z + pt[2]));
        let near = false;
        for (let dz = -1; dz <= 1 && !near; dz++)
          for (let dy = -1; dy <= 1 && !near; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              if (
                x + pt[0] + dx < 0 ||
                x + pt[0] + dx >= w ||
                y + pt[1] + dy < 0 ||
                y + pt[1] + dy >= h
              )
                continue;
              const label = labels[at + dx + w * (dy + dz * h)];
              if (label && label !== id) {
                near = true;
                break;
              }
            }
        limits.push(near ? 0.025 : 0.45);
        const f = near ? (values[a] === id ? 0.22 : 0.78) : 0.5;
        for (let q = 0; q < 3; q++)
          verts.push(
            origin[q] +
              ([x, y, z][q] + corners[a][q] * (1 - f) + corners[b][q] * f) *
                sp[q],
          );
      }
      faces.push(k);
    }
  }
  const p = new Float32Array(verts),
    index = new Uint32Array(faces);
  smooth(p, index, limits);
  let volume = 0,
    bad = 0;
  const sides = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3;
    volume +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) +
      p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    for (let j = 0; j < 3; j++) {
      const u = index[i + j],
        v = index[i + ((j + 1) % 3)],
        key = Math.min(u, v) * (p.length / 3) + Math.max(u, v);
      const dir = u < v ? 1 : -1;
      if (!sides.has(key)) sides.set(key, dir);
      else {
        if (sides.get(key) !== -dir || !sides.get(key)) bad++;
        sides.set(key, 0);
      }
    }
  }
  for (const v of sides.values()) if (v) bad++;
  if (!Number.isFinite(volume) || !volume) throw Error("表面体积异常");
  if (volume < 0) index.reverse();
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(p, 3));
  geo.setIndex(new T.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return { geo, index, p, bad, volume: Math.abs(volume / 6) };
}
export function audit(meshes, progress) {
  const trees = meshes.map((m) => new MeshBVH(m.geo, { maxLeafSize: 4 })),
    hits = [];
  const matrix = new T.Matrix4();
  for (let i = 0; i < trees.length; i++) {
    progress("检查自交与分件穿插", (i + 1) / trees.length);
    for (let j = i; j < trees.length; j++) {
      if (!meshes[i].geo.boundingBox.intersectsBox(meshes[j].geo.boundingBox))
        continue;
      const idx = meshes[i].index;
      const hit = trees[i].bvhcast(trees[j], matrix, {
        intersectsTriangles(a, b, u, v) {
          if (i === j) {
            if (u >= v) return false;
            for (let x = 0; x < 3; x++)
              for (let y = 0; y < 3; y++)
                if (idx[u * 3 + x] === idx[v * 3 + y]) return false;
          }
          return a.intersectsTriangle(b);
        },
      });
      if (hit) hits.push([i + 1, j + 1]);
    }
  }
  return hits;
}
