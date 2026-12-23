#!/usr/bin/env python3
"""Compile the poem tree into a static site: docs/, which GitHub Pages serves.

    build.py                 build docs/
    build.py --serve         build, then serve on http://127.0.0.1:8305 and rebuild when a source changes
    build.py --poems DIR     another poem tree

Reads poems/NN-slug/{chinese,pinyin,english}.txt and gcode/preview/*.svg from the tree, and facts/, tags.json and
commentary/ from here. Only the standard library, and esbuild for src/ (npm ci --ignore-scripts).
"""
import argparse, html, json, re, shutil, subprocess, sys, tempfile, threading, unicodedata
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
TREE = Path.home() / "Desktop/3d-printing/pen-plotter/poems"
HOST = "fetty-spaghetti.sweedler.com"
PORT = 8305
VERSIONS = {"chinese": ("汉字", ()), "chinese-pinyin": ("+ pinyin", ("pinyin",)), "chinese-english": ("+ English", ("english",)),
            "chinese-pinyin-english": ("+ both", ("pinyin", "english"))}
PANES = {"note": "The note", "poem": "Poem", "facts": "Facts", "poet": "Poet", "links": "Tags & links", "commentary": "Commentary"}
HAIKU = ("Wise words for my friend", "Who loves to gaze at the moon", "Perfect trad husband")
# The tab icon, in turn: faces/often-*.png take two of every three turns, the numbered ones share the third.
OFTEN, OTHERS = (sorted(f.name for f in (HERE / "faces").glob(g)) for g in ("often-*.png", "[0-9]*.png"))
FACES = [f for i, o in enumerate(OTHERS) for f in (OFTEN[2 * i % len(OFTEN)], OFTEN[(2 * i + 1) % len(OFTEN)], o)]
UNIT = 20                                        # drawing units per mm: 0.05 mm steps keep the paths short
e = html.escape


class BuildError(Exception): pass


# ---------------------------------------------------------------- reading

def is_hanzi(c): return "\u3400" <= c <= "\u9fff" or c == "〇"
def plain(s): return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
def era(s): return "tang" if "Tang" in s else slugify(s.split("(")[0])
def posts(folder):
    """A poem's commentary, oldest first: one post a file, named YYYY-MM-DD-name.md (-2 and on for more that day)."""
    out = []
    for f in sorted(folder.glob("*.md")):
        m = re.fullmatch(r"(\d{4}-\d\d-\d\d)-([a-z][a-z-]*?)(?:-\d+)?", f.stem)
        if not m: raise BuildError(f"{f}: name a post YYYY-MM-DD-name.md")
        text = f.read_text(encoding="utf-8").strip()
        if text: out.append({"date": date.fromisoformat(m[1]), "by": m[2].replace("-", " ").title(), "text": text})
    return out


def shape(zh):
    """Tags for a poem whose lines all have as many characters: a rectangle, and a quatrain or an octave if it is whole."""
    rows = [n for n in (sum(map(is_hanzi, r)) for l in zh["body"] for r in re.split(r"[^\u3400-\u9fff〇]+", l)) if n]
    if len(rows) < 2 or len(set(rows)) > 1: return []
    whole = "节选" not in zh["title"]
    return ["rectangle", *([{4: "quatrain", 8: "octave"}[len(rows)]] if whole and len(rows) in (4, 8) else [])]


def slugify(s): return re.sub(r"[^a-z0-9]+", "-", plain(s).lower()).strip("-")


