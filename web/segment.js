// Separable smoothing in physical space. Keep only three filtered planes in memory.
function candidates(v, { w, h, n, sp }, threshold) {
  const m = w * h,
    k = sp.map((s) => Math.exp(-0.5 * (s / 0.45) ** 2)),
    [a, b, c] = k;
  const tmp = new Float32Array(m),
    planes = Array.from({ length: 3 }, () => new Float32Array(m));
  function plane(z) {
    const offset = z * m,
      out = planes[z % 3];
    for (let i = 0; i < m; i++) {
      const j = i + offset;
      tmp[i] =
        (v[j] +
          a * (v[j - (i % w ? 1 : 0)] + v[j + (i % w === w - 1 ? 0 : 1)])) /
        (1 + 2 * a);
    }
    for (let i = 0; i < m; i++)
      out[i] =
        (tmp[i] + b * (tmp[i < w ? i : i - w] + tmp[i >= m - w ? i : i + w])) /
        (1 + 2 * b);
  }
  const ids = [],
    hu = [];
  plane(0);
  for (let z = 0; z < n; z++) {
    if (z + 1 < n) plane(z + 1);
    const p = planes[z % 3],
      q = planes[Math.max(0, z - 1) % 3],
      r = planes[Math.min(n - 1, z + 1) % 3];
    for (let i = 0; i < m; i++) {
      const x = (p[i] + c * (q[i] + r[i])) / (1 + 2 * c);
      if (x > threshold) {
        ids.push(i + z * m);
        hu.push(x);
      }
    }
    if (ids.length > 4200000)
      throw Error("候选体素超过 420 万，请提高阈值或裁剪序列");
  }
  return { ids, hu };
}
function components(adj, hu, limit, min) {
  const seen = new Uint8Array(hu.length),
    q = new Int32Array(seen.length),
    groups = [];
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] || hu[i] <= limit) continue;
    let len = 1;
    seen[i] = 1;
    q[0] = i;
    for (let j = 0; j < len; j++) {
      const start = q[j] * 6;
      for (let d = start; d < start + 6; d++) {
        const t = adj[d];
        if (t >= 0 && !seen[t] && hu[t] > limit) {
          seen[t] = 1;
          q[len++] = t;
        }
      }
    }
    if (len >= min) groups.push(q.slice(0, len));
  }
  return groups.sort((a, b) => b.length - a.length);
}
const colors = [
  "#eac798",
  "#8fcece",
  "#e5a08c",
  "#d9d5ad",
  "#9dbce4",
  "#d6aed1",
  "#a3c49c",
  "#e9d5ba",
  "#8cb5c5",
  "#ccaa87",
  "#edb679",
  "#becab0",
  "#b59599",
];
export function segment(v, grid, options) {
  const { threshold, minimum, plan, core } = options,
    { w, h, sp } = grid;
  const { ids, hu } = candidates(v, grid, threshold),
    m = w * h;
  const map = new Map();
  ids.forEach((i, k) => map.set(i, k));
  const adj = new Int32Array(ids.length * 6).fill(-1);
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k];
    for (let j = 0; j < 3; j++) {
      if ((j === 0 && i % w === 0) || (j === 1 && i % m < w)) continue;
      const t = map.get(i - [1, w, m][j]);
      if (t !== undefined) {
        adj[k * 6 + j * 2] = t;
        adj[t * 6 + j * 2 + 1] = k;
      }
    }
  }
  const unit = sp[0] * sp[1] * sp[2],
    groups = components(adj, hu, threshold, Math.max(2, minimum / unit));
  if (!groups.length) throw Error("没有保留的连通区域，请调整阈值");
  const tags = new Uint8Array(ids.length),
    rows = [];
  function add(name, color) {
    const id = rows.length + 1;
    if (id > 64) throw Error("最多支持 64 组");
    rows.push({
      id,
      name,
      color: color || colors[(id - 1) % colors.length],
      group: "axial",
    });
    return id;
  }
  if (plan) {
    if (!Array.isArray(plan.parts) || !plan.parts.length)
      throw Error("需要含 parts 的点种子计划");
    for (const part of plan.parts) {
      if (
        typeof part.name !== "string" ||
        !Array.isArray(part.points) ||
        !part.points.length
      )
        throw Error("每组需要名称与种子坐标 points");
      const id = add(
        part.name.slice(0, 60),
        /^#[0-9a-f]{6}$/i.test(part.color) ? part.color : null,
      );
      for (const p of part.points) {
        if (
          p.length !== 3 ||
          !p.every(
            (x, i) => Number.isInteger(x) && x >= 0 && x < [w, h, grid.n][i],
          )
        )
          throw Error("种子不在轴位网格内");
        const t = map.get(p[0] + p[1] * w + p[2] * m);
        if (t !== undefined) {
          if (tags[t] && tags[t] !== id) throw Error("分件种子冲突");
          tags[t] = id;
        }
      }
    }
  } else {
    const cores = components(
      adj,
      hu,
      core,
      Math.max(100, (minimum * 3) / unit),
    ).slice(0, 24);
    const retained = new Uint8Array(ids.length);
    for (const g of groups) for (const k of g) retained[k] = 1;
    for (const g of cores)
      if (retained[g[0]]) {
        const id = add("高密度核心 " + (rows.length + 1));
        for (const k of g) tags[k] = id;
      }
    for (const g of groups)
      if (!g.some((k) => tags[k])) {
        const id =
          rows.length < 63
            ? add("独立区域 " + (rows.length + 1))
            : rows.length === 63
              ? add("其余区域")
              : 64;
        for (const k of g) tags[k] = id;
      }
  }
  // Indexed heap, no duplicate entries. Distances favor strong density paths.
  const heap = new Uint32Array(ids.length),
    pos = new Int32Array(ids.length).fill(-1),
    dist = new Float64Array(ids.length).fill(Infinity);
  const cost = Float32Array.from(
    hu,
    (x) => 1 + 12 * Math.exp(-(x - threshold) / 150),
  );
  let len = 0;
  function push(k) {
    let j = pos[k] < 0 ? len++ : pos[k];
    while (j) {
      const parent = (j - 1) >> 1,
        t = heap[parent];
      if (dist[t] <= dist[k]) break;
      heap[j] = t;
      pos[t] = j;
      j = parent;
    }
    heap[j] = k;
    pos[k] = j;
  }
  for (let k = 0; k < tags.length; k++)
    if (tags[k]) {
      dist[k] = 0;
      push(k);
    }
  while (len) {
    const k = heap[0],
      last = heap[--len];
    pos[k] = -1;
    if (len) {
      let j = 0;
      while (j * 2 + 1 < len) {
        let t = j * 2 + 1;
        if (t + 1 < len && dist[heap[t + 1]] < dist[heap[t]]) t++;
        if (dist[heap[t]] >= dist[last]) break;
        heap[j] = heap[t];
        pos[heap[j]] = j;
        j = t;
      }
      heap[j] = last;
      pos[last] = j;
    }
    for (let j = 0; j < 6; j++) {
      const t = adj[6 * k + j];
      if (t < 0) continue;
      const d = dist[k] + (sp[j >> 1] * (cost[k] + cost[t])) / 2;
      if (d < dist[t]) {
        dist[t] = d;
        tags[t] = tags[k];
        push(t);
      }
    }
  }
  const labels = new Uint8Array(v.length),
    points = rows.map(() => []);
  let missing = 0;
  for (const g of groups)
    for (const k of g) {
      const id = tags[k];
      if (id) {
        labels[ids[k]] = id;
        points[id - 1].push(ids[k]);
      } else missing++;
    }
  for (const r of rows)
    if (!points[r.id - 1].length)
      throw Error(r.name + " 无有效种子，请在骨面重新选点");
  return { rows, labels, points, missing };
}
