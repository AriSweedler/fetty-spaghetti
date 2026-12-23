// Golden Layout: every pane can be dragged, stacked, resized, maximised or closed. The arrangement is remembered.
import { GoldenLayout, LayoutConfig } from "golden-layout";
import base from "../node_modules/golden-layout/dist/css/goldenlayout-base.css";
import theme from "./layout.css";

const pane = (name, title, size) => ({ type: "component", componentType: name, title, ...(size ? { size } : {}) });

// A pane alone in its stack can be dragged only while its stack is closable, so the close button is hidden, not disabled.
export function mount(host, panes, store) {
  if (!document.getElementById("gl")) {
    const style = document.createElement("style");
    style.id = "gl";
    style.textContent = base + theme;
    document.head.append(style);
  }
  const title = (k) => panes.get(k).querySelector(".tab").textContent;
  const P = (k, size) => pane(k, title(k), size);
  const standard = () => ({
    settings: { showPopoutIcon: false, showMaximiseIcon: true },
    dimensions: { borderWidth: 6, headerHeight: 32, defaultMinItemWidth: "180px", defaultMinItemHeight: "90px" },
    header: { popout: false },
    root: { type: "row", content: [
      P("note", "38%"),
      { type: "column", size: "36%", content: [P("poem", "55%"), { type: "stack", size: "45%", content: [P("facts"), P("poet")] }] },
      { type: "column", size: "26%", content: [P("links", "62%"), P("commentary", "38%")] },
    ] },
  });
  // Moving a pane can leave a link under the pointer; the browser would start dragging that, and end the pane's own drag.
  const noNative = (ev) => { if (document.body.classList.contains("lm_dragging")) ev.preventDefault(); };
  document.addEventListener("dragstart", noNative);
  const flat = [...host.children];
  host.replaceChildren();
  host.classList.add("docked");
  const gl = new GoldenLayout(host);
  gl.resizeWithContainerAutomatically = true;
  gl.resizeDebounceInterval = 0;
  for (const [k, el] of panes) gl.registerComponentFactoryFunction(k, (container) => { container.element.append(el); });
  const open = () => { const out = []; const walk = (i) => { if (i.isComponent) out.push(i.componentType); else i.contentItems.forEach(walk); }; if (gl.rootItem) walk(gl.rootItem); return out; };
  const load = (saved) => {
    if (saved) try { gl.loadLayout(LayoutConfig.fromResolved(saved)); if (open().length) return; } catch (e) { console.warn("saved layout dropped", e); }
    gl.loadLayout(standard());
  };
  // With no posts, the commentary pane keeps to one line and its column shares out the rest; with posts it opens again.
  const SMALL = 90;
  const find = (i, k) => (i.isComponent ? (i.componentType === k ? i : null) : i.contentItems.reduce((hit, c) => hit ?? find(c, k), null));
  const fit = () => {
    const item = gl.rootItem && find(gl.rootItem, "commentary"), stack = item?.parent, col = stack?.parent;
    if (!col?.isColumn || stack.contentItems.length > 1 || col.contentItems.length < 2 || host.querySelector(".lm_maximised")) return;
    const all = col.element.offsetHeight, now = stack.element.offsetHeight, empty = !panes.get("commentary").querySelector(".post");
    if (!all || (empty ? now <= SMALL + 2 : now > SMALL + 12)) return;
    const size = empty ? Math.min(50, 100 * SMALL / all) : 38, rest = 100 - stack.size;
    for (const c of col.contentItems) c.size = c === stack ? size : c.size * (100 - size) / rest;
    col.updateSize(false);
    gl.emit("stateChanged");
  };
  gl.on("itemDropped", () => setTimeout(fit));
  let ready = false, timer;
  gl.on("stateChanged", () => {
    if (!ready) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (gl.rootItem && !document.querySelector(".lm_dragProxy")) store.set("panes", gl.saveLayout()); }, 200);
  });
  load(store.get("panes", null));
  fit();
  setTimeout(() => { ready = true; }, 300);
  return {
    open,
    fit,
    show(keys) {
      const now = open();
      for (const k of keys) if (!now.includes(k)) gl.addComponent(k, undefined, title(k));
      const drop = (i) => { if (i.isComponent) { if (!keys.includes(i.componentType)) i.close(); } else [...i.contentItems].forEach(drop); };
      if (keys.length && gl.rootItem) drop(gl.rootItem);
      fit();
    },
    reset() { clearTimeout(timer); try { localStorage.removeItem("panes"); } catch { /* nothing kept */ } ready = false; gl.loadLayout(standard()); fit(); setTimeout(() => { ready = true; }, 300); },
    destroy() { document.removeEventListener("dragstart", noNative); ready = false; clearTimeout(timer); for (const el of panes.values()) el.remove(); gl.destroy(); host.classList.remove("docked"); host.replaceChildren(...flat); },
  };
}