def read_text(path):
    lines = [l.strip() for l in path.read_text(encoding="utf-8").splitlines()]
    notes = [l[2:] for l in lines if l.startswith("# ")]
    lines = [l for l in lines if l != "#" and not l.startswith("# ")]
    while lines and not lines[0]: lines.pop(0)
    if len(lines) < 4: raise BuildError(f"{path}: expected title, author, a blank line, then the poem")
    return {"title": lines[0], "author": lines[1], "body": [l for l in lines[3:] if l], "notes": notes}


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def drawing(svg):
    """The plotted strokes of a preview, in plotting order, as one short relative path."""
    m = re.search(r'<path [^>]*\bd="([^"]+)"', svg)
    if not m: raise BuildError("a preview has no path")
    out = []
    for part in m[1].split("M")[1:]:
        pts = [(round(float(x) * UNIT), round(float(y) * UNIT)) for x, y in re.findall(r"(-?[\d.]+),(-?[\d.]+)", part)]
        seg = [pts[0]] + [q for p, q in zip(pts, pts[1:]) if p != q]
        if len(seg) == 1: seg.append((seg[0][0] + 1, seg[0][1]))
        d = " ".join(f"{b[0] - a[0]} {b[1] - a[1]}" for a, b in zip(seg, seg[1:]))
        out.append(f"M{seg[0][0]} {seg[0][1]}l{d}".replace(" -", "-"))
    return "".join(out)


def load(tree, here=HERE):
    poets, rights = read_json(here / "facts/poets.json", {}), read_json(here / "facts/rights.json", {})
    tags = read_json(here / "tags.json", {})
    poems = []
    for d in sorted(p for p in tree.iterdir() if p.is_dir() and re.match(r"\d+-", p.name)):
        p = {"slug": d.name, "number": d.name.split("-")[0], "zh": read_text(d / "chinese.txt")}
        for k in ("pinyin", "english"): p[k] = read_text(d / f"{k}.txt") if (d / f"{k}.txt").exists() else None
        p["rights"] = rights.get(d.name, {})
        p["whole"] = bool(p["english"] and p["rights"].get("full"))      # may the translation be shown in full?
        p["poet"] = poets.get(p["zh"]["author"], {})
        p["poet_name"] = p["poet"].get("name") or plain(p["pinyin"]["author"]).title()
        p["title_en"] = p["english"]["title"] if p["english"] else plain(p["pinyin"]["title"]).capitalize()
        p["facts"] = read_json(here / "facts" / f"{d.name}.json", {})
        p["posts"] = posts(here / "commentary" / d.name)
        dynasty = p["poet"].get("dynasty")
        p["tags"] = list(dict.fromkeys([*tags.get(d.name, []), slugify(p["poet_name"].split("(")[0]), *([era(dynasty)] if dynasty else [])]))
        p["shape"] = shape(p["zh"])
        p["drawings"] = {}
        for v, (_, needs) in VERSIONS.items():
            f = d / "gcode/preview" / f"{v}-preview.svg"
            if f.exists() and ("english" not in needs or p["whole"]): p["drawings"][v] = drawing(f.read_text())
        if "chinese" not in p["drawings"]: raise BuildError(f"{d.name}: no preview; run the poem compiler first")
        poems.append(p)
    if not poems: raise BuildError(f"no poems in {tree}")
    return poems


# ---------------------------------------------------------------- writing

def ruby(line, reading):
    """Hanzi with their pinyin above: one syllable for each."""
    syl = [w for w in re.split(r"[^\w]+", unicodedata.normalize("NFC", reading or "")) if w]
    if len(syl) != sum(map(is_hanzi, line)): return e(line)
    it = iter(syl)
    return "".join(f"<ruby>{c}<rt>{e(next(it))}</rt></ruby>" if is_hanzi(c) else e(c) for c in line)


def link(url, text, cls=""):
    if not re.match(r"https?://", url): raise BuildError(f"not a web address: {url}")
    return f'<a href="{e(url)}" target="_blank" rel="noopener"{f" class={cls}" if cls else ""}>{e(text)}</a>'


def source(f): return f'<cite>{link(f["url"], f["source"])}</cite>' if f.get("url") else ""


