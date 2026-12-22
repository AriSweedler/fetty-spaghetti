# Facts

One file per poem, `NN-slug.json`, named like its folder in the poem tree:

```json
{
  "form": {"text": "Seven-character quatrain (qijue)", "source": "Wikipedia: ...", "url": "https://..."},
  "written": {"text": "About 759, in Chengdu", "source": "...", "url": "https://..."},
  "facts": [
    {"text": "One or two plain sentences.", "source": "Page title, site", "url": "https://..."}
  ]
}
```

`form` and `written` are left out when no source says. `poets.json` maps each poet's Chinese name, as in the poem's
`chinese.txt`, to `{"name": "Li Bai", "years": "701-762", "dynasty": "Tang", "text": "...", "source": "...", "url": "..."}`.

Every fact was read on the page its `url` names. Nothing is here from memory, and no line of a poem is translated here.
