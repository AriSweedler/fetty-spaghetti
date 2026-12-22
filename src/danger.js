// The danger button: any <button data-danger="Really delete?"> needs a second press. The first press arms it (class
// `armed`, the question as its label) and goes no further; the second is an ordinary click, so the button's own handler
// is unchanged. A press anywhere else, Escape, or focus moving on disarms it. A double-click only arms.
const SETTLE = 400;                               // ms before a second press counts

export function dangerButtons(root = document, now = () => performance.now()) {
  let armed = null;                               // { el, label, at }
  const disarm = () => {
    if (!armed) return;
    const { el, label } = armed;
    armed = null;
    el.classList.remove("armed");
    el.replaceChildren(...label);
  };
  root.addEventListener("click", (ev) => {
    const el = ev.target.closest?.("[data-danger]");
    if (armed && armed.el === el) {
      if (now() - armed.at >= SETTLE) { disarm(); return; }         // confirmed: the click goes on to its handler
    } else {
      disarm();
      if (!el || el.disabled) return;
      armed = { el, label: [...el.childNodes], at: now() };
      el.classList.add("armed");
      el.setAttribute("aria-live", "assertive");
      el.replaceChildren(el.dataset.danger);
    }
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
  root.addEventListener("pointerdown", (ev) => { if (armed && !armed.el.contains(ev.target)) disarm(); }, true);
  root.addEventListener("keydown", (ev) => { if (armed && ev.key === "Escape") { ev.stopImmediatePropagation(); ev.preventDefault(); disarm(); } }, true);
  root.addEventListener("focusout", (ev) => { if (armed && ev.target === armed.el && ev.relatedTarget) disarm(); });
  return { disarm };
}