def markdown(text):
    """Paragraphs, *emphasis*, **strong** and [links](https://…); everything else is plain text."""
    def inline(s):
        s = e(s)
        s = re.sub(r"\[([^\]]+)\]\((https?://[^\s)]+)\)", r'<a href="\2" target="_blank" rel="noopener">\1</a>', s)
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        return re.sub(r"\*(.+?)\*", r"<em>\1</em>", s).replace("\n", "<br>")
    return "".join(f"<p>{inline(b.strip())}</p>" for b in re.split(r"\n\s*\n", text) if b.strip())


def svg(path):
    half = 38 * UNIT
    return (f'<svg class="paper" viewBox="{-half} {-half} {2 * half} {2 * half}" role="img" aria-label="The plotted note">'
            f'<path d="{path}"/></svg>')


def pane_note(p):
    pick = "".join(f'<button type="button" data-version="{v}"{" aria-pressed=true" if v == "chinese" else ""}>{e(VERSIONS[v][0])}</button>'
                   for v in p["drawings"])
    r = p["rights"]
    if p["english"] and not p["whole"] and r.get("url"):
        pick += (f'<a href="{e(r["url"])}" target="_blank" rel="noopener" title="Not free to copy here. Opens {e(r["credit"])}">'
                 '+ English ↗</a>')
    return (f'<div class="bar scrub"><button type="button" class="draw" data-draw title="Tap to draw it, or hold and slide">Draw it →</button>'
            f'<div class="seg" role="group" aria-label="Version">{pick}</div></div>{svg(p["drawings"]["chinese"])}'
            f'<p class="hint">{p["drawings"]["chinese"].count("M")} pen strokes, each character in its proper stroke order.</p>')


def pane_poem(p):
    py = p["pinyin"] or {"title": "", "author": "", "body": [""] * len(p["zh"]["body"])}
    toggles = "".join(f'<label><input type="checkbox" data-show="{k}" checked> {t}</label>'
                      for k, t in (("zh", "汉字"), ("py", "Pinyin"), ("en", "English")))
    body = "".join(f"<p>{ruby(z, y)}</p>" for z, y in zip(p["zh"]["body"], py["body"]))
    spoken = "".join(f"<p>{e(y)}</p>" for y in py["body"])
    out = (f'<div class="bar toggles">{toggles}</div><div class="zh" lang="zh-Hans"><div class="title"><h2>{ruby(p["zh"]["title"], py["title"])}</h2>'
           f'<p class="by">{ruby(p["zh"]["author"], py["author"])}</p></div>{body}</div><div class="spoken" lang="zh-Latn">{spoken}</div>')
    en, r = p["english"], p["rights"]
    if p["whole"]:
        lines = "".join(f"<p>{e(l)}</p>" for l in en["body"])
        out += f'<div class="en"><h2 class="title">{e(en["title"])}</h2>{lines}<cite>{link(r["url"], r["credit"])}</cite></div>'
    elif en and r.get("url"):
        out += (f'<div class="en"><h2 class="title">{e(en["title"])}</h2><p class="away">This translation belongs to its translator, so it is not '
                f'copied here.</p><p>{link(r["url"], "Read it at " + r["credit"], "go")}</p></div>')
    else: out += '<div class="en"><p class="away">No published English translation found yet.</p></div>'
    return out


def pane_facts(p):
    f = p["facts"]
    meta = "".join(f'<dt>{t}</dt><dd>{e(f[k]["text"])} {source(f[k])}</dd>' for k, t in (("form", "Form"), ("written", "Written")) if f.get(k))
    items = "".join(f'<li>{e(x["text"])} {source(x)}</li>' for x in f.get("facts", []))
    if not items: return '<p class="away">No facts yet.</p>'
    return (f"<dl>{meta}</dl>" if meta else "") + f'<ul class="facts">{items}</ul>'


