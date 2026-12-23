"""python3 -m unittest test_build: the generator against a small tree of its own."""
import json, re, tempfile, unittest
from pathlib import Path

import build

SVG = '<svg><rect/><path d="M-21.19,-27.22 L-21.05,-27.13 L-20.95,-27.01 M1.00,2.00 L1.00,2.00" fill="none"/></svg>'


class Site(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.tree, self.here = Path(t.name) / "poems", Path(t.name) / "site"
        for slug, title in (("01-one", "悯农"), ("02-two", "蜂")):
            d = self.tree / slug / "gcode/preview"
            d.mkdir(parents=True)
            for v in build.VERSIONS: (d / f"{v}-preview.svg").write_text(SVG)
            (self.tree / slug / "chinese.txt").write_text(f"# note\n{title}\n李绅\n\n锄禾，日。\n")
            (self.tree / slug / "pinyin.txt").write_text("mǐn nóng\nlǐ shēn\n\nchú hé, rì.\n")
            (self.tree / slug / "english.txt").write_text("A <Title>\nLi Shen\n\nSecret line of the translation\n")
        (self.here / "facts").mkdir(parents=True)
        (self.here / "commentary").mkdir()

    def put(self, name, data): (self.here / name).write_text(data if isinstance(data, str) else json.dumps(data))

    def page(self, i=0):
        poems = build.load(self.tree, self.here)
        return poems[i], build.page(poems[i], poems, "", "/js/app.js")

    def test_a_translation_without_rights_is_never_published(self):
        for rights in ({}, {"01-one": {"full": False, "url": "https://x.example/a", "credit": "Someone"}}):
            self.put("facts/rights.json", rights)
            p, html = self.page()
            self.assertNotIn("Secret line", html)
            self.assertEqual(set(p["drawings"]), {"chinese", "chinese-pinyin"})
            self.assertEqual("+ English ↗" in html, bool(rights))

    def test_a_free_translation_is_shown_and_escaped(self):
        self.put("facts/rights.json", {"01-one": {"full": True, "url": "https://x.example/a", "credit": "Someone"}})
        p, html = self.page()
        self.assertIn("Secret line", html)
        self.assertEqual(len(p["drawings"]), 4)
        self.assertIn("A &lt;Title&gt;", html)
        self.assertNotIn("<Title>", html)

    def test_every_hanzi_has_its_syllable(self):
        self.assertEqual(build.ruby("锄禾，日。", "chú hé, rì."),
                         "<ruby>锄<rt>chú</rt></ruby><ruby>禾<rt>hé</rt></ruby>，<ruby>日<rt>rì</rt></ruby>。")
        self.assertEqual(build.ruby("锄禾", "chú"), "锄禾")

    def test_shape_is_counted_from_the_characters(self):
        poem = lambda *body, title="夜雨": build.shape({"title": title, "body": list(body)})
        self.assertEqual(poem("君问归期，巴山夜雨。", "何当共剪，却话巴山。"), ["rectangle", "quatrain"])
        self.assertEqual(poem(*["空山新雨，天气晚来。"] * 4), ["rectangle", "octave"])
        self.assertEqual(poem("君问归期，巴山夜雨。", "何当共剪，却话巴山。", title="夜雨（节选）"), ["rectangle"])
        self.assertEqual(poem("鹅，鹅，鹅，", "曲项向天歌。"), [])

    def test_a_short_link_goes_to_the_poem(self):
        html = build.shortcut("38-shanju")
        self.assertIn('location.replace("/38-shanju/"', html)
        self.assertIn("url=/38-shanju/", html)

    def test_drawing_keeps_stroke_order_and_dots(self):
        self.assertEqual(build.drawing(SVG), "M-424-544l3 1 2 3M20 40l1 0")

    def test_commentary_is_posts_in_order_and_text_not_markup(self):
        d = self.here / "commentary/01-one"
        d.mkdir()
        (d / "2026-12-23-bo-li.md").write_text("Later <script>x</script> [b](javascript:x)")
        (d / "2026-12-22-ari-2.md").write_text("Hi *there*\n\n[a](https://a.example)")
        html = self.page()[1]
        self.assertLess(html.index("Ari <time"), html.index("Bo Li <time"))
        self.assertIn("<em>there</em>", html)
        self.assertIn('href="https://a.example"', html)
        self.assertNotIn("<script>x", html)
        self.assertNotIn('href="javascript', html)
        self.assertIn("No commentary yet", self.page(1)[1])
        (d / "hello.md").write_text("no date")
        with self.assertRaises(build.BuildError): self.page()

    def test_facts_carry_their_sources(self):
        self.put("facts/01-one.json", {"facts": [{"text": "A fact.", "source": "S", "url": "https://s.example"}]})
        self.assertRegex(self.page()[1], r'A fact\. <cite><a href="https://s\.example"')
        self.put("facts/01-one.json", {"facts": [{"text": "A fact.", "source": "S", "url": "javascript:x"}]})
        with self.assertRaises(build.BuildError): self.page()


class RealFacts(unittest.TestCase):
    """The committed facts: every one has a source, and every file belongs to a tagged poem."""
    def test_shape(self):
        slugs = set(json.loads((build.HERE / "tags.json").read_text()))
        for f in (build.HERE / "facts").glob("[0-9]*.json"):
            self.assertIn(f.stem, slugs)
            d = json.loads(f.read_text())
            for x in [*d.get("facts", []), *(d[k] for k in ("form", "written") if d.get(k))]:
                with self.subTest(f.stem, text=x.get("text")):
                    self.assertTrue(x["text"].strip() and x["source"].strip())
                    self.assertRegex(x["url"], r"^https?://\S+$")


if __name__ == "__main__": unittest.main()
