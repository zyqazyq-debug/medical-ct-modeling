import parser from "dicom-parser";
import { inflateSync } from "fflate";
const demand = (ok, msg = "ZIP 目录损坏或格式不支持") => {
  if (!ok) throw Error(msg);
};
const read = async (f, start, n) =>
  new Uint8Array(await f.slice(start, start + n).arrayBuffer());
const view = (b) => new DataView(b.buffer, b.byteOffset, b.length);
const lut = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
function extract(bytes, n) {
  const v = view(bytes);
  demand(v.getUint32(0, true) === 0x04034b50);
  const p = 30 + v.getUint16(26, true) + v.getUint16(28, true);
  const data = bytes.subarray(p, p + n.size);
  const b =
    n.method === 8 ? inflateSync(data, { out: new Uint8Array(n.raw) }) : data;
  let crc = -1;
  for (let i = 0; i < b.length; i++)
    crc = lut[(crc ^ b[i]) & 255] ^ (crc >>> 8);
  demand(b.length === n.raw && ~crc >>> 0 === n.crc, "ZIP 数据校验失败");
  return b;
}
async function stream(file, entries, fn) {
  let cache,
    base = -1;
  for (const e of entries) {
    const end = e.pos + e.size + 131100;
    if (
      !cache ||
      e.pos < base ||
      Math.min(end, file.size) > base + cache.length
    ) {
      base = e.pos;
      cache = await read(file, base, Math.max(8388608, end - base));
    }
    fn(e, extract(cache.subarray(e.pos - base), e));
  }
}
function meta(b) {
  if (b[128] !== 68 || b[129] !== 73 || b[130] !== 67 || b[131] !== 77) return;
  let d;
  try {
    d = parser.parseDicom(b, { untilTag: "x7fe00010" });
  } catch {
    return;
  }
  const s = (t) => d.string("x" + t) || "",
    u = (t) => d.uint16("x" + t),
    a = (t) => s(t).split("\\").map(Number);
  if (s("00080060") !== "CT" || !d.elements.x7fe00010 || !s("0020000e")) return;
  const px = d.elements.x7fe00010;
  return {
    id: s("0020000e"),
    study: s("0020000d"),
    frame: s("00200052"),
    number: s("00200011"),
    kernel: s("00181210"),
    type: s("00080008"),
    thickness: +s("00180050"),
    w: u("00280011"),
    h: u("00280010"),
    iop: a("00200037"),
    pos: a("00200032"),
    spacing: a("00280030").reverse(),
    slope: Number(s("00281053") || NaN),
    bias: Number(s("00281052") || NaN),
    signed: u("00280103"),
    bits: u("00280101"),
    offset: px.dataOffset,
    valid:
      ["1.2.840.10008.1.2", "1.2.840.10008.1.2.1"].includes(s("00020010")) &&
      u("00280002") === 1 &&
      u("00280100") === 16 &&
      u("00280102") === u("00280101") - 1 &&
      Number(s("00280008") || 1) === 1 &&
      px.length === 2 * u("00280011") * u("00280010"),
  };
}
const near = (x, y) => Math.abs(x - y) < 0.0001;
const same = (a, b) =>
  a.length === b.length && a.every((x, i) => near(x, b[i]));