def pane_poet(p, poems):
    a = p["poet"]
    others = [q for q in poems if q["zh"]["author"] == p["zh"]["author"] and q is not p]
    out = f'<h2>{e(p["poet_name"])} <span lang="zh-Hans">{e(p["zh"]["author"])}</span></h2>'
    if a: out += f'<p class="when">{e(" · ".join(x for x in (a.get("dynasty"), a.get("years")) if x))}</p><p>{e(a["text"])} {source(a)}</p>'
    if others: out += f"<h3>Also here</h3>{poem_list(others)}"
    return out


def poem_list(poems):
    return '<ul class="poems">' + "".join(f'<li><a href="/{q["slug"]}/" data-go="{q["slug"]}" title="{e(q["zh"]["title"])} {e(q["title_en"])}"><b>{q["number"]}</b> <span lang="zh-Hans">'
                                          f'{e(q["zh"]["title"])}</span> {e(q["title_en"])}</a></li>' for q in poems) + "</ul>"


def pane_links(p, poems):
    tags = "".join(f'<button type="button" data-tag="{t}">#{t}</button>' for t in p["tags"] + p["shape"])
    both = f'{p["zh"]["title"].split("（")[0].split("·")[0]} {p["zh"]["author"]}'
    links = [("https://zh.wikisource.org/w/index.php?search=" + quote(both), "Find the Chinese text on Wikisource"),
             ("https://zh.wikipedia.org/w/index.php?search=" + quote(both), "Find it on Chinese Wikipedia")]
    if p["rights"].get("url"): links.append((p["rights"]["url"], "The English translation: " + p["rights"]["credit"]))
    f = p["facts"]
    links += [(x["url"], x["source"]) for x in [f.get("form"), f.get("written"), *f.get("facts", []), p["poet"]] if x and x.get("url")]
    seen = {}
    for u, t in links: seen.setdefault(u, t)
    near = sorted((q for q in poems if q is not p), key=lambda q: (-len(set(q["tags"]) & set(p["tags"])), q["number"]))[:4]
    cards = {"Similar poems": poem_list(near), "Tags": f'<div class="tags">{tags}</div>',
             "Links": f'<ul class="out">{"".join(f"<li>{link(u, t)}</li>" for u, t in seen.items())}</ul>'}
    return "".join(f'<section class="card"><h2>{k}</h2>{v}</section>' for k, v in cards.items())


def pane_commentary(p):
    if not p["posts"]: return '<p class="away">No commentary yet.</p>'
    return "".join(f'<article class="post"><h2>{e(x["by"])} <time datetime="{x["date"]}">{x["date"]:%b} {x["date"].day}, {x["date"].year}</time></h2>'
                   f'{markdown(x["text"])}</article>' for x in p["posts"])


def home_link(face):
    return (f'<a class="home" href="/" title="Home: a random poem you have not seen"><img src="/faces/{face}" alt="" width="34" height="34">'
            'Fetty Spaghetti</a>')


# Each load shows the face after the last one seen, set while the header is being read so that nothing swaps on screen.
NEXT_FACE = ('<script>try{(function(a){var n=((+localStorage.getItem("face")||0)+1)%a.length,u="/faces/"+a[n];localStorage.setItem("face",n);'
             'document.querySelector(".home img").src=document.querySelector("link[href^=\'/faces/\']").href=u})(' + json.dumps(FACES) + ')}catch(e){}</script>')


def haiku(): return '<p class="haiku">' + "<br>".join(HAIKU) + "</p>"


