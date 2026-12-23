# Fetty Spaghetti

> Wise words for my friend<br>
> Who loves to gaze at the moon<br>
> Perfect trad husband

<https://fetty-spaghetti.sweedler.com>: classical Chinese poems, each written onto a post-it by a pen plotter, with its
story, its poet and a drawing of the note. The poems are by their poets; only the handwriting is a robot's.

```
npm ci --ignore-scripts     # esbuild and Golden Layout
python3 build.py            # the poem tree -> docs/, which GitHub Pages serves from main
python3 build.py --serve    # http://127.0.0.1:8305, rebuilt on change
npm test
```

| what | where |
|---|---|
| poems, pinyin, English, drawings | the plotter's poem tree, `--poems DIR` |
| facts and poets, each with its source | `facts/` |
| which translations may be shown in full | `facts/rights.json`; the others are linked, not copied |
| tags | `tags.json`; `rectangle`, `quatrain` and `octave` are counted from the characters |
| commentary | one post a file, `commentary/NN-slug/YYYY-MM-DD-name.md`: paragraphs, `*emphasis*`, `[links](https://…)` |

Each poem is a complete page of about 11 KB, readable before any script runs. The panes are
[Golden Layout](https://golden-layout.com), fetched afterwards on wide screens; phones get the panes one above another.

`/38` goes to `/38-shanju/`, and `/1` or `/01` to `/01-minnong-2/`.

Keys: ← → previous and next, R random, / picker. In the picker `#moon` keeps a tag and `!#moon` drops it.

The character strokes derive from [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) and Arphic's fonts, under
the Arphic Public License. Golden Layout is MIT.