function check(list) {
  list.sort((a, b) => a.pos[2] - b.pos[2]);
  const m = list[0],
    { w, h, iop, spacing, pos } = m,
    n = list.length;
  demand(
    iop.length === 6 &&
      same(iop.map(Math.abs), [1, 0, 0, 0, 1, 0]) &&
      spacing.length === 2 &&
      spacing.every((x) => x > 0) &&
      pos.length === 3,
    "非规则轴位",
  );
  const dz = (list.at(-1).pos[2] - pos[2]) / (n - 1);
  demand(dz > 0 && w * h * n <= 170000000, "重复层面或体数据超过 1.7 亿体素");
  demand(
    list.every(
      (r, i) =>
        r.valid &&
        r.w === w &&
        r.h === h &&
        r.bits >= 1 &&
        r.bits <= 16 &&
        [0, 1].includes(r.signed) &&
        Number.isFinite(r.bias) &&
        Number.isFinite(r.slope) &&
        r.slope !== 0 &&
        r.frame === m.frame &&
        r.study === m.study &&
        r.kernel === m.kernel &&
        near(r.thickness, m.thickness) &&
        same(r.spacing, spacing) &&
        same(iop, r.iop) &&
        same(r.pos.slice(0, 2), pos.slice(0, 2)) &&
        Math.abs(r.pos[2] - pos[2] - i * dz) < 0.03,
    ),
    "压缩、缺片、倾斜或几何不一致",
  );
  const origin = [
    pos[0] - (iop[0] < 0 ? (w - 1) * spacing[0] : 0),
    pos[1] - (iop[4] < 0 ? (h - 1) * spacing[1] : 0),
    pos[2],
  ];
  const grid = {
    w,
    h,
    n,
    sp: [...spacing, dz],
    origin,
    thickness: m.thickness,
  };
  return { list, grid, number: m.number, kernel: m.kernel };
}
export async function scan(file, progress) {
  const tail = await read(file, Math.max(0, file.size - 65557), 65557),
    end = view(tail);
  let k = tail.length - 22;
  while (k >= 0 && end.getUint32(k, true) !== 0x06054b50) k--;
  demand(k >= 0, "请选择标准 DICOM ZIP");
  const length = end.getUint32(k + 12, true);
  demand(length < 32000000);
  const dir = view(await read(file, end.getUint32(k + 16, true), length));
  let entries = [],
    total = 0;
  for (let p = 0; p < length; ) {
    const u = (i) => dir.getUint16(p + i, true),
      l = (i) => dir.getUint32(p + i, true);
    demand(
      l(0) === 0x02014b50 && !(u(8) & 1) && [0, 8].includes(u(10)),
      "只支持无密码 ZIP，存储或 Deflate 压缩",
    );
    demand(l(24) < 33554432, "单个文件过大，请只打包单帧 DICOM");
    if (l(24) > 132) {
      total += l(24);
      demand(
        total <= 4294967296 && l(20) < 40000000,
        "压缩包过大，请按序列整理",
      );
      entries.push({
        size: l(20),
        raw: l(24),
        method: u(10),
        pos: l(42),
        crc: l(16),
      });
    }
    p += 46 + u(28) + u(30) + u(32);
  }
  const groups = new Map();
  let done = 0;
  await stream(
    file,
    entries.sort((a, b) => a.pos - b.pos),
    (e, b) => {
      if (done++ % 40 === 0) progress("读取影像目录", done / entries.length);
      const r = meta(b);
      if (!r) return;
      if (!groups.has(r.id)) groups.set(r.id, []);
      groups.get(r.id).push({ ...r, e });
    },
  );
  const series = [],
    issues = [];
  for (const list of groups.values()) {
    if (list.length < 3 || /localizer|scout|topogram/i.test(list[0].type))
      continue;
    try {
      series.push(check(list));
    } catch (err) {
      issues.push(err.message);
    }
  }
  demand(series.length, issues[0] || "未找到支持的轴位 CT 序列");
  return selectSeries(series, issues);
}
export function selectSeries(series, issues = []) {
  series.sort((a, b) => b.grid.n - a.grid.n);
  const ref = series[0];
  const match = (r) =>
    r.list[0].study === ref.list[0].study &&
    r.list[0].frame === ref.list[0].frame &&
    r.grid.w === ref.grid.w &&
    r.grid.h === ref.grid.h &&
    r.grid.n === ref.grid.n &&
    same(r.grid.sp, ref.grid.sp) &&
    same(r.grid.origin, ref.grid.origin) &&
    near(r.grid.thickness, ref.grid.thickness) &&
    same(r.list[0].iop, ref.list[0].iop);
  const standard = series.find(
    (r) =>
      r.grid.thickness > 0 && match(r) && /standard|stnd|标准/i.test(r.kernel),
  );
  if (standard) series.unshift(...series.splice(series.indexOf(standard), 1));
  return {
    series,
    issues,
    matched:
      !!standard && series.some((r) => match(r) && /bone/i.test(r.kernel)),
  };
}
export async function volume(file, series, progress) {
  const {
    list,
    grid: { w, h, n },
  } = series;
  const v = new Int16Array(w * h * n);
  let done = 0;
  const entries = list
    .map((r, z) => ({ ...r.e, z }))
    .sort((a, b) => a.pos - b.pos);
  await stream(file, entries, (e, b) => {
    if (done++ % 30 === 0) progress("解码 CT", done / n);
    const { bits, signed, slope, bias, iop, offset } = list[e.z],
      dv = view(b);
    for (let y = 0; y < h; y++) {
      let i =
        e.z * w * h +
        (iop[4] < 0 ? h - 1 - y : y) * w +
        (iop[0] < 0 ? w - 1 : 0);
      for (let x = 0; x < w; x++, i += Math.sign(iop[0])) {
        let a =
          dv.getUint16(offset + 2 * (y * w + x), true) & ((1 << bits) - 1);
        if (signed && a >= 1 << (bits - 1)) a -= 1 << bits;
        v[i] = Math.max(-32768, Math.min(32767, Math.round(a * slope + bias)));
      }
    }
  });
  return v;
}
