// An fzf-style picker: a modal <dialog> with a search field over grouped options. Typing filters, best match first;
// Tab, Shift-Tab and the arrows move the highlight, Space or Enter picks it, Escape or a click outside closes.
// `#tag` keeps the options with that tag, `!#tag` drops them. Matching, ranking and keys are pure functions.

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// fzf-style matching: every letter of q appears in text in order, not necessarily side by side, case and spaces
// aside. The score (higher is better) favours letters that run together and start words; -1 is no match, 0 an
// empty query.
export function fuzzy(q, text) {
  q = String(q || "").toLowerCase().replace(/\s+/g, ""); text = String(text || "").toLowerCase();
  if (!q) return 0;
  let score = 0, at = -1, run = 0;
  for (const c of q) {
    const i = text.indexOf(c, at + 1);
    if (i < 0) return -1;
    run = i === at + 1 ? run + 1 : 0;
    score += 1 + run * 2 + (i === 0 || /[\s\-_#(/<@.]/.test(text[i - 1]) ? 3 : 0);
    at = i;
  }
  return score - text.length / 100;
}

// A query's tag terms, for options that carry tags: `#tag` keeps only the options with a tag starting `tag`,
// `!#tag` or `-#tag` drops the options with one; every other word is the fuzzy text. Tags are compared in lower case.
export function parseQuery(q) {
  const include = [], exclude = [], text = [];
  for (const w of String(q || "").trim().split(/\s+/).filter(Boolean)) {
    const m = w.match(/^([!-]?)#(.+)$/);
    if (m) (m[1] ? exclude : include).push(m[2].toLowerCase());
    else text.push(w);
  }
  return { text: text.join(" "), include, exclude };
}

// Whether an option's tags pass the tag terms: each include term hits one of its tags, no exclude term does. A
// term that is a whole tag of the list (`known`) hits only that tag; any
// other term is a tag being typed and hits every tag it starts. A hard filter, not a score.
export function matchTags(tags, include = [], exclude = [], known = new Set()) {
  const have = (tags || []).map((t) => String(t).toLowerCase());
  const hit = (term) => (known.has(term) ? have.includes(term) : have.some((t) => t.startsWith(term)));
  return include.every(hit) && !exclude.some(hit);
}

// The options a query keeps, best first; options that score alike keep their given order, so an empty query is
// the given order. Each option is { value, label, search?, tags? }: search is what is matched, the label by
// default. Tags are optional: when any option carries them, the query's tag terms (parseQuery) filter first and
// the fuzzy text also matches the tags' text; without them a query is all text, as it always was.
export function rank(query, options) {
  const tagged = options.some((o) => Array.isArray(o.tags));
  const { text, include, exclude } = tagged ? parseQuery(query) : { text: query, include: [], exclude: [] };
  const haystack = (o) => (tagged ? `${o.search ?? o.label} ${(o.tags || []).join(" ")}` : (o.search ?? o.label));
  const known = new Set(options.flatMap((o) => o.tags || []).map((t) => String(t).toLowerCase()));
  return options.map((o, i) => ({ o, i, score: matchTags(o.tags, include, exclude, known) ? fuzzy(text, haystack(o)) : -1 }))
    .filter((r) => r.score >= 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => r.o);
}

// The search field's keys: Tab, Shift-Tab and the arrows move the highlight, Space and Enter pick it, Escape
// closes the dialog (a search field would spend Escape clearing itself, and the dialog would stay); every other
// key types into the field. A key it handles never moves focus out of the field.
export function filterKey(key, shift) {
  if (key === "Tab") return shift ? "up" : "down";
  if (key === "ArrowDown") return "down";
  if (key === "ArrowUp") return "up";
  if (key === " " || key === "Enter") return "pick";
  if (key === "Escape") return "close";
  return "";
}

// The highlight's next place among `count` options: `step` (+1, -1) from `index`, wrapping at both ends.
export function stepIndex(index, count, step) {
  return count ? (((index + step) % count) + count) % count : 0;
}

// The picked values after a pick of `value`: one replaces, many toggles, queue keeps nothing (the caller owns it).
export function nextPicked(mode, picked, value) {
  if (mode === "one") return [value];
  if (mode === "many") return picked.includes(value) ? picked.filter((v) => v !== value) : [...picked, value];
  return [];
}

// One option's row. A kept option shows as picked and cannot be unpicked. html, when given,
// is the caller's own markup for the row's content, escaped by the caller; else the label, then a muted hint.
function optionRow(o, mode, picked, name, rowId) {
  const content = o.html ?? `<span>${esc(o.label)}</span>${o.hint ? `<small>${esc(o.hint)}</small>` : ""}`;
  const attrs = `id="${esc(rowId)}" data-value="${esc(o.value)}" data-label="${esc(o.search ?? o.label)}"${Array.isArray(o.tags) ? ` data-tags="${esc(o.tags.join(" "))}"` : ""}`;
  if (o.kept) return `<div class="multi-opt kept" ${attrs}><span class="tick" aria-hidden="true">✓</span>${content}${o.keptNote ? `<small>${esc(o.keptNote)}</small>` : ""}</div>`;
  if (mode === "queue") return `<button type="button" class="multi-opt pick" role="option" ${attrs}>${content}</button>`;
  const type = mode === "one" ? "radio" : "checkbox";
  return `<label class="multi-opt" role="option" ${attrs}><input type="${type}" name="${esc(name)}" value="${esc(o.value)}" tabindex="-1"${picked.includes(o.value) ? " checked" : ""}><span class="tick" aria-hidden="true">✓</span>${content}</label>`;
}

let menus = 0;

// The menu. groups: [{ label?, all?, options: [{ value, label, search?, tags?, hint?, html?, kept?, keptNote? }] }]; a
// group with `all` gets an "all" button in its head that picks every option it shows (queue mode). mode: one,
// many or queue. picked: the values picked at the start. title: the dialog's name. bar: the caller's buttons after
// the search field (Done is the menu's own unless done is false). aside: markup for a right-hand pane; cls: extra classes on the dialog. name: the inputs' name, so a form around the menu submits them. pickedHtml(values): what the many mode shows over the list. mount: the
// element the dialog goes in (a form, so a submit button in `bar` submits it); removeOnClose: the dialog is gone
// once closed. onPick(value) after each pick; onChange(values) when the picked values change; onClose().
// Returns { dialog, open, close, picked, set }.
export function createMenu({ groups, mode = "one", picked = [], title = "Choose", placeholder = "Find", name, bar = "", done = true,
  aside = "", cls = "", keys, pickedHtml, mount = document.body, removeOnClose = false, onPick, onChange, onClose } = {}) {
  const id = `menu-${++menus}`;
  let chosen = [...picked];
  let n = 0;
  const list = groups.map((g, gi) => `<div class="multi-group" data-group="${esc(g.label ?? gi)}">${g.label ? `<div class="multi-head">${esc(g.label)}${g.all ? ` <button type="button" class="link" data-all>all</button>` : ""}</div>` : ""}${g.options.map((o) => optionRow(o, mode, chosen, name ?? id, `${id}-o${n++}`)).join("")}</div>`).join("");
  const listbox = `<div class="multi-list${aside ? " pane-left" : ""}" id="${id}-list" role="listbox"${mode === "many" ? ' aria-multiselectable="true"' : ""}>${list}</div>`;
  const dialog = document.createElement("dialog");
  dialog.className = `multi-panel${cls ? ` ${cls}` : ""}`;
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<div class="multi-sheet">
    <div class="multi-bar"><label class="multi-search"><span aria-hidden="true">🔍</span><input type="search" class="multi-filter" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" role="combobox" aria-controls="${id}-list" aria-expanded="true" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
      ${done ? `<button class="btn" type="button" data-done>Done</button>` : ""}${bar}</div>
    ${mode === "many" && pickedHtml ? `<div class="multi-picked"></div>` : ""}
    ${aside ? `<div class="panes">${listbox}<div class="pane-right">${aside}</div></div>` : listbox}
    <p class="multi-keys">${esc(keys ?? (mode === "many" ? "Tab or ↑↓ moves · Space or Enter picks · Esc or a click outside closes"
      : mode === "queue" ? "Type to find · Enter queues the best match · Esc or a click outside closes"
      : "Type to find · Tab or ↑↓ moves · Space or Enter picks · Esc or a click outside closes"))}</p>
  </div>`;
  mount.append(dialog);
  const filter = dialog.querySelector(".multi-filter");
  const byValue = new Map(groups.flatMap((g) => g.options).map((o) => [String(o.value), o]));
  const rows = () => [...dialog.querySelectorAll(".multi-opt")];
  const rowIndex = (r) => Number(r.id.slice(r.id.lastIndexOf("-o") + 2));
  const visible = () => rows().filter((r) => !r.hidden && !r.classList.contains("kept"));
  let active = 0;

  const showPicked = () => {
    for (const box of dialog.querySelectorAll(".multi-opt input")) box.checked = chosen.includes(box.value);
    const p = dialog.querySelector(".multi-picked");
    if (p) p.innerHTML = pickedHtml(chosen);
  };
  const highlight = () => {
    const opts = visible();
    active = Math.min(active, Math.max(opts.length - 1, 0));
    for (const r of dialog.querySelectorAll(".multi-opt.active")) r.classList.remove("active");
    const r = opts[active];
    if (r) { r.classList.add("active"); r.scrollIntoView({ block: "nearest" }); filter.setAttribute("aria-activedescendant", r.id); }
    else filter.removeAttribute("aria-activedescendant");
  };
  const refilter = () => {
    for (const g of dialog.querySelectorAll(".multi-group")) {
      // In the order the rows were built (their ids count up), not the order the last query left them in, so an
      // empty search is the given order again.
      const gRows = [...g.querySelectorAll(".multi-opt")].sort((a, b) => rowIndex(a) - rowIndex(b));
      const order = rank(filter.value, gRows.map((r) => ({ label: r.dataset.label, r,
        ...(r.dataset.tags !== undefined ? { tags: r.dataset.tags.split(" ").filter(Boolean) } : {}) }))).map((o) => o.r);
      for (const r of gRows) r.hidden = !order.includes(r);
      for (const r of order) g.appendChild(r);
      g.hidden = !order.length;
    }
    active = 0;
    highlight();
  };
  const close = () => { if (dialog.open) dialog.close(); };
  const pick = (row) => {
    if (!row || row.classList.contains("kept")) return;
    const value = row.dataset.value;
    const before = chosen;
    chosen = nextPicked(mode, chosen, value);
    showPicked();
    onPick?.(byValue.get(value)?.value ?? value);
    if (mode !== "queue" && (chosen.length !== before.length || chosen.some((v, i) => v !== before[i]))) onChange?.([...chosen]);
    if (mode === "one") close();
    else if (mode === "queue") filter.select();
  };

  filter.addEventListener("input", refilter);
  filter.addEventListener("keydown", (e) => {
    const action = filterKey(e.key, e.shiftKey);
    if (!action) return;
    e.preventDefault();
    if (action === "close") close();
    else if (action === "pick") pick(visible()[active]);
    else { active = stepIndex(active, visible().length, action === "down" ? 1 : -1); highlight(); }
  });
  dialog.addEventListener("click", (e) => {
    // The sheet fills the dialog's box, so a click whose target is the dialog itself landed on the backdrop.
    if (e.target === dialog) { close(); return; }
    if (e.target.closest("[data-done]")) { close(); return; }
    const all = e.target.closest("[data-all]");
    if (all) { for (const r of all.closest(".multi-group").querySelectorAll(".multi-opt:not([hidden]):not(.kept)")) pick(r); return; }
    const row = e.target.closest(".multi-opt");
    if (row && dialog.querySelector(".multi-list").contains(row)) { e.preventDefault(); pick(row); }
  });
  dialog.addEventListener("close", () => { onClose?.(); if (removeOnClose) dialog.remove(); });
  showPicked();

  return {
    dialog,
    // It opens on the picked row. A touch screen gets no focus in the field, so the keyboard waits until it is tapped.
    open() {
      const touch = matchMedia("(pointer: coarse)").matches;
      if (touch) { dialog.tabIndex = -1; dialog.autofocus = true; }
      dialog.showModal();
      filter.value = "";
      refilter();
      active = Math.max(0, visible().findIndex((r) => mode === "one" && chosen.includes(r.dataset.value)));
      highlight();
      dialog.querySelector(".multi-opt.active")?.scrollIntoView({ block: "center" });
      if (!touch) filter.focus();
    },
    close,
    picked: () => [...chosen],
    // The caller changes the picked values itself (a pill's × outside the menu): the rows follow, no onChange.
    set(values) { chosen = [...values]; showPicked(); },
  };
}