def page(p, poems, css, script):
    i = poems.index(p)
    before, after = poems[i - 1], poems[(i + 1) % len(poems)]
    bodies = {"note": pane_note(p), "poem": pane_poem(p), "facts": pane_facts(p), "poet": pane_poet(p, poems),
              "links": pane_links(p, poems), "commentary": pane_commentary(p)}
    panes = "".join(f'<section class="pane" data-pane="{k}"><h1 class="tab">{e(t)}</h1><div class="body">{bodies[k]}</div></section>'
                    for k, t in PANES.items())
    title = f'{p["number"]} {p["zh"]["title"]} · {p["title_en"]}'
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{e(title)} · Fetty Spaghetti</title>
<meta name="description" content="{e(p["title_en"])} by {e(p["poet_name"])}: the poem, its story, and the note a robot wrote it on.">
<meta name="theme-color" content="#1d4841"><link rel="canonical" href="https://{HOST}/{p["slug"]}/">
<link rel="icon" type="image/png" href="/faces/{FACES[i % len(FACES)]}">
<style>{css}</style>
<script>try{{if(innerWidth>899&&innerHeight>559&&localStorage.getItem("panes"))document.documentElement.className="wait"}}catch(e){{}}</script>
<script type="module" src="{script}"></script></head>
<body data-slug="{p["slug"]}"><header>
{home_link(FACES[i % len(FACES)])}
{NEXT_FACE}
{haiku()}
<nav aria-label="Poems"><a data-step="prev" href="/{before["slug"]}/" rel="prev" title="Previous (←)">←<span> Prev</span></a>
<button type="button" class="pick" data-pick title="Choose a poem (/)"><b>{p["number"]}</b> <span lang="zh-Hans">{e(p["zh"]["title"])}</span> <i>{e(p["title_en"])}</i></button>
<a data-step="next" href="/{after["slug"]}/" rel="next" title="Next (→)"><span>Next </span>→</a>
<button type="button" data-random title="Random (R)" aria-label="Random"><i aria-hidden="true">🎲</i><span>Random</span></button></nav>
<div class="tools"><span class="seen" data-seen></span><button type="button" data-forget data-danger="Really reset?" hidden>Reset<span>viewed</span></button>
<button type="button" data-panes hidden>Panes</button></div>
</header><main>{panes}</main></body></html>
'''


def home(poems, css):
    """The bare address: straight to a random poem this browser has not seen."""
    slugs = json.dumps([p["slug"] for p in poems])
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Fetty Spaghetti</title><meta name="description" content="{e(" / ".join(HAIKU))}">
<link rel="icon" type="image/png" href="/faces/{FACES[0]}"><script>
(function(){{var a={slugs},v=[];try{{v=JSON.parse(localStorage.getItem("viewed"))||[]}}catch(e){{}}
var n=a.filter(function(s){{return v.indexOf(s)<0}});if(!n.length)n=a;location.replace("/"+n[Math.floor(Math.random()*n.length)]+"/")}})()
</script><style>{css}</style></head><body><header>{home_link(FACES[0])}{haiku()}</header>
<noscript><main class="all">{poem_list(poems)}</main></noscript></body></html>
'''


def shortcut(slug):
    """/38 and /38/ go on to /38-shanju/."""
    return (f'<!doctype html><html lang="en"><meta charset="utf-8"><title>Fetty Spaghetti</title><link rel="canonical" href="https://{HOST}/{slug}/">'
            f'<script>location.replace("/{slug}/"+location.search+location.hash)</script><meta http-equiv="refresh" content="0;url=/{slug}/">'
            f'<a href="/{slug}/">{slug}</a></html>\n')


def index(poems):
    """What the picker needs."""
    return [{"s": p["slug"], "n": p["number"], "zh": p["zh"]["title"], "en": p["title_en"], "by": p["poet_name"], "t": p["tags"] + p["shape"],
             "q": " ".join([p["number"], p["title_en"], p["poet_name"], p["zh"]["title"], p["zh"]["author"], plain((p["pinyin"] or p["zh"])["title"])])}
            for p in poems]


