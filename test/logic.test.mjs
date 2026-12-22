import test from "node:test";
import assert from "node:assert/strict";
import { polylines, reveal, step, unviewed } from "../src/logic.js";
import { rank } from "../src/menu.js";

const all = ["a", "b", "c"];
test("random picks an unviewed poem, never the present one", () => {
  for (const r of [0, .5, .99]) assert.equal(unviewed(all, ["a"], "b", () => r), "c");
});
test("random still moves when everything is viewed", () => {
  assert.equal(unviewed(all, all, "a", () => 0), "b");
  assert.equal(unviewed(all, all, "a", () => .99), "c");
});
test("next and previous go round the ends", () => {
  assert.equal(step(all, "c", 1), "a");
  assert.equal(step(all, "a", -1), "c");
});
test("a stroke path is read back, and revealed by length", () => {
  const s = polylines("M0 0l30 40 0-50M5-5l10 0");
  assert.deepEqual(s.map((x) => x.length), [100, 10]);
  assert.deepEqual(s[0].pts.at(-1), [30, -10, 100]);
  assert.equal(reveal(s, 25), "M0 0L15 20");
  assert.equal(reveal(s, 105), "M0 0L30 40L30 -10M5 -5L10 -5");
});
test("the picker matches loosely and filters by tag", () => {
  const o = [{ label: "26 Thoughts on a Still Night Li Bai", tags: ["moon"] }, { label: "04 Ode to Pork Su Shi", tags: ["pork", "food"] }];
  assert.equal(rank("pork", o)[0], o[1]);
  assert.deepEqual(rank("#moon", o), [o[0]]);
  assert.deepEqual(rank("zzz", o), []);
});
