import test from "node:test";
import assert from "node:assert/strict";
import { dangerButtons } from "../src/danger.js";

// Just enough of a page: listeners by type, and buttons that know their own label.
function page() {
  const on = {}, clock = { t: 0 };
  const root = { addEventListener: (type, f) => { (on[type] ??= []).push(f); } };
  const button = (danger) => ({ childNodes: ["Reset"], dataset: { danger }, classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); } },
    setAttribute() {}, contains(x) { return x === this; }, closest() { return danger ? this : null; }, replaceChildren(...n) { this.childNodes = n; } });
  const send = (type, target, more = {}) => {
    let stopped = false;
    for (const f of on[type] ?? []) { f({ target, preventDefault() {}, stopImmediatePropagation() { stopped = true; }, ...more }); if (stopped) break; }
    return !stopped;                              // did it reach the button's own handler?
  };
  dangerButtons(root, () => clock.t);
  return { button, send, clock };
}

test("the first press only asks; the second goes through", () => {
  const { button, send, clock } = page(), b = button("Really?");
  assert.equal(send("click", b), false);
  assert.deepEqual(b.childNodes, ["Really?"]);
  clock.t = 1000;
  assert.equal(send("click", b), true);
  assert.deepEqual(b.childNodes, ["Reset"]);
  assert.equal(send("click", b), false, "and it asks again the next time");
});
test("a double-click does not confirm", () => {
  const { button, send, clock } = page(), b = button("Really?");
  send("click", b);
  clock.t = 150;
  assert.equal(send("click", b), false);
});
for (const [name, type, more] of [["a press elsewhere", "pointerdown", {}], ["Escape", "keydown", { key: "Escape" }]])
  test(`${name} dismisses it`, () => {
    const { button, send, clock } = page(), b = button("Really?"), other = button();
    send("click", b);
    send(type, other, more);
    assert.deepEqual(b.childNodes, ["Reset"]);
    clock.t = 1000;
    assert.equal(send("click", b), false, "the next press asks again");
  });
test("arming a second danger button disarms the first; other buttons are untouched", () => {
  const { button, send } = page(), a = button("A?"), b = button("B?");
  send("click", a); send("click", b);
  assert.deepEqual([a.childNodes, b.childNodes], [["Reset"], ["B?"]]);
  assert.equal(send("click", button()), true);
});