def bundle(poems):
    """src/ through esbuild: {file name: bytes}. Golden Layout is its own chunk, fetched after the page is up."""
    work = HERE / ".build"
    work.mkdir(exist_ok=True)
    (work / "index.json").write_text(json.dumps(index(poems), ensure_ascii=False))
    (work / "faces.json").write_text(json.dumps(FACES))
    tool = HERE / "node_modules/.bin/esbuild"
    if not tool.exists(): raise BuildError("esbuild is missing; run: npm ci --ignore-scripts")
    shutil.rmtree(work / "out", ignore_errors=True)
    subprocess.run([tool, HERE / "src/app.js", "--bundle", "--minify", "--splitting", "--format=esm", "--target=es2022", "--loader:.css=text",
                    "--charset=utf8", "--entry-names=[name]-[hash]", "--chunk-names=[name]-[hash]", f"--outdir={work / 'out'}",
                    "--log-level=warning", "--legal-comments=none"], check=True, cwd=HERE)
    css = subprocess.run([tool, HERE / "src/style.css", "--minify", "--charset=utf8"], check=True, capture_output=True, text=True, cwd=HERE).stdout
    return {f.name: f.read_bytes() for f in (work / "out").iterdir()}, css.strip()


def build(tree, out):
    poems = load(tree)
    files, css = bundle(poems)
    script = "/js/" + next(n for n in files if n.startswith("app-"))
    new = Path(tempfile.mkdtemp(dir=HERE / ".build"))
    (new / "js").mkdir()
    for n, b in files.items(): (new / "js" / n).write_bytes(b)
    for p in poems:
        d = new / p["slug"]
        d.mkdir()
        (d / "index.html").write_text(page(p, poems, css, script), encoding="utf-8")
        for v, path in p["drawings"].items():
            if v != "chinese": (d / f"{v}.txt").write_text(path)
        for n in {p["number"], str(int(p["number"]))}:          # 01 and 1
            (new / n).mkdir()
            (new / n / "index.html").write_text(shortcut(p["slug"]), encoding="utf-8")
    shutil.copytree(HERE / "faces", new / "faces")
    front = home(poems, css)
    (new / "index.html").write_text(front, encoding="utf-8")
    (new / "404.html").write_text(front, encoding="utf-8")
    (new / "CNAME").write_text(HOST)              # no newline: GitHub writes it so too
    (new / ".nojekyll").touch()
    new.chmod(0o755)
    shutil.rmtree(out, ignore_errors=True)
    new.rename(out)
    return poems


# ---------------------------------------------------------------- the local server

def newest(tree):
    files = [HERE / "tags.json", Path(__file__), *HERE.glob("src/*"), *HERE.glob("faces/*"), *HERE.glob("facts/*.json"), *HERE.glob("commentary/*/*.md"),
             *tree.glob("*/*.txt"), *tree.glob("*/gcode/preview/*.svg")]
    return max(f.stat().st_mtime for f in files if f.exists()), len(files)


def serve(tree, out, port):
    lock = threading.Lock()
    state = {"at": newest(tree)}
    build(tree, out)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **k): super().__init__(*a, directory=str(out), **k)
        def log_message(self, *a): pass
        def mine(self): return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def do_GET(self):
            if not self.mine(): return self.send_error(403)
            with lock:                           # one build at a time, and nothing is read during one
                if self.path.endswith("/") and newest(tree) != state["at"]:
                    state["at"] = newest(tree)
                    subprocess.run([sys.executable, __file__, "--poems", tree])       # afresh, so edits to this file count too
                super().do_GET()

    print(f"http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--poems", type=Path, default=TREE)
    ap.add_argument("--serve", action="store_true")
    ap.add_argument("--port", type=int, default=PORT)
    a = ap.parse_args()
    if a.serve: return serve(a.poems, HERE / "docs", a.port)
    poems = build(a.poems, HERE / "docs")
    print(f"{len(poems)} poems, {sum(p['whole'] for p in poems)} with their English, {sum(bool(p['facts']) for p in poems)} with facts")


if __name__ == "__main__":
    try: main()
    except BuildError as x: sys.exit(f"error: {x}")
    except KeyboardInterrupt: pass
