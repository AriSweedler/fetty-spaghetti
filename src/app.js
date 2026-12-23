// The page works as plain HTML; this adds moving between poems without a reload, the picker, the toggles, the drawing
// animation and what has been viewed. The dockable layout (layout.js) is fetched only on wide screens, afterwards.
import poems from "../.build/index.json";
import faces from "../.build/faces.json";
import { createMenu, esc } from "./menu.js";
import { dangerButtons } from "./danger.js";
import { unviewed, step, polylines, reveal } from "./logic.js";

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const slugs = poems.map((p) => p.s);
const store = {
  get(k, or) { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: nothing is remembered */ } },
};
const panes = new Map($$(".pane").map((el) => [el.dataset.pane, el]));       // kept here even while a pane is closed
const inPanes = (s) => [...panes.values()].flatMap((p) => $$(s, p));
const wide = matchMedia("(min-width: 900px) and (min-height: 560px)");
let slug = document.body.dataset.slug, layout;

// ---- moving between poems

const cache = new Map();
const fetchPoem = (s) => {
  if (!cache.has(s)) cache.set(s, fetch(`/${s}/`).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); })
    .catch((e) => { cache.delete(s); throw e; }));
  return cache.get(s);
};

async function go(to, push = true) {
  let text;
  try { text = await fetchPoem(to); } catch { location.href = `/${to}/`; return; }
  const doc = new DOMParser().parseFromString(text, "text/html");
  stopDrawing();
  for (const [k, el] of panes) {
    const body = $(".body", el);
    body.innerHTML = $(`[data-pane="${k}"] .body`, doc).innerHTML;
    body.scrollTop = 0;
  }
  for (const s of ["[data-step=prev]", "[data-step=next]"]) $(s).href = $(s, doc).getAttribute("href");
  $("[data-pick]").innerHTML = $("[data-pick]", doc).innerHTML;
  document.title = doc.title;
  nextFace();
  slug = to;
  if (push) history.pushState(null, "", `/${to}/`);
  if (layout) layout.fit(); else scrollTo(0, 0);
  arrived();
}

function arrived() {
  const seen = store.get("viewed", []);
  if (!seen.includes(slug)) store.set("viewed", [...seen, slug]);
  showSeen();
  applyShow();
  const version = store.get("version", "chinese");
  if (version !== "chinese" && inPanes(`[data-version="${version}"]`).length) setVersion(version, false);
  const near = () => { for (const n of [1, -1]) fetchPoem(step(slugs, slug, n)).catch(() => {}); };
  if (!navigator.connection?.saveData) (window.requestIdleCallback ?? setTimeout)(near);
}

const random = () => go(unviewed(slugs, store.get("viewed", []), slug));

function showSeen() {
  const n = store.get("viewed", []).filter((s) => slugs.includes(s)).length;
  $("[data-seen]").textContent = `${n} of ${slugs.length}${wide.matches ? " viewed" : ""}`;
  $("[data-forget]").hidden = !n;
}

// ---- the picker

