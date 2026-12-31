import assert from "node:assert/strict";
import { selectSeries } from "./dicom.js";
import { segment } from "./segment.js";
import { surface, audit } from "./mesh.js";
const grid = {
  w: 32,
  h: 24,
  n: 24,
  thickness: 1.25,
  origin: [-8, -6, -12],
  sp: [0.5, 0.5, 1.25],
};
const series = (kernel, changes = {}, study = "test") => ({
  kernel,
  grid: { ...grid, ...changes },
  list: [{ study, frame: "frame", iop: [1, 0, 0, 0, 1, 0] }],
});
const bone = series("BONE");
assert.equal(
  selectSeries([bone, series("STANDARD")]).series[0].kernel,
  "STANDARD",
);
for (const alt of [
  series("STANDARD", { thickness: 2 }),
  series("STANDARD", { origin: [0, 0, 0] }),
  series("STANDARD", {}, "other"),
  series("STANDARD", { sp: [0.4, 0.5, 1.25] }),
]) {
  assert.equal(selectSeries([bone, alt]).series[0].kernel, "BONE");
}
const v = new Int16Array(32 * 24 * 24).fill(-800);
for (let z = 4; z < 20; z++)
  for (let y = 4; y < 20; y++)
    for (let x = 2; x < 30; x++)
      if (x < 13 || x > 18) v[x + 32 * (y + 24 * z)] = 900;
const opts = { minimum: 10, threshold: 290, core: 640 };
const { points, labels } = segment(v, grid, opts);
assert.equal(points.length, 2);
const meshes = points.map((a, i) => surface(a, i + 1, labels, grid));
assert(meshes.every((m) => m.bad === 0 && m.volume > 0));
assert.deepEqual(
  audit(meshes, () => {}),
  [],
);
assert.throws(
  () =>
    segment(v, grid, {
      ...opts,
      plan: {
        parts: [1, 2].map(() => ({ name: "test", points: [[8, 8, 8]] })),
      },
    }),
  /冲突/,
);
console.log("Series, seeds, surfaces and intersections passed");
