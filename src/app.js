// The page works as plain HTML; this adds moving between poems without a reload, the picker, the toggles, the drawing
// animation and what has been viewed. The dockable layout (layout.js) is fetched only on wide screens, afterwards.
import poems from "../.build/index.json";
import { createMenu, esc } from "./menu.js";
import { unviewed, step, polylines, reveal } from "./logic.js";

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const slugs = poems.map((p) => p.s);
const store = {
  get(k, or) { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: nothing is remembered */ } },
};
const panes = new Map($$(".pane").map((el) => [el.dataset.pane, el]));       // kept here even while a pane is closed
const inPanes = (s) => [...panes.values()].flatMap((p) => $$(s, p));
let slug = document.body.dataset.slug, layout, editable = false;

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
  slug = to;
  if (push) history.pushState(null, "", `/${to}/`);
  if (!layout) scrollTo(0, 0);
  arrived();
}

function arrived() {
  const seen = store.get("viewed", []);
  if (!seen.includes(slug)) store.set("viewed", [...seen, slug]);
  showSeen();
  applyShow();
  const version = store.get("version", "chinese");
  if (version !== "chinese" && inPanes(`[data-version="${version}"]`).length) setVersion(version, false);
  if (editable) addEdit();
  const near = () => { for (const n of [1, -1]) fetchPoem(step(slugs, slug, n)).catch(() => {}); };
  if (!navigator.connection?.saveData) (window.requestIdleCallback ?? setTimeout)(near);
}

const random = () => go(unviewed(slugs, store.get("viewed", []), slug));

function showSeen() {
  const n = store.get("viewed", []).filter((s) => slugs.includes(s)).length;
  $("[data-seen]").textContent = `${n} of ${slugs.length} viewed`;
  $("[data-forget]").hidden = !n;
}

// ---- the picker

let menu;
function pick(query = "") {
  const seen = new Set(store.get("viewed", []));
  menu?.dialog.remove();
  menu = createMenu({
    title: "Choose a poem", placeholder: "Number, title, poet, pinyin or #tag", cls: "picker", picked: [slug], removeOnClose: true, done: false,
    groups: [{ options: poems.map((p) => ({ value: p.s, label: p.en, search: p.q, tags: p.t,
      html: `<b>${p.n}</b><span class="t"><span lang="zh-Hans">${esc(p.zh)}</span> ${esc(p.en)}<small>${esc(p.by)} ${p.t.slice(0, 4).map((t) => `#${esc(t)}`).join(" ")}</small></span>${seen.has(p.s) ? '<em>viewed</em>' : ""}` })) }],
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

// ---- drawing the note as the plotter does

let drawing;
function stopDrawing() {
  if (!drawing) return;
  cancelAnimationFrame(drawing.frame);
  drawing.path.setAttribute("d", drawing.whole);
  $("[data-draw]", panes.get("note")).textContent = "Draw it";
  drawing = null;
}
function draw() {
  if (drawing) return stopDrawing();
  const path = $(".paper path", panes.get("note")), whole = path.getAttribute("d");
  const strokes = polylines(whole), total = strokes.reduce((n, s) => n + s.length, 0);
  const speed = total / Math.min(40000, Math.max(12000, total * 0.9));        // units per ms: 12 to 40 seconds in all
  const start = performance.now();
  drawing = { path, whole };
  $("[data-draw]", panes.get("note")).textContent = "Stop";
  const tick = (now) => {
    const at = (now - start) * speed;
    if (at >= total) return stopDrawing();
    path.setAttribute("d", reveal(strokes, at));
    drawing.frame = requestAnimationFrame(tick);
  };
  drawing.frame = requestAnimationFrame(tick);
}

// ---- commentary, written only on the local server

function addEdit() {
  const body = $(".body", panes.get("commentary"));
  if ($("[data-edit]", body)) return;
  body.insertAdjacentHTML("beforeend", '<button type="button" data-edit>Write</button>');
}
function edit() {
  const body = $(".body", panes.get("commentary")), text = $("[data-source]", body).content.textContent;
  body.innerHTML = `<form data-save="${slug}"><textarea aria-label="Commentary" rows="10" placeholder="Paragraphs, *emphasis* and [links](https://…)"></textarea><button>Save</button></form>`;
  $("textarea", body).value = text;
  $("textarea", body).focus();
}
async function save(form) {
  const s = form.dataset.save, r = await fetch(`/__commentary/${s}`, { method: "POST", body: $("textarea", form).value }).catch(() => null);
  if (!r?.ok) { $("button", form).textContent = "Not saved. Try again"; return; }
  cache.delete(s);
  if (s === slug) { $(".body", panes.get("commentary")).innerHTML = await r.text(); addEdit(); }
}

// ---- events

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
  else if ("draw" in d) draw();
  else if ("edit" in d) edit();
  else if ("forget" in d) { store.set("viewed", [slug]); showSeen(); }
  else if ("panes" in d) paneMenu();
});
document.addEventListener("change", (ev) => {
  const k = ev.target.dataset?.show;
  if (!k) return;
  store.set("show", { ...store.get("show", {}), [k]: ev.target.checked });
  applyShow();
});
document.addEventListener("submit", (ev) => { if (ev.target.dataset.save) { ev.preventDefault(); save(ev.target); } });
document.addEventListener("keydown", (ev) => {
  if (ev.defaultPrevented || $("dialog[open]") || ev.altKey || ev.target.closest?.("input:not([type=checkbox]), textarea")) return;
  if (ev.key === "k" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); pick(); return; }
  if (ev.metaKey || ev.ctrlKey) return;
  if (ev.key === "ArrowRight") go(step(slugs, slug, 1));
  else if (ev.key === "ArrowLeft") go(step(slugs, slug, -1));
  else if (ev.key === "r") random();
  else if (ev.key === "/") { ev.preventDefault(); pick(); }
});
addEventListener("popstate", () => { const s = location.pathname.split("/")[1]; if (slugs.includes(s) && s !== slug) go(s, false); });

let touch;
addEventListener("touchstart", (ev) => { touch = ev.touches.length === 1 && !$("dialog[open]") ? [ev.touches[0].clientX, ev.touches[0].clientY] : null; }, { passive: true });
addEventListener("touchend", (ev) => {
  if (!touch || layout) return;
  const x = ev.changedTouches[0].clientX - touch[0], y = ev.changedTouches[0].clientY - touch[1];
  if (Math.abs(x) > 80 && Math.abs(x) > 3 * Math.abs(y)) go(step(slugs, slug, x < 0 ? 1 : -1));
}, { passive: true });

// ---- the dockable layout

const wide = matchMedia("(min-width: 900px)");
async function dock() {
  if (wide.matches && !layout) {
    try {
      const { mount } = await import("./layout.js");
      if (wide.matches && !layout) layout = mount($("main"), panes, store);
    } catch (e) { console.error(e); }
  } else if (!wide.matches && layout) { layout.destroy(); layout = null; }
  $("[data-panes]").hidden = !layout;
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
if (["localhost", "127.0.0.1"].includes(location.hostname)) fetch("/__edit").then((r) => { if (r.status === 204) { editable = true; addEdit(); } }).catch(() => {});