let menu;
function pick(query = "") {
  const seen = new Set(store.get("viewed", []));
  menu?.dialog.remove();
  menu = createMenu({
    title: "Choose a poem", placeholder: "Number, title, poet, pinyin or #tag", cls: "picker", picked: [slug], removeOnClose: true, done: matchMedia("(pointer: coarse)").matches || !wide.matches,
    groups: [{ options: poems.map((p) => ({ value: p.s, label: p.en, search: p.q, tags: p.t,
      html: `<b>${p.n}</b><span class="t">${esc(p.en)}<small>${esc(p.by)} ${p.t.slice(0, 4).map((t) => `#${esc(t)}`).join(" ")}</small></span><span class="han" lang="zh-Hans">${esc(p.zh)}</span><em>${seen.has(p.s) ? "viewed" : ""}</em>` })) }],
    onPick: (s) => { if (s !== slug) go(s); },
  });
  menu.open();
  if (query) { const f = $(".multi-filter", menu.dialog); f.value = query; f.dispatchEvent(new Event("input")); }
}

// ---- what each pane shows

function applyShow() {
  const show = { zh: true, py: true, en: true, ...store.get("show", {}) };
  for (const k of Object.keys(show)) document.body.classList.toggle(`no-${k}`, !show[k]);
  for (const box of inPanes("[data-show]")) box.checked = show[box.dataset.show];
}

async function setVersion(v, remember = true) {
  if (remember) store.set("version", v);
  const at = slug;
  const d = v === "chinese" ? null : await fetch(`/${slug}/${v}.txt`).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  if (at !== slug || (v !== "chinese" && !d)) return;
  stopDrawing();
  const note = panes.get("note");
  const path = $(".paper path", note);
  note.dataset.chinese = note.dataset.of === slug ? note.dataset.chinese : path.getAttribute("d");
  note.dataset.of = slug;
  path.setAttribute("d", d ?? note.dataset.chinese);
  for (const b of $$("[data-version]", note)) b.setAttribute("aria-pressed", b.dataset.version === v);
  $(".hint", note).textContent = `${path.getAttribute("d").split("M").length - 1} pen strokes, each character in its proper stroke order.`;
}

// ---- drawing the note as the plotter does: a tap plays it; held, the button is the handle of a slider over the bar

let drawing, press;
const drawButton = () => $("[data-draw]", panes.get("note"));

function startDrawing() {
  const path = $(".paper path", panes.get("note")), whole = path.getAttribute("d");
  const strokes = polylines(whole), total = strokes.reduce((n, s) => n + s.length, 0);
  drawing = { path, whole, strokes, total, at: 0, speed: total / Math.min(40000, Math.max(12000, total * 0.9)) };   // 12 to 40 s in all
  drawButton().parentElement.classList.add("on");
  drawTo(0);
}
function stopDrawing() {
  if (!drawing) return;
  cancelAnimationFrame(drawing.frame);
  drawing.path.setAttribute("d", drawing.whole);
  drawing = press = null;
  const b = drawButton();
  b.textContent = "Draw it →";
  b.style.transform = "";
  b.parentElement.classList.remove("on");
}
const travel = () => { const b = drawButton(); return Math.max(1, b.parentElement.clientWidth - b.offsetWidth); };
function drawTo(share) {
  share = Math.min(1, Math.max(0, share));
  drawing.at = share * drawing.total;
  drawing.path.setAttribute("d", reveal(drawing.strokes, drawing.at));
  const b = drawButton();
  b.style.transform = `translateX(${share * travel()}px)`;
  b.parentElement.style.setProperty("--at", `${share * travel() + b.offsetWidth / 2}px`);
  b.textContent = drawing.playing ? "Stop" : `← ${Math.round(share * 100)}% →`;
}
function play() {
  drawing.playing = true;
  let last = performance.now();
  const tick = (now) => {
    const at = drawing.at + Math.max(0, now - last) * drawing.speed;
    last = now;
    if (at >= drawing.total) return stopDrawing();
    drawTo(at / drawing.total);
    drawing.frame = requestAnimationFrame(tick);
  };
  drawing.frame = requestAnimationFrame(tick);
}
function pause() { cancelAnimationFrame(drawing.frame); drawing.playing = false; }

function slide() {
  clearTimeout(press.timer);
  press.sliding = true;
  if (drawing) pause(); else startDrawing();
  press.from = drawing.at / drawing.total;
  drawTo(press.from);
}
document.addEventListener("pointerdown", (ev) => {
  const b = ev.target.closest?.("[data-draw]");
  if (!b || ev.button || !ev.isPrimary) return;
  b.setPointerCapture(ev.pointerId);
  press = { x: ev.clientX, timer: setTimeout(slide, 180) };
});
document.addEventListener("pointermove", (ev) => {
  if (!press || press.done || !ev.isPrimary) return;
  const dx = ev.clientX - press.x;
  if (!press.sliding && Math.abs(dx) > 4) slide();
  if (press.sliding) drawTo(press.from + dx / travel());
});
for (const t of ["pointerup", "pointercancel"]) document.addEventListener(t, (ev) => {
  if (!press || press.done || !ev.isPrimary) return;
  clearTimeout(press.timer);
  if (press.sliding) { press.done = true; play(); } else if (t === "pointercancel") press = null;
});
document.addEventListener("contextmenu", (ev) => { if (press && ev.target.closest?.("[data-draw]")) ev.preventDefault(); });
function tapDraw() {                             // the click that ends a slide is not a tap
  const slid = press?.sliding;
  press = null;
  if (slid) return;
  if (drawing) stopDrawing(); else { startDrawing(); play(); }
}

// ---- events

dangerButtons();

document.addEventListener("click", (ev) => {
  const el = ev.target.closest("a, button");
  if (!el || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button) return;
  const d = el.dataset;
  if (d.step) { ev.preventDefault(); go(step(slugs, slug, d.step === "next" ? 1 : -1)); }
  else if (d.go) { ev.preventDefault(); go(d.go); }
  else if (el.classList.contains("home")) { ev.preventDefault(); random(); }
  else if ("random" in d) random();
  else if ("pick" in d) pick();
  else if (d.tag) pick(`#${d.tag}`);
  else if (d.version) setVersion(d.version);
  else if ("draw" in d) tapDraw();
  else if ("forget" in d) { store.set("viewed", [slug]); showSeen(); }
  else if ("panes" in d) paneMenu();
});
document.addEventListener("change", (ev) => {
  const k = ev.target.dataset?.show;
  if (!k) return;
  store.set("show", { ...store.get("show", {}), [k]: ev.target.checked });
  applyShow();
});
document.addEventListener("keydown", (ev) => {
  if (ev.defaultPrevented || $("dialog[open]") || ev.altKey || ev.target.closest?.("input:not([type=checkbox]), textarea")) return;
  if (ev.key === "k" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); pick(); return; }
  if (ev.metaKey || ev.ctrlKey) return;
  if (drawing && ev.target === drawButton() && ev.key.startsWith("Arrow")) {
    ev.preventDefault();
    pause();
    return drawTo(drawing.at / drawing.total + (["ArrowRight", "ArrowUp"].includes(ev.key) ? .02 : -.02));
  }
  if (ev.key === "ArrowRight") go(step(slugs, slug, 1));
  else if (ev.key === "ArrowLeft") go(step(slugs, slug, -1));
  else if (ev.key === "r") random();
  else if (ev.key === "/") { ev.preventDefault(); pick(); }
});
addEventListener("popstate", () => { const s = location.pathname.split("/")[1]; if (slugs.includes(s) && s !== slug) go(s, false); });

// On a phone a sideways drag turns the page: the panes follow the finger, and past a quarter of the screen the next poem
// comes in from that side. Up and down is the browser's own scrolling (touch-action: pan-y).
let touch;
const main = $("main");
const settle = () => { main.style.transition = "transform .18s ease-out"; main.style.transform = ""; };
addEventListener("touchstart", (ev) => {
  const t = ev.touches[0], edge = t.clientX < 24 || t.clientX > innerWidth - 24;                  // the edges are the system's back gesture
  if (touch?.on) settle();
  touch = !layout && !edge && ev.touches.length === 1 && !$("dialog[open]") && !ev.target.closest?.("[data-draw], nav") ? { x: t.clientX, y: t.clientY, dx: 0 } : null;
}, { passive: true });
addEventListener("touchmove", (ev) => {
  if (!touch) return;
  const dx = ev.touches[0].clientX - touch.x, dy = ev.touches[0].clientY - touch.y;
  if (!touch.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { touch = null; return; }
    if (Math.abs(dx) < 12) return;
    touch.on = true;
    main.style.transition = "none";
  }
  touch.dx = dx;
  main.style.transform = `translateX(${dx}px)`;
}, { passive: true });
addEventListener("touchend", async () => {
  const t = touch;
  touch = null;
  if (!t?.on) return;
  if (Math.abs(t.dx) < innerWidth / 4) return settle();
  const n = t.dx < 0 ? 1 : -1;
  main.style.transition = "transform .12s ease-in";
  main.style.transform = `translateX(${-n * 100}%)`;
  await Promise.all([go(step(slugs, slug, n)), new Promise((r) => setTimeout(r, 120))]);
  main.style.transition = "none";
  main.style.transform = `translateX(${n * 100}%)`;
  main.getBoundingClientRect();
  settle();
});
addEventListener("touchcancel", () => { if (touch?.on) settle(); touch = null; });

// ---- the tab icon and the same face by the name: another face every two seconds, or only on moving to another poem when motion is unwelcome

const icon = $("link[rel=icon]"), badge = $(".home img");
let face = faces.indexOf(icon.href.split("/").pop());
const nextFace = () => { face = (face + 1) % faces.length; icon.href = badge.src = `/faces/${faces[face]}`; };
const still = matchMedia("(prefers-reduced-motion: reduce)");
setInterval(() => { if (!still.matches) nextFace(); }, 2000);

// ---- the dockable layout

async function dock() {
  if (wide.matches && !layout) {
    try {
      const { mount } = await import("./layout.js");
      if (wide.matches && !layout) layout = mount($("main"), panes, store);
    } catch (e) { console.error(e); }
  } else if (!wide.matches && layout) { layout.destroy(); layout = null; }
  $("[data-panes]").hidden = !layout;
  showSeen();
  document.documentElement.classList.remove("wait");
}
function paneMenu() {
  const open = layout.open();
  const m = createMenu({ title: "Panes", placeholder: "Find a pane", mode: "many", picked: open, removeOnClose: true, cls: "small",
    bar: '<button type="button" data-default>Default layout</button>',
    groups: [{ options: [...panes].map(([k, el]) => ({ value: k, label: $(".tab", el).textContent })) }],
    onChange: (keys) => layout.show(keys) });
  $("[data-default]", m.dialog).onclick = () => { layout.reset(); m.close(); };
  m.open();
}
wide.addEventListener("change", dock);

arrived();
dock();
